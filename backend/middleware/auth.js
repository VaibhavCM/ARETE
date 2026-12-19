const jwt = require('jsonwebtoken');
const asyncHandler = require('express-async-handler');
const User = require('../models/User');

// Protect routes - require authentication
const protect = asyncHandler(async (req, res, next) => {
  let token;

  // Check for token in cookies or Authorization header
  if (req.cookies && req.cookies.token) {
    token = req.cookies.token;
  } else if (
    req.headers.authorization &&
    req.headers.authorization.startsWith('Bearer')
  ) {
    token = req.headers.authorization.split(' ')[1];
  }

  if (!token) {
    const err = new Error('Not authorized to access this route');
    err.statusCode = 401;
    throw err;
  }

  try {
    // Verify token
    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    // Attach user to request (excluding password and sensitive token fields)
    req.user = await User.findById(decoded.id).select(
      '-password -resetPasswordToken -resetPasswordExpire -emailVerificationToken -emailVerificationExpire'
    );

    if (!req.user) {
      const err = new Error('User not found');
      err.statusCode = 401;
      throw err;
    }

    // Session invalidation: tokens issued before a password reset/change
    // carry an older tokenVersion and are rejected. Tokens issued before
    // this field existed have no `tv` claim and are treated as version 0.
    if ((decoded.tv || 0) !== (req.user.tokenVersion || 0)) {
      const err = new Error('Session has been invalidated. Please log in again');
      err.statusCode = 401;
      throw err;
    }

    next();
  } catch (error) {
    const err = new Error('Not authorized to access this route');
    err.statusCode = 401;
    throw err;
  }
});

// Grant access to specific roles
const authorize = (...roles) => {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      const err = new Error(
        `User role ${req.user ? req.user.role : 'unknown'} is not authorized to access this route`
      );
      err.statusCode = 403;
      throw err;
    }
    next();
  };
};

// Optional auth - doesn't fail if no token
const optionalAuth = asyncHandler(async (req, res, next) => {
  let token;

  if (req.cookies && req.cookies.token) {
    token = req.cookies.token;
  } else if (
    req.headers.authorization &&
    req.headers.authorization.startsWith('Bearer')
  ) {
    token = req.headers.authorization.split(' ')[1];
  }

  if (token) {
    try {
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      req.user = await User.findById(decoded.id).select(
        '-password -resetPasswordToken -resetPasswordExpire -emailVerificationToken -emailVerificationExpire'
      );
      if (req.user && (decoded.tv || 0) !== (req.user.tokenVersion || 0)) {
        req.user = null;
      }
    } catch (error) {
      // Token invalid - continue without user
      req.user = null;
    }
  }

  next();
});

module.exports = { protect, authorize, optionalAuth };
