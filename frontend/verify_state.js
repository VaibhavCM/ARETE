const fs = require('fs');
const app = fs.readFileSync('src/App.jsx', 'utf8');
console.log('=== App.jsx State Verification ===');
console.log('Navigate import:', app.includes('Navigate'));
console.log('AdminDashboard import:', app.includes('AdminDashboard'));
console.log('SubjectManagement import:', app.includes('SubjectManagement'));
console.log('BrowserRouter in App:', app.includes('<BrowserRouter>'));
console.log('/welcome route:', app.includes('/welcome'));
console.log('Navigate to /:', app.includes('Navigate to="/"'));
console.log('---');
console.log('Full import line:', app.split('\n')[1]);
console.log('---');

// Check for WelcomeIntro
console.log('WelcomeIntro present:', app.includes('WelcomeIntro'));

// Check layout imports
console.log('PublicLayout present:', app.includes('PublicLayout'));
console.log('AppLayout present:', app.includes('AppLayout'));
console.log('ProtectedRoute present:', app.includes('ProtectedRoute'));
