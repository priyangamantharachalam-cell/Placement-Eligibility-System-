const mongoose = require('mongoose');

const studentSchema = new mongoose.Schema({
  rollNo: { type: String, required: true, unique: true },
  name: String,
  email: String,
  phone: String,
  department: String,
  batch: String,
  tenthPercent: Number,
  twelfthPercent: Number,
  cgpa: Number,
  activeBacklogs: Number,
  resumeLink: String,
  resumeSkills: { type: [String], default: [] }
}, { timestamps: true });

module.exports = mongoose.model('Student', studentSchema);