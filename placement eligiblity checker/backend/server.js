require('dotenv').config();
const express = require('express');
const cors = require('cors');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const xlsx = require('xlsx');
const path = require('path');
const mongoose = require('mongoose');
const connectDB = require('./config/db');
const User = require('./models/user');
const Student = require('./models/student');
const Drive = require('./models/drive');
const { extractSkillsFromResume, parseSkillList, normalizeSkill } = require('./utils/skillExtractor');
// Excel file-a memory la vaikkurom (uploads folder thevai illa)
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

const app = express();
app.use(cors());
app.use(express.json());
// Frontend-um idhe server la irundhu open aagum: http://localhost:5000
app.use(express.static(path.join(__dirname, '../frontend')));
app.get('/', (req, res) => res.redirect('/login.html'));
// MongoDB connect aagalana theliva sollum
app.use((req, res, next) => {
  if (mongoose.connection.readyState !== 1) {
    return res.status(503).send({ msg: 'Database connect aagala. MongoDB service start pannunga.' });
  }
  next();
});

connectDB();

const SECRET = process.env.JWT_SECRET || 'change-this-secret';
const PORT = process.env.PORT || 5000;

// ============ REGISTER ============
app.post('/register', async (req, res) => {
  const { name, email, password, role } = req.body;

  if (!name || !email || !password) {
    return res.status(400).send({ msg: 'All fields are required' });
  }

  try {
    const existingUser = await User.findOne({ email });
    if (existingUser) {
      return res.status(400).send({ msg: 'Email already registered' });
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    const newUser = new User({
      name,
      email,
      password: hashedPassword,
      role: role || 'officer'
    });

    await newUser.save();

    res.status(201).send({ message: 'Registered successfully. Please login.' });

  } catch (error) {
    res.status(500).send({ msg: 'Server error', error: error.message });
  }
});

// ============ LOGIN ============
app.post('/login', async (req, res) => {
  const { email, password } = req.body;

  if (!email || !password) {
    return res.status(400).send({ msg: 'Email and password required' });
  }

  try {
    const user = await User.findOne({ email });
    if (!user) {
      return res.status(401).send({ msg: 'User not found. Please register.' });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(401).send({ msg: 'Incorrect password' });
    }

    const token = jwt.sign(
      { id: user._id, email: user.email, role: user.role },
      SECRET,
      { expiresIn: '7d' }
    );

    res.status(200).send({
      message: 'Login successful',
      token,
      name: user.name,
      role: user.role
    });

  } catch (error) {
    res.status(500).send({ msg: 'Server error', error: error.message });
  }
});
// ============ MIDDLEWARE: Verify Token ============
function verifyToken(req, res, next) {
  const token = req.headers['authorization'];

  if (!token) {
    return res.status(403).send({ msg: 'No token provided' });
  }

  jwt.verify(token, SECRET, (err, decoded) => {
    if (err) {
      return res.status(401).send({ msg: 'Session expired. Logout panni thirumba login pannunga.' });
    }
    req.userId = decoded.id;
    next();
  });
}

// ============ DASHBOARD STATS ============
app.get('/dashboard-stats', verifyToken, async (req, res) => {
  try {
    const totalStudents = await Student.countDocuments();

    const eligibleStudents = await Student.countDocuments({ activeBacklogs: 0 });

    const drivesConducted = await Drive.countDocuments();

    const companiesVisited = await Drive.distinct('companyName').then(arr => arr.length);

    const recentDrives = await Drive.find()
      .sort({ driveDate: -1 })
      .limit(3)
      .select('companyName driveDate eligibleCount notEligibleCount');

    res.status(200).send({
      totalStudents,
      eligibleStudents,
      companiesVisited,
      drivesConducted,
      recentDrives
    });

  } catch (error) {
    res.status(500).send({ msg: 'Server error', error: error.message });
  }
});
// ============ UPLOAD STUDENTS EXCEL ============
// "Roll No", "roll no", "RollNo" - ellam ore maathiri eduthukkum
const clean = key => String(key).toLowerCase().replace(/[^a-z0-9]/g, '');
const toNumber = v => parseFloat(String(v ?? '').replace('%', '')) || 0;

function readRows(buffer) {
  const workbook = xlsx.read(buffer, { type: 'buffer' });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  if (!sheet || !sheet['!ref']) return [];

  // Cell la "View Resume" nu hyperlink irundha, andha URL-a edukkum
  for (const address of Object.keys(sheet)) {
    const cell = sheet[address];
    if (address[0] === '!') continue;
    if (cell.l && /^https?:/i.test(cell.l.Target)) cell.v = cell.w = cell.l.Target;
    const formula = cell.f && cell.f.match(/^HYPERLINK\(\s*"([^"]+)"/i);
    if (formula) cell.v = cell.w = formula[1];
  }

  return xlsx.utils.sheet_to_json(sheet, { defval: '' }).map(row =>
    Object.fromEntries(Object.entries(row).map(([k, v]) => [clean(k), v])));
}

async function saveStudent(row, report) {
  const pick = (...keys) => keys.map(k => row[k]).find(v => v !== undefined && v !== '') ?? '';
  const rollNo = String(pick('rollno', 'rollnumber', 'registerno', 'regno')).trim();
  if (!rollNo) { report.skipped++; return; }

  const resumeLink = String(pick('resumelink', 'resume', 'resumeurl')).trim();
  const excelSkills = parseSkillList(pick('skills', 'skillset', 'technicalskills'));
  const existing = await Student.findOne({ rollNo });

  let resumeSkills = [];
  if (resumeLink) {
    const result = await extractSkillsFromResume(resumeLink);
    resumeSkills = result.skills;
    if (result.error) {
      report.resumeErrors.push(`${rollNo}: ${result.error}`);
      // Same link already read aagirundha, pazhaya skills azhiya koodathu
      if (existing && existing.resumeLink === resumeLink) resumeSkills = existing.resumeSkills;
    }
  }

  await Student.updateOne({ rollNo }, {
    rollNo,
    name: String(pick('name', 'studentname')).trim(),
    email: String(pick('email', 'emailid')).trim(),
    phone: String(pick('phone', 'phoneno', 'mobile')).trim(),
    department: String(pick('department', 'dept', 'branch')).trim().toUpperCase(),
    batch: String(pick('batch')).trim(),
    tenthPercent: toNumber(pick('10th', '10thpercent', 'tenth', 'sslc')),
    twelfthPercent: toNumber(pick('12th', '12thpercent', 'twelfth', 'hsc')),
    cgpa: toNumber(pick('cgpa')),
    activeBacklogs: toNumber(pick('activebacklogs', 'backlogs', 'arrears')),
    resumeLink,
    resumeSkills: [...new Set([...excelSkills, ...resumeSkills])]
  }, { upsert: true });
  report.saved++;
}

app.post('/upload-students', verifyToken, upload.single('file'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).send({ msg: 'No file uploaded' });

    const rows = readRows(req.file.buffer);
    if (rows.length === 0) return res.status(400).send({ msg: 'Excel file is empty' });

    const report = { saved: 0, skipped: 0, resumeErrors: [] };
    // 5 students 5 students-a process pannum (fast-a irukkum)
    for (let i = 0; i < rows.length; i += 5) {
      await Promise.all(rows.slice(i, i + 5).map(row => saveStudent(row, report)));
    }

    if (report.saved === 0) {
      return res.status(400).send({ msg: 'Oru student kooda save aagala. "Roll No" column check pannunga.' });
    }

    let message = `${report.saved} students uploaded successfully`;
    if (report.skipped) message += `, ${report.skipped} rows skipped (Roll No illa)`;
    if (report.resumeErrors.length) {
      message += `. ${report.resumeErrors.length} resume read aagala: ${report.resumeErrors.slice(0, 5).join(' | ')}`;
    }
    res.status(200).send({ message, ...report });

  } catch (error) {
    console.error(error);
    res.status(500).send({ msg: 'Upload failed: ' + error.message });
  }
});

// ============ CREATE DRIVE  ============
// ============ CREATE DRIVE (SAVE ONLY, NO FETCH) ============
app.post('/create-drive', verifyToken, async (req, res) => {
  try {
    const { companyName, driveDate, minCgpa, min10th, min12th, maxBacklogs, allowedDepartments, requiredSkills } = req.body;

    if (!companyName || !driveDate) {
      return res.status(400).send({ msg: 'Company name and drive date are required' });
    }

    const skillsArray = requiredSkills
      ? parseSkillList(requiredSkills)
      : [];

    const newDrive = await Drive.create({
      companyName,
      driveDate,
      minCgpa: Number(minCgpa) || 0,
      min10th: Number(min10th) || 0,
      min12th: Number(min12th) || 0,
      maxBacklogs: Number(maxBacklogs) || 0,
      allowedDepartments: allowedDepartments || 'All',
      requiredSkills: skillsArray,
      status: 'pending',
      createdBy: req.userId
    });

    res.status(201).send({ message: 'Drive saved successfully', driveId: newDrive._id });

  } catch (error) {
    res.status(500).send({ msg: 'Server error', error: error.message });
  }
});

// ============ LIST ALL DRIVES (idhu missing-a irundhuchu) ============
app.get('/drives', verifyToken, async (req, res) => {
  try {
    res.send(await Drive.find().sort({ createdAt: -1 }));
  } catch (error) {
    res.status(500).send({ msg: 'Server error', error: error.message });
  }
});

// ============ FETCH ELIGIBLE STUDENTS FOR A SAVED DRIVE ============
app.post('/drives/:id/fetch-eligible', verifyToken, async (req, res) => {
  try {
    const drive = await Drive.findById(req.params.id);
    if (!drive) return res.status(404).send({ msg: 'Drive not found' });

    let filter = {
      cgpa: { $gte: drive.minCgpa },
      tenthPercent: { $gte: drive.min10th },
      twelfthPercent: { $gte: drive.min12th },
      activeBacklogs: { $lte: drive.maxBacklogs }
    };

    if (drive.allowedDepartments && drive.allowedDepartments !== 'All') {
      filter.department = new RegExp(`^${drive.allowedDepartments}$`, 'i');
    }

    let matchedStudents = await Student.find(filter);

    // Skills required irundha, andha skills irukra students ah mattum filter pannunga
    if (drive.requiredSkills && drive.requiredSkills.length > 0) {
      matchedStudents = matchedStudents.filter(student =>
        drive.requiredSkills.every(reqSkill =>
          student.resumeSkills.map(normalizeSkill).includes(normalizeSkill(reqSkill))
        )
      );
    }

    const totalStudents = await Student.countDocuments();
    const notEligibleCount = totalStudents - matchedStudents.length;

    drive.eligibleCount = matchedStudents.length;
    drive.notEligibleCount = notEligibleCount;
    drive.eligibleStudents = matchedStudents.map(s => s._id);
    drive.status = 'fetched';
    await drive.save();

    res.status(200).send({
      message: 'Eligible students fetched successfully',
      eligibleCount: matchedStudents.length,
      notEligibleCount,
      eligibleStudents: matchedStudents
    });

  } catch (error) {
    res.status(500).send({ msg: 'Server error', error: error.message });
  }
});
// ============ GET ELIGIBLE STUDENTS FOR A SPECIFIC DRIVE ============
app.get('/drives/:id/eligible-students', verifyToken, async (req, res) => {
  try {
    const drive = await Drive.findById(req.params.id).populate('eligibleStudents');
    if (!drive) return res.status(404).send({ msg: 'Drive not found' });
    res.status(200).send(drive);
  } catch (error) {
    res.status(500).send({ msg: 'Server error', error: error.message });
  }
});
// ============ START SERVER ============
app.use((error, req, res, next) => {
  console.error(error);
  res.status(error.status || 400).send({ msg: error.message });
});

app.listen(PORT, (error) => {
  if (error) return console.log('❌ Server start aagala:', error.message);
  console.log(`🚀 Server running on http://localhost:${PORT}`);
});
