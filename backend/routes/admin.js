const express = require('express');
const router = express.Router();
const {
  getAdminStats,
  getAllUsers,
  getAdminSubjects,
  getAdminTopics,
  getAdminQuizzes,
  deleteAdminQuiz,
  updateUserRole,
  getAIPerformance,
} = require('../controllers/adminController');
const { protect, authorize } = require('../middleware/auth');
const {
  getCertificateSettings,
  updateCertificateSettings,
} = require('../controllers/certificateController');

// All admin routes require admin role
router.use(protect);
router.use(authorize('admin'));

router.get('/stats', getAdminStats);
router.get('/users', getAllUsers);
router.get('/subjects', getAdminSubjects);
router.get('/topics', getAdminTopics);
router.get('/quizzes', getAdminQuizzes);
router.delete('/quizzes/:id', deleteAdminQuiz);
router.get('/ai-performance', getAIPerformance);
router.get('/certificate-settings', getCertificateSettings);
router.put('/certificate-settings', updateCertificateSettings);
router.put('/users/:id/role', updateUserRole);

module.exports = router;
