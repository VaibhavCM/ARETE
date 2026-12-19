import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import api, { API_TIMEOUTS, apiErrorMessage } from '../../services/api';
import { ArrowLeft, Clock, AlertTriangle, Loader2, AlertCircle, ChevronLeft, ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';

const QuizAttempt = () => {
  const { t } = useTranslation();
  const DIFFICULTY_LABELS = { easy: t('quiz.beginner'), medium: t('quiz.intermediate'), hard: t('quiz.advanced') };
  const { id: quizId } = useParams();
  const navigate = useNavigate();

  const [quiz, setQuiz] = useState(null);
  const [currentQuestion, setCurrentQuestion] = useState(0);
  const [answers, setAnswers] = useState({}); // questionId -> selectedAnswer
  const [timeSpent, setTimeSpent] = useState({}); // questionId -> accumulated seconds
  const [submitting, setSubmitting] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [submitError, setSubmitError] = useState('');
  const [timer, setTimer] = useState(0);

  const questionEnteredAtRef = useRef(Date.now());

  const storageKey = quizId ? `arete_quiz_attempt_${quizId}` : null;
  const restoredRef = useRef(false);

  const flushQuestionTime = useCallback(
    (questionId) => {
      const elapsed = Math.round((Date.now() - questionEnteredAtRef.current) / 1000);
      if (questionId && elapsed > 0) {
        setTimeSpent((prev) => ({
          ...prev,
          [questionId]: (prev[questionId] || 0) + elapsed,
        }));
      }
      questionEnteredAtRef.current = Date.now();
    },
    []
  );

  const goToQuestion = useCallback(
    (index) => {
      if (!quiz || index < 0 || index >= quiz.questions.length) return;
      flushQuestionTime(quiz.questions[currentQuestion]._id);
      setCurrentQuestion(index);
      setConfirming(false);
    },
    [quiz, currentQuestion, flushQuestionTime]
  );

  useEffect(() => {
    const loadQuiz = async () => {
      try {
        // Start endpoint: returns questions without answers (safe to view
        // before submission) and confirms the quiz is still available.
        const response = await api.post(`/quizzes/${quizId}/start`);
        const q = response.data.data;
        setQuiz(q);
        if (storageKey && !restoredRef.current) {
          try {
            const raw = localStorage.getItem(storageKey);
            if (raw) {
              const saved = JSON.parse(raw);
              if (saved && saved.quizId === quizId) {
                if (saved.answers && typeof saved.answers === 'object') setAnswers(saved.answers);
                if (saved.timeSpent && typeof saved.timeSpent === 'object') setTimeSpent(saved.timeSpent);
                if (Number.isFinite(saved.currentQuestion)) {
                  const max = Math.max(0, (q.questions?.length || 1) - 1);
                  setCurrentQuestion(Math.min(Math.max(0, saved.currentQuestion), max));
                }
                if (Number.isFinite(saved.timer) && saved.timer >= 0) setTimer(saved.timer);
              }
            }
          } catch (_) { /* ignore corrupted local progress */ }
          restoredRef.current = true;
        }
        questionEnteredAtRef.current = Date.now();
      } catch (error) {
        setLoadError(apiErrorMessage(error, {
          fallback: t('quiz.quizLoadFailedFallback'),
        }));
      } finally {
        setLoading(false);
      }
    };
    loadQuiz();
  }, [quizId]);

  useEffect(() => {
    const interval = setInterval(() => setTimer((prev) => prev + 1), 1000);
    return () => clearInterval(interval);
  }, []);

  // Persist in-progress quiz state so refresh does not lose answers.
  useEffect(() => {
    if (!storageKey || !quiz || loading) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify({
        quizId, answers, timeSpent, currentQuestion, timer, savedAt: Date.now(),
      }));
    } catch (_) { /* storage unavailable - do not block quiz */ }
  }, [storageKey, quiz, loading, quizId, answers, timeSpent, currentQuestion, timer]);

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-24">
        <Loader2 size={32} className="mb-4 animate-spin text-primary" />
        <p className="text-gray-600">{t('quiz.loadingQuiz')}</p>
      </div>
    );
  }

  if (loadError || !quiz) {
    return (
      <div className="mx-auto max-w-md py-16 text-center">
        <AlertCircle size={40} className="mx-auto mb-4 text-red-500" />
        <h2 className="text-lg font-bold text-gray-900">{t('quiz.quizUnavailable')}</h2>
        <p className="mt-2 text-sm text-gray-600">{loadError || t('quiz.quizNotFound')}</p>
        <button onClick={() => navigate('/dashboard')} className="btn-primary mt-6">
          {t('profile.backToDashboard')}
        </button>
      </div>
    );
  }

  const questions = quiz.questions || [];
  const currentQ = questions[currentQuestion];
  const answeredCount = Object.keys(answers).length;
  const unansweredCount = questions.length - answeredCount;
  const progress = questions.length ? ((currentQuestion + 1) / questions.length) * 100 : 0;

  const selectAnswer = (option) => {
    setAnswers((prev) => ({ ...prev, [currentQ._id]: option }));
  };

  const handleSubmit = async () => {
    flushQuestionTime(currentQ._id);
    setSubmitting(true);
    setSubmitError('');

    try {
      const answersArray = questions.map((q) => ({
        questionId: q._id,
        selectedAnswer: answers[q._id] ?? null,
        timeSpentSeconds: timeSpent[q._id] || 0,
      }));

      // Long per-call timeout: written answers are AI-evaluated
      // server-side. Answers in state are preserved on any failure, so
      // a retry re-sends the same payload (server rejects true duplicates).
      const response = await api.post(`/quizzes/${quizId}/submit`, {
        answers: answersArray,
        timeTaken: timer,
      }, { timeout: API_TIMEOUTS.submission });
      if (storageKey) { try { localStorage.removeItem(storageKey); } catch (_) {} }
      navigate(`/quiz/result/${response.data.data.attemptId}`);
    } catch (error) {
      setSubmitError(apiErrorMessage(error, {
        fallback: t('quiz.submissionFailedFallback'),
        timeoutMessage: t('quiz.submissionTimeoutFallback'),
      }));
      setSubmitting(false);
      setConfirming(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-3xl space-y-5">
      <button
        onClick={() => navigate('/dashboard')}
        className="flex items-center gap-2 text-sm text-gray-500 transition-colors hover:text-primaryDark"
      >
        <ArrowLeft size={16} /> {t('profile.backToDashboard')}
      </button>

      {submitError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700"
        >
          <AlertCircle size={18} className="mt-0.5 shrink-0" />
          <span>{submitError}</span>
        </div>
      )}

      <div className="card p-5 sm:p-7">
        {/* Progress + timer */}
        <div className="mb-5">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-sm text-gray-500">
            <span className="font-medium">
              {t('quiz.questionOfCount', { current: currentQuestion + 1, total: questions.length })}
            </span>
            <span className="flex items-center gap-3">
              <span className="rounded-full bg-primary-50 px-2.5 py-0.5 text-xs font-semibold text-primary-700 ring-1 ring-primary-100">
                {DIFFICULTY_LABELS[quiz.difficulty] || quiz.difficulty || ''}
              </span>
              <span className="inline-flex items-center gap-1">
                <Clock size={14} />
                {t('quiz.timeElapsed', { minutes: Math.floor(timer / 60), seconds: timer % 60 })}
              </span>
            </span>
          </div>
          <div className="h-2.5 w-full rounded-full bg-gray-200">
            <div
              className="h-2.5 rounded-full bg-gradient-to-r from-primary-600 via-primary-400 to-secondary-500 transition-all duration-300"
              style={{ width: `${progress}%` }}
            />
          </div>
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            {t('quiz.answeredRemaining', { answered: answeredCount, remaining: unansweredCount })}
          </p>
        </div>

        {/* Current question */}
        <h2 className="mb-2 text-xl font-bold text-gray-900">
          {currentQuestion + 1}. {currentQ.question}
        </h2>
        <p className="mb-6 text-sm text-gray-500">
          {currentQ.topic && <>{t('quiz.topicLine', { topic: currentQ.topic })}</>}
          {currentQ.questionType && (
            <span className="ml-2 rounded-full bg-gray-100 px-2 py-0.5 text-xs font-semibold capitalize text-gray-600">
              {currentQ.questionType.replace(/-/g, ' ')}
            </span>
          )}
          {currentQ.maximumMarks && (
            <span className="ml-2 text-xs">{t('quiz.marksCount', { count: currentQ.maximumMarks })}</span>
          )}
        </p>

        {currentQ.questionType === 'code' && currentQ.starterCode && (
          <pre className="mb-4 overflow-x-auto rounded-lg bg-gray-900 p-4 text-sm text-gray-100">
            {currentQ.starterCode}
          </pre>
        )}

        {currentQ.options?.length > 0 ? (
          <div className="space-y-3" role="radiogroup" aria-label={t('quiz.answerOptionsLabel')}>
            {currentQ.options.map((option, index) => {
              const isSelected = answers[currentQ._id] === option;
              return (
                <button
                  key={`${currentQ._id}-${index}`}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  onClick={() => selectAnswer(option)}
                  className={`flex w-full items-start gap-3 rounded-xl border p-4 text-left transition-all ${
                    isSelected
                      ? 'border-primary-400 bg-primary-50 font-medium text-primary-800 shadow-glow ring-1 ring-primary-200'
                      : 'border-gray-200 bg-white text-gray-700 hover:border-primary-300 hover:bg-primary-50'
                  }`}
                >
                  <span
                    className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                      isSelected ? 'bg-gradient-to-br from-primary-600 to-secondary-600 text-white' : 'bg-slate-100 text-slate-500'
                    }`}
                  >
                    {String.fromCharCode(65 + index)}
                  </span>
                  <span className="min-w-0">{option}</span>
                </button>
              );
            })}
          </div>
        ) : currentQ.questionType === 'numerical' ? (
          <div>
            <label htmlFor="numerical-answer" className="label">
              {currentQ.unit ? t('quiz.yourAnswerWithUnit', { unit: currentQ.unit }) : t('quiz.yourAnswer')}
            </label>
            <input
              id="numerical-answer"
              type="number"
              step="any"
              inputMode="decimal"
              className="input"
              value={answers[currentQ._id] || ''}
              onChange={(e) =>
                setAnswers((prev) => ({ ...prev, [currentQ._id]: e.target.value }))
              }
              placeholder={t('quiz.enterNumberPlaceholder')}
              autoComplete="off"
            />
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {t('quiz.numericalHint')}
            </p>
          </div>
        ) : currentQ.questionType === 'fill-blank' ? (
          <div>
            <label htmlFor="fill-blank-answer" className="label">
              {t('quiz.yourAnswer')}
            </label>
            <input
              id="fill-blank-answer"
              type="text"
              className="input"
              value={answers[currentQ._id] || ''}
              onChange={(e) =>
                setAnswers((prev) => ({ ...prev, [currentQ._id]: e.target.value }))
              }
              placeholder={t('quiz.fillBlankPlaceholder')}
              autoComplete="off"
            />
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {t('quiz.fillBlankHint')}
            </p>
          </div>
        ) : (
          <div>
            <label htmlFor="written-answer" className="label">
              {t('quiz.yourAnswer')}
            </label>
            <textarea
              id="written-answer"
              rows={currentQ.questionType === 'code' ? 10 : 5}
              className={`input resize-y ${currentQ.questionType === 'code' ? 'font-mono text-sm' : ''}`}
              value={answers[currentQ._id] || ''}
              onChange={(e) =>
                setAnswers((prev) => ({ ...prev, [currentQ._id]: e.target.value }))
              }
              placeholder={
                currentQ.questionType === 'code'
                  ? t('quiz.codePlaceholder')
                  : t('quiz.writtenPlaceholder')
              }
              autoComplete="off"
            />
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {t('quiz.writtenHint')}
            </p>
          </div>
        )}

        {/* Previous / Next / Review */}
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-gray-100 pt-5">
          <button
            type="button"
            onClick={() => goToQuestion(currentQuestion - 1)}
            disabled={currentQuestion === 0}
            className="btn-secondary px-4 py-2 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <ChevronLeft size={18} className="mr-1" /> {t('quiz.previousButton')}
          </button>

          {currentQuestion < questions.length - 1 ? (
            <button
              type="button"
              onClick={() => goToQuestion(currentQuestion + 1)}
              className="btn-primary px-5 py-2"
            >
              {t('quiz.nextButton')} <ChevronRight size={18} className="ml-1" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => { flushQuestionTime(currentQ._id); setConfirming(true); }}
              className="btn-primary px-5 py-2"
            >
              {t('quiz.reviewAndSubmit')}
            </button>
          )}
        </div>
      </div>

      {/* Question navigation */}
      <nav className="card p-5" aria-label={t('quiz.questionNavigationLabel')}>
        <h3 className="mb-3 text-sm font-semibold text-gray-700">{t('quiz.questionNavigatorTitle')}</h3>
        <div className="flex flex-wrap gap-2">
          {questions.map((q, index) => {
            const answered = Boolean(answers[q._id]);
            const isCurrent = index === currentQuestion;
            return (
              <button
                key={q._id}
                type="button"
                onClick={() => goToQuestion(index)}
                aria-current={isCurrent ? 'true' : undefined}
                aria-label={answered ? t('quiz.questionNavigatorAnsweredAria', { number: index + 1 }) : t('quiz.questionNavigatorAria', { number: index + 1 })}
                className={`h-10 w-10 rounded-lg border text-sm font-semibold transition-colors ${
                  isCurrent
                    ? 'border-transparent bg-gradient-to-br from-primary-600 to-secondary-600 text-white shadow-glow'
                    : answered
                      ? 'border-green-200 bg-green-100 text-green-800 hover:bg-green-200'
                      : 'border-gray-200 bg-white text-gray-600 hover:border-primary hover:text-primaryDark'
                }`}
              >
                {index + 1}
              </button>
            );
          })}
        </div>
        <div className="mt-3 flex flex-wrap gap-4 text-xs text-gray-500">
          <span className="flex items-center gap-1.5">
            <span className="h-3 w-3 rounded bg-green-100 ring-1 ring-green-300" /> {t('quiz.answeredLabel')}
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-3 w-3 rounded bg-white ring-1 ring-gray-300" /> {t('quiz.notAnsweredLabel')}
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-3 w-3 rounded bg-gradient-to-br from-primary-600 to-secondary-600" /> {t('quiz.currentLabel')}
          </span>
        </div>
      </nav>

      {/* Submit confirmation */}
      {confirming && (
        <div className="card border-2 border-primary-200 bg-gradient-to-br from-primary-50 to-white dark:from-slate-800 dark:to-slate-900 p-6 shadow-lift" role="alertdialog" aria-labelledby="submit-heading">
          <h3 id="submit-heading" className="mb-3 flex items-center gap-2 text-lg font-bold text-gray-900">
            <AlertTriangle size={20} className="text-amber-500" /> {t('quiz.submitQuizConfirmTitle')}
          </h3>
          <p className="mb-5 text-sm leading-relaxed text-gray-600">
            {t('quiz.submitConfirmBodyIntro', { answered: answeredCount, total: questions.length })}
            {unansweredCount > 0 && (
              <>
                {' '}
                <strong className="text-gray-800">
                  {unansweredCount === 1 ? t('quiz.submitConfirmUnansweredSingular', { count: unansweredCount }) : t('quiz.submitConfirmUnansweredPlural', { count: unansweredCount })}
                </strong>{' '}
                {t('quiz.submitConfirmUnansweredSuffix')}
              </>
            )}{' '}
            {t('quiz.submitConfirmBodyOutro')}
          </p>
          <div className="flex flex-col gap-3 sm:flex-row">
            <button
              type="button"
              onClick={() => setConfirming(false)}
              disabled={submitting}
              className="btn-secondary flex-1 py-2.5"
            >
              {t('quiz.backToQuestions')}
            </button>
            <button
              type="button"
              onClick={handleSubmit}
              disabled={submitting}
              className="btn-primary flex-1 py-2.5"
            >
              {submitting ? (
                <>
                  <Loader2 size={18} className="mr-2 animate-spin" /> {t('quiz.submitting')}
                </>
              ) : (
                t('quiz.submitQuiz')
              )}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default QuizAttempt;
