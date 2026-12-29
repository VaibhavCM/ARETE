import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import api, { API_TIMEOUTS, apiErrorMessage } from '../../services/api';
import {
  Play,
  ArrowRight,
  RefreshCw,
  X,
  Plus,
  Check,
  GraduationCap,
  Award,
  Pencil,
} from 'lucide-react';
import SearchInput from '../../components/ui/SearchInput';
import { useTranslation } from 'react-i18next';

const MAX_CUSTOM_TOPICS = 10;
const MAX_TOPIC_LENGTH = 80;
const MAX_INSTRUCTIONS_LENGTH = 500;

// Must mirror QUIZ_LANGUAGES in backend/utils/validation.js.
const LANGUAGES = [
  { value: 'en', label: 'English' },
  { value: 'hi', label: 'Hindi' },
  { value: 'kn', label: 'Kannada' },
  { value: 'ml', label: 'Malayalam' },
  { value: 'ta', label: 'Tamil' },
  { value: 'te', label: 'Telugu' },
  { value: 'bn', label: 'Bengali' },
  { value: 'es', label: 'Spanish' },
  { value: 'fr', label: 'French' },
  { value: 'de', label: 'German' },
  { value: 'pt', label: 'Portuguese' },
  { value: 'ar', label: 'Arabic' },
];

// Learner-facing level labels; values stay easy/medium/hard so stored
// quizzes, progress and certificate identity remain compatible.
// Labels/descriptions resolve through i18n keys inside the component.
const DIFFICULTIES = [
  { value: 'easy', labelKey: 'quiz.beginner', descriptionKey: 'quiz.difficultyEasyDesc' },
  { value: 'medium', labelKey: 'quiz.intermediate', descriptionKey: 'quiz.difficultyMediumDesc' },
  { value: 'hard', labelKey: 'quiz.advanced', descriptionKey: 'quiz.difficultyHardDesc' },
];

const DIFFICULTY_ALIASES = {
  beginner: 'easy',
  easy: 'easy',
  intermediate: 'medium',
  medium: 'medium',
  advanced: 'hard',
  hard: 'hard',
};

const Quiz = () => {
  const { t } = useTranslation();
  const difficultyLabel = (code) => DIFFICULTIES.find((d) => d.value === code) ? t(DIFFICULTIES.find((d) => d.value === code).labelKey) : code;
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const initialDifficulty =
    DIFFICULTY_ALIASES[(searchParams.get('difficulty') || '').toLowerCase()] || 'easy';
  const initialCount = (() => {
    const parsed = parseInt(searchParams.get('questions') || '', 10);
    return Number.isInteger(parsed) && parsed >= 1 && parsed <= 50 ? parsed : 10;
  })();
  const initialCustomTopics = (searchParams.get('topics') || searchParams.get('topic') || '')
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, MAX_CUSTOM_TOPICS);

  const [subjects, setSubjects] = useState([]);
  const [topics, setTopics] = useState([]);
  const [subjectSearch, setSubjectSearch] = useState(searchParams.get('subjectName') || '');
  const [questionTypePreference, setQuestionTypePreference] = useState(
    ['mixed', 'mcq-only', 'written-only', 'numerical', 'programming'].includes(searchParams.get('questionType'))
      ? searchParams.get('questionType')
      : 'mixed'
  );
  const [topicSearch, setTopicSearch] = useState('');
  const [subjectsLoading, setSubjectsLoading] = useState(true);
  const [subjectsError, setSubjectsError] = useState(false);
  const customInputRef = useRef(null);
  // Quiz creation method: predefined catalog topics vs the learner's own
  // custom topic(s). Deep links with a subject/topic start predefined;
  // links carrying only free-text topics start in custom mode.
  const [creationMode, setCreationMode] = useState(() => {
    if (searchParams.get('mode') === 'custom') return 'custom';
    if (searchParams.get('subjectId') || searchParams.get('topicId')) return 'predefined';
    if (initialCustomTopics.length > 0) return 'custom';
    return 'predefined';
  });
  const [selectedCategory, setSelectedCategory] = useState('');
  const [generating, setGenerating] = useState(false);
  const [generateStage, setGenerateStage] = useState('idle');
  const [error, setError] = useState(null);
  const [quiz, setQuiz] = useState(null);
  const [generationMeta, setGenerationMeta] = useState(null);
  const [elapsedMs, setElapsedMs] = useState(0);
  const timerRef = useRef(null);

  const [formData, setFormData] = useState({
    subjectId: searchParams.get('subjectId') || '',
    topicIds: searchParams.get('topicId') ? [searchParams.get('topicId')] : [],
    difficulty: initialDifficulty,
    numberOfQuestions: initialCount,
    quizType: searchParams.get('quizType') === 'level-completion' ? 'level-completion' : 'practice',
    sourceType: 'ai',
  });
  // Fixed certificate rule from the server (>= 80%); the legacy
  // per-level admin percents are display-only and must NOT drive this text.
  const [eligibilityPercent, setEligibilityPercent] = useState(80);
  const [language, setLanguage] = useState(
    LANGUAGES.some((l) => l.value === (searchParams.get('language') || '').toLowerCase())
      ? searchParams.get('language').toLowerCase()
      : 'en'
  );
  const [customTopics, setCustomTopics] = useState(initialCustomTopics);
  const [customInput, setCustomInput] = useState('');
  const [customError, setCustomError] = useState('');
  const [additionalInstructions, setAdditionalInstructions] = useState('');

  const fetchSubjects = async () => {
    setSubjectsLoading(true);
    setSubjectsError(false);
    try {
      const response = await api.get('/subjects');
      setSubjects(response.data.data || []);
    } catch (err) {
      // One automatic retry: the backend may still be (re)starting when
      // the page loads (nodemon restart / first `npm run dev`).
      try {
        await new Promise((resolve) => setTimeout(resolve, 1200));
        const retryResponse = await api.get('/subjects');
        setSubjects(retryResponse.data.data || []);
      } catch (retryErr) {
        console.error('Failed to load subjects:', retryErr);
        setSubjectsError(true);
      }
    } finally {
      setSubjectsLoading(false);
    }
  };

  const fetchTopics = async (subjectId) => {
    if (!subjectId) {
      setTopics([]);
      return;
    }
    try {
      const response = await api.get(`/subjects/${subjectId}/topics`);
      setTopics(response.data.data || []);
    } catch (err) {
      console.error('Failed to load topics:', err);
      setTopics([]);
    }
  };

  useEffect(() => {
    fetchSubjects();
    // Fixed certificate eligibility percent (display only; enforced
    // server-side at submission — never trust a client-sent score).
    api
      .get('/certificates')
      .then((res) => {
        if (typeof res.data.data?.eligibilityPercent === 'number') {
          setEligibilityPercent(res.data.data.eligibilityPercent);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    fetchTopics(formData.subjectId);
    setTopicSearch('');
  }, [formData.subjectId]);

  // Show the preselected subject's name in the editable subject field.
  useEffect(() => {
    if (formData.subjectId && subjects.length > 0 && !subjectSearch) {
      const sel = subjects.find((s) => s._id === formData.subjectId);
      if (sel) {
        setSubjectSearch(sel.name);
        setSelectedCategory(sel.category || 'General');
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subjects]);

  const categories = useMemo(
    () => [...new Set(subjects.map((s) => s.category || 'General'))].sort(),
    [subjects]
  );

  const visibleSubjects = useMemo(() => {
    const inCategory = selectedCategory
      ? subjects.filter((s) => (s.category || 'General') === selectedCategory)
      : subjects;
    const q = subjectSearch.trim().toLowerCase();
    if (!q) return inCategory;
    return inCategory.filter((s) => {
      const name = s.name.toLowerCase();
      if (name.includes(q)) return true;
      // Forgiving subsequence match so "maths" still finds "Mathematics".
      let i = 0;
      for (const ch of name) {
        if (ch === q[i]) i += 1;
        if (i === q.length) return true;
      }
      return false;
    });
  }, [subjects, subjectSearch, selectedCategory]);

  const visibleTopics = useMemo(
    () =>
      topics.filter((t) =>
        t.name.toLowerCase().includes(topicSearch.trim().toLowerCase())
      ),
    [topics, topicSearch]
  );

  const selectedExistingNames = useMemo(
    () => topics.filter((t) => formData.topicIds.includes(t._id)).map((t) => t.name),
    [topics, formData.topicIds]
  );

  const toggleExistingTopic = (topicId) => {
    setFormData((prev) => ({
      ...prev,
      topicIds: prev.topicIds.includes(topicId)
        ? prev.topicIds.filter((id) => id !== topicId)
        : [...prev.topicIds, topicId],
    }));
  };

  const addCustomTopic = () => {
    const value = customInput.trim();
    setCustomError('');
    if (!value) {
      setCustomError(t('quiz.customTopicEmptyError'));
      return;
    }
    if (value.length > MAX_TOPIC_LENGTH) {
      setCustomError(t('quiz.topicTooLongError', { max: MAX_TOPIC_LENGTH }));
      return;
    }
    if (customTopics.length >= MAX_CUSTOM_TOPICS) {
      setCustomError(t('quiz.maxCustomTopicsError', { max: MAX_CUSTOM_TOPICS }));
      return;
    }
    const duplicates = [...selectedExistingNames, ...customTopics].some(
      (t) => t.toLowerCase() === value.toLowerCase()
    );
    if (duplicates) {
      setCustomError(t('quiz.topicAlreadySelected'));
      return;
    }
    setCustomTopics((prev) => [...prev, value]);
    setCustomInput('');
  };

  const removeCustomTopic = (topic) => {
    setCustomTopics((prev) => prev.filter((t) => t !== topic));
  };

  const handleGenerateQuiz = async () => {
    if (generating) return;
    // In custom mode, a topic typed but not yet chipped is included as-is.
    const effectiveCustomTopics = [...customTopics];
    if (creationMode === 'custom') {
      const pending = customInput.trim();
      if (pending && !effectiveCustomTopics.some((t) => t.toLowerCase() === pending.toLowerCase())) {
        effectiveCustomTopics.push(pending);
      }
    }

    if (!subjectValid) {
      setError(
        creationMode === 'custom'
          ? t('quiz.enterCustomTopicError')
          : t('quiz.pickSubjectError')
      );
      return;
    }

    setGenerating(true);
    setGenerateStage('preparing');
    setError(null);
    setGenerationMeta(null);
    const startedAt = Date.now();
    setElapsedMs(0);
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = setInterval(() => setElapsedMs(Date.now() - startedAt), 200);
    const stageTimers = [
      setTimeout(() => setGenerateStage('generating'), 1200),
      setTimeout(() => setGenerateStage('validating'), 6000),
    ];

    try {
      // Long per-call timeout: generation waits on the AI provider with
      // bounded server-side regeneration rounds (ordinary 30s default
      // would abort legitimately slow generations client-side).
      const response = await api.post('/quizzes/generate', {
        // Predefined mode: catalog subject/topics only.
        // Custom mode: exact typed topic(s) (+ optional subject context
        // and description/objectives); no catalog record is required and
        // the topic is sent to the AI exactly as entered.
        subjectId: creationMode === 'predefined' ? formData.subjectId || undefined : undefined,
        subjectName:
          creationMode === 'custom'
            ? resolvedCustomSubject.length >= 2
              ? resolvedCustomSubject
              : undefined
            : formData.subjectId
              ? undefined
              : resolvedCustomSubject,
        topicIds: creationMode === 'predefined' ? formData.topicIds : [],
        customTopics: creationMode === 'custom' ? effectiveCustomTopics : [],
        topicDescription:
          creationMode === 'custom' ? additionalInstructions.trim() || undefined : undefined,
        additionalInstructions:
          creationMode === 'custom' ? undefined : additionalInstructions.trim() || undefined,
        difficulty: formData.difficulty,
        language,
        numberOfQuestions: parseInt(formData.numberOfQuestions, 10),
        quizType: formData.quizType,
        sourceType: formData.sourceType,
        questionTypePreference,
      }, { timeout: API_TIMEOUTS.generation });

      if (response.status === 201) {
        setGenerateStage('ready');
        // Show a short preview/summary first; the student starts the quiz
        // from the card below (demo mode is clearly labeled there).
        const data = response.data.data;
        setQuiz(data);
        setGenerationMeta({
          generationTimeMs: data.generationTimeMs ?? (Date.now() - startedAt),
          cacheHit: Boolean(data.cacheHit),
          providerUsed: data.providerUsed || data.generationSource || '',
          joinedExistingRequest: Boolean(data.joinedExistingRequest),
        });
      }
    } catch (err) {
      // apiErrorMessage distinguishes a genuine network failure (no
      // response: backend down/restarting/timeout) from an HTTP error
      // the server actually sent (400/429/502/503/504...) whose precise
      // message is shown instead. Selections stay untouched either way.
      setError(apiErrorMessage(err, {
        fallback: t('quiz.generationFailedFallback'),
        timeoutMessage: t('quiz.generationTimeoutFallback'),
      }));
    } finally {
      stageTimers.forEach(clearTimeout);
      if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
      setElapsedMs((prev) => prev || (Date.now() - startedAt));
      setGenerating(false);
      setGenerateStage('idle');
    }
  };

  const handleSubjectChange = (subjectId) => {
    setFormData((prev) => ({ ...prev, subjectId, topicIds: [] }));
  };

  const handleModeChange = (mode) => {
    setCreationMode(mode);
    setError(null);
    if (mode === 'custom') {
      // Catalog selections do not carry into a custom-topic request;
      // the typed subject text (if any) becomes optional context.
      setFormData((prev) => ({ ...prev, subjectId: '', topicIds: [] }));
    }
  };

  const handleCategoryChange = (category) => {
    setSelectedCategory(category);
    if (formData.subjectId) {
      const sel = subjects.find((s) => s._id === formData.subjectId);
      if (sel && (sel.category || 'General') !== category) {
        setFormData((prev) => ({ ...prev, subjectId: '', topicIds: [] }));
        setSubjectSearch('');
      }
    }
  };

  // One editable subject field: typing filters suggestions, picking a chip
  // selects that database subject, and editing the text converts it into a
  // custom subject that needs no database record.
  const handleSubjectSearchChange = (e) => {
    const value = e.target.value;
    setSubjectSearch(value);
    if (formData.subjectId) {
      const selected = subjects.find((s) => s._id === formData.subjectId);
      if (selected && value !== selected.name) {
        setFormData((prev) => ({ ...prev, subjectId: '', topicIds: [] }));
      }
    }
  };

  const resolvedCustomSubject =
    creationMode === 'custom' ? subjectSearch.trim() : formData.subjectId ? '' : subjectSearch.trim();
  const subjectValid =
    creationMode === 'custom'
      ? customTopics.length > 0 || customInput.trim().length > 0
      : Boolean(formData.subjectId || resolvedCustomSubject.length >= 2);

  if (subjectsLoading) {
    return (
      <div className="flex flex-col items-center justify-center py-24">
        <div className="h-10 w-10 animate-spin rounded-full border-b-2 border-primary" />
        <p className="mt-3 text-sm text-gray-500">{t('quiz.loadingSubjects')}</p>
      </div>
    );
  }

  const selectedTopicCount = formData.topicIds.length + customTopics.length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
        <div>
          <h1 className="font-display text-2xl font-bold text-navy">{t('quiz.title')}</h1>
          <p className="mt-1 text-slate-600">
            {t('quiz.headerSubtitle')}
          </p>
        </div>
        <Link to="/dashboard" className="shrink-0 text-sm text-primaryDark hover:underline">
          ← {t('profile.backToDashboard')}
        </Link>
      </div>

      {error && (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          <span className="flex-1">{error} {t('quiz.selectionsUnchangedSuffix')}</span>
          <button type="button" onClick={handleGenerateQuiz} disabled={generating || !subjectValid} className="btn-secondary px-3 py-1.5 text-xs disabled:cursor-not-allowed disabled:opacity-50">
            <RefreshCw size={14} className="mr-1" /> {t('common.retryAction')}
          </button>
        </div>
      )}

      {!quiz && (
        <div className="card p-6 sm:p-8">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <div className="space-y-5 lg:col-span-2">
              {/* Creation method: predefined catalog topics, or the
                  learner's own custom topic sent to the AI exactly as
                  entered. The correct fields show for the chosen mode. */}
              <div>
                <span className="label">{t('quiz.creationMethodLabel')}</span>
                <div className="grid grid-cols-2 gap-3" role="group" aria-label={t('quiz.creationMethodLabel')}>
                  <button
                    type="button"
                    onClick={() => handleModeChange('predefined')}
                    aria-pressed={creationMode === 'predefined'}
                    className={`rounded-lg border p-3 text-left text-sm font-medium transition-all ${
                      creationMode === 'predefined'
                        ? 'border-transparent bg-gradient-to-br from-primary-600 to-secondary-600 text-white shadow-glow'
                        : 'border-gray-200 bg-white text-gray-700 hover:border-primary-300 hover:bg-primary-50'
                    }`}
                  >
                    <span className="block font-semibold">{t('quiz.predefinedTopic')}</span>
                    <span className="mt-0.5 block text-xs opacity-80">{t('quiz.predefinedTopicDesc')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleModeChange('custom')}
                    aria-pressed={creationMode === 'custom'}
                    className={`rounded-lg border p-3 text-left text-sm font-medium transition-all ${
                      creationMode === 'custom'
                        ? 'border-transparent bg-gradient-to-br from-emerald-600 to-teal-600 text-white shadow-[0_10px_26px_-8px_rgba(5,150,105,0.55)]'
                        : 'border-gray-200 bg-white text-gray-700 hover:border-emerald-400 hover:bg-emerald-50'
                    }`}
                  >
                    <span className="block font-semibold">{t('quiz.customTopicCreationTitle')}</span>
                    <span className="mt-0.5 block text-xs opacity-80">{t('quiz.customTopicCreationDesc')}</span>
                  </button>
                </div>
              </div>

              {creationMode === 'predefined' && (
                <>
              {/* Subject: one unified search + select control. Typing filters
                  the chips below; click a chip to select that subject. */}
              <div>
                <label htmlFor="quiz-category" className="label">
                  {t('quiz.subjectCategoryLabel')}
                </label>
                <select
                  id="quiz-category"
                  className="input mb-3"
                  value={selectedCategory}
                  onChange={(e) => handleCategoryChange(e.target.value)}
                >
                  <option value="">{t('quiz.allCategories')}</option>
                  {categories.map((c) => (
                    <option key={c} value={c}>{c === 'General' ? t('common.general') : c}</option>
                  ))}
                </select>
                <label htmlFor="quiz-subject-search" className="label">
                  {t('quiz.subjectLabel')} <span className="font-normal text-slate-500 dark:text-slate-400">{t('quiz.subjectSearchHint')}</span>
                </label>
                <SearchInput
                  id="quiz-subject-search"
                  value={subjectSearch}
                  onChange={handleSubjectSearchChange}
                  placeholder={t('quiz.searchSubjectsCustomPlaceholder')}
                  className="mb-2"
                />
                {subjectsError && (
                  <div className="mb-2 flex flex-wrap items-center gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700" role="alert">
                    <span className="flex-1">{t('quiz.subjectsLoadFailed')}</span>
                    <button type="button" onClick={fetchSubjects} className="btn-secondary px-3 py-1 text-xs">
                      {t('common.retryAction')}
                    </button>
                  </div>
                )}
                {visibleSubjects.length > 0 ? (
                  <div className="flex flex-wrap gap-2" role="group" aria-label={t('quiz.subjectsGroupLabel')}>
                    {visibleSubjects.map((s) => {
                      const selected = formData.subjectId === s._id;
                      return (
                        <button
                          key={s._id}
                          type="button"
                          aria-pressed={selected}
                          onClick={() => {
                            if (selected) {
                              setFormData((prev) => ({ ...prev, subjectId: '', topicIds: [] }));
                              setSubjectSearch('');
                            } else {
                              handleSubjectChange(s._id);
                              setSubjectSearch(s.name);
                            }
                          }}
                          className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-sm font-medium transition-colors ${
                            selected
                              ? 'border-primary bg-primary text-white shadow-sm'
                              : 'border-gray-200 bg-white text-gray-700 hover:border-primary hover:bg-primary-50'
                          }`}
                        >
                          {selected && <Check size={15} />}
                          {s.name}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {t('quiz.noSubjectsMatch', { query: subjectSearch.trim() })}
                  </p>
                )}
                {formData.subjectId ? (
                  <p className="mt-2 text-xs font-medium text-primaryDark">
                    {t('quiz.selectedSubject', { name: subjects.find((s) => s._id === formData.subjectId)?.name })}
                    <span className="font-normal text-slate-500 dark:text-slate-400"> {t('quiz.editTextToCustomSubject')}</span>
                  </p>
                ) : resolvedCustomSubject.length >= 2 ? (
                  <p className="mt-2 text-xs font-medium text-green-700">
                    {t('quiz.customSubjectLine', { name: resolvedCustomSubject })}
                  </p>
                ) : null}
              </div>

              {/* Existing topics (searchable, multi-select) */}
              <div>
                <label htmlFor="quiz-topic-search" className="label">
                  {t('quiz.existingTopicsLabel')} <span className="font-normal text-slate-500 dark:text-slate-400">{t('quiz.selectOneOrMoreHint')}</span>
                </label>
                <SearchInput
                  id="quiz-topic-search"
                  value={topicSearch}
                  onChange={(e) => setTopicSearch(e.target.value)}
                  placeholder={formData.subjectId ? t('quiz.searchTopicsInSubjectPlaceholder') : resolvedCustomSubject.length >= 2 ? t('quiz.customSubjectAddTopicsPlaceholder') : t('quiz.selectSubjectFirstPlaceholder')}
                  disabled={!formData.subjectId}
                  className="mb-2"
                />

                {formData.subjectId ? (
                  visibleTopics.length > 0 ? (
                    <div className="flex flex-wrap gap-2">
                      {visibleTopics.map((topic) => {
                        const selected = formData.topicIds.includes(topic._id);
                        return (
                          <button
                            key={topic._id}
                            type="button"
                            onClick={() => toggleExistingTopic(topic._id)}
                            aria-pressed={selected}
                            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm font-medium transition-colors ${
                              selected
                                ? 'border-primary bg-primary text-white'
                                : 'border-gray-200 bg-white text-gray-700 hover:border-primary hover:bg-primary-50'
                            }`}
                          >
                            {selected && <Check size={14} />}
                            {topic.name}
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="text-sm text-slate-500 dark:text-slate-400">
                      {t('quiz.noTopicsMatch')}
                    </p>
                  )
                ) : (
                  <p className="text-sm text-slate-500 dark:text-slate-400">
                    {resolvedCustomSubject.length >= 2 ? (
                      <>
                        {t('quiz.customSubjectPrefix')} <strong>&ldquo;{resolvedCustomSubject}&rdquo;</strong> {t('quiz.customSubjectTopicHint')}
                      </>
                    ) : (
                      t('quiz.selectSubjectToSeeTopics')
                    )}
                  </p>
                )}
              </div>
                </>
              )}

              {creationMode === 'custom' && (
                <>
              {/* Custom topics: any valid educational topic, sent to the AI
                  exactly as typed. No predefined record is required. */}
              <div>
                <label htmlFor="custom-subject-input" className="label">
                  {t('quiz.subjectCategoryOptionalLabel')} <span className="font-normal text-slate-500 dark:text-slate-400">{t('quiz.subjectCategoryOptionalHint')}</span>
                </label>
                <input
                  id="custom-subject-input"
                  type="text"
                  className="input"
                  placeholder={t('quiz.subjectExamplePlaceholder')}
                  value={subjectSearch}
                  onChange={(e) => setSubjectSearch(e.target.value)}
                  maxLength={80}
                />
                <label htmlFor="custom-topic-input" className="label mt-4 block">
                  {t('quiz.customTopicLabel')} <span className="font-normal text-slate-500 dark:text-slate-400">{t('quiz.customTopicHintText')}</span>
                </label>
                <div className="flex gap-2">
                  <input
                    id="custom-topic-input"
                    ref={customInputRef}
                    type="text"
                    className="input flex-1"
                    placeholder={t('quiz.customTopicExamplePlaceholder')}
                    value={customInput}
                    onChange={(e) => { setCustomInput(e.target.value); setCustomError(''); }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        addCustomTopic();
                      }
                    }}
                    maxLength={MAX_TOPIC_LENGTH + 20}
                  />
                  <button type="button" onClick={addCustomTopic} className="btn-secondary shrink-0 px-4">
                    <Plus size={18} className="mr-1" /> {t('quiz.addTopic')}
                  </button>
                </div>
                {customError && <p className="mt-1 text-sm text-red-600">{customError}</p>}

                {(selectedExistingNames.length > 0 || customTopics.length > 0) && (
                  <div className="mt-3">
                    <p className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                      {t('quiz.selectedTopicsCount', { count: selectedTopicCount })}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {topics
                        .filter((t) => formData.topicIds.includes(t._id))
                        .map((topic) => (
                          <span
                            key={topic._id}
                            className="inline-flex items-center gap-1.5 rounded-full bg-primary-50 px-3 py-1.5 text-sm font-medium text-primaryDark"
                          >
                            {topic.name}
                            <button
                              type="button"
                              onClick={() => toggleExistingTopic(topic._id)}
                              aria-label={t('quiz.removeTopicAria', { topic: topic.name })}
                              className="hover:text-primary"
                            >
                              <X size={14} />
                            </button>
                          </span>
                        ))}
                      {customTopics.map((topic) => (
                        <span
                          key={topic}
                          className="inline-flex items-center gap-1.5 rounded-full bg-green-100 px-3 py-1.5 text-sm font-medium text-green-800"
                        >
                          {topic}
                          <span className="text-[11px] font-semibold uppercase text-green-600">{t('quiz.customBadge')}</span>
                          <button
                            type="button"
                            onClick={() => {
                              setCustomInput(topic);
                              removeCustomTopic(topic);
                              customInputRef.current?.focus();
                            }}
                            aria-label={t('quiz.editTopicAria', { topic })}
                            className="hover:text-green-900"
                          >
                            <Pencil size={13} />
                          </button>
                          <button
                            type="button"
                            onClick={() => removeCustomTopic(topic)}
                            aria-label={t('quiz.removeTopicAria', { topic })}
                            className="hover:text-green-900"
                          >
                            <X size={14} />
                          </button>
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
                </>
              )}

              {/* Additional instructions / custom-topic description */}
              <div>
                <label htmlFor="additional-instructions" className="label">
                  {creationMode === 'custom' ? (
                    <>{t('quiz.shortDescriptionLabel')} <span className="font-normal text-slate-500 dark:text-slate-400">{t('quiz.optionalHint')}</span></>
                  ) : (
                    <>{t('quiz.additionalInstructionsLabel')} <span className="font-normal text-slate-500 dark:text-slate-400">{t('quiz.optionalHint')}</span></>
                  )}
                </label>
                <textarea
                  id="additional-instructions"
                  rows={3}
                  className="input resize-y"
                  placeholder={creationMode === 'custom'
                    ? t('quiz.descriptionExamplePlaceholder')
                    : t('quiz.instructionsExamplePlaceholder')}
                  value={additionalInstructions}
                  onChange={(e) => setAdditionalInstructions(e.target.value.slice(0, MAX_INSTRUCTIONS_LENGTH))}
                />
                <p className="mt-1 text-right text-xs text-slate-500 dark:text-slate-400">
                  {additionalInstructions.length}/{MAX_INSTRUCTIONS_LENGTH}
                </p>
              </div>
            </div>

            <div className="space-y-5">
              <div>
                <span className="label">{t('quiz.assessmentTypeLabel')}</span>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setFormData({ ...formData, quizType: 'practice' })}
                    aria-pressed={formData.quizType === 'practice'}
                    className={`rounded-lg border p-3 text-left text-sm font-medium transition-all ${
                      formData.quizType === 'practice'
                        ? 'border-primary bg-primary text-white shadow-sm'
                        : 'border-gray-200 bg-white text-gray-700 hover:border-primary hover:bg-primary-50'
                    }`}
                  >
                    <span className="flex items-center gap-1.5 font-semibold">
                      <GraduationCap size={16} /> {t('quiz.practiceQuiz')}
                    </span>
                    <span className="mt-0.5 block text-xs opacity-80">{t('quiz.practiceQuizDesc', { percent: eligibilityPercent })}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setFormData({ ...formData, quizType: 'level-completion' })}
                    aria-pressed={formData.quizType === 'level-completion'}
                    className={`rounded-lg border p-3 text-left text-sm font-medium transition-all ${
                      formData.quizType === 'level-completion'
                        ? 'border-amber-500 bg-amber-500 text-white shadow-sm'
                        : 'border-gray-200 bg-white text-gray-700 hover:border-amber-500 hover:bg-amber-50'
                    }`}
                  >
                    <span className="flex items-center gap-1.5 font-semibold">
                      <Award size={16} /> {t('quiz.levelAssessment')}
                    </span>
                    <span className="mt-0.5 block text-xs opacity-80">
                      {t('quiz.levelAssessmentDesc', { percent: eligibilityPercent, difficulty: difficultyLabel(formData.difficulty) })}
                    </span>
                  </button>
                </div>
                {formData.quizType === 'level-completion' && (
                  <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs leading-relaxed text-amber-800">
                    {t('quiz.certificationWarningIntro')}
                    <strong>{eligibilityPercent}%</strong>{t('quiz.certificationWarningAfterPercent', { difficulty: difficultyLabel(formData.difficulty) })}
                  </p>
                )}
              </div>

              <div>
                <span className="label">{t('quiz.difficulty')}</span>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 lg:grid-cols-1 xl:grid-cols-3">
                  {DIFFICULTIES.map((diff) => (
                    <button
                      key={diff.value}
                      type="button"
                      onClick={() => setFormData({ ...formData, difficulty: diff.value })}
                      aria-pressed={formData.difficulty === diff.value}
                      className={`rounded-lg border p-3 text-left text-sm font-medium transition-all ${
                        formData.difficulty === diff.value
                          ? 'border-primary bg-primary text-white shadow-sm'
                          : 'border-gray-200 bg-white text-gray-700 hover:border-primary hover:bg-primary-50'
                      }`}
                    >
                      <span className="block font-semibold">{t(diff.labelKey)}</span>
                      <span className="mt-0.5 block text-xs opacity-80">{t(diff.descriptionKey)}</span>
                    </button>
                  ))}
                </div>
                {quiz?.aiAnalysis?.recommendedNextDifficulty && (
                  <p className="mt-2 text-xs text-gray-500">
                    {t('quiz.recommendationGuideHint')}
                  </p>
                )}
              </div>

              <div>
                <span className="label">{t('quiz.numberOfQuestions')}</span>
                <div className="flex gap-2">
                  {[5, 10, 15, 20].map((count) => (
                    <button
                      key={count}
                      type="button"
                      onClick={() => setFormData({ ...formData, numberOfQuestions: count })}
                      aria-pressed={formData.numberOfQuestions === count}
                      className={`flex-1 rounded-lg border p-3 text-sm font-medium transition-all ${
                        formData.numberOfQuestions === count
                          ? 'border-primary bg-primary text-white shadow-sm'
                          : 'border-gray-200 bg-white text-gray-700 hover:border-primary hover:bg-primary-50'
                      }`}
                    >
                      {count}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label htmlFor="question-type-preference" className="label">
                  {t('quiz.questionTypesLabel')}
                </label>
                <select
                  id="question-type-preference"
                  className="input"
                  value={questionTypePreference}
                  onChange={(e) => setQuestionTypePreference(e.target.value)}
                >
                  <option value="mixed">{t('quiz.questionTypeMixed')}</option>
                  <option value="mcq-only">{t('quiz.questionTypeMcqOnly')}</option>
                  <option value="true-false">{t('quiz.questionTypeTrueFalse')}</option>
                  <option value="written-only">{t('quiz.questionTypeWrittenOnly')}</option>
                  <option value="numerical">{t('quiz.questionTypeNumericalOnly')}</option>
                  <option value="programming">{t('quiz.questionTypeCodeOnly')}</option>
                </select>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  {t('quiz.questionTypesHint')}
                </p>
              </div>

              <div>
                <label htmlFor="quiz-language" className="label">
                  {t('quiz.contentLanguage')}
                </label>
                <select
                  id="quiz-language"
                  className="input"
                  value={language}
                  onChange={(e) => setLanguage(e.target.value)}
                >
                  {LANGUAGES.map((l) => (
                    <option key={l.value} value={l.value}>{l.label}</option>
                  ))}
                </select>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  {t('quiz.contentLanguageGeneratedHint')}
                </p>
              </div>

              <div className="pt-2">
                <button
                  onClick={handleGenerateQuiz}
                  disabled={generating || !subjectValid}
                  className="btn-primary flex w-full items-center justify-center gap-2 py-3 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {generating ? (
                    <>
                      <RefreshCw size={18} className="animate-spin" />
                      {generateStage === 'validating'
                        ? t('quiz.stageValidating')
                        : generateStage === 'generating'
                          ? t('quiz.stageGenerating')
                          : t('quiz.stagePreparing')}
                      <span className="text-xs font-normal opacity-90">{(elapsedMs / 1000).toFixed(1)}s</span>
                    </>
                  ) : (
                    <>
                      <Play size={18} /> {t('quiz.generateQuiz')}
                    </>
                  )}
                </button>
                {!subjectValid && (
                  <p className="mt-2 text-center text-xs text-slate-500 dark:text-slate-400">
                    {creationMode === 'custom'
                      ? t('quiz.enterCustomTopicHint')
                      : t('quiz.pickSubjectHint')}
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {quiz && (
        <div className="card border-green-100 bg-green-50 p-6" role="status">
          <div className="mb-4 flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div>
              <h3 className="text-lg font-bold text-gray-900">{t('quiz.quizReadyTitle')}</h3>
              <p className="text-sm text-gray-600">
                {t('quiz.quizSummary', { count: quiz.numberOfQuestions, difficulty: difficultyLabel(quiz.difficulty) })}
                {quiz.creationMode === 'custom' && (
                  <span className="ml-2 rounded-full bg-green-100 px-2 py-0.5 text-xs font-semibold text-green-800">
                    {t('quiz.customTopicBadge')}
                  </span>
                )}
                {quiz.quizType === 'level-completion' && (
                  <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">
                    {t('quiz.levelAssessment')}
                  </span>
                )}
                {(quiz.usingDemo || quiz.generationSource === 'LOCAL_FALLBACK') && (
                  <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">
                    {t('learning.localFallbackBadge')}
                  </span>
                )}
              </p>
              {(quiz.usingDemo || quiz.generationSource === 'LOCAL_FALLBACK') && (
                <p className="mt-1 text-sm text-amber-800" role="status">
                  {t('learning.localFallbackNote')}
                </p>
              )}
              {(generationMeta || quiz.generationTimeMs !== undefined) && (
                <p className="mt-2 text-xs text-gray-500">
                  Generated in {(((generationMeta?.generationTimeMs ?? quiz.generationTimeMs) || 0) / 1000).toFixed(2)}s
                  {(generationMeta?.cacheHit ?? quiz.cacheHit) ? ' ? cache hit' : ' ? live generation'}
                  {(generationMeta?.providerUsed || quiz.providerUsed || quiz.generationSource) ? ` ? provider: ${generationMeta?.providerUsed || quiz.providerUsed || quiz.generationSource}` : ''}
                  {(generationMeta?.joinedExistingRequest || quiz.joinedExistingRequest) ? ' ? joined in-flight request' : ''}
                </p>
              )}
            </div>
            <button
              onClick={() => navigate(`/quiz/attempt/${quiz.quizId}`)}
              className="btn-primary flex items-center gap-2"
            >
              {t('dashboard.startQuiz')} <ArrowRight size={18} />
            </button>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="rounded-lg border border-gray-100 bg-white p-3">
              <p className="text-xs font-semibold uppercase text-gray-500">{t('quiz.subjectLabel')}</p>
              <p className="font-medium text-gray-900">{quiz.subject?.name || t('common.general')}</p>
            </div>
            <div className="rounded-lg border border-gray-100 bg-white p-3">
              <p className="text-xs font-semibold uppercase text-gray-500">{t('quiz.topicsLabel')}</p>
              <p className="font-medium text-gray-900">{quiz.topics?.join(', ') || t('common.general')}</p>
            </div>
            <div className="rounded-lg border border-gray-100 bg-white p-3">
              <p className="text-xs font-semibold uppercase text-gray-500">{t('quiz.difficulty')}</p>
              <p className="font-medium capitalize text-gray-900">{difficultyLabel(quiz.difficulty)}</p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Quiz;
