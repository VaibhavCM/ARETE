const fs = require('fs');
const main = fs.readFileSync('src/main.jsx', 'utf8');
const app = fs.readFileSync('src/App.jsx', 'utf8');

console.log('=== main.jsx State Verification ===');
console.log('Has BrowserRouter:', main.includes('<BrowserRouter>'));
console.log('---');
console.log('=== App.jsx Key Route Checks ===');
// Find the /welcome route section
const welcomeIdx = app.indexOf('/welcome');
if (welcomeIdx > -1) {
  console.log('/welcome route found in App.jsx');
  // Check what's around it
  const snippet = app.substring(welcomeIdx, welcomeIdx + 100);
  console.log('Snippet around /welcome:', snippet);
}
console.log('---');
console.log('Routes in App:');
const routesMatches = app.match(/<Route[^>]*>/g);
if (routesMatches) {
  routesMatches.forEach((r, i) => {
    console.log(i + ':', r.substring(0, 80));
  });
}
console.log('---');
console.log('WelcomeIntro directory exists:');
try {
  const fs = require('fs');
  fs.readdirSync('src/components/welcome');
  console.log('  YES - still exists');
} catch(e) {
  console.log('  NO - already deleted');
}