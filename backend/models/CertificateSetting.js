const mongoose = require('mongoose');

const certificateSettingSchema = new mongoose.Schema(
  {
    // Singleton configuration document
    key: {
      type: String,
      default: 'default',
      unique: true,
    },
    easyPassPercent: {
      type: Number,
      default: 80,
      min: 0,
      max: 100,
    },
    mediumPassPercent: {
      type: Number,
      default: 80,
      min: 0,
      max: 100,
    },
    hardPassPercent: {
      type: Number,
      default: 80,
      min: 0,
      max: 100,
    },
    issuerName: {
      type: String,
      default: 'Team of ARETE',
      trim: true,
      maxlength: 80,
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('CertificateSetting', certificateSettingSchema);
