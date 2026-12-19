import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
require('dotenv').config({ path: 'C:/Users/VAIBHAV/OneDrive/Desktop/ARETE/backend/.env' });
const mongoose = require('mongoose');
const Certificate = require('../models/Certificate');
const User = require('../models/User');
const svc = require('../services/certificateService');

const uri = process.env.MONGO_URI || 'mongodb://localhost:27017/arete';
await mongoose.connect(uri);
const certs = await Certificate.find({}).lean();
console.log('certificates in db:', certs.length);
const settings = await svc.getCertificateSettings();
let done = 0;
for (const cert of certs) {
  const user = await User.findById(cert.userId).lean();
  await svc.generateCertificatePdf(cert, user, settings);
  done += 1;
  console.log('regenerated', cert.certificateId);
}
console.log('done:', done);
await mongoose.disconnect();
