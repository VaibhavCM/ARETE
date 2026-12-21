# 🎓 ARETE – AI-Powered Personalized Learning Platform

<p align="center">
  <img
    src="docs/images/arete-banner.png"
    alt="ARETE – Learn Smarter. Grow Better."
    width="100%"
  />
</p>

<h3 align="center">Learn Smarter. Grow Better.</h3>

<p align="center">
  <strong>An Intelligent Learning Platform That Adapts to Every Student</strong>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Project-ARETE-blueviolet?style=for-the-badge" alt="Project ARETE" />
  <img src="https://img.shields.io/badge/Stack-MERN-green?style=for-the-badge" alt="MERN Stack" />
  <img src="https://img.shields.io/badge/AI-Powered-blue?style=for-the-badge" alt="AI Powered" />
  <img src="https://img.shields.io/badge/Domain-EdTech-orange?style=for-the-badge" alt="EdTech" />
</p>

<p align="center">
  <a href="#about-arete">About</a> •
  <a href="#features">Features</a> •
  <a href="#how-arete-works">How It Works</a> •
  <a href="#system-architecture">Architecture</a> •
  <a href="#technology-stack">Tech Stack</a> •
  <a href="#installation-and-setup">Installation</a> •
  <a href="#future-enhancements">Future Scope</a>
</p>

---

## 🌟 About ARETE

**ARETE** is an AI-powered personalized learning platform designed to make education more intelligent, interactive, accessible, and student-centered.

Every student has a different learning speed, understanding level, and learning style. However, traditional education often follows the same teaching approach for everyone.

ARETE aims to address this challenge by combining Artificial Intelligence with personalized assessments, learning assistance, performance analysis, and educational recommendations.

The platform helps students:

- Understand difficult concepts through AI-powered explanations.
- Learn using their own topics and educational documents.
- Generate quizzes according to their selected difficulty.
- Evaluate their knowledge through interactive assessments.
- Identify strong and weak learning areas.
- Receive recommendations to improve their understanding.
- Access learning assistance in multiple languages.

ARETE focuses not only on helping students score marks but also on encouraging conceptual understanding, critical thinking, and continuous improvement.

### 🎯 Our Mission to Complete

To make quality education accessible, personalized, multilingual, and effective for every learner, regardless of their location, language, or learning speed.

### 💡 Our Vision

To create an intelligent learning ecosystem where technology understands the learner and adapts the learning experience according to individual needs.

---

## 🚀 Features

### 1. 🔐 User Authentication and Account Management

ARETE provides an authentication system for students to access their personalized learning environment.

**Key capabilities:**

- Student registration.
- Secure login and logout.
- Password hashing using bcrypt.
- JWT-based authentication.
- HTTP-only cookie-based authentication.
- Forgot password functionality.
- Password reset functionality.
- Protected routes.
- Personalized user accounts.

**User journey:**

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
            Login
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

### 2. 🏠 Personalized Student Dashboard

After successful login, students can access their personalized dashboard.

The dashboard provides an overview of learning activities and academic progress.

**Key capabilities:**

- Personalized welcome message.
- Overall learning progress.
- Quizzes attempted.
- Topics covered.
- Performance overview.
- Recent learning activities.
- Quick access to AI learning assistance.
- Learning progress visualization.
- Circular progress indicators.

### 3. 🤖 AI-Powered Learning Assistant

ARETE includes an AI learning assistant that helps students understand difficult concepts.

Instead of simply providing answers, the assistant is designed to explain concepts in understandable language with examples.

**Key capabilities:**

- Interactive AI conversations.
- Academic question answering.
- Concept explanations.
- Topic-based learning assistance.
- Simplified explanations with examples.
- Multilingual interaction where supported.
- Conversational learning support.
- Chat history management.

### 4. 📚 Topic-Based Learning

Students can enter a subject or topic they want to learn.

ARETE uses AI assistance to help learners explore topics and prepare for assessments.

**Key capabilities:**

- Custom topic input.
- AI-powered topic explanations.
- Learning content generation.
- Topic-based quiz preparation.
- Difficulty selection.
- Personalized learning assistance.

Students are not limited to a small collection of predefined learning topics.

### 5. 📄 Document-Based Learning

ARETE supports learning from students' own educational materials.

Students can upload supported documents and use AI to understand their contents.

**Supported inputs depend on the configured document-processing functionality:**

- PDF documents.
- Images.
- Custom learning topics.

**Learning workflow:**

1. Upload an educational document.
2. Provide a learning prompt or select content to explore.
3. AI processes the document.
4. AI generates a summary or explanation.
5. The student reviews the information.
6. The student can continue learning or generate a quiz.

**Benefits:**

- Learn from personal study materials.
- Understand lengthy documents.
- Generate assessments from uploaded content.
- Improve document-based learning.

### 6. 📝 AI-Powered Quiz Generation

One of the core features of ARETE is dynamic AI-powered quiz generation.

Instead of relying only on predefined questions, ARETE is designed to generate assessments based on the selected topic or uploaded learning material.

**Key capabilities:**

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

#### Difficulty levels

| Level | Description |
|---|---|
| Easy | Tests fundamental knowledge and basic understanding. |
| Medium | Tests conceptual understanding and application. |
| Hard | Tests advanced knowledge, analytical thinking, and problem-solving. |

#### Quiz generation workflow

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

### 7. ✍️ Interactive Assessment System

ARETE provides an interactive assessment environment where students can answer questions and submit their responses for evaluation.

**Key capabilities:**

- Multiple-choice question answering.
- Written-answer input.
- Question navigation.
- Answer submission.
- Assessment evaluation.
- Score calculation.
- Performance feedback.

The assessment system helps students understand their current knowledge level.

### 8. 📊 Performance Analysis and Learning Analytics

ARETE analyzes assessment performance to help students understand their progress and identify areas that need improvement.

**Key capabilities:**

- Quiz score tracking.
- Assessment history.
- Topics covered.
- Quizzes attempted.
- Performance visualization.
- Strong-topic identification.
- Weak-topic identification.
- Learning progress monitoring.

#### Circular progress indicators

Visual indicators can represent learning activities such as:

- Quizzes attempted.
- Topics covered.
- Overall learning progress.

#### Performance analysis workflow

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
          +----+----+
          |         |
          v         v
        Strong     Weak
        Topics     Topics
          |         |
          v         v
     Maintain    Recommend
      Skills     Learning
                 Resources
```

### 9. 🎯 Personalized Learning Recommendations

ARETE aims to make learning adaptive by using assessment performance to identify areas that need improvement.

**Key capabilities:**

- Identification of weak topics.
- Identification of strong topics.
- Topic-based learning suggestions.
- Recommended educational resources.
- Suggested YouTube learning videos.
- Personalized improvement guidance.
- Performance-based recommendations.

**Example:**

Suppose a student attempts a quiz on Machine Learning.

| Topic | Performance | Recommendation |
|---|---|---|
| Supervised Learning | Strong | Practice advanced questions. |
| Unsupervised Learning | Average | Review important concepts. |
| K-Means Clustering | Weak | Review the topic and explore recommended learning resources. |

These recommendations help students focus on concepts they have not understood properly.

### 10. 🌐 Multilingual Learning Experience

ARETE aims to make education accessible to students from different linguistic backgrounds.

**Key capabilities:**

- Multilingual user interface.
- Indian language support.
- International language support.
- Language-based learning assistance.
- Voice-based interaction where supported.
- Speech recognition and speech synthesis where configured.

Languages targeted include:

- English
- Hindi
- Kannada
- Malayalam
- Tamil
- Telugu

Additional languages can be integrated to expand accessibility.

### 11. 🎙️ Voice-Based Learning Assistance

ARETE aims to support voice-based interaction to make learning easier and more accessible.

**Key capabilities:**

- Speech recognition.
- Voice input.
- Text-to-speech responses.
- Spoken learning assistance.
- Multilingual voice interaction where supported.

Voice-based learning can help students interact with the platform without depending entirely on typing.

### 12. 📖 Courses and Learning Resources

ARETE can provide structured learning opportunities through courses and educational resources.

**Key capabilities:**

- Free learning courses.
- Video-based learning.
- Image-supported learning materials.
- Course progress tracking.
- Completion percentage.
- Course administration.
- Premium course management as an extended feature.

### 13. 🏆 Certificate Generation

ARETE includes a certificate-generation workflow designed to recognize student achievements.

Students who meet the required assessment criteria can receive certificates.

#### Certificate eligibility

**Minimum qualifying requirement: Score above 80%.**

Certificate eligibility also depends on the platform's assessment rules.

**Key capabilities:**

- Automatic eligibility checking.
- Certificate generation for qualifying assessments.
- Student name.
- Topic or assessment information.
- Score details.
- Certificate issuer: **Team of ARETE**.
- Downloadable certificate.
- Certificate viewing.
- Email delivery through Nodemailer where configured.

#### Certificate generation workflow

```text
         Quiz Submission
                |
                v
         Calculate Score
                |
                v
        Check Eligibility
                |
           +----+----+
           |         |
           v         v
       Score >80%  Score <=80%
           |         |
           v         v
       Check       No Certificate
      Certificate       |
      Eligibility       v
           |        Recommend
           v        Learning
       Generate     Resources
      Certificate
           |
           v
       Make Available
       for Download
           |
           v
       Send by Email
```

#### Certificate restrictions

- Certificates are awarded only to eligible students.
- Repeated attempts for the same topic and difficulty level must follow the platform's certificate eligibility restrictions.
- Other eligible topics and difficulty levels can qualify independently.
- Students who do not meet the qualifying score receive improvement recommendations instead.

### 14. 👤 User Profile Management

ARETE provides personalized account management.

**Key capabilities:**

- View user information.
- Update profile information.
- Profile photo upload.
- Account management.
- Personalized learning history.

### 15. 🎨 Modern User Interface

ARETE focuses on providing a clean, accessible, and interactive experience.

**Key capabilities:**

- Modern dashboard.
- Responsive layout.
- Dark mode.
- Light mode.
- Interactive components.
- Intuitive navigation.
- Learning-focused interface.
- Accessible design principles.

---

## 🔄 How ARETE Works – Complete Student Journey

The following workflow explains how a student interacts with ARETE, from account creation to continuous learning.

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

## 🏗️ System Architecture

ARETE follows a client-server architecture using the MERN stack with AI service integration.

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

    E --> N[Certificate Module]
    N --> O[Downloadable Certificate]
```

### Architecture components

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

## 🛠️ Technology Stack

### Frontend

- React.js
- JavaScript
- Vite
- HTML5
- CSS3
- Responsive UI
- Lucide React, where used

### Backend

- Node.js
- Express.js
- JavaScript
- REST APIs
- JWT Authentication
- bcrypt
- Zod validation
- Helmet
- Rate Limiting

### Database

- MongoDB
- Mongoose, where used

### Artificial Intelligence

- AI API integration
- OpenAI-compatible API providers
- OpenRouter, where configured
- AI-powered quiz generation
- AI learning assistance
- AI-based content explanations
- Performance-based recommendations

### Email and Communication

- Nodemailer
- SMTP configuration
- Email-based notifications

### Development Tools

- Visual Studio Code
- Git
- GitHub
- MongoDB Compass
- Insomnia
- npm

---

## 📂 Project Structure

The following is an illustrative project structure. The actual folders and filenames may differ depending on the current repository implementation.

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
│       └── arete-banner.png
│
├── .gitignore
├── README.md
└── package.json
```

---

## ⚙️ Installation and Setup

Follow these instructions to run ARETE locally.

### Prerequisites

Install the following software:

- [Node.js](https://nodejs.org/)
- npm
- [MongoDB Community Server](https://www.mongodb.com/try/download/community)
- [Git](https://git-scm.com/)
- [Visual Studio Code](https://code.visualstudio.com/)

### Step 1: Clone the repository

```bash
git clone https://github.com/VaibhavCM/ARETE.git
```

Navigate to the project directory:

```bash
cd ARETE
```

### Step 2: Install frontend dependencies

```bash
cd frontend
npm install
```

### Step 3: Install backend dependencies

Open another terminal at the project root:

```bash
cd backend
npm install
```

### Step 4: Configure environment variables

Create a `.env` file in the backend directory.

The following is an example configuration. **Use the exact variable names required by your backend code.** Not every project uses all these names.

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

**Important security notes:**

- Never upload your `.env` file to GitHub.
- Do not expose AI API keys or database credentials.
- Use strong secrets for authentication.
- Configure your actual AI provider and SMTP settings before using those services.

### Step 5: Start MongoDB

Make sure your MongoDB service is running locally, or configure the application to use your MongoDB connection string.

### Step 6: Start the backend

Open a terminal in the backend directory:

```bash
npm run dev
```

Expected local backend address, if configured for port 5000:

```text
http://localhost:5000
```

### Step 7: Start the frontend

Open another terminal in the frontend directory:

```bash
npm run dev
```

Expected local frontend address, if configured for Vite's default port:

```text
http://localhost:5173
```

Open the frontend address in your browser to access ARETE.

**Note:** The commands above assume your frontend and backend each have their own `package.json` and the corresponding `dev` scripts. Check those files if your repository uses different commands.

---

## 🔒 Security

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

## 🌱 Future Enhancements

ARETE aims to grow into a comprehensive AI-driven learning ecosystem.

Potential future enhancements include:

- Advanced adaptive learning algorithms.
- Support for additional regional and international languages.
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

## 🤝 Contributing

Contributions, suggestions, and improvements are welcome.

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

## 🎯 Why ARETE?

Traditional learning often focuses on completing a syllabus and scoring marks.

ARETE aims to focus on something more important: **understanding the learner.**

By combining Artificial Intelligence, personalized assessments, performance analytics, multilingual accessibility, and learning recommendations, ARETE aims to make education more meaningful and effective.

We believe that every student has the potential to learn, improve, and achieve excellence when provided with the right guidance.

---

## 👨‍💻 Project Information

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
| Repository | [VaibhavCM/ARETE](https://github.com/VaibhavCM/ARETE) |

---

## 📜 License

No open-source license has been specified yet.

Unless a license is added, the project remains under its owner's copyright. Do not assume that the source code is available for unrestricted reuse.

---

<p align="center">
  <strong>ARETE – Learn Smarter. Grow Better.</strong>
</p>

<p align="center">
  Making Learning Personal, Intelligent, and Accessible.
</p>

<p align="center">
  Built with ❤️ to improve the future of education.
</p>
