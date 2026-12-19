import api from '../services/api';

function sanitizeFileNamePart(value, maxLength) {
  return String(value || '')
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, maxLength)
    .replace(/_+$/g, '');
}

/**
 * Meaningful local filename for a downloaded certificate PDF:
 * ARETE_Certificate_<LearnerName>_<Topic>.pdf (mirrors the backend
 * attachment/download name; falls back to the certificate ID).
 */
export function certificateDownloadFileName(certificate) {
  if (!certificate) return 'ARETE-certificate.pdf';
  const learner = sanitizeFileNamePart(certificate.learnerNameSnapshot, 30);
  const topic = sanitizeFileNamePart(certificate.topicName, 40);
  if (learner && topic) return `ARETE_Certificate_${learner}_${topic}.pdf`;
  if (topic) return `ARETE_Certificate_${topic}.pdf`;
  if (learner) return `ARETE_Certificate_${learner}.pdf`;
  return `${certificate.certificateId || 'ARETE-certificate'}.pdf`;
}

/**
 * Download a certificate PDF through the authenticated API and save it
 * locally in the browser. An explicit filename may be supplied; otherwise
 * a meaningful name is derived from the certificate when available.
 */
export async function downloadCertificateFile(certificateRef, certificateId, filename) {
  const response = await api.get(`/certificates/${certificateRef}/download`, {
    responseType: 'blob',
  });
  const url = URL.createObjectURL(response.data);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename || `${certificateId || 'ARETE-certificate'}.pdf`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
