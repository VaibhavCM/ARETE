const { execSync } = require('child_process');
try {
  const out = execSync('git log --oneline -20', { cwd: 'C:\\Users\\VAIBHAV\\OneDrive\\Desktop\\ARETE' });
  console.log(out.toString());
} catch (e) {
  console.log('Git error:', e.message);
}
