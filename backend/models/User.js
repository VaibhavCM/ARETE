const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Please add a name'],
      trim: true,
      maxlength: [50, 'Name cannot be more than 50 characters'],
    },
    email: {
      type: String,
      required: [true, 'Please add an email'],
      unique: true,
      lowercase: true,
      trim: true,
      match: [
        /^\w+([.-]?\w+)*@\w+([.-]?\w+)*(\.\w{2,3})+$/,
        'Please add a valid email',
      ],
    },
    password: {
      type: String,
      required: [true, 'Please add a password'],
      minlength: [6, 'Password must be at least 6 characters'],
      select: false,
    },
    role: {
      type: String,
      enum: ['student', 'admin'],
      default: 'student',
    },
    // Profile photo path served from /uploads/avatars ('' = initials avatar)
    avatar: {
      type: String,
      default: '',
      trim: true,
    },
    preferredLanguage: {
      type: String,
      default: 'en',
    },
    // Interface language (UI chrome), independent of preferredLanguage
    // which selects the AI learning-content language. Synced across
    // devices by the frontend language selector.
    interfaceLanguage: {
      type: String,
      default: 'en',
      trim: true,
      lowercase: true,
    },
    learningPreferences: {
      preferredDifficulty: {
        type: String,
        enum: ['easy', 'medium', 'hard'],
        default: 'easy',
      },
      preferredSubjects: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Subject' }],
      studyReminderTime: { type: String },
      notificationsEnabled: { type: Boolean, default: true },
    },
    isEmailVerified: {
      type: Boolean,
      default: false,
    },
    resetPasswordToken: { type: String },
    resetPasswordExpire: { type: Date },
    otpToken: { type: String, select: false },
    otpTokenExpire: { type: Date, select: false },
    otpAttempts: { type: Number, default: 0, select: false },
    otpLastSentAt: { type: Date, select: false },
    // Short-lived, single-use authorization issued after OTP verification
    resetAuthToken: { type: String, select: false },
    resetAuthTokenExpire: { type: Date, select: false },
    // Bump to invalidate all previously issued JWTs (password reset/change)
    tokenVersion: { type: Number, default: 0 },
    emailVerificationToken: { type: String },
    emailVerificationExpire: { type: Date },
    lastLoginAt: { type: Date },
  },
  { timestamps: true }
);

// Indexes
userSchema.index({ role: 1 });

// Encrypt password using bcrypt
userSchema.pre('save', async function (next) {
  if (!this.isModified('password')) {
    return next();
  }
  const salt = await bcrypt.genSalt(10);
  this.password = await bcrypt.hash(this.password, salt);
});

// Match password
userSchema.methods.matchPassword = async function (enteredPassword) {
  return await bcrypt.compare(enteredPassword, this.password);
};

// Get signed JWT token (includes tokenVersion so password changes can
// invalidate previously issued tokens)
userSchema.methods.getSignedJwtToken = function (expiresIn = process.env.JWT_EXPIRE) {
  return jwt.sign({ id: this._id, tv: this.tokenVersion || 0 }, process.env.JWT_SECRET, { expiresIn });
};

module.exports = mongoose.model('User', userSchema);
