const errorHandler = (err, req, res, next) => {
  let error = { ...err };
  error.message = err.message;

  // Mongoose bad ObjectId
  if (err.name === 'CastError') {
    const message = 'Resource not found';
    error = { statusCode: 404, message };
  }

  // Mongoose duplicate key
  if (err.code === 11000) {
    const field = Object.keys(err.keyValue)[0];
    const message = `Duplicate field value entered for ${field}. Please use another value.`;
    error = { statusCode: 409, message };
  }

  // Mongoose validation error
  if (err.name === 'ValidationError') {
    const messages = Object.values(err.errors).map((val) => val.message);
    error = { statusCode: 400, message: messages.join(', ') };
  }

  // JWT errors
  if (err.name === 'JsonWebTokenError') {
    error = { statusCode: 401, message: 'Not authorized to access this route' };
  }

  if (err.name === 'TokenExpiredError') {
    error = { statusCode: 401, message: 'Token expired, please login again' };
  }

  // Multer errors
  if (err.name === 'MulterError') {
    error = { statusCode: 400, message: err.message };
  }

  if (err.code === 'LIMIT_FILE_SIZE') {
    error = { statusCode: 400, message: 'File size exceeds the limit' };
  }

  if (err.code === 'LIMIT_UNEXPECTED_FILE') {
    error = { statusCode: 400, message: 'Unexpected file field' };
  }

  // Never expose stack traces or internal details to clients.
  // Server failures are logged with their stack below.
  // In production, 5xx responses are fully generic (internal error
  // messages can contain paths/queries); in development the message is
  // kept to make local debugging faster.
  const statusCode = error.statusCode || 500;
  const clientMessage =
    statusCode >= 500 && process.env.NODE_ENV === 'production'
      ? 'Server Error'
      : error.message || 'Server Error';

  // Log AFTER the final status is known: expected client errors (401 wrong
  // password, 400 validation, 404, ...) get one concise warn line instead
  // of a full stack dump per request; only genuine server failures (5xx)
  // log the stack, where it is actually useful for debugging.
  if (statusCode >= 500) {
    console.error('Error:', {
      message: err.message,
      stack: err.stack,
      path: req.path,
      method: req.method,
      timestamp: new Date().toISOString(),
    });
  } else {
    console.warn(`${req.method} ${req.path} ${statusCode} ${clientMessage}`);
  }
  const body = {
    success: false,
    error: clientMessage,
  };
  // For rate-limited AI calls, surface a safe retry hint so the frontend
  // can back off (never includes provider internals or secrets).
  if (statusCode === 429 && err.retryAfterSeconds !== undefined) {
    const retryAfter = Math.max(0, Math.ceil(Number(err.retryAfterSeconds) || 0));
    if (retryAfter > 0) {
      body.retryAfterSeconds = retryAfter;
      res.set('Retry-After', String(retryAfter));
    }
  }

  res.status(statusCode).json(body);
};

module.exports = errorHandler;
