const express = require('express');
const router = express.Router();
const {
  getMyCertificates,
  getCertificate,
  getCertificateEligibility,
  issueCertificate,
  downloadCertificate,
  sendCertificateEmail,
  shareCertificateEmail,
  verifyCertificate,
} = require('../controllers/certificateController');
const { protect } = require('../middleware/auth');

// Public verification must be registered before the /:id routes.
router.get('/verify/:certificateId', verifyCertificate);

router.get('/', protect, getMyCertificates);
router.post('/issue', protect, issueCertificate);
// Specific segment must precede GET /:id below.
router.get('/eligibility', protect, getCertificateEligibility);
router.get('/:id/download', protect, downloadCertificate);
router.post('/:id/send-email', protect, sendCertificateEmail);
router.post('/:id/share-email', protect, shareCertificateEmail);
router.get('/:id', protect, getCertificate);

module.exports = router;
