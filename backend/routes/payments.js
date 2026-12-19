const express = require('express');
const router = express.Router();
const {
  createOrder,
  verifyPayment,
  getMyTransactions,
  webhookHandler,
} = require('../controllers/paymentController');
const { protect } = require('../middleware/auth');

// @desc    Create Razorpay payment order
// @route   POST /api/payments/create-order
// @access  Private
router.post('/create-order', protect, createOrder);

// @desc    Verify Razorpay payment signature
// @route   POST /api/payments/verify
// @access  Private
router.post('/verify', protect, verifyPayment);

// @desc    Get user's payment transactions
// @route   GET /api/payments/my-transactions
// @access  Private
router.get('/my-transactions', protect, getMyTransactions);

// @desc    Handle Razorpay webhook
// @route   POST /api/payments/webhook
// @access  Public (Razorpay will call this)
router.post('/webhook', webhookHandler);

module.exports = router;