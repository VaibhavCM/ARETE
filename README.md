# 🎓 ARETE – AI-Powered Personalized Learning Platform

<p align="center">
  <img
    src="https://raw.githubusercontent.com/VaibhavCM/ARETE/main/docs/images/arete-banner.png"
    alt="ARETE - Learn Smarter. Grow Better."
    width="100%"
  />
</p>

<h3 align="center">Learn Smarter. Grow Better.</h3>

<p align="center">
  <strong>An Intelligent Learning Platform That Adapts to Every Student</strong>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Project-ARETE-blueviolet?style=for-the-badge" />
  <img src="https://img.shields.io/badge/Stack-MERN-green?style=for-the-badge" />
  <img src="https://img.shields.io/badge/AI-Powered-blue?style=for-the-badge" />
  <img src="https://img.shields.io/badge/Domain-EdTech-orange?style=for-the-badge" />
</p>

<p align="center">
  <a href="#about-arete">About</a> •
  <a href="#features">Features</a> •
  <a href="#how-arete-works">How It Works</a> •
  <a href="#technology-stack">Tech Stack</a> •
  <a href="#installation-and-setup">Installation</a> •
  <a href="#future-enhancements">Future Scope</a>
</p>

---

# 🌟 About ARETE

**ARETE** is an AI-powered personalized learning platform designed to transform the traditional education system into an intelligent, interactive, and student-centered learning experience.

Every student has a different learning speed, understanding level, and way of learning. However, traditional education often follows the same teaching approach for everyone.

ARETE aims to solve this problem by using Artificial Intelligence to understand student performance, identify knowledge gaps, generate personalized assessments, and recommend suitable learning resources.

The platform helps students move beyond memorization and develop conceptual understanding, critical thinking, and real-world problem-solving abilities.

### 🎯 Our Mission

To make quality education accessible, personalized, multilingual, and effective for every learner, regardless of their location, language, or learning speed.

### 💡 Our Vision

To create an intelligent learning ecosystem where technology understands the learner and adapts the learning experience according to individual needs.

---

# 🚀 Features

## 1. 🔐 User Authentication and Account Management

ARETE provides a secure authentication system for students.

**Features:**
- Student registration.
- Secure login and logout.
- Password hashing using bcrypt.
- JWT-based authentication.
- HTTP-only cookie-based authentication.
- Forgot password functionality.
- Password reset functionality.
- Protected routes and authenticated sessions.
- Personalized user accounts.

**User Journey:**

```text
        START
          |
          v
     Welcome Page
          |
          v
     Registration
          |
          v
      Login Page
          |
          v
   Authentication
          |
     +----+----+
     |         |
  Success    Failure
     |         |
     v         v
  Dashboard  Try Again
```

<p align="center">
  <img src="docs/images/login.png" alt="ARETE Login Page" width="85%" />
</p>

---

## 2. 🏠 Personalized Student Dashboard

After successful login, students are redirected to their personalized dashboard.

The dashboard provides an overview of their learning activities and academic progress.

**Features:**
- Personalized welcome message.
- Overall learning progress.
- Quizzes attempted.
- Topics covered.
- Performance overview.
- Recent learning activities.
- Quick access to AI learning assistance.
- Learning progress visualization.
- Circular progress indicators.

<p align="center">
  <img src="docs/images/dashboard.png" alt="ARETE Student Dashboard" width="90%" />
</p>

---

## 3. 🤖 AI-Powered Learning Assistant

ARETE includes an intelligent AI learning assistant that helps students understand difficult concepts.

Instead of simply providing answers, the assistant aims to explain concepts in simple and understandable language.

**Features:**
- Interactive AI-based conversations.
- Academic question answering.
- Concept explanations.
- Topic-based learning assistance.
- Simplified explanations with examples.
- Multilingual interaction where supported.
- Conversational learning support.
- Chat history management.

<p align="center">
  <img src="docs/images/ai-assistant.png" alt="ARETE AI Learning Assistant" width="90%" />
</p>

---

## 4. 📚 Topic-Based Learning

Students can enter any subject or topic they want to learn.

ARETE uses AI to help learners explore the topic and prepare for assessments.

**Features:**
- Custom topic input.
- AI-powered topic explanations.
- Learning content generation.
- Topic-based quiz preparation.
- Difficulty selection.
- Personalized learning assistance.

Students are not restricted to a small collection of predefined topics.

---

## 5. 📄 Document-Based Learning

ARETE allows students to learn from their own educational materials.

Students can upload documents and use AI to understand the content.

**Supported learning inputs:**
- PDF documents.
- Images and other supported document formats.
- Custom learning topics.

**Learning Workflow:**

1. Upload an educational document.
2. Provide a learning prompt or select the content to explore.
3. AI processes the document.
4. AI generates a summary or explanation.
5. The student understands the content.
6. The student can choose to explore the information further or generate a quiz.

**Benefits:**
- Learn from personal study materials.
- Understand lengthy documents.
- Generate assessments from uploaded content.
- Improve document-based learning.

<p align="center">
  <img src="docs/images/document-learning.png" alt="ARETE Document-Based Learning" width="90%" />
</p>

---

## 6. 📝 AI-Powered Quiz Generation

One of the core features of ARETE is dynamic AI-powered quiz generation.

Instead of depending only on predefined questions, ARETE aims to generate assessments based on the student's selected topic or uploaded learning materials.

**Features:**

- AI-generated questions.
- Custom topic-based assessments.
- Document-based quiz generation.
- Easy difficulty level.
- Medium difficulty level.
- Hard difficulty level.
- Multiple-choice questions.
- Written-answer questions.
- Different questions for repeated attempts.
- Dynamic assessment generation.

### Difficulty Levels

| Level | Description |
|---|---|
| Easy | Tests fundamental knowledge and basic understanding. |
| Medium | Tests conceptual understanding and application. |
| Hard | Tests advanced knowledge, analytical thinking, and problem-solving. |

### Quiz Generation Workflow

```text
        Student
           |
           v
    Select Learning Topic
           |
           v
    Choose Difficulty
           |
           v
    AI Question Generation
           |
           v
      Generate Quiz
           |
           v
     Display Questions
           |
           v
    Student Attempts Quiz
           |
           v
      Submit Answers
```

<p align="center">
  <img src="docs/images/quiz-generation.png" alt="ARETE AI Quiz Generation" width="90%" />
</p>

---

## 7. ✍️ Interactive Assessment System

ARETE provides an interactive assessment environment.

Students can answer questions and submit their responses for evaluation.

**Features:**
- Multiple-choice question answering.
- Written-answer input.
- Question navigation.
- Answer submission.
- Assessment evaluation.
- Score calculation.
- Performance feedback.

The assessment system helps students understand their current knowledge level.

<p align="center">
  <img src="docs/images/quiz-interface.png" alt="ARETE Interactive Quiz Interface" width="90%" />
</p>

---

## 8. 📊 Performance Analysis and Learning Analytics

ARETE analyzes student assessment performance to help learners understand their progress.

**Features:**
- Quiz score tracking.
- Assessment history.
- Topics covered.
- Quizzes attempted.
- Performance visualization.
- Strong-topic identification.
- Weak-topic identification.
- Learning progress monitoring.

### Circular Progress Indicators

ARETE uses visual progress indicators to represent learning activities, including:

- Quizzes attempted.
- Topics covered.
- Overall learning progress.

### Performance Analysis Workflow

```text
       Quiz Submission
              |
              v
       Calculate Score
              |
              v
      Store Assessment
              |
              v
      Analyze Performance
              |
        +-----+-----+
        |           |
        v           v
     Strong       Weak
     Topics       Topics
        |           |
        v           v
  Maintain Skills  Recommend
                   Learning
                   Resources
```

<p align="center">
  <img src="docs/images/analytics.png" alt="ARETE Learning Analytics" width="90%" />
</p>

---

## 9. 🎯 Personalized Learning Recommendations

ARETE aims to make learning adaptive by using assessment performance to identify areas that need improvement.

Based on the student's performance, the platform can recommend suitable learning materials.

**Features:**
- Identification of weak topics.
- Identification of strong topics.
- Topic-based learning suggestions.
- Recommended educational resources.
- Suggested YouTube learning videos.
- Personalized improvement guidance.
- Continuous performance-based recommendations.

### Example

Suppose a student attempts a quiz on Machine Learning.

| Topic | Performance | Recommendation |
|---|---|---|
| Supervised Learning | Strong | Practice advanced questions. |
| Unsupervised Learning | Average | Review important concepts. |
| K-Means Clustering | Weak | Study the topic and watch recommended videos. |

The recommendations help students focus on concepts they have not understood properly.

<p align="center">
  <img src="docs/images/recommendations.png" alt="ARETE Personalized Learning Recommendations" width="90%" />
</p>

---

## 10. 🌐 Multilingual Learning Experience

ARETE aims to make education accessible to students from different linguistic backgrounds.

**Features:**
- Multilingual user interface.
- Indian language support.
- International language support.
- Language-based learning assistance.
- Voice-based interactions where supported.
- Speech recognition and speech synthesis where configured.

Languages targeted include:

- English
- Hindi
- Kannada
- Malayalam
- Tamil
- Telugu

Additional languages can be integrated to expand accessibility.

<p align="center">
  <img src="docs/images/multilingual.png" alt="ARETE Multilingual Learning" width="90%" />
</p>

---

## 11. 🎙️ Voice-Based Learning Assistance

ARETE aims to support voice-based interaction to make learning easier and more accessible.

**Features:**
- Speech recognition.
- Voice input.
- Text-to-speech responses.
- Spoken learning assistance.
- Multilingual voice interaction where supported.

Voice-based learning can help students interact with the platform without depending entirely on typing.

---

## 12. 📖 Courses and Learning Resources

ARETE can provide structured learning opportunities through courses and educational resources.

**Features:**
- Free learning courses.
- Video-based learning.
- Image-supported learning materials.
- Course progress tracking.
- Completion percentage.
- Premium course management as an extended feature.
- Course administration.

<p align="center">
  <img src="docs/images/courses.png" alt="ARETE Courses" width="90%" />
</p>

---

## 13. 🏆 Certificate Generation

ARETE provides a certificate-generation workflow to recognize student achievements.

Students who meet the required assessment criteria can receive certificates.

### Certificate Eligibility

**Minimum qualifying score: Above 80%.**

Certificate eligibility also depends on the platform's assessment rules.

**Features:**
- Automatic eligibility checking.
- Certificate generation for qualifying assessments.
- Student name.
- Topic or assessment information.
- Score details.
- Certificate issuer: Team of ARETE.
- Downloadable certificate.
- Certificate viewing.
- Email delivery through Nodemailer where configured.

### Certificate Generation Workflow

```text
         Quiz Submission
                |
                v
         Calculate Score
                |
                v
        Check Eligibility
                |
          +-----+-----+
          |           |
          v           v
      Score > 80%   Score <= 80%
          |           |
          v           v
     Generate       No Certificate
    Certificate         |
          |              v
          v          Recommend
     Save Details    Learning
          |          Resources
          v
    Make Available
      for Download
          |
          v
    Send Certificate
       by Email
```

### Certificate Restrictions

- Certificates are awarded only to eligible students.
- Repeated attempts for the same topic and difficulty level must follow the certificate eligibility restrictions.
- Other eligible topics and difficulty levels can qualify independently.
- Students who do not meet the qualifying score receive improvement recommendations instead.

<p align="center">
  <img src="docs/images/certificate.png" alt="ARETE Student Achievement Certificate" width="90%" />
</p>

---

## 14. 👤 User Profile Management

ARETE provides personalized account management.

**Features:**
- View user information.
- Update profile information.
- Profile photo upload.
- Account management.
- Personalized learning history.

<p align="center">
  <img src="docs/images/profile.png" alt="ARETE User Profile" width="90%" />
</p>

---

## 15. 🎨 Modern User Interface

ARETE focuses on providing a clean, accessible, and interactive experience.

**Features:**
- Modern dashboard.
- Responsive layout.
- Dark mode.
- Light mode.
- Interactive components.
- Intuitive navigation.
- Learning-focused interface.
- Accessible design principles.

---

# 🔄 How ARETE Works – Complete Student Journey

The following workflow explains how a student interacts with ARETE from account creation to earning a certificate.

```mermaid
flowchart TD
    A([Start]) --> B[Welcome to ARETE]
    B --> C{Existing User?}

    C -->|No| D[Register Account]
    C -->|Yes| E[Login]

    D --> E
    E --> F{Authentication Successful?}

    F -->|No| E
    F -->|Yes| G[Student Dashboard]

    G --> H[Select Topic or Upload Document]
    H --> I[AI Explains Learning Content]
    I --> J[Choose Quiz Difficulty]
    J --> K[AI Generates Questions]
    K --> L[Attempt Quiz]
    L --> M[Submit Answers]
    M --> N[Evaluate Performance]

    N --> O{Score Above 80%?}

    O -->|Yes| P[Check Certificate Eligibility]
    P --> Q[Generate Certificate]
    Q --> R[Download and Email Certificate]

    O -->|No| S[Identify Weak Topics]
    S --> T[Recommend Learning Resources]
    T --> U[Continue Learning]

    R --> V[Update Learning Analytics]
    U --> V
    V --> W([Continuous Learning])
```

---

# 🏗️ System Architecture

ARETE follows a client-server architecture using the MERN stack with AI integration.

```mermaid
flowchart TB
    A[Student / Admin] --> B[React Frontend]

    B --> C[Express.js Backend]

    C --> D[Authentication Middleware]
    C --> E[Application APIs]

    E --> F[MongoDB Database]
    E --> G[AI Service]

    G --> H[Quiz Generation]
    G --> I[AI Learning Assistant]
    G --> J[Performance Analysis]
    G --> K[Learning Recommendations]

    E --> L[Nodemailer]
    L --> M[Email Notifications]

    E --> N[Certificate Generation]
    N --> O[Downloadable Certificate]
```

### Architecture Components

| Component | Responsibility |
|---|---|
| React Frontend | User interface and student interactions |
| Node.js | Backend runtime |
| Express.js | REST API and application logic |
| MongoDB | Data storage |
| AI Service | Quiz generation, explanations, and AI assistance |
| Authentication | User identity and access management |
| Nodemailer | Email notifications and certificate delivery |
| Certificate Module | Certificate eligibility and generation |

---

# 🛠️ Technology Stack

## Frontend

- React.js
- JavaScript
- Vite
- HTML5
- CSS3
- Responsive UI
- Lucide React (where used)

## Backend

- Node.js
- Express.js
- JavaScript
- REST APIs
- JWT Authentication
- bcrypt
- Zod validation
- Helmet
- Rate Limiting

## Database

- MongoDB
- Mongoose (where used)

## Artificial Intelligence

- AI API integration
- OpenAI-compatible API providers
- OpenRouter (where configured)
- AI-powered quiz generation
- AI learning assistance
- AI-based content explanations
- Performance-based recommendations

## Email and Communication

- Nodemailer
- SMTP configuration
- Email-based notifications

## Development Tools

- Visual Studio Code
- Git
- GitHub
- MongoDB Compass
- Insomnia
- npm

---

# 📂 Project Structure

The following is an illustrative project structure. Update it to match the actual repository.

```text
ARETE/
│
├── frontend/
│   ├── public/
│   │   └── assets/
│   │
│   ├── src/
│   │   ├── components/
│   │   ├── pages/
│   │   ├── context/
│   │   ├── hooks/
│   │   ├── services/
│   │   ├── assets/
│   │   ├── styles/
│   │   └── App.jsx
│   │
│   └── package.json
│
├── backend/
│   ├── controllers/
│   ├── models/
│   ├── routes/
│   ├── middleware/
│   ├── services/
│   ├── config/
│   ├── utils/
│   ├── server.js
│   └── package.json
│
├── docs/
│   └── images/
│       ├── arete-banner.png
│       ├── login.png
│       ├── dashboard.png
│       ├── ai-assistant.png
│       ├── document-learning.png
│       ├── quiz-generation.png
│       ├── quiz-interface.png
│       ├── analytics.png
│       ├── recommendations.png
│       ├── multilingual.png
│       ├── courses.png
│       ├── certificate.png
│       └── profile.png
│
├── .gitignore
├── README.md
└── package.json
```

---

# ⚙️ Installation and Setup

Follow these instructions to run ARETE on your local machine.

## Prerequisites

Install the following:

- Node.js
- npm
- MongoDB
- Git
- Visual Studio Code

## Step 1: Clone the Repository

```bash
git clone https://github.com/YOUR_USERNAME/ARETE.git
```

Navigate to the project:

```bash
cd ARETE
```

## Step 2: Install Frontend Dependencies

```bash
cd frontend
npm install
```

## Step 3: Install Backend Dependencies

Open another terminal:

```bash
cd backend
npm install
```

## Step 4: Configure Environment Variables

Create a `.env` file in the backend directory.

Example:

```env
PORT=5000

MONGO_URI=mongodb://127.0.0.1:27017/arete

JWT_SECRET=your_secure_jwt_secret

AI_API_KEY=your_ai_api_key
AI_BASE_URL=your_ai_provider_base_url
AI_MODEL=your_ai_model

CLIENT_URL=http://localhost:5173

SMTP_HOST=your_smtp_host
SMTP_PORT=your_smtp_port
SMTP_USER=your_email
SMTP_PASS=your_email_app_password
```

**Important:** This is an example configuration. Use the actual environment variable names expected by your backend code. Do not commit `.env` to GitHub.

## Step 5: Start MongoDB

Ensure your MongoDB service is running.

## Step 6: Start the Backend

```bash
cd backend
npm run dev
```

Expected backend address:

`http://localhost:5000`

## Step 7: Start the Frontend

Open another terminal:

```bash
cd frontend
npm run dev
```

Expected frontend address:

`http://localhost:5173`

Open the frontend URL in your browser to access ARETE.

---

# 🔒 Security

Security is an important part of ARETE.

The application uses or is designed to support:

- Password hashing with bcrypt.
- JWT-based authentication.
- HTTP-only cookies.
- Protected backend routes.
- Input validation.
- Helmet security middleware.
- Rate limiting.
- CORS configuration.
- Environment variables for sensitive information.
- Secure API communication.

Never expose API keys, database credentials, or authentication secrets in public repositories.

---

# 🌱 Future Enhancements

ARETE aims to grow into a comprehensive AI-driven learning ecosystem.

Planned enhancements include:

- Advanced adaptive learning algorithms.
- More regional and international languages.
- Improved multilingual voice assistant.
- AI-generated educational illustrations.
- Interactive visual learning.
- Advanced learning analytics.
- Personalized learning pathways.
- Improved document understanding.
- Expanded free and premium courses.
- Secure online payment integration.
- Collaborative learning.
- Advanced student performance prediction.

---

# 🤝 Contributing

Contributions and suggestions are welcome.

To contribute:

1. Fork the repository.
2. Create a new branch.
3. Make your changes.
4. Commit your changes.
5. Push your branch.
6. Submit a Pull Request.

Example:

```bash
git checkout -b feature/new-learning-feature

git add .

git commit -m "Add new learning feature"

git push origin feature/new-learning-feature
```

---

# 🎯 Why ARETE?

Traditional learning often focuses on completing a syllabus and scoring marks.

ARETE aims to focus on something more important: **understanding the learner.**

By combining Artificial Intelligence, personalized assessments, performance analytics, multilingual accessibility, and learning recommendations, ARETE aims to make education more meaningful and effective.

We believe that every student has the potential to learn, improve, and achieve excellence when provided with the right guidance.

---

# 👨‍💻 Project Information

| Field | Details |
|---|---|
| Project Name | ARETE |
| Category | Artificial Intelligence / EdTech |
| Domain | Personalized Education |
| Architecture | MERN Stack |
| AI Integration | AI-powered learning |
| Platform | Web Application |
| Tagline | Learn Smarter. Grow Better. |
| Certificate Issuer | Team of ARETE |

---

# 📜 License

No open-source license has been specified yet.

Unless a license is added, the project remains under its owner's copyright. Do not assume that the source code is available for unrestricted reuse.

---

<p align="center">
  <h3>ARETE – Learn Smarter. Grow Better.</h3>
  <b>Making Learning Personal, Intelligent, and Accessible.</b>
</p>

<p align="center">
  Built with ❤️ to improve the future of education.
</p>
