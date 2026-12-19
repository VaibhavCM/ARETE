const fs = require('fs');
let data = JSON.parse(fs.readFileSync('src/i18n/locales/en.json', 'utf-8'));
// Ensure welcome section exists
if (!data.translation.welcome) {
  data.translation.welcome = {
    toArete: 'WELCOME TO ARETE',
    learnSmarterGrowBetter: 'Learn Smarter. Grow Better.',
    aiLearningTitle: 'AI-Powered Learning',
    aiLearningDescription: 'Get personalized explanations and learning assistance tailored to your needs.',
    assessmentTitle: 'Smart Assessments',
    assessmentDescription: 'Practice with intelligent quizzes and improve your knowledge effectively.',
    growthTitle: 'Personalized Growth',
    growthDescription: 'Discover learning resources and track your progress at your own pace.'
  };
}
// Ensure skip and enterArete exist
if (!data.translation.common) {
  data.translation.common = {};
}
if (!data.translation.common.skip) {
  data.translation.common.skip = 'Skip';
}
if (!data.translation.common.enterArete) {
  data.translation.common.enterArete = 'ENTER ARETE';
}
fs.writeFileSync('src/i18n/locales/en.json', JSON.stringify(data, null, 2));
console.log('en.json fixed');