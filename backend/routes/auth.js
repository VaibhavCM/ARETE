const express = require('express');
const router = express.Router();
const {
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
} = require('../controllers/authController');
const { uploadAvatarSingle } = require('../middleware/upload');
const { protect } = require('../middleware/auth');
const {
  registerValidation,
  loginValidation,
  forgotPasswordValidation,
  resetPasswordValidation,
  updatePasswordValidation,
} = require('../utils/validation');

router.post('/register', registerValidation, registerUser);
router.post('/login', loginValidation, loginUser);
router.post('/logout', protect, logoutUser);
router.get('/me', protect, getMe);
router.post('/forgot-password', forgotPasswordValidation, forgotPassword);
router.post('/verify-otp', verifyOTP);
router.post('/reset-password', resetPasswordValidation, resetPassword);
router.put('/profile', protect, updateProfile);
router.patch('/me/avatar', protect, uploadAvatarSingle('avatar'), updateAvatar);
router.delete('/me/avatar', protect, removeAvatar);
router.put('/update-password', protect, updatePasswordValidation, updatePassword);

module.exports = router;
