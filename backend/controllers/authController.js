const asyncHandler = require('express-async-handler');
const User = require('../models/User');
const { validationResult } = require('express-validator');
const sendEmail = require('../utils/email');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { AVATARS_DIR } = require('../middleware/upload');

// Image processing for avatars: resize/re-encode to an optimized 512×512
// JPEG (also validates the bytes are a real image and strips metadata).
// Guarded so the server still runs (with magic-byte validation) if the
// optional native dependency is unavailable.
let sharp = null;
try {
  sharp = require('sharp');
} catch (e) {
  sharp = null;
}

const AVATAR_SIZE = 512;

// Magic-byte sniffing: JPEG (FFD8FF), PNG (89504E47), WebP (RIFF....WEBP).
function sniffImageType(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'png';
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  return null;
}

// Public profile shape returned to the client (never password/tokens).
const publicUser = (user) => ({
  _id: user._id,
  name: user.name,
  email: user.email,
  role: user.role,
  avatar: user.avatar || '',
  preferredLanguage: user.preferredLanguage,
  interfaceLanguage: user.interfaceLanguage || 'en',
  learningPreferences: user.learningPreferences,
});

// Best-effort removal of the user's previous avatar file (avatars dir only).
function deleteAvatarFile(user) {
  if (user.avatar && String(user.avatar).startsWith('/uploads/avatars/')) {
    const file = path.join(AVATARS_DIR, path.basename(user.avatar));
    fs.unlink(file, () => {});
  }
}

// @desc    Register user
// @route   POST /api/auth/register
// @access  Public
const registerUser = asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    const err = new Error(errors.array().map((e) => e.msg).join(', '));
    err.statusCode = 400;
    throw err;
  }

  const { name, email, password } = req.body;
  // Emails are stored lowercased (schema), so every lookup/creation must
  // use the same normalization or case variants fail to match.
  const normalizedEmail = String(email || '').toLowerCase().trim();

  // Check if user exists
  const userExists = await User.findOne({ email: normalizedEmail });
  if (userExists) {
    const err = new Error('User already exists with this email');
    err.statusCode = 409;
    throw err;
  }

  // Create user
  const user = await User.create({
    name,
    email: normalizedEmail,
    password,
    role: 'student',
  });

  if (user) {
    res.status(201).json({
      success: true,
      _id: user._id,
      name: user.name,
      email: user.email,
      role: user.role,
      avatar: user.avatar || '',
      preferredLanguage: user.preferredLanguage,
      interfaceLanguage: user.interfaceLanguage || 'en',
      learningPreferences: user.learningPreferences,
      token: user.getSignedJwtToken(),
    });
  } else {
    const err = new Error('Invalid user data');
    err.statusCode = 400;
    throw err;
  }
});

// @desc    Login user
// @route   POST /api/auth/login
// @access  Public
const loginUser = asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    const err = new Error(errors.array().map((e) => e.msg).join(', '));
    err.statusCode = 400;
    throw err;
  }

  const { email, password } = req.body;
  const normalizedEmail = String(email || '').toLowerCase().trim();

  // Find user and include password
  const user = await User.findOne({ email: normalizedEmail }).select('+password');

  if (!user) {
    const err = new Error('Invalid email or password');
    err.statusCode = 401;
    throw err;
  }

  // Check password
  const isMatch = await user.matchPassword(password);

  if (!isMatch) {
    const err = new Error('Invalid email or password');
    err.statusCode = 401;
    throw err;
  }

  // Update last login
  user.lastLoginAt = new Date();
  await user.save();

  // Set token in cookie
  const token = user.getSignedJwtToken();

  const isProduction = process.env.NODE_ENV === 'production';

  res.cookie('token', token, {
    expires: new Date(
      Date.now() + parseInt(process.env.JWT_COOKIE_EXPIRE, 10) * 24 * 60 * 60 * 1000
    ),
    httpOnly: true,
    secure: isProduction,
    sameSite: isProduction ? 'None' : 'Lax',
    path: '/',
  });

  res.json({
    success: true,
    _id: user._id,
    name: user.name,
    email: user.email,
    role: user.role,
    avatar: user.avatar || '',
    preferredLanguage: user.preferredLanguage,
    interfaceLanguage: user.interfaceLanguage || 'en',
    learningPreferences: user.learningPreferences,
    token,
  });
});

// @desc    Logout user
// @route   POST /api/auth/logout
// @access  Private
const logoutUser = asyncHandler(async (req, res) => {
  res.cookie('token', '', {
    httpOnly: true,
    expires: new Date(0),
    path: '/',
  });

  res.json({ success: true, message: 'Logged out successfully' });
});

// @desc    Get current user
// @route   GET /api/auth/me
// @access  Private
const getMe = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user.id).select(
    '-password -resetPasswordToken -resetPasswordExpire -emailVerificationToken -emailVerificationExpire'
  );

  const data = user.toObject();
  data.interfaceLanguage = user.interfaceLanguage || 'en';
  data.preferredLanguage = user.preferredLanguage || 'en';
  res.json({
    success: true,
    data,
  });
});

const OTP_TTL_MS = 10 * 60 * 1000; // 10 minutes
const OTP_RESEND_COOLDOWN_MS = 60 * 1000; // 1 minute between OTP emails
const OTP_MAX_ATTEMPTS = 5;
const RESET_AUTH_TTL_MS = 10 * 60 * 1000; // 10 minutes after OTP verification
const hashToken = (value) => crypto.createHash('sha256').update(String(value)).digest('hex');

// Always return the same generic message so callers cannot tell whether an
// email is registered (prevents account enumeration).
const GENERIC_RESET_MESSAGE =
  'If an account exists for this email, a verification code has been sent. Please check your inbox.';

// @desc    Forgot password - issue a 6-digit OTP by email
// @route   POST /api/auth/forgot-password
// @access  Public
const forgotPassword = asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    const err = new Error(errors.array().map((e) => e.msg).join(', '));
    err.statusCode = 400;
    throw err;
  }

  const { email } = req.body;
  const user = await User.findOne({ email: String(email).toLowerCase().trim() }).select(
    '+otpToken +otpTokenExpire +otpLastSentAt'
  );

  // Unknown account: respond generically without sending anything.
  if (!user) {
    return res.json({ success: true, message: GENERIC_RESET_MESSAGE });
  }

  // Resend restriction: at most one OTP email per cooldown window.
  const now = Date.now();
  if (user.otpLastSentAt && now - new Date(user.otpLastSentAt).getTime() < OTP_RESEND_COOLDOWN_MS) {
    const waitSeconds = Math.ceil(
      (OTP_RESEND_COOLDOWN_MS - (now - new Date(user.otpLastSentAt).getTime())) / 1000
    );
    const err = new Error(`Please wait ${waitSeconds} seconds before requesting another code`);
    err.statusCode = 429;
    throw err;
  }

  // Cryptographically secure 6-digit OTP; only its hash is stored.
  const otp = crypto.randomInt(100000, 1000000).toString();
  user.otpToken = hashToken(otp);
  user.otpTokenExpire = new Date(now + OTP_TTL_MS);
  user.otpAttempts = 0;
  user.otpLastSentAt = new Date(now);
  // A new OTP supersedes any earlier reset authorization.
  user.resetAuthToken = undefined;
  user.resetAuthTokenExpire = undefined;
  await user.save({ validateBeforeSave: false });

  const message = `
    <h2>Password Reset Request</h2>
    <p>Hello ${user.name},</p>
    <p>You requested a password reset for your ARETE account.</p>
    <p>Your verification code (OTP) is:</p>
    <p style="font-size: 28px; font-weight: bold; letter-spacing: 4px;">${otp}</p>
    <p>Enter this code on the password reset page. It expires in 10 minutes and can be used once.</p>
    <p>If you didn't request this, please ignore this email.</p>
  `;

  let delivery;
  try {
    delivery = await sendEmail({
      email: user.email,
      subject: 'ARETE - Password Reset Verification Code',
      message,
    });
  } catch (error) {
    console.error('Forgot-password email delivery failed:', error.message);
    user.otpToken = undefined;
    user.otpTokenExpire = undefined;
    user.otpAttempts = 0;
    user.otpLastSentAt = undefined;
    await user.save({ validateBeforeSave: false });

    const err = new Error('Email could not be sent. Please try again later.');
    err.statusCode = 500;
    throw err;
  }

  // Development demo mode (no SMTP configured): the email was only printed
  // to the server console. Say so clearly instead of pretending it was sent.
  if (delivery && delivery.demo) {
    return res.json({
      success: true,
      emailDelivery: 'demo',
      message:
        'Email delivery is not configured on this server (development demo mode), so no email was actually sent. Your verification code was printed in the backend terminal — look for the "[EMAIL NOT CONFIGURED]" log line there.',
    });
  }

  return res.json({ success: true, message: GENERIC_RESET_MESSAGE });
});

// @desc    Reset password after OTP verification (resetAuthToken) or via a
//          legacy emailed reset link token (resetToken)
// @route   POST /api/auth/reset-password
// @access  Public
const resetPassword = asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    const err = new Error(errors.array().map((e) => e.msg).join(', '));
    err.statusCode = 400;
    throw err;
  }

  const { resetAuthToken, resetToken, password } = req.body;

  if (!resetAuthToken && !resetToken) {
    const err = new Error('Reset authorization token is required');
    err.statusCode = 400;
    throw err;
  }

  // Stored tokens are hashed; hash the incoming token before comparing.
  // The OTP-verified reset token is preferred; the legacy emailed link
  // token remains accepted so previously sent emails keep working.
  let user = null;
  if (resetAuthToken) {
    user = await User.findOne({
      resetAuthToken: hashToken(resetAuthToken),
      resetAuthTokenExpire: { $gt: Date.now() },
    });
  } else {
    user = await User.findOne({
      resetPasswordToken: hashToken(resetToken),
      resetPasswordExpire: { $gt: Date.now() },
    });
  }

  if (!user) {
    const err = new Error('Invalid or expired reset token');
    err.statusCode = 400;
    throw err;
  }

  // Set new password (bcrypt-hashed by the pre-save hook) and make every
  // reset credential single-use.
  user.password = password;
  user.resetAuthToken = undefined;
  user.resetAuthTokenExpire = undefined;
  user.resetPasswordToken = undefined;
  user.resetPasswordExpire = undefined;
  user.otpToken = undefined;
  user.otpTokenExpire = undefined;
  user.otpAttempts = 0;
  // Invalidate all previously issued JWTs: the user must log in again.
  user.tokenVersion = (user.tokenVersion || 0) + 1;
  await user.save();

  res.json({
    success: true,
    message: 'Password reset successful. Please log in with your new password.',
  });
});

// @desc    Verify a password-reset OTP. On success returns a short-lived,
//          single-use reset authorization token (raw value; only its hash
//          is stored) that the client must present to reset the password.
// @route   POST /api/auth/verify-otp
// @access  Public
const verifyOTP = asyncHandler(async (req, res) => {
  const { email, otp } = req.body || {};

  if (!email || !otp) {
    const err = new Error('Email and OTP are required');
    err.statusCode = 400;
    throw err;
  }

  const user = await User.findOne({ email: String(email).toLowerCase().trim() }).select(
    '+otpToken +otpTokenExpire +otpAttempts'
  );

  const invalid = (message = 'OTP is invalid or expired') => {
    const err = new Error(message);
    err.statusCode = 400;
    throw err;
  };

  if (!user || !user.otpToken || !user.otpTokenExpire || user.otpTokenExpire < Date.now()) {
    invalid();
  }

  if ((user.otpAttempts || 0) >= OTP_MAX_ATTEMPTS) {
    invalid('Too many incorrect attempts. Please request a new code.');
  }

  const hashedOtp = hashToken(otp);
  // Constant-time comparison of the stored and computed hashes.
  const expected = Buffer.from(user.otpToken);
  const actual = Buffer.from(hashedOtp);
  const matches =
    expected.length === actual.length && crypto.timingSafeEqual(expected, actual);

  if (!matches) {
    user.otpAttempts = (user.otpAttempts || 0) + 1;
    if (user.otpAttempts >= OTP_MAX_ATTEMPTS) {
      // Lock the OTP after too many failed attempts.
      user.otpToken = undefined;
      user.otpTokenExpire = undefined;
      await user.save({ validateBeforeSave: false });
      invalid('Too many incorrect attempts. Please request a new code.');
    }
    await user.save({ validateBeforeSave: false });
    invalid();
  }

  // OTP is single-use: clear it and issue the reset authorization token.
  const resetAuthToken = crypto.randomBytes(32).toString('hex');
  user.otpToken = undefined;
  user.otpTokenExpire = undefined;
  user.otpAttempts = 0;
  user.resetAuthToken = hashToken(resetAuthToken);
  user.resetAuthTokenExpire = new Date(Date.now() + RESET_AUTH_TTL_MS);
  await user.save({ validateBeforeSave: false });

  res.json({
    success: true,
    message: 'OTP verified successfully. You can now set a new password.',
    resetAuthToken,
  });
});

// @desc    Update profile
// @route   PUT /api/auth/profile
// @access  Private
const updateProfile = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user.id);

  if (!user) {
    const err = new Error('User not found');
    err.statusCode = 404;
    throw err;
  }

  const { name, email, preferredLanguage, interfaceLanguage, learningPreferences } = req.body;

  user.name = name || user.name;
  user.email = email ? String(email).toLowerCase().trim() : user.email;
  user.preferredLanguage = preferredLanguage || user.preferredLanguage;
  // Interface language: accept only sane language tags (en, kn, zh-tw…).
  if (interfaceLanguage && /^[a-z]{2,3}(-[a-z]{2})?$/i.test(String(interfaceLanguage).trim())) {
    user.interfaceLanguage = String(interfaceLanguage).trim().toLowerCase();
  }
  if (learningPreferences) {
    user.learningPreferences = { ...user.learningPreferences.toObject(), ...learningPreferences };
  }

  await user.save();

  res.json({
    success: true,
    data: publicUser(user),
  });
});

// @desc    Upload/change profile photo
// @route   PATCH /api/auth/me/avatar
// @access  Private (own profile only — user comes from the JWT, never body)
const updateAvatar = asyncHandler(async (req, res) => {
  if (!req.file) {
    const err = new Error('Please choose an image file (JPEG, PNG or WebP, up to 5MB).');
    err.statusCode = 400;
    throw err;
  }

  const user = await User.findById(req.user.id);
  if (!user) {
    const err = new Error('User not found');
    err.statusCode = 404;
    throw err;
  }

  const extByType = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
  if (!extByType[req.file.mimetype]) {
    const err = new Error('Profile photo must be a JPEG, PNG or WebP image.');
    err.statusCode = 400;
    throw err;
  }

  // Never trust the declared MIME type alone: verify the actual bytes,
  // then (when sharp is available) decode + resize + re-encode. This
  // rejects disguised/non-image uploads and guarantees every stored
  // avatar is an optimized 512×512 JPEG with metadata stripped.
  let outputBuffer;
  let ext = 'jpg';
  if (sharp) {
    try {
      outputBuffer = await sharp(req.file.buffer)
        .rotate() // honour EXIF orientation from phone photos
        .resize(AVATAR_SIZE, AVATAR_SIZE, { fit: 'cover', position: 'centre' })
        .jpeg({ quality: 85 })
        .toBuffer();
    } catch (e) {
      const err = new Error('That file is not a valid image. Please choose a JPEG, PNG or WebP photo.');
      err.statusCode = 400;
      throw err;
    }
  } else {
    ext = sniffImageType(req.file.buffer);
    if (!ext) {
      const err = new Error('That file is not a valid image. Please choose a JPEG, PNG or WebP photo.');
      err.statusCode = 400;
      throw err;
    }
    outputBuffer = req.file.buffer;
  }

  fs.mkdirSync(AVATARS_DIR, { recursive: true });
  const fileName = `${user._id}-${Date.now()}.${ext}`;
  fs.writeFileSync(path.join(AVATARS_DIR, fileName), outputBuffer);

  deleteAvatarFile(user);
  user.avatar = `/uploads/avatars/${fileName}`;
  await user.save();

  res.json({
    success: true,
    data: publicUser(user),
  });
});

// @desc    Remove profile photo (falls back to the initials avatar)
// @route   DELETE /api/auth/me/avatar
// @access  Private
const removeAvatar = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user.id);
  if (!user) {
    const err = new Error('User not found');
    err.statusCode = 404;
    throw err;
  }

  deleteAvatarFile(user);
  user.avatar = '';
  await user.save();

  res.json({
    success: true,
    data: publicUser(user),
  });
});

// @desc    Update password
// @route   PUT /api/auth/update-password
// @access  Private
const updatePassword = asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    const err = new Error(errors.array().map((e) => e.msg).join(', '));
    err.statusCode = 400;
    throw err;
  }

  const { currentPassword, newPassword } = req.body;

  const user = await User.findById(req.user.id).select('+password');

  if (!user) {
    const err = new Error('User not found');
    err.statusCode = 404;
    throw err;
  }

  const isMatch = await user.matchPassword(currentPassword);
  if (!isMatch) {
    const err = new Error('Current password is incorrect');
    err.statusCode = 401;
    throw err;
  }

  user.password = newPassword;
  // Invalidate all previously issued JWTs (including the current one):
  // the client must log in again with the new password.
  user.tokenVersion = (user.tokenVersion || 0) + 1;
  await user.save();

  res.json({
    success: true,
    message: 'Password updated successfully. Please log in again.',
  });
});

module.exports = {
  registerUser,
  loginUser,
  logoutUser,
  getMe,
  forgotPassword,
  resetPassword,
  verifyOTP,
  updateProfile,
  updatePassword,
  updateAvatar,
  removeAvatar,
};
