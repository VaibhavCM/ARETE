const mongoose = require('mongoose');

const certificateEmailSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    certificate: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Certificate',
      required: true,
    },
    recipientEmail: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
    },
    deliveryStatus: {
      type: String,
      enum: ['sent', 'failed'],
      required: true,
    },
    // automatic = one-time send to the learner's registered email at
    // issuance; manual = owner-confirmed resend/retry; share = explicit
    // sharing to additional recipients (never touches the certificate's
    // automatic emailStatus). Legacy records default to manual.
    deliveryType: {
      type: String,
      enum: ['automatic', 'manual', 'share'],
      default: 'manual',
    },
    errorDetails: {
      type: String,
      default: '',
      maxlength: 500,
    },
    sentAt: {
      type: Date,
      default: Date.now,
    },
  },
  { timestamps: true }
);

certificateEmailSchema.index({ certificate: 1, sentAt: -1 });
certificateEmailSchema.index({ certificate: 1, deliveryType: 1, sentAt: -1 });
certificateEmailSchema.index({ userId: 1, sentAt: -1 });

module.exports = mongoose.model('CertificateEmail', certificateEmailSchema);
