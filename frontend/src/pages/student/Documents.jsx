import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import api from '../../services/api';
import {
  ArrowLeft,
  Upload,
  FileText,
  Image,
  Trash2,
  RefreshCw,
  CheckCircle,
  AlertCircle,
  Play,
  GraduationCap,
  ClipboardList,
  Send,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import ReactMarkdown from 'react-markdown';
import { formatNumber } from '../../utils/format';
import useAuthStore from '../../store/authStore';

const Documents = () => {
  const { t, i18n } = useTranslation();
  const user = useAuthStore((state) => state.user);
  const statusKeys = {
    pending: 'learning.statusPending',
    processing: 'learning.statusProcessing',
    completed: 'learning.statusCompleted',
    failed: 'learning.statusFailed',
  };
  const docDifficultyLabelKeys = {
    easy: 'learning.docEasy',
    medium: 'learning.docMedium',
    hard: 'learning.docHard',
    mixed: 'learning.docMixed',
  };
  const [documents, setDocuments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [processing, setProcessing] = useState({});
  const [docDifficulty, setDocDifficulty] = useState({});
  const [docCounts, setDocCounts] = useState({});
  const [docFocus, setDocFocus] = useState({});
  const [docChapter, setDocChapter] = useState({});
  const [docSection, setDocSection] = useState({});
  const [docQuestionType, setDocQuestionType] = useState({});
  const [generatingQuiz, setGeneratingQuiz] = useState({});
  const [actionError, setActionError] = useState('');
  const [docNotice, setDocNotice] = useState('');
  // Document activity workspace: after a PDF is uploaded + processed the
  // learner picks "Learn from my PDF" or "Generate a quiz". Switching
  // between the two keeps the same document selected — no re-upload.
  const [selectedFileName, setSelectedFileName] = useState('');
  const [activeDocId, setActiveDocId] = useState(null);
  const [workspaceMode, setWorkspaceMode] = useState('choose'); // choose | learn | quiz
  const [learnPrompt, setLearnPrompt] = useState('');
  const [learnAsking, setLearnAsking] = useState(false);
  const [learnTurns, setLearnTurns] = useState([]);
  const [docPerformance, setDocPerformance] = useState(null);
  const workspaceRef = useRef(null);
  const navigate = useNavigate();

  const activeDoc = documents.find((d) => d._id === activeDocId) || null;
  // Remember the open document + mode across page navigation (e.g. after a
  // quiz attempt → results → back to /documents) so learners never have to
  // re-upload the same PDF just to switch activities.
  const WORKSPACE_STORAGE_KEY = 'arete-doc-workspace';
  // Captured during the FIRST render, before any effect runs: the persist
  // effect below clears the key when activeDocId is null (initial mount),
  // which would otherwise wipe the value before the async fetch reads it.
  const savedWorkspaceRef = useRef(undefined);
  if (savedWorkspaceRef.current === undefined) {
    try {
      savedWorkspaceRef.current = JSON.parse(sessionStorage.getItem(WORKSPACE_STORAGE_KEY) || 'null');
    } catch (_) {
      savedWorkspaceRef.current = null;
    }
  }
  // Document currently being processed (upload → extraction). Keyed off the
  // processing state directly: activeDocId is only set AFTER processing
  // finishes, so the status line must not depend on it.
  const processingDocId = Object.keys(processing).find((id) => processing[id]) || null;
  const processingDoc = processingDocId
    ? documents.find((d) => d._id === processingDocId) || null
    : null;
  const examplePromptKeys = [1, 2, 3, 4, 5, 6].map((n) => `learning.docExamplePrompt${n}`);

  const openWorkspace = (docId, mode = 'choose') => {
    if (docId !== activeDocId) {
      setLearnTurns([]);
      setLearnPrompt('');
      setActionError('');
    }
    setActiveDocId(docId);
    setWorkspaceMode(mode);
    setTimeout(() => {
      workspaceRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  };

  const fetchDocuments = async () => {
    try {
      const response = await api.get('/documents');
      const list = response.data.data || [];
      setDocuments(list);
      // Restore the previously open workspace (if that document still exists
      // and finished processing) so mode switching never needs a re-upload.
      try {
        const saved = savedWorkspaceRef.current;
        savedWorkspaceRef.current = null; // one-shot: only restore on first load
        if (saved?.docId) {
          const savedDoc = list.find((d) => d._id === saved.docId);
          if (savedDoc && savedDoc.processingStatus === 'completed') {
            setActiveDocId(savedDoc._id);
            setWorkspaceMode(['choose', 'learn', 'quiz'].includes(saved.mode) ? saved.mode : 'choose');
          } else {
            sessionStorage.removeItem(WORKSPACE_STORAGE_KEY);
          }
        }
      } catch (_) {
        /* storage unavailable — ignore */
      }
    } catch (error) {
      console.error('Failed to load documents:', error);
    } finally {
      setLoading(false);
    }
  };

  // Persist workspace selection so returning from a quiz keeps the document.
  useEffect(() => {
    try {
      if (activeDocId) {
        sessionStorage.setItem(
          WORKSPACE_STORAGE_KEY,
          JSON.stringify({ docId: activeDocId, mode: workspaceMode })
        );
      } else {
        sessionStorage.removeItem(WORKSPACE_STORAGE_KEY);
      }
    } catch (_) {
      /* storage unavailable — ignore */
    }
  }, [activeDocId, workspaceMode]);

  const handleUpload = async (e) => {
    e.preventDefault();
    const file = e.target.files[0];
    if (!file) return;

    // Client-side validation mirrors the backend (10MB, PDF/DOCX/images)
    // so learners get an immediate, clear message instead of a failed trip.
    const allowedMime = [
      'application/pdf',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'image/jpeg',
      'image/jpg',
      'image/png',
      'image/webp',
    ];
    if (!allowedMime.includes(file.type) && !/\.(pdf|docx|jpe?g|png|webp)$/i.test(file.name)) {
      setActionError(t('learning.docInvalidType'));
      e.target.value = '';
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setActionError(t('learning.docFileTooLarge'));
      e.target.value = '';
      return;
    }

    const formData = new FormData();
    formData.append('file', file);

    setUploading(true);
    setSelectedFileName(file.name);
    setActionError('');
    setDocNotice('');
    try {
      const response = await api.post('/documents/upload', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      if (response.status === 201 && response.data?.data?._id) {
        const uploaded = response.data.data;
        setDocuments((prev) => [uploaded, ...prev]);
        e.target.value = '';
        // Upload finished — flip to the "processing/extraction" status
        // instead of keeping the "uploading" line visible for the whole
        // (much longer) extraction step.
        setUploading(false);
        setSelectedFileName('');
        // Upload does NOT jump straight into a quiz: extract/process the
        // document, then open the activity choice screen (Learn vs Quiz).
        await processDocument(uploaded._id);
      } else {
        setActionError(t('learning.uploadFailedError'));
      }
    } catch (error) {
      console.error('Upload failed:', error);
      setActionError(error.response?.data?.error || t('learning.uploadFailedError'));
    } finally {
      setUploading(false);
      setSelectedFileName('');
    }
  };

  const processDocument = async (docId) => {
    setProcessing((prev) => ({ ...prev, [docId]: true }));
    setActionError('');
    try {
      const response = await api.post(`/documents/${docId}/process`, {}, { timeout: 180000 });
      const data = response.data.data;
      setDocuments((prev) => prev.map((d) => (d._id === docId ? { ...d, ...data } : d)));
      if (data.processingStatus === 'completed') {
        // Processing succeeded — show the "What would you like to do?"
        // choice screen for this document.
        openWorkspace(docId, 'choose');
      } else if (data.processingStatus === 'failed') {
        setActionError(data.processingError || t('learning.processingFailedError'));
      }
      return data;
    } catch (error) {
      console.error('Processing failed:', error);
      fetchDocuments();
      setActionError(error.response?.data?.error || t('learning.processingFailedError'));
      return null;
    } finally {
      setProcessing((prev) => {
        const { [docId]: removed, ...rest } = prev;
        return rest;
      });
    }
  };

  const deleteDocument = async (docId) => {
    if (!confirm(t('learning.confirmDeleteDocument'))) return;
    try {
      await api.delete(`/documents/${docId}`);
      setDocuments((prev) => prev.filter((d) => d._id !== docId));
      if (docId === activeDocId) {
        setActiveDocId(null);
        setWorkspaceMode('choose');
        setLearnTurns([]);
        setLearnPrompt('');
      }
    } catch (error) {
      console.error('Delete failed:', error);
      setActionError(error.response?.data?.error || t('learning.deleteFailedError'));
    }
  };

  const generateQuizFromDoc = async (docId) => {
    setGeneratingQuiz((prev) => ({ ...prev, [docId]: true }));
    setActionError('');
    setDocNotice('');
    try {
      const topics = (docFocus[docId] || '')
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
        .slice(0, 10);
      const response = await api.post(`/documents/${docId}/generate-quiz`, {
        difficulty: docDifficulty[docId] || 'easy',
        numberOfQuestions: parseInt(docCounts[docId] || '10', 10),
        topics,
        chapter: docChapter[docId] || '',
        section: docSection[docId] || '',
        questionTypePreference: docQuestionType[docId] || 'mixed',
        language: user?.preferredLanguage || (i18n.language || 'en').split('-')[0],
      }, { timeout: 240000 });
      const data = response.data.data;
      navigate(`/quiz/attempt/${data.quizId}`);
    } catch (error) {
      setActionError(error.response?.data?.error || t('learning.quizGenerationFailedError'));
    } finally {
      setGeneratingQuiz((prev) => {
        const { [docId]: removed, ...rest } = prev;
        return rest;
      });
    }
  };

  // Learn-from-PDF mode: ask ARETE AI about the selected document only.
  // Follow-ups keep the recent turns as context and stay on the same
  // uploaded document.
  const askAboutDocument = async () => {
    const prompt = learnPrompt.trim();
    if (!activeDocId || prompt.length < 3) {
      setActionError(t('learning.docAskTooShort'));
      return;
    }
    setLearnAsking(true);
    setActionError('');
    try {
      const response = await api.post(`/documents/${activeDocId}/ask`, {
        prompt,
        history: learnTurns.slice(-8).map((m) => ({ role: m.role, text: m.text })),
        language: user?.preferredLanguage || (i18n.language || 'en').split('-')[0],
      }, { timeout: 180000 });
      const answer = response.data.data.answer;
      const sources = response.data.data.sources || [];
      setLearnTurns((prev) => [
        ...prev,
        { role: 'user', text: prompt },
        { role: 'assistant', text: answer, sources },
      ]);
      setLearnPrompt('');
    } catch (error) {
      setActionError(error.response?.data?.error || t('learning.docAnswerError'));
    } finally {
      setLearnAsking(false);
    }
  };

  useEffect(() => {
    fetchDocuments();
  }, []);

  // Per-document performance for the open document (separate dashboard;
  // normal quiz performance lives on Dashboard/Analytics).
  useEffect(() => {
    if (!activeDocId) {
      setDocPerformance(null);
      return undefined;
    }
    let cancelled = false;
    api.get(`/performance/documents/${activeDocId}`)
      .then((res) => { if (!cancelled) setDocPerformance(res.data.data || null); })
      .catch(() => { if (!cancelled) setDocPerformance(null); });
    return () => { cancelled = true; };
  }, [activeDocId]);

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center h-96">
        <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-primary"></div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2 mb-6">
        <button
          onClick={() => navigate('/dashboard')}
          className="text-sm text-gray-500 hover:text-primaryDark transition-colors flex items-center gap-2"
        >
          <ArrowLeft size={16} /> {t('common.backToDashboard')}
        </button>
      </div>

      <h1 className="text-2xl font-bold text-gray-900 dark:text-white">{t('learning.myDocumentsTitle')}</h1>

      {actionError && (
        <div role="alert" className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-800 dark:bg-red-900/30 dark:text-red-300">
          <AlertCircle size={18} className="mt-0.5 shrink-0" />
          <span>{actionError}</span>
        </div>
      )}
      {docNotice && (
        <div role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800 dark:border-amber-700 dark:bg-amber-900/30 dark:text-amber-200">
          {docNotice}
        </div>
      )}

      <div className="card p-5">
        <div className="flex items-center justify-between mb-6">
          <div>
            <h2 className="text-lg font-bold text-gray-900 dark:text-white">{t('learning.uploadStudyMaterials')}</h2>
            <p className="text-sm text-gray-500 dark:text-slate-400">
              {t('learning.uploadStudyMaterialsBody')}
            </p>
          </div>
        </div>

        <form onSubmit={handleUpload} className="space-y-4">
          <div className="border-2 border-dashed border-gray-200 rounded-xl p-8 text-center hover:border-primary transition-colors dark:border-slate-600 dark:hover:border-primary-400">
            <label className="block">
              <Upload size={32} className="mx-auto mb-3 text-slate-500 dark:text-slate-400" />
              <p className="text-sm font-medium text-gray-700 mb-2 dark:text-slate-200">{t('learning.clickToUpload')}</p>
              <p className="text-xs text-gray-500 dark:text-slate-400">{t('learning.fileTypesHint')}</p>
              <input
                type="file"
                accept=".pdf,.docx,.jpg,.jpeg,.png,.webp"
                onChange={handleUpload}
                className="hidden"
              />
            </label>
          </div>

          {uploading && (
            <div className="flex items-center gap-3 p-3 bg-blue-50 rounded-lg" role="status">
              <RefreshCw size={18} className="animate-spin" />
              <span className="text-sm text-blue-700">
                {selectedFileName
                  ? t('learning.docUploadingFile', { name: selectedFileName })
                  : t('learning.uploadingDocument')}
              </span>
            </div>
          )}
          {processingDoc && (
            <div className="flex items-center gap-3 p-3 bg-blue-50 rounded-lg dark:bg-blue-900/30" role="status">
              <RefreshCw size={18} className="animate-spin text-blue-600 dark:text-blue-300" />
              <span className="text-sm text-blue-700 dark:text-blue-200">
                {t('learning.docProcessingFile', { name: processingDoc.originalName })}
              </span>
            </div>
          )}
        </form>
      </div>

      {activeDoc && activeDoc.processingStatus === 'completed' && (
        <div ref={workspaceRef} className="card scroll-mt-24 p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="flex min-w-0 items-center gap-2 text-sm text-gray-600 dark:text-slate-300">
              <FileText size={18} className="shrink-0 text-red-500" />
              <span className="shrink-0">{t('learning.docSelectedDocument')}:</span>
              <span className="truncate font-semibold text-gray-900 dark:text-white">{activeDoc.originalName}</span>
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setWorkspaceMode('learn')}
                aria-pressed={workspaceMode === 'learn'}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                  workspaceMode === 'learn'
                    ? 'bg-primary-50 text-primary-700 dark:bg-primary-900/40 dark:text-primary-300'
                    : 'text-gray-600 hover:bg-gray-100 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                <GraduationCap size={16} /> {t('learning.docLearnTitle')}
              </button>
              <button
                type="button"
                onClick={() => setWorkspaceMode('quiz')}
                aria-pressed={workspaceMode === 'quiz'}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                  workspaceMode === 'quiz'
                    ? 'bg-primary-50 text-primary-700 dark:bg-primary-900/40 dark:text-primary-300'
                    : 'text-gray-600 hover:bg-gray-100 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                <ClipboardList size={16} /> {t('learning.docQuizTitle')}
              </button>
              <button
                type="button"
                onClick={() => setWorkspaceMode('choose')}
                className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium text-gray-600 transition-colors hover:bg-gray-100 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <ArrowLeft size={16} /> {t('learning.docBackToDocument')}
              </button>
            </div>
          </div>

          {workspaceMode !== 'quiz' && activeDoc.analysisStatus === 'unavailable' && (
            <div
              role="status"
              className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800 dark:border-amber-700 dark:bg-amber-900/30 dark:text-amber-200"
            >
              {t('learning.docAnalysisUnavailable')}
            </div>
          )}

          {workspaceMode !== 'quiz' &&
            activeDoc.analysisStatus === 'completed' &&
            (activeDoc.summary ||
              activeDoc.mainSubject ||
              activeDoc.chapters?.length > 0 ||
              activeDoc.learningObjectives?.length > 0 ||
              activeDoc.keyPoints?.length > 0) && (
              <div className="mt-4 rounded-xl border border-gray-200 bg-gray-50 p-4 dark:border-slate-700 dark:bg-slate-800/60">
                <h3 className="text-sm font-bold uppercase tracking-wide text-gray-700 dark:text-slate-200">
                  {t('learning.docAnalysisHeading')}
                </h3>
                {activeDoc.mainSubject && (
                  <p className="mt-2 text-sm text-gray-700 dark:text-slate-200">
                    <span className="font-semibold">{t('learning.docMainSubjectLabel')}:</span>{' '}
                    {activeDoc.mainSubject}
                  </p>
                )}
                {activeDoc.summary && (
                  <p className="mt-2 text-sm leading-relaxed text-gray-700 dark:text-slate-200">
                    {activeDoc.summary}
                  </p>
                )}
                {activeDoc.chapters?.length > 0 && (
                  <div className="mt-3">
                    <p className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">
                      {t('learning.docChaptersLabel')}
                    </p>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {activeDoc.chapters.map((chapter) => (
                        <span
                          key={chapter}
                          className="rounded-full bg-white px-2.5 py-1 text-xs font-medium text-gray-700 ring-1 ring-gray-200 dark:bg-slate-800 dark:text-slate-200 dark:ring-slate-600"
                        >
                          {chapter}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
                {activeDoc.concepts?.length > 0 && (
                  <div className="mt-3">
                    <p className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">
                      {t('learning.docConceptsLabel')}
                    </p>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {activeDoc.concepts.map((concept) => (
                        <span
                          key={concept}
                          className="rounded-full bg-primary-50 px-2.5 py-1 text-xs font-medium text-primaryDark dark:bg-primary-900/40 dark:text-primary-300"
                        >
                          {concept}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
                {activeDoc.learningObjectives?.length > 0 && (
                  <div className="mt-3">
                    <p className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">
                      {t('learning.docLearningObjectivesLabel')}
                    </p>
                    <ul className="mt-1.5 list-disc space-y-1 ps-5 text-sm text-gray-700 dark:text-slate-200">
                      {activeDoc.learningObjectives.map((objective) => (
                        <li key={objective}>{objective}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {activeDoc.keyPoints?.length > 0 && (
                  <div className="mt-3">
                    <p className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">
                      {t('learning.docKeyPointsLabel')}
                    </p>
                    <ul className="mt-1.5 list-disc space-y-1 ps-5 text-sm text-gray-700 dark:text-slate-200">
                      {activeDoc.keyPoints.map((point) => (
                        <li key={point}>{point}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {activeDoc.difficultyAssessment && (
                  <p className="mt-3 text-xs text-gray-500 dark:text-slate-400">
                    {t('learning.docDifficultyAssessmentLabel')}:{' '}
                    <span className="font-medium text-gray-700 dark:text-slate-200">
                      {docDifficultyLabelKeys[activeDoc.difficultyAssessment]
                        ? t(docDifficultyLabelKeys[activeDoc.difficultyAssessment])
                        : activeDoc.difficultyAssessment}
                    </span>
                  </p>
                )}
              </div>
            )}

          {docPerformance && docPerformance.totalQuizzes > 0 && (
            <div className="mt-4 rounded-xl border border-gray-200 bg-gray-50 p-4 dark:border-slate-700 dark:bg-slate-800/60" aria-label={t('learning.docPerformanceTitle')}>
              <h3 className="text-sm font-bold uppercase tracking-wide text-gray-700 dark:text-slate-200">
                {t('learning.docPerformanceTitle')}
              </h3>
              <p className="mt-1.5 text-sm text-gray-700 dark:text-slate-200">
                {t('learning.docPerformanceQuizzes', { count: formatNumber(docPerformance.totalQuizzes) })}
                {' · '}
                {t('learning.docPerformanceAverage', { percent: formatNumber(docPerformance.averagePercentage) })}
                {' · '}
                {t('learning.docPerformanceBest', { percent: formatNumber(docPerformance.bestPercentage) })}
              </p>
              {docPerformance.topics?.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {docPerformance.topics.slice(0, 8).map((topicRow) => (
                    <span key={topicRow.topic} className="rounded-full bg-white px-2.5 py-1 text-xs font-medium text-gray-700 ring-1 ring-gray-200 dark:bg-slate-800 dark:text-slate-200 dark:ring-slate-600">
                      {topicRow.topic}: {formatNumber(topicRow.averageAccuracy)}%
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}

          {workspaceMode === 'choose' && (
            <div className="mt-5">
              <h2 className="text-xl font-bold text-gray-900 dark:text-white">{t('learning.docChooseHeading')}</h2>
              <p className="mt-1 text-sm text-gray-600 dark:text-slate-300">{t('learning.docChooseBody')}</p>
              <div className="mt-5 grid gap-4 md:grid-cols-2">
                <div className="group rounded-2xl border border-gray-200 bg-white p-5 transition-all duration-200 hover:-translate-y-0.5 hover:border-primary-300 hover:shadow-lift dark:border-slate-700 dark:bg-slate-800/60 dark:hover:border-primary-500">
                  <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary-50 text-primary-700 dark:bg-primary-900/40 dark:text-primary-300">
                    <GraduationCap size={26} />
                  </div>
                  <h3 className="mt-4 text-lg font-bold text-gray-900 dark:text-white">{t('learning.docLearnTitle')}</h3>
                  <p className="mt-1 text-sm text-gray-600 dark:text-slate-300">{t('learning.docLearnBody')}</p>
                  <ul className="mt-3 space-y-1.5 text-sm text-gray-700 dark:text-slate-200">
                    {[
                      'learning.docLearnFeatureSummary',
                      'learning.docLearnFeatureSimple',
                      'learning.docLearnFeatureDefinitions',
                      'learning.docLearnFeatureExamples',
                      'learning.docLearnFeatureNotes',
                      'learning.docLearnFeatureAsk',
                    ].map((key) => (
                      <li key={key} className="flex items-start gap-2">
                        <CheckCircle size={15} className="mt-0.5 shrink-0 text-green-600" />
                        <span>{t(key)}</span>
                      </li>
                    ))}
                  </ul>
                  <button
                    type="button"
                    onClick={() => setWorkspaceMode('learn')}
                    className="btn-primary mt-5 inline-flex items-center gap-2 px-5 py-2.5 text-sm"
                  >
                    <GraduationCap size={16} /> {t('home.startLearning')}
                  </button>
                </div>

                <div className="group rounded-2xl border border-gray-200 bg-white p-5 transition-all duration-200 hover:-translate-y-0.5 hover:border-primary-300 hover:shadow-lift dark:border-slate-700 dark:bg-slate-800/60 dark:hover:border-primary-500">
                  <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary-50 text-primary-700 dark:bg-primary-900/40 dark:text-primary-300">
                    <ClipboardList size={26} />
                  </div>
                  <h3 className="mt-4 text-lg font-bold text-gray-900 dark:text-white">{t('learning.docQuizTitle')}</h3>
                  <p className="mt-1 text-sm text-gray-600 dark:text-slate-300">{t('learning.docQuizBody')}</p>
                  <ul className="mt-3 space-y-1.5 text-sm text-gray-700 dark:text-slate-200">
                    {[
                      'learning.docQuizFeatureQuestions',
                      'learning.docQuizFeatureLevels',
                      'learning.docQuizFeatureAnswers',
                      'learning.docQuizFeaturePerformance',
                    ].map((key) => (
                      <li key={key} className="flex items-start gap-2">
                        <CheckCircle size={15} className="mt-0.5 shrink-0 text-green-600" />
                        <span>{t(key)}</span>
                      </li>
                    ))}
                  </ul>
                  <button
                    type="button"
                    onClick={() => setWorkspaceMode('quiz')}
                    className="btn-primary mt-5 inline-flex items-center gap-2 px-5 py-2.5 text-sm"
                  >
                    <ClipboardList size={16} /> {t('quiz.generateQuiz')}
                  </button>
                </div>
              </div>
            </div>
          )}

          {workspaceMode === 'learn' && (
            <div className="mt-5">
              <div className="flex items-center gap-2">
                <GraduationCap size={22} className="text-primary-700 dark:text-primary-300" />
                <h2 className="text-xl font-bold text-gray-900 dark:text-white">{t('learning.docLearnTitle')}</h2>
              </div>
              <p className="mt-1 text-sm text-gray-600 dark:text-slate-300">{t('learning.docLearnBody')}</p>

              <div className="mt-4 flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium text-gray-500 dark:text-slate-400">{t('learning.docTryExample')}</span>
                {examplePromptKeys.map((key) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setLearnPrompt(t(key))}
                    className="rounded-full border border-gray-200 bg-white px-3 py-1.5 text-xs font-medium text-gray-700 transition-colors hover:border-primary-300 hover:text-primary-700 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-primary-500"
                  >
                    {t(key)}
                  </button>
                ))}
              </div>

              <label htmlFor="doc-learn-prompt" className="label mt-5 block">
                {t('learning.docLearnPromptLabel')}
              </label>
              <textarea
                id="doc-learn-prompt"
                rows={3}
                value={learnPrompt}
                onChange={(e) => setLearnPrompt(e.target.value)}
                placeholder={
                  learnTurns.length > 0
                    ? t('learning.docFollowUpPlaceholder')
                    : t('learning.docLearnPromptPlaceholder')
                }
                className="input mt-1 w-full resize-y"
              />
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={askAboutDocument}
                  disabled={learnAsking || learnPrompt.trim().length < 3}
                  className="btn-primary inline-flex items-center gap-2 px-5 py-2.5 text-sm disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Send size={16} />
                  {learnAsking ? t('learning.docAskingButton') : t('learning.docAskButton')}
                </button>
                <button
                  type="button"
                  onClick={() => setWorkspaceMode('choose')}
                  className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium text-gray-600 transition-colors hover:bg-gray-100 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  <ArrowLeft size={16} /> {t('learning.docBackToDocument')}
                </button>
              </div>

              {learnTurns.length > 0 && (
                <div className="mt-6 space-y-4" aria-live="polite">
                  {learnTurns.map((turn, idx) => (
                    <div key={idx} className={turn.role === 'user' ? 'flex justify-end' : 'flex justify-start'}>
                      <div
                        className={
                          turn.role === 'user'
                            ? 'max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-se-sm bg-primary-600 px-4 py-3 text-sm leading-relaxed text-white'
                            : 'max-w-[92%] rounded-2xl rounded-ss-sm border border-gray-200 bg-gray-50 px-4 py-3 text-sm leading-relaxed text-gray-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100'
                        }
                      >
                        {turn.role === 'user' ? (
                          turn.text
                        ) : (
                          <>
                            <div className="chat-markdown text-sm">
                              <ReactMarkdown>{turn.text}</ReactMarkdown>
                            </div>
                            {turn.sources?.length > 0 && (
                              <div className="mt-2 flex flex-wrap gap-1.5" aria-label={t('learning.docChaptersLabel')}>
                                {turn.sources.map((s, i) => (
                                  <span key={i} className="rounded-full bg-primary-50 px-2 py-0.5 text-[11px] font-medium text-primary-700 dark:bg-primary-900/40 dark:text-primary-300">
                                    {s.pageStart === s.pageEnd || s.pageEnd == null
                                      ? t('learning.docSourcePage', { page: s.pageStart })
                                      : t('learning.docSourcePages', { start: s.pageStart, end: s.pageEnd })}
                                  </span>
                                ))}
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {workspaceMode === 'quiz' && (
            <div className="mt-5">
              <div className="flex items-center gap-2">
                <ClipboardList size={22} className="text-primary-700 dark:text-primary-300" />
                <h2 className="text-xl font-bold text-gray-900 dark:text-white">{t('learning.docQuizTitle')}</h2>
              </div>
              <p className="mt-1 text-sm text-gray-600 dark:text-slate-300">
                {t('learning.docQuizBody')} {t('learning.docQuizFromDocumentHint')}
              </p>

              <h3 className="mt-5 text-sm font-semibold text-gray-900 dark:text-white">
                {t('learning.docDifficultyHeading')}
              </h3>
              <div className="mt-2 grid gap-3 sm:grid-cols-2 lg:grid-cols-4" role="radiogroup" aria-label={t('learning.quizDifficultyAria')}>
                {[
                  { value: 'easy', titleKey: 'learning.docEasy', descKey: 'learning.docEasyDesc' },
                  { value: 'medium', titleKey: 'learning.docMedium', descKey: 'learning.docMediumDesc' },
                  { value: 'hard', titleKey: 'learning.docHard', descKey: 'learning.docHardDesc' },
                  { value: 'mixed', titleKey: 'learning.docMixed', descKey: 'learning.docMixedDesc' },
                ].map((level) => {
                  const selected = (docDifficulty[activeDoc._id] || 'easy') === level.value;
                  return (
                    <button
                      key={level.value}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => setDocDifficulty((prev) => ({ ...prev, [activeDoc._id]: level.value }))}
                      className={`rounded-2xl border p-4 text-start transition-all duration-200 hover:-translate-y-0.5 ${
                        selected
                          ? 'border-primary-500 bg-primary-50 ring-2 ring-primary/30 dark:bg-primary-900/30'
                          : 'border-gray-200 bg-white hover:border-primary-300 dark:border-slate-700 dark:bg-slate-800/60'
                      }`}
                    >
                      <span className="block text-base font-bold text-gray-900 dark:text-white">{t(level.titleKey)}</span>
                      <span className="mt-1 block text-xs leading-relaxed text-gray-600 dark:text-slate-300">{t(level.descKey)}</span>
                    </button>
                  );
                })}
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-2">
                <label htmlFor="doc-quiz-count" className="text-sm font-medium text-gray-700 dark:text-slate-200">
                  {t('learning.numberOfQuestionsAria')}
                </label>
                <select
                  id="doc-quiz-count"
                  aria-label={t('learning.numberOfQuestionsAria')}
                  value={docCounts[activeDoc._id] || '10'}
                  onChange={(e) => setDocCounts((prev) => ({ ...prev, [activeDoc._id]: e.target.value }))}
                  className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/30 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
                >
                  {[5, 10, 15, 20].map((n) => (
                    <option key={n} value={n}>{t('learning.questionsCountOption', { count: formatNumber(n) })}</option>
                  ))}
                </select>
                <input
                  type="text"
                  aria-label={t('learning.focusTopicsAria')}
                  placeholder={t('learning.focusTopicsPlaceholder')}
                  value={docFocus[activeDoc._id] || ''}
                  onChange={(e) => setDocFocus((prev) => ({ ...prev, [activeDoc._id]: e.target.value }))}
                  className="min-w-[220px] flex-1 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/30 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>

              <h3 className="mt-5 text-sm font-semibold text-gray-900 dark:text-white">
                {t('learning.docScopeHeading')}
              </h3>
              <div className="mt-2 grid gap-3 sm:grid-cols-3">
                <div>
                  <label htmlFor="doc-quiz-chapter" className="mb-1 block text-xs font-medium text-gray-600 dark:text-slate-300">
                    {t('learning.docScopeChapterLabel')}
                  </label>
                  <select
                    id="doc-quiz-chapter"
                    value={docChapter[activeDoc._id] || ''}
                    onChange={(e) => setDocChapter((prev) => ({ ...prev, [activeDoc._id]: e.target.value }))}
                    className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/30 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
                  >
                    <option value="">{t('learning.docScopeEntireDocument')}</option>
                    {(activeDoc.chapters || []).map((chapter) => (
                      <option key={chapter} value={chapter}>{chapter}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="doc-quiz-section" className="mb-1 block text-xs font-medium text-gray-600 dark:text-slate-300">
                    {t('learning.docSectionLabel')}
                  </label>
                  <input
                    id="doc-quiz-section"
                    type="text"
                    value={docSection[activeDoc._id] || ''}
                    onChange={(e) => setDocSection((prev) => ({ ...prev, [activeDoc._id]: e.target.value }))}
                    placeholder={t('learning.docSectionPlaceholder')}
                    className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/30 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label htmlFor="doc-quiz-type" className="mb-1 block text-xs font-medium text-gray-600 dark:text-slate-300">
                    {t('learning.docQuestionTypeLabel')}
                  </label>
                  <select
                    id="doc-quiz-type"
                    value={docQuestionType[activeDoc._id] || 'mixed'}
                    onChange={(e) => setDocQuestionType((prev) => ({ ...prev, [activeDoc._id]: e.target.value }))}
                    className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/30 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
                  >
                    <option value="mixed">{t('learning.docQuestionTypeMixed')}</option>
                    <option value="mcq-only">{t('learning.docQuestionTypeMcq')}</option>
                    <option value="true-false">{t('learning.docQuestionTypeTrueFalse')}</option>
                    <option value="fill-blank">{t('learning.docQuestionTypeFillBlank')}</option>
                  </select>
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => generateQuizFromDoc(activeDoc._id)}
                  disabled={generatingQuiz[activeDoc._id]}
                  className="btn-primary inline-flex items-center gap-2 px-5 py-2.5 text-sm disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {generatingQuiz[activeDoc._id] ? (
                    <><RefreshCw size={15} className="animate-spin" /> {t('learning.generating')}</>
                  ) : (
                    <><ClipboardList size={16} /> {t('quiz.generateQuiz')}</>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setWorkspaceMode('choose')}
                  className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium text-gray-600 transition-colors hover:bg-gray-100 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  <ArrowLeft size={16} /> {t('learning.docBackToDocument')}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      <div className="card p-5">
        <h2 className="text-lg font-bold text-gray-900 dark:text-white mb-5">{t('learning.yourDocuments')}</h2>
        {documents.length > 0 ? (
          <div className="space-y-3">
            {documents.map((doc) => (
              <div key={doc._id} className="rounded-lg border border-gray-100 bg-white p-4 dark:border-slate-700 dark:bg-slate-800/60">
                <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-lg flex items-center justify-center text-center">
                    {doc.fileType === 'pdf' ? (
                      <div className="text-red-600 bg-red-50 dark:bg-red-900/30 dark:text-red-300">
                        <FileText size={24} />
                      </div>
                    ) : doc.fileType === 'docx' ? (
                      <div className="text-blue-600 bg-blue-50 dark:bg-blue-900/30 dark:text-blue-300">
                        <FileText size={24} />
                      </div>
                    ) : (
                      <div className="text-green-600 bg-green-50 dark:bg-green-900/30 dark:text-green-300">
                        <Image size={24} />
                      </div>
                    )}
                  </div>
                  <div>
                    <h4 className="text-sm font-medium text-gray-900 dark:text-white truncate max-w-xs">
                      {doc.originalName}
                    </h4>
                    <p className="text-xs text-gray-500 dark:text-slate-400">
                      {t('learning.fileSizeLine', { size: formatNumber(doc.fileSize / 1024, { minimumFractionDigits: 1, maximumFractionDigits: 1 }), type: doc.fileType.toUpperCase() })}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span className={`text-xs font-medium px-2 py-1 rounded ${
                    doc.readiness === 'ready' || (doc.processingStatus === 'completed' && doc.analysisStatus === 'completed')
                      ? 'bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300'
                      : doc.processingStatus === 'completed'
                        ? 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300'
                        : doc.processingStatus === 'processing'
                          ? 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300'
                          : doc.processingStatus === 'failed'
                            ? 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300'
                            : 'bg-gray-100 text-gray-600 dark:bg-slate-700 dark:text-slate-300'
                  }`}>
                    {doc.readiness === 'ready'
                      ? t('learning.docReadinessReady')
                      : doc.processingStatus === 'completed' && doc.analysisStatus !== 'completed'
                        ? t('learning.docReadinessExtracted')
                        : statusKeys[doc.processingStatus] ? t(statusKeys[doc.processingStatus]) : doc.processingStatus}
                  </span>
                  {(doc.processingStatus === 'completed' && doc.analysisStatus === 'unavailable') && (
                    <button
                      onClick={() => processDocument(doc._id)}
                      disabled={processing[doc._id]}
                      className="flex items-center gap-1 text-sm text-primaryDark hover:underline disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <RefreshCw size={14} className={processing[doc._id] ? 'animate-spin' : ''} />
                      {processing[doc._id] ? t('learning.processingButton') : t('learning.docRetryAnalysis')}
                    </button>
                  )}
                  {(doc.processingStatus === 'pending' || doc.processingStatus === 'failed') && (
                    <button
                      onClick={() => processDocument(doc._id)}
                      disabled={processing[doc._id]}
                      className="flex items-center gap-1 text-sm text-primaryDark hover:underline disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <RefreshCw size={14} className={processing[doc._id] ? 'animate-spin' : ''} />
                      {processing[doc._id]
                        ? t('learning.processingButton')
                        : doc.processingStatus === 'failed'
                          ? t('common.retry')
                          : t('learning.processButton')}
                    </button>
                  )}
                  <button
                    onClick={() => deleteDocument(doc._id)}
                    className="text-sm text-red-600 hover:text-red-700"
                    aria-label={t('learning.deleteDocumentAria', { name: doc.originalName })}
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
                </div>

                {doc.processingStatus === 'completed' && doc.summary && (
                  <p className="mt-3 text-sm leading-relaxed text-gray-600 dark:text-slate-300">{doc.summary}</p>
                )}
                {doc.processingStatus === 'completed' && doc.topics?.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {doc.topics.map((topic) => (
                      <span key={topic} className="rounded-full bg-primary-50 px-2.5 py-1 text-xs font-medium text-primaryDark dark:bg-primary-900/40 dark:text-primary-300">
                        {topic}
                      </span>
                    ))}
                  </div>
                )}
                {doc.processingStatus === 'failed' && doc.processingError && (
                  <p className="mt-2 text-sm text-red-600 dark:text-red-400">{doc.processingError}</p>
                )}
                {doc.processingStatus === 'completed' && doc.analysisStatus === 'unavailable' && (
                  <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">
                    {t('learning.docAnalysisUnavailable')}
                  </p>
                )}

                {doc.processingStatus === 'completed' && (
                  <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-gray-100 pt-4 dark:border-slate-700">
                    <button
                      type="button"
                      onClick={() => openWorkspace(doc._id, 'learn')}
                      aria-pressed={activeDocId === doc._id && workspaceMode === 'learn'}
                      className="btn-primary inline-flex items-center gap-2 px-4 py-2 text-sm"
                    >
                      <GraduationCap size={16} /> {t('learning.docLearnTitle')}
                    </button>
                    <button
                      type="button"
                      onClick={() => openWorkspace(doc._id, 'quiz')}
                      aria-pressed={activeDocId === doc._id && workspaceMode === 'quiz'}
                      className="inline-flex items-center gap-2 rounded-lg border border-primary-200 bg-white px-4 py-2 text-sm font-medium text-primaryDark transition-colors hover:bg-primary-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
                    >
                      <ClipboardList size={16} /> {t('learning.docQuizTitle')}
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        ) : (
          <div className="text-center py-10">
            <p className="text-gray-500 dark:text-slate-400">{t('learning.noDocumentsYet')}</p>
          </div>
        )}
      </div>
    </div>
  );
};

export default Documents;
