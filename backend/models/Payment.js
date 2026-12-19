const mongoose = require('mongoose');

const paymentSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'User ID is required'],
    },
    courseId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Course',
      required: [true, 'Course ID is required'],
    },
    gateway: {
      type: String,
      enum: ['razorpay'],
      default: 'razorpay',
    },
    gatewayOrderId: {
      type: String,
      // Razorpay order ID
    },
    gatewayPaymentId: {
      type: String,
      // Razorpay payment ID
    },
    gatewaySignature: {
      type: String,
      // Razorpay signature for verification
    },
    amount: {
      type: Number,
      required: [true, 'Amount is required'],
    },
    currency: {
      type: String,
      default: 'INR',
    },
    status: {
      type: String,
      enum: ['created', 'authorized', 'captured', 'failed', 'refunded'],
      default: 'created',
    },
    receiptId: {
      type: String,
      // Razorpay receipt ID
    },
    errorCode: {
      type: String,
    },
    errorDescription: {
      type: String,
    },
    // Track duplicate prevention
    duplicateCheck: {
      type: String,
      // Hash of userId + courseId + timestamp to prevent duplicate processing
    },
  },
  { timestamps: true }
);

// Prevent duplicate payments for same user+course+gatewayOrderId
paymentSchema.index({ userId: 1, courseId: 1, gatewayOrderId: 1 }, { unique: true });

module.exports = mongoose.model('Payment', paymentSchema);