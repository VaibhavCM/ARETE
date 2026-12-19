import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import ReactMarkdown from 'react-markdown';
import {
  ArrowLeft, Bot, Check, Copy, Edit2, Loader2, Mic, MicOff, MoreHorizontal,
  Pin, PinOff, Plus, Send, Sparkles, Trash2, User as UserIcon, Volume2, VolumeX, X,
  Lightbulb, BookOpen, PenLine, Target, Search,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import api, { apiErrorMessage } from '../../services/api';
import useAuthStore from '../../store/authStore';
import { activeLocale, formatDate as formatDisplayDate } from '../../utils/format';

const extractText = (node) => {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(extractText).join('');
  if (node && typeof node === 'object' && node.props) return extractText(node.props.children);
  return '';
};

const CodeBlock = ({ children }) => {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(extractText(children).trim());
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (_) { /* clipboard unavailable */ }
  };
  return (
    <div className="relative my-2.5">
      <pre>{children}</pre>
      <button
        type="button"
        onClick={handleCopy}
        className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-md bg-white/10 px-2 py-1 text-[11px] font-medium text-gray-200 transition-colors hover:bg-white/20"
        aria-label={copied ? t('learning.copiedAria') : t('learning.copyButton')}
      >
        {copied ? <Check size={12} /> : <Copy size={12} />}
        {copied ? t('learning.copiedAria', 'Copied') : t('learning.copyButton', 'Copy')}
      </button>
    </div>
  );
};

const SUGGESTIONS = [
  { icon: Lightbulb, titleKey: 'learning.suggestedExplainTitle', promptKey: 'learning.suggestedExplainPrompt' },
  { icon: BookOpen, titleKey: 'learning.suggestedMasterTitle', promptKey: 'learning.suggestedMasterPrompt' },
  { icon: PenLine, titleKey: 'learning.suggestedExampleTitle', promptKey: 'learning.suggestedExamplePrompt' },
  { icon: Target, titleKey: 'learning.suggestedAssessTitle', promptKey: 'learning.suggestedAssessPrompt' },
];

const SPEECH_LANG = { en: 'en-IN', hi: 'hi-IN', kn: 'kn-IN', te: 'te-IN', ta: 'ta-IN', ml: 'ml-IN', bn: 'bn-IN', mr: 'mr-IN', gu: 'gu-IN', pa: 'pa-IN' };

const formatTime = (value) => {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleTimeString(activeLocale(), { hour: 'numeric', minute: '2-digit' });
};

const Chat = () => {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { user } = useAuthStore();

  const [conversations, setConversations] = useState([]);
  const [chatId, setChatId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [loadingChats, setLoadingChats] = useState(true);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  const [showHistory, setShowHistory] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [menuChatId, setMenuChatId] = useState(null);
  const [renameId, setRenameId] = useState(null);
  const [renameTitle, setRenameTitle] = useState('');
  const [listening, setListening] = useState(false);
  const [voiceError, setVoiceError] = useState('');
  const [speakReplies, setSpeakReplies] = useState(false);
  const [speaking, setSpeaking] = useState(false);

  const scrollRef = useRef(null);
  const composerRef = useRef(null);
  const recognitionRef = useRef(null);
  const sendLockRef = useRef(false);

  const contentLanguage = (i18n.resolvedLanguage || i18n.language || 'en').split('-')[0];
  const speechLang = SPEECH_LANG[contentLanguage] || 'en-IN';

  const activeChat = useMemo(() => conversations.find((c) => c._id === chatId) || null, [conversations, chatId]);

  const filteredConversations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = !q ? conversations : conversations.filter((c) => (c.title || '').toLowerCase().includes(q));
    const pinned = list.filter((c) => c.isPinned);
    const recent = list.filter((c) => !c.isPinned);
    return { pinned, recent };
  }, [conversations, searchQuery]);

  const scrollToBottom = useCallback((behavior = 'smooth') => {
    const el = scrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior });
  }, []);

  useEffect(() => { scrollToBottom(); }, [messages, loading, chatId, scrollToBottom]);

  const loadChats = useCallback(async () => {
    setLoadingChats(true);
    setError('');
    try {
      const res = await api.get('/chat');
      const chats = res.data?.data || [];
      setConversations(chats);
      if (chats.length > 0) {
        setChatId((prev) => prev && chats.some((c) => c._id === prev) ? prev : chats[0]._id);
      } else {
        setChatId(null);
        setMessages([]);
      }
    } catch (err) {
      setError(apiErrorMessage(err, { fallback: t('learning.chatLoadConversationsError') }));
    } finally {
      setLoadingChats(false);
    }
  }, [t]);

  const loadMessages = useCallback(async (id) => {
    if (!id) { setMessages([]); return; }
    try {
      const res = await api.get(`/chat/${id}`);
      setMessages(res.data?.data?.messages || []);
    } catch (err) {
      setError(apiErrorMessage(err, { fallback: t('learning.chatSelectError') }));
    }
  }, [t]);

  useEffect(() => { loadChats(); }, [loadChats]);
  useEffect(() => { if (chatId) loadMessages(chatId); }, [chatId, loadMessages]);

  const stopSpeaking = useCallback(() => {
    try { if (window.speechSynthesis) window.speechSynthesis.cancel(); } catch (_) {}
    setSpeaking(false);
  }, []);

  useEffect(() => () => {
    stopSpeaking();
    try { recognitionRef.current?.stop?.(); } catch (_) {}
  }, [stopSpeaking]);

  const speakText = useCallback((text) => {
    if (!speakReplies || typeof window === 'undefined' || !window.speechSynthesis) return;
    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(String(text || '').slice(0, 4000));
      utterance.lang = speechLang;
      const voices = window.speechSynthesis.getVoices?.() || [];
      const langPrefix = speechLang.toLowerCase().split('-')[0];
      const match = voices.find((v) => (v.lang || '').toLowerCase() === speechLang.toLowerCase())
        || voices.find((v) => (v.lang || '').toLowerCase().startsWith(langPrefix));
      if (match) utterance.voice = match;
      utterance.onend = () => setSpeaking(false);
      utterance.onerror = () => setSpeaking(false);
      setSpeaking(true);
      window.speechSynthesis.speak(utterance);
    } catch (_) {
      setSpeaking(false);
    }
  }, [speakReplies, speechLang]);

  const createNewChat = async () => {
    if (creating || loading) return;
    stopSpeaking();
    setCreating(true);
    setError('');
    try {
      const res = await api.post('/chat', { title: t('chat.newConversation') });
      const created = res.data?.data;
      if (created?._id) {
        setConversations((prev) => [created, ...prev.filter((c) => c._id !== created._id)]);
        setChatId(created._id);
        setMessages([]);
        setShowHistory(false);
        setInput('');
        setTimeout(() => composerRef.current?.focus(), 0);
      }
    } catch (err) {
      setError(apiErrorMessage(err, { fallback: t('learning.chatCreateError') }));
    } finally {
      setCreating(false);
    }
  };

  const selectConversation = async (id) => {
    if (!id || id === chatId) { setShowHistory(false); return; }
    stopSpeaking();
    setError('');
    setShowHistory(false);
    setChatId(id);
  };

  const actuallySend = async (text) => {
    const message = String(text || '').trim();
    if (!message || loading || sendLockRef.current) return;
    sendLockRef.current = true;
    setError('');
    setVoiceError('');

    const tempUser = { _id: `tmp-u-${Date.now()}`, role: 'user', content: message, timestamp: new Date().toISOString() };
    setMessages((prev) => [...prev, tempUser]);
    setInput('');
    setLoading(true);

    try {
      let targetId = chatId;
      // Ensure a chat exists
      if (!targetId) {
        const created = await api.post('/chat', { title: message.slice(0, 50) || t('chat.newConversation') });
        const c = created.data?.data;
        if (c?._id) {
          targetId = c._id;
          setChatId(c._id);
          setConversations((prev) => [c, ...prev.filter((x) => x._id !== c._id)]);
        }
      }
      if (!targetId) throw new Error('Chat could not be created');

      const res = await api.post(`/chat/${targetId}/message`, { message });
      const data = res.data?.data;
      const responseText = data?.response || '';
      const serverMessages = data?.messages;

      if (Array.isArray(serverMessages) && serverMessages.length > 0) {
        setMessages(serverMessages);
      } else {
        const aiMsg = { _id: `tmp-a-${Date.now()}`, role: 'assistant', content: responseText, timestamp: new Date().toISOString() };
        setMessages((prev) => [...prev, aiMsg]);
      }

      // Refresh conversation list (title may have changed on first message)
      try {
        const listRes = await api.get('/chat');
        setConversations(listRes.data?.data || []);
      } catch (_) { /* non-critical */ }

      if (responseText) speakText(responseText);
    } catch (err) {
      // remove optimistic user message on failure, preserve typed text
      setMessages((prev) => prev.filter((m) => m._id !== tempUser._id));
      setInput(message);
      setError(apiErrorMessage(err, { fallback: t('learning.chatAssistantError') }));
    } finally {
      setLoading(false);
      sendLockRef.current = false;
      setTimeout(() => composerRef.current?.focus(), 0);
    }
  };

  const handleSend = async (e) => {
    e?.preventDefault?.();
    await actuallySend(input);
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleSuggestion = (promptText) => {
    setInput(promptText);
    setTimeout(() => composerRef.current?.focus(), 0);
  };

  const handleRenameStart = (chat) => {
    setMenuChatId(null);
    setRenameId(chat._id);
    setRenameTitle(chat.title || t('chat.newConversation'));
  };

  const handleRenameSave = async () => {
    if (!renameId || !renameTitle.trim()) { setRenameId(null); return; }
    try {
      await api.patch(`/chat/${renameId}`, { title: renameTitle.trim() });
      setConversations((prev) => prev.map((c) => c._id === renameId ? { ...c, title: renameTitle.trim() } : c));
    } catch (err) {
      setError(apiErrorMessage(err, { fallback: t('learning.chatCreateError') }));
    } finally {
      setRenameId(null);
      setRenameTitle('');
    }
  };

  const handleTogglePin = async (chat) => {
    setMenuChatId(null);
    try {
      const next = !chat.isPinned;
      await api.patch(`/chat/${chat._id}`, { isPinned: next });
      setConversations((prev) => prev.map((c) => c._id === chat._id ? { ...c, isPinned: next } : c));
    } catch (err) {
      setError(apiErrorMessage(err, { fallback: t('learning.chatCreateError') }));
    }
  };

  const handleDelete = async (id) => {
    setMenuChatId(null);
    const ok = window.confirm(t('chat.deleteConfirm', 'Delete this conversation?'));
    if (!ok) return;
    try {
      await api.delete(`/chat/${id}`);
      const remaining = conversations.filter((c) => c._id !== id);
      setConversations(remaining);
      if (chatId === id) {
        const next = remaining[0] || null;
        setChatId(next?._id || null);
        setMessages([]);
        if (next?._id) loadMessages(next._id);
      }
    } catch (err) {
      setError(apiErrorMessage(err, { fallback: t('learning.chatDeleteError') }));
    }
  };

  const toggleVoiceInput = () => {
    setVoiceError('');
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setVoiceError(t('chat.voiceUnsupported'));
      return;
    }
    if (listening) {
      try { recognitionRef.current?.stop?.(); } catch (_) {}
      setListening(false);
      return;
    }
    try {
      const recognition = new SpeechRecognition();
      recognition.lang = speechLang;
      recognition.interimResults = true;
      recognition.continuous = false;
      recognition.onresult = (event) => {
        let transcript = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          transcript += event.results[i][0].transcript;
        }
        if (transcript) setInput((prev) => {
          // replace interim text simply by setting; keep simple
          const base = prev && !prev.endsWith(' ') && !transcript.startsWith(' ') ? prev : prev;
          return base ? (prev.endsWith(transcript) ? prev : transcript.startsWith(prev) ? transcript : prev + ' ' + transcript).trimStart() : transcript;
        });
      };
      recognition.onerror = (event) => {
        if (event?.error === 'not-allowed' || event?.error === 'service-not-allowed') {
          setVoiceError(t('chat.microphonePermission'));
        } else if (event?.error !== 'aborted' && event?.error !== 'no-speech') {
          setVoiceError(t('chat.voiceUnsupported'));
        }
        setListening(false);
      };
      recognition.onend = () => setListening(false);
      recognitionRef.current = recognition;
      recognition.start();
      setListening(true);
    } catch (_) {
      setVoiceError(t('chat.voiceUnsupported'));
      setListening(false);
    }
  };

  const renderConversationButton = (chat) => {
    const isActive = chat._id === chatId;
    const isRenaming = renameId === chat._id;
    return (
      <div
        key={chat._id}
        className={`group relative rounded-xl px-3 py-2.5 transition-colors ${isActive ? 'bg-gradient-to-r from-primary-600 to-secondary-600 text-white shadow-glow' : 'text-slate-700 hover:bg-primary-50 dark:text-slate-200 dark:hover:bg-slate-800'}`}
      >
        {isRenaming ? (
          <div className="flex items-center gap-2">
            <input
              autoFocus
              value={renameTitle}
              onChange={(e) => setRenameTitle(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') handleRenameSave(); if (e.key === 'Escape') setRenameId(null); }}
              className="min-w-0 flex-1 rounded-md border border-slate-300 px-2 py-1 text-sm text-slate-900"
              aria-label={t('chat.renameConversation', 'Rename conversation')}
            />
            <button type="button" onClick={handleRenameSave} className="rounded p-1 hover:bg-white/20" aria-label={t('common.save')}><Check size={14} /></button>
            <button type="button" onClick={() => setRenameId(null)} className="rounded p-1 hover:bg-white/20" aria-label={t('common.cancel')}><X size={14} /></button>
          </div>
        ) : (
          <div className="flex items-start gap-2">
            <button type="button" onClick={() => selectConversation(chat._id)} className="min-w-0 flex-1 text-left">
              <span className="block truncate text-sm font-medium">{chat.title || t('chat.newConversation')}</span>
              <span className={`mt-0.5 block text-[11px] ${isActive ? 'text-indigo-100' : 'text-slate-500 dark:text-slate-400'}`}>
                {(chat.updatedAt || chat.createdAt) ? formatDisplayDate(chat.updatedAt || chat.createdAt, { day: 'numeric', month: 'short' }) : t('learning.conversationFallback', 'Conversation')}
              </span>
            </button>
            <div className="relative">
              <button
                type="button"
                onClick={() => setMenuChatId((v) => v === chat._id ? null : chat._id)}
                className={`rounded p-1 transition-opacity ${isActive ? 'text-white/90 hover:bg-white/10' : 'text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700'} sm:opacity-0 sm:group-hover:opacity-100 sm:focus:opacity-100`}
                aria-label={t('chat.conversationActions', 'Conversation actions')}
              >
                <MoreHorizontal size={16} />
              </button>
              {menuChatId === chat._id && (
                <div className="absolute right-0 top-7 z-20 w-40 rounded-lg border border-slate-200 bg-white py-1 shadow-lg dark:border-slate-700 dark:bg-slate-900">
                  <button type="button" onClick={() => handleTogglePin(chat)} className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800">
                    {chat.isPinned ? <PinOff size={14} /> : <Pin size={14} />}
                    {chat.isPinned ? t('chat.unpin', 'Unpin') : t('chat.pin', 'Pin')}
                  </button>
                  <button type="button" onClick={() => handleRenameStart(chat)} className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800">
                    <Edit2 size={14} />{t('chat.rename', 'Rename')}
                  </button>
                  <button type="button" onClick={() => handleDelete(chat._id)} className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20">
                    <Trash2 size={14} />{t('chat.delete', 'Delete')}
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    );
  };
  const hasMessages = messages.length > 0;

  const sidebarContent = (
    <>
      <div className="border-b border-slate-200 px-4 py-4 dark:border-slate-700">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-primary-600 to-secondary-600 text-white shadow-glow">
            <Bot size={20} />
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">{t('chat.title')}</p>
            <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">{t('chat.subtitle')}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={createNewChat}
          disabled={creating}
          className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-primary-600 to-secondary-600 px-4 py-2.5 text-sm font-semibold text-white shadow-glow transition-opacity disabled:opacity-60"
        >
          {creating ? <Loader2 size={16} className="animate-spin" /> : <Plus size={16} />}
          {t('chat.newConversation')}
        </button>
      </div>

      <div className="px-3 py-3">
        <label className="relative block">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t('learning.searchChatsPlaceholder', 'Search conversations...')}
            aria-label={t('learning.searchChatsAria', 'Search conversations')}
            className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-primary-400 focus:outline-none focus:ring-2 focus:ring-primary-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          />
        </label>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-4">
        {loadingChats ? (
          <div className="flex items-center justify-center py-10 text-slate-500"><Loader2 size={20} className="animate-spin" /></div>
        ) : conversations.length === 0 ? (
          <p className="px-2 py-6 text-center text-xs leading-relaxed text-slate-500 dark:text-slate-400">{t('learning.noSavedConversations')}</p>
        ) : (
          <div className="space-y-4">
            {filteredConversations.pinned.length > 0 && (
              <div>
                <p className="px-2 pb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">{t('learning.pinnedChatsLabel', 'Pinned')}</p>
                <div className="space-y-1">{filteredConversations.pinned.map(renderConversationButton)}</div>
              </div>
            )}
            <div>
              <p className="px-2 pb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">{t('learning.recentChatsLabel', 'Recent chats')}</p>
              <div className="space-y-1">
                {filteredConversations.recent.length > 0
                  ? filteredConversations.recent.map(renderConversationButton)
                  : <p className="px-2 py-2 text-xs text-slate-500 dark:text-slate-400">{t('chat.noMatchingConversations', 'No conversations found.')}</p>}
              </div>
            </div>
          </div>
        )}
      </div>
    </>
  );

  return (
    <div className="flex min-h-[calc(100vh-7rem)] flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <button type="button" onClick={() => navigate('/dashboard')} className="inline-flex items-center gap-2 text-sm text-slate-500 transition-colors hover:text-primary-700 dark:text-slate-400 dark:hover:text-primary-300">
          <ArrowLeft size={16} /> {t('common.backToDashboard')}
        </button>
        <button type="button" onClick={() => setShowHistory(true)} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 lg:hidden">
          <Search size={15} /> {t('chat.conversationLabel', 'Conversations')}
        </button>
      </div>

      <div className="flex min-h-0 flex-1 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-soft dark:border-slate-700 dark:bg-slate-900">
        {/* Sidebar desktop */}
        <aside className="hidden w-80 shrink-0 flex-col border-r border-slate-200 bg-slate-50/80 dark:border-slate-700 dark:bg-slate-950/40 lg:flex">
          {sidebarContent}
        </aside>

        {/* Mobile sidebar drawer */}
        {showHistory && (
          <div className="fixed inset-0 z-40 lg:hidden">
            <button type="button" className="absolute inset-0 bg-slate-900/40" aria-label={t('common.close')} onClick={() => setShowHistory(false)} />
            <aside className="absolute inset-y-0 left-0 flex w-[min(20rem,85vw)] flex-col border-r border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900">
              <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-700">
                <span className="text-sm font-semibold text-slate-900 dark:text-white">{t('chat.conversationLabel', 'Conversations')}</span>
                <button type="button" onClick={() => setShowHistory(false)} className="rounded p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800" aria-label={t('common.close')}><X size={18} /></button>
              </div>
              <div className="flex min-h-0 flex-1 flex-col">{sidebarContent}</div>
            </aside>
          </div>
        )}

        {/* Main chat */}
        <section className="flex min-w-0 min-h-0 flex-1 flex-col">
          <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-4 py-3 dark:border-slate-700 sm:px-6">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Sparkles size={16} className="shrink-0 text-primary-600" />
                <h1 className="truncate text-base font-semibold text-slate-900 dark:text-white">{activeChat?.title || t('chat.title')}</h1>
              </div>
              <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">{t('chat.subtitle')}</p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => { if (speaking) stopSpeaking(); setSpeakReplies((v) => !v); }}
                className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${speakReplies ? 'border-primary-200 bg-primary-50 text-primary-700 dark:border-primary-700 dark:bg-primary-900/30 dark:text-primary-300' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'}`}
                aria-pressed={speakReplies}
                title={speakReplies ? t('chat.stopSpeaking') : t('chat.speakResponses')}
              >
                {speakReplies ? <Volume2 size={15} /> : <VolumeX size={15} />}
                <span className="hidden sm:inline">{speakReplies ? t('chat.voiceOn', 'Voice on') : t('chat.voiceOff', 'Voice off')}</span>
              </button>
              {speaking && (
                <button type="button" onClick={stopSpeaking} className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-700 dark:border-amber-700 dark:bg-amber-900/20 dark:text-amber-300">
                  <VolumeX size={14} /> {t('chat.stopSpeaking')}
                </button>
              )}
            </div>
          </div>

          {error && (
            <div role="alert" className="mx-4 mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-900/20 dark:text-red-300 sm:mx-6">
              {error}
            </div>
          )}

          <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-6" aria-label={t('learning.conversationMessagesAria', 'Conversation messages')}>
            {!hasMessages ? (
              <div className="mx-auto flex max-w-3xl flex-col items-center justify-center py-8 text-center sm:py-12">
                <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-primary-600 to-secondary-600 text-white shadow-glow">
                  <Bot size={30} />
                </div>
                <h2 className="mt-5 text-2xl font-bold text-slate-900 dark:text-white">{t('chat.welcomeTitle')}</h2>
                <p className="mt-3 max-w-xl text-sm leading-6 text-slate-600 dark:text-slate-300">{t('chat.welcomeBody')}</p>
                <div className="mt-8 grid w-full gap-3 sm:grid-cols-2">
                  {SUGGESTIONS.map((s) => {
                    const Icon = s.icon;
                    return (
                      <button
                        key={s.titleKey}
                        type="button"
                        onClick={() => handleSuggestion(t(s.promptKey))}
                        className="group rounded-xl border border-slate-200 bg-slate-50 p-4 text-left transition-all hover:border-primary-200 hover:bg-primary-50/50 hover:shadow-sm dark:border-slate-700 dark:bg-slate-800/60 dark:hover:border-primary-700 dark:hover:bg-slate-800"
                      >
                        <div className="flex items-start gap-3">
                          <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white text-primary-600 shadow-sm dark:bg-slate-900 dark:text-primary-400">
                            <Icon size={18} />
                          </div>
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-slate-900 dark:text-white">{t(s.titleKey)}</p>
                            <p className="mt-1 text-xs leading-5 text-slate-500 dark:text-slate-400">{t(s.promptKey)}</p>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="mx-auto flex max-w-3xl flex-col gap-5">
                {messages.map((msg, idx) => {
                  const isUser = msg.role === 'user';
                  return (
                    <div key={msg._id || idx} className={`flex gap-3 ${isUser ? 'justify-end' : 'justify-start'}`}>
                      {!isUser && (
                        <div className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-primary-600 to-secondary-600 text-white">
                          <Bot size={16} />
                        </div>
                      )}
                      <div className={`max-w-[85%] rounded-2xl px-4 py-3 shadow-sm ${isUser ? 'bg-gradient-to-r from-primary-600 to-secondary-600 text-white' : 'border border-slate-200 bg-slate-50 text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100'}`}>
                        {isUser ? (
                          <p className="whitespace-pre-wrap text-sm leading-6">{msg.content}</p>
                        ) : (
                          <div className="prose prose-sm max-w-none dark:prose-invert prose-p:leading-6 prose-pre:bg-slate-900 prose-pre:text-slate-100">
                            <ReactMarkdown
                              components={{
                                pre({ children }) { return <CodeBlock>{children}</CodeBlock>; },
                                code({ inline, children, ...props }) {
                                  if (inline) return <code className="rounded bg-slate-200 px-1 py-0.5 text-[0.85em] dark:bg-slate-700" {...props}>{children}</code>;
                                  return <code {...props}>{children}</code>;
                                },
                              }}
                            >
                              {String(msg.content || '')}
                            </ReactMarkdown>
                          </div>
                        )}
                        <div className={`mt-2 flex items-center gap-2 text-[10px] ${isUser ? 'justify-end text-indigo-100' : 'text-slate-400 dark:text-slate-500'}`}>
                          <span>{formatTime(msg.timestamp || msg.createdAt)}</span>
                          {!isUser && msg.content && (
                            <button type="button" onClick={() => speakText(msg.content)} className="rounded p-0.5 hover:text-primary-600" aria-label={t('chat.speakThis', 'Read aloud')} title={t('chat.speakThis', 'Read aloud')}>
                              <Volume2 size={12} />
                            </button>
                          )}
                        </div>
                      </div>
                      {isUser && (
                        <div className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-200">
                          <UserIcon size={16} />
                        </div>
                      )}
                    </div>
                  );
                })}
                {loading && (
                  <div className="flex gap-3">
                    <div className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-primary-600 to-secondary-600 text-white"><Bot size={16} /></div>
                    <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                      <span className="inline-flex items-center gap-2"><Loader2 size={15} className="animate-spin" />{t('chat.thinking', 'Thinking...')}</span>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Composer (always visible) */}
          <div className="border-t border-slate-200 bg-white px-4 py-4 dark:border-slate-700 dark:bg-slate-900 sm:px-6">
            {voiceError && <p className="mb-2 text-xs text-amber-700 dark:text-amber-300" role="status">{voiceError}</p>}
            {listening && <p className="mb-2 text-xs font-medium text-primary-700 dark:text-primary-300" role="status">{t('chat.listening')}</p>}
            <form onSubmit={handleSend} className="mx-auto flex max-w-3xl items-end gap-2">
              <button
                type="button"
                onClick={toggleVoiceInput}
                className={`inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border transition-colors ${listening ? 'border-red-200 bg-red-50 text-red-600 dark:border-red-800 dark:bg-red-900/20 dark:text-red-300' : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'}`}
                aria-label={listening ? t('chat.stopVoice') : t('chat.startVoice')}
                title={listening ? t('chat.stopVoice') : t('chat.startVoice')}
              >
                {listening ? <MicOff size={18} /> : <Mic size={18} />}
              </button>
              <div className="min-w-0 flex-1">
                <textarea
                  ref={composerRef}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder={t('chat.inputPlaceholder')}
                  rows={1}
                  className="max-h-40 min-h-[44px] w-full resize-y rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-primary-400 focus:outline-none focus:ring-2 focus:ring-primary-100 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500"
                  aria-label={t('chat.inputPlaceholder')}
                />
              </div>
              <button
                type="submit"
                disabled={loading || !input.trim()}
                className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-primary-600 to-secondary-600 px-4 text-sm font-semibold text-white shadow-glow transition-opacity disabled:cursor-not-allowed disabled:opacity-50"
                aria-label={t('chat.send')}
              >
                {loading ? <Loader2 size={18} className="animate-spin" /> : <Send size={18} />}
                <span className="hidden sm:inline">{t('chat.send')}</span>
              </button>
            </form>
            <p className="mx-auto mt-2 max-w-3xl text-center text-[11px] text-slate-400 dark:text-slate-500">
              {t('chat.composerHint', 'Enter to send, Shift+Enter for a new line. Voice input uses your browser when available.')}
            </p>
          </div>
        </section>
      </div>
    </div>
  );
};

export default Chat;
