const asyncHandler = require('express-async-handler');
const { validationResult } = require('express-validator');
const sendEmail = require('../utils/email');

// @desc    Handle public contact form submission
// @route   POST /api/contact
// @access  Public
const submitContact = asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    const err = new Error(errors.array().map((e) => e.msg).join(', '));
    err.statusCode = 400;
    throw err;
  }

  const { name, email, subject, message } = req.body;

  // Deliver to the configured contact inbox. When SMTP credentials are not
  // configured, utils/email.js logs the message in demo mode instead of
  // sending, so the form still behaves correctly in development.
  const recipient = process.env.CONTACT_EMAIL || process.env.EMAIL_USER || process.env.EMAIL_FROM;

  try {
    await sendEmail({
      email: recipient,
      subject: `[ARETE Contact] ${subject}`,
      message: `
        <h2>New contact form submission</h2>
        <p><strong>Name:</strong> ${name}</p>
        <p><strong>Email:</strong> ${email}</p>
        <p><strong>Subject:</strong> ${subject}</p>
        <p><strong>Message:</strong></p>
        <p>${message}</p>
      `,
    });
  } catch (error) {
    console.error('Contact form email failed:', error.message);
    const err = new Error('Unable to send your message right now. Please try again later.');
    err.statusCode = 500;
    throw err;
  }

  res.json({
    success: true,
    message: 'Thank you for contacting ARETE. We will get back to you soon.',
  });
});

module.exports = { submitContact };
