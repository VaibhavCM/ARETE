# ARETE Courses Module Implementation Plan

## Project Inspection Summary

### Backend
- **Framework**: Express.js + MongoDB (Mongoose)
- **Auth**: JWT tokens, cookies, `protect` middleware
- **Routes**: Under `/api/`, mounted in `server.js`
- **Models**: User, Quiz, QuizAttempt, Certificate, LearningProgress, Subject, Topic, etc.
- **Key patterns**: `protect` middleware, error handling with `express-async-handler`, validation utils
- **No existing course files** - this is a completely new module

### Frontend
- **React + Vite + React Router**
- **Tailwind CSS** with custom theme (navy, indigo, primary, rose colors)
- **lucide-react** for icons
- **i18next** for i18n (16+ languages, `en.json` as base)
- **Zustand** auth store with persistence (`arete-auth-storage`)
- **Axios** API client with cookie-based auth (`withCredentials: true`)
- **AppLayout** with sticky Sidebar + flexible main area
- **Sidebar PRIMARY items**: dashboard, myLearning (/subjects), aiAssistant (/chat), generateQuiz (/quiz), myQuizzes (/quiz-history), myCertificates (/certificates), learningResources (/resources), performanceAnalytics (/performance)
- Pages in `frontend/src/pages/student/`: Dashboard, Subjects, Quiz, Result, Certificates, Chat, Documents, etc.

### Navigation Structure
- Student items rendered based on `user.role !== 'admin'`
- Admin items separate, rendered only for role='admin'
- Account items: myProfile, settings, logout
- Brand: ARETE logo with tagline "Learn · Analyse · Achieve"

### i18n Keys (en.json already has many)
- nav.dashboard, nav.myLearning, nav.aiAssistant, nav.generateQuiz, nav.myQuizzes, nav.myCertificates, nav.learningResources, nav.performanceAnalytics
- nav.studyTools, nav.documentLearning, nav.learningPlan, nav.weakTopics, nav.strongTopics
- nav.admin, nav.adminDashboard, nav.userManagement, nav.subjectManagement, nav.topicManagement, nav.quizManagement, nav.platformAnalytics, nav.certificateSettings
- common.logout, common.retryAction, common.back
- dashboard.welcome, dashboard.learnerDashboard, dashboard.startNewQuiz, dashboard.askAiAssistant
- dashboard.quickActionGenerateDesc, dashboard.quickActionAskAiDesc, dashboard.quickActionResourcesDesc, dashboard.quickActionCertificatesDesc
- quiz.beginner, quiz.intermediate, quiz.advanced
- profile, settings, auth sections

## Implementation Phases

### PHASE 1: Backend Models & Routes

**1. Create Course Models** (new files in `backend/models/`):
- `Course.js` - Course schema with: title, slug, description, thumbnail, instructor, category, difficulty, accessType (free|premium), price, currency, modules (array of {title, description, order, lessons}), published, totalDuration, createdAt, updatedAt
- `CourseModule.js` - Module schema: title, description, order, lessons (array of ObjectIds)
- `CourseLesson.js` - Lesson schema: title, description, videoProvider (youtube|vimeo|html5), videoUrl or secure asset reference, duration, order, previewAllowed, createdAt
- `CourseEnrollment.js` - Enrollment schema: userId, courseId, enrollmentType (free|premium), paymentId, enrolledAt, completedAt, status (active, completed, withdrawn)
- `LessonProgress.js` - Lesson progress schema: userId, courseId, lessonId, lastWatchedPosition, duration, watchedPercentage, completed, completedAt, updatedAt. Unique compound index: {userId:1, courseId:1, lessonId:1}

**2. Create Controllers**:
- `courseController.js`:
  - GET /api/courses - list courses with filters (category, accessType, search)
  - GET /api/courses/:courseId - get course details
  - POST /api/courses/:courseId/enroll - enroll in course (free) or create payment order (premium)
  - GET /api/courses/my-learning - get enrolled courses for current user
  - GET /api/courses/:courseId/access - check access status

- `lessonController.js`:
  - GET /api/courses/:courseId/lessons - get all lessons for a course
  - GET /api/courses/:courseId/lessons/:lessonId - get specific lesson
  - POST /api/courses/:courseId/lessons/:lessonId/progress - save progress
  - POST /api/courses/:courseId/lessons/:lessonId/complete - mark lesson complete

- `paymentController.js`:
  - POST /api/payments/create-order - create Razorpay order
  - POST /api/payments/verify - verify payment signature
  - POST /api/payments/webhook - handle Razorpay webhook
  - GET /api/payments/my-transactions - get user's payment history

**3. Create Routes**:
- `routes/courses.js` - course routes (mounted at `/api/courses`)
- `routes/lessons.js` - lesson routes (mounted at `/api/courses/:courseId/lessons`)
- `routes/payments.js` - payment routes (mounted at `/api/payments`)

**4. Update server.js**:
- Add new route mounts for courses, lessons, payments

### PHASE 2: Frontend - i18n Keys

**5. Add i18n keys** to `frontend/src/i18n/locales/en.json`:
- nav.courses: "Courses"
- courses: (page-level keys)
- course: (singular)
- myLearning: "My Learning"
- enrolled: "Enrolled"
- completed: "Completed"
- notStarted: "Not Started"
- progress: "Progress"
- continueLearning: "Continue Learning"
- buyCourse: "Buy Course"
- free: "Free"
- premium: "Premium"
- price: "Price"
- currency: "₹"
- lesson: "Lesson"
- lessons: "Lessons"
- watchTime: "Watch time"
- progressPercentage: "Course progress"
- courseCompleted: "Course completed"
- accessDenied: "Access denied"
- videoPlayer: "Video player"
- play: "Play"
- pause: "Pause"
- fullscreen: "Fullscreen"
- exitFullscreen: "Exit fullscreen"
- speed: "Playback speed"
- previousLesson: "Previous lesson"
- nextLesson: "Next lesson"
- markCompleted: "Mark as completed"
- learningObjectives: "Learning objectives"
- subject: "Subject"
- category: "Category"
- difficulty: "Difficulty"
- duration: "Duration"
- totalDuration: "Total duration"
- numberOfLessons: "Number of lessons"
- enrolledAt: "Enrolled on"
- previewAllowed: "Preview allowed"
- curriculum: "Curriculum"
- learningOutcomes: "Learning outcomes"
- searchPlaceholder: "Search courses..."
- allCourses: "All Courses"
- freeCourses: "Free Courses"
- premiumCourses: "Premium Courses"
- enrolledCourses: "Enrolled Courses"
- completedCourses: "Completed Courses"
- noCoursesFound: "No courses found"
- loadingCourses: "Loading courses..."
- errorLoading: "Error loading courses"
- errorAccess: "Access denied"
- errorPayment: "Payment failed"
- paymentSuccessful: "Payment successful"
- paymentFailed: "Payment failed"
- paymentCancelled: "Payment cancelled"
- transaction: "Transaction"
- transactions: "Transactions"
- viewTransaction: "View transaction"
- certificate: "Certificate"
- earnCertificate: "Earn certificate"
- courseCompletionCertificate: "Course completion certificate"

### PHASE 3: Frontend - Sidebar Update

**6. Update `frontend/src/components/layout/Sidebar.jsx`**:
- Add `nav.courses` = "Courses" to STUDENT_PRIMARY array
- Icon: `BookOpen` (or `GraduationCap` already used for brand, use something like `Layers` or `Folder`)

### PHASE 4: Frontend - Courses Page Components

**7. Create `frontend/src/pages/student/CoursesPage.jsx`**:
- Courses landing page
- Search bar with placeholder from i18n
- Category filters: All Courses, Free Courses, Premium Courses, Enrolled Courses, Completed Courses
- Course cards grid
- "My Learning" section at bottom showing enrolled courses

**8. Create `frontend/src/components/course/CourseCard.jsx`**:
- Course card component
- Thumbnail image
- Course title
- Instructor name
- Short description
- Category tag
- Difficulty level badge
- Duration
- Free/Premium label with price
- Enrollment button (Free: "Enroll for Free", Premium: "Buy Course")
- Progress indicator when enrolled

**9. Create `frontend/src/pages/student/CourseDetailsPage.jsx`**:
- Dedicated course details page
- Course banner/thumbnail
- Course title, description, instructor
- Category, difficulty, duration, number of lessons
- Free/Premium badge and price
- Curriculum section with lesson list
- Enrollment status
- Course progress if enrolled
- "Enroll for Free" or "Buy Course" or "Continue Learning"

**10. Create `frontend/src/pages/student/LessonPage.jsx`**:
- Video lesson player page
- Video player component
- Lesson title and description
- Course progress indicator
- Previous/Next lesson navigation
- Progress bar
- "Mark as completed" button
- Resume from last position

**11. Create `frontend/src/components/course/VideoPlayer.jsx`**:
- HTML5 video player
- Play/pause controls
- Seek bar
- Volume control
- Fullscreen toggle
- Playback speed selector
- Progress tracking
- Thumbnail image when video not loaded

**12. Create `frontend/src/components/course/ProgressBar.jsx`**:
- Circular or linear progress bar
- Percentage display
- Completed/remaining lessons count

### PHASE 5: Frontend - Integration

**13. Update `frontend/src/App.jsx`**:
- Add ` CoursesPage` import
- Add route: `<Route path="/courses" element={<CoursesPage />} />`

**14. Update `frontend/src/components/layout/Sidebar.jsx`**:
- Add Courses navigation item with `BookOpen` icon
- Path: `/courses`

**15. Create auth store updates** if needed for course enrollment state

### PHASE 6: Testing & Validation

**16. Test all workflows**:
- Free course enrollment and learning
- Premium course purchase flow
- Payment verification
- Progress tracking
- Course completion
- Certificate eligibility

**17. Run existing tests**:
- `npm test` in backend
- `npm run build` in frontend
- Verify no regressions in existing features

### PHASE 7: Documentation

**18. Create IMPLEMENTATION_REPORT.md** with:
- Files created
- Files modified
- API endpoints implemented
- Frontend pages and components
- Free course workflow status
- Premium course workflow status
- Razorpay integration status
- Video player status
- Progress tracking status
- Environment variables required
- Build and test results
- Known limitations