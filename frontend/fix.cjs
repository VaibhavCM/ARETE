const fs = require('fs');
let data = JSON.parse(fs.readFileSync('src/i18n/locales/en.json', 'utf-8'));
// Move the comma from after welcome to after the closing brace
// The welcome section already exists with proper content
// Just ensure the JSON structure is valid
fs.writeFileSync('src/i18n/locales/en.json', JSON.stringify(data, null, 2));
console.log('en.json re-serialized');