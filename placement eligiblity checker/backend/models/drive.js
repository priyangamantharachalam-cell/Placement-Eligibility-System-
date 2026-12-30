const mongoose = require('mongoose');

const driveSchema = new mongoose.Schema({
  companyName: String,
  driveDate: Date,
  minCgpa: Number,
  min10th: Number,
  min12th: Number,
  maxBacklogs: Number,
  allowedDepartments: String,
  requiredSkills: { type: [String], default: [] },
  status: { type: String, default: 'pending' },  // pending | fetched
  eligibleCount: { type: Number, default: 0 },
  notEligibleCount: { type: Number, default: 0 },
  eligibleStudents: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Student' }],
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }
}, { timestamps: true });

module.exports = mongoose.model('Drive', driveSchema);