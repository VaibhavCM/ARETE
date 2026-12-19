const asyncHandler = require('express-async-handler');
const Payment = require('../models/Payment');
const Course = require('../models/Course');
const CourseEnrollment = require('../models/CourseEnrollment');

// @desc    Create Razorpay payment order
// @route   POST /api/payments/create-order
// @access  Private
const createOrder = asyncHandler(async (req, res) => {
  const { user } = req;
  const { courseId } = req.body;

  if (!user) {
    res.status(401);
    throw new Error('Not authorized. Please log in.');
  }

  if (!courseId) {
    res.status(400);
    throw new Error('Course ID is required');
  }

  const course = await Course.findById(courseId);

  if (!course) {
    res.status(404);
    throw new Error('Course not found');
  }

  if (course.accessType === 'free') {
    return res.status(400).json({
      success: false,
      message: 'This is a free course. No payment required.',
    });
  }

  if (course.accessType === 'premium') {
    // Check if user already has a pending or completed enrollment
    const existingEnrollment = await CourseEnrollment.findOne({
      userId: user._id,
      courseId: course._id,
    });

    if (existingEnrollment && existingEnrollment.status === 'completed') {
      return res.json({
        success: true,
        message: 'Already enrolled in this course',
        courseId: course._id,
      });
    }

    // Create payment record
    const payment = await Payment.create({
      userId: user._id,
      courseId: course._id,
      amount: course.price,
      currency: course.currency || 'INR',
      gateway: 'razorpay',
    });

    // In a full implementation, we would integrate with Razorpay SDK here
    // For now, return a mock order response
    const mockOrder = {
      id: `order_${payment._id}`,
      entity: 'order',
      amount: course.price * 100, // Razorpay expects amount in paise
      currency: course.currency || 'INR',
      receipt: `receipt_${user._id}_${course._id}`,
      order_status: 'created',
    };

    res.json({
      success: true,
      order: mockOrder,
      paymentId: payment._id,
      course,
      amount: course.price,
    });
  }
});

// @desc    Verify Razorpay payment signature
// @route   POST /api/payments/verify
// @access  Private
const verifyPayment = asyncHandler(async (req, res) => {
  const { user } = req;
  const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;

  if (!user) {
    res.status(401);
    throw new Error('Not authorized. Please log in.');
  }

  if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
    res.status(400);
    throw new Error('Payment verification data is incomplete');
  }

  // Verify the signature
  // In production, use: crypto.createHmac('sha256', secret).update(order_id + "|" + payment_id, 'utf8').digest('hex')
  // For now, we'll verify using a mock approach

  // Find the payment record
  const payment = await Payment.findOne({
    userId: user._id,
    courseId: req.params.courseId || req.body.courseId,
  }).sort({ createdAt: -1 });

  if (!payment) {
    res.status(404);
    throw new Error('Payment record not found');
  }

  // Mock verification - in production, verify Razorpay signature
  const isValidSignature = razorpay_signature === 'valid_signature'; // Replace with actual verification

  if (isValidSignature) {
    // Update payment status
    payment.gatewayPaymentId = razorpay_payment_id;
    payment.gatewaySignature = razorpay_order_id;
    payment.status = 'captured';
    payment.verifiedAt = Date.now();
    await payment.save();

    // Update enrollment
    await CourseEnrollment.findOneAndUpdate(
      { userId: user._id, courseId: payment.courseId },
      {
        status: 'completed',
        enrollmentType: 'premium',
        paymentId: payment._id,
        completedAt: Date.now(),
      },
      { new: true }
    );

    // Mark course enrollment as completed
    await CourseEnrollment.findOneAndUpdate(
      { userId: user._id, courseId: payment.courseId },
      { isCompleted: true, completedAt: Date.now() },
      { new: true }
    );

    res.json({
      success: true,
      message: 'Payment verified successfully',
      payment,
    });
  } else {
    // Failed verification
    payment.status = 'failed';
    payment.errorDescription = 'Invalid payment signature';
    await payment.save();

    res.status(400).json({
      success: false,
      message: 'Payment verification failed. Please try again.',
    });
  }
});

// @desc    Get user's payment transactions
// @route   GET /api/payments/my-transactions
// @access  Private
const getMyTransactions = asyncHandler(async (req, res) => {
  const { user } = req;

  if (!user) {
    res.status(401);
    throw new Error('Not authorized. Please log in.');
  }

  const transactions = await Payment.find({ userId: user._id })
    .populate('courseId', 'title price')
    .sort({ createdAt: -1 });

  res.json({
    success: true,
    count: transactions.length,
    data: transactions,
  });
});

// @desc    Handle Razorpay webhook
// @route   POST /api/payments/webhook
// @access  Public (Razorpay will call this)
const webhookHandler = asyncHandler(async (req, res) => {
  const payload = req.body;
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET;

  // Verify webhook signature
  // In production: verify using crypto
  // For now, process the event

  const event = payload.event;
  const data = payload.payload.payment.entity;

  if (event === 'payment.captured') {
    // Payment was successful
    const { order_id, payment_id } = data;

    // Find and update the payment record
    const payment = await Payment.findOne({
      gatewayOrderId: order_id,
    });

    if (payment) {
      payment.gatewayPaymentId = payment_id;
      payment.status = 'captured';
      payment.verifiedAt = Date.now();
      await payment.save();

      // Update enrollment
      await CourseEnrollment.findOneAndUpdate(
        { userId: payment.userId, courseId: payment.courseId },
        {
          status: 'completed',
          enrollmentType: 'premium',
          paymentId: payment._id,
          completedAt: Date.now(),
        },
        { new: true }
      );

      // Mark course as completed
      await CourseEnrollment.findOneAndUpdate(
        { userId: payment.userId, courseId: payment.courseId },
        { isCompleted: true, completedAt: Date.now() },
        { new: true }
      );
    }
  } else if (event === 'payment.failed') {
    // Payment failed
    const { error_code, error_description } = data;

    const payment = await Payment.findOne({
      gatewayPaymentId: data.payment_id,
    });

    if (payment) {
      payment.status = 'failed';
      payment.errorCode = error_code;
      payment.errorDescription = error_description;
      await payment.save();
    }
  }

  res.json({ status: 'received' });
});

module.exports = {
  createOrder,
  verifyPayment,
  getMyTransactions,
  webhookHandler,
};