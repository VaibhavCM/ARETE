import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion, useReducedMotion, useInView } from 'framer-motion';
import {
  ArrowRight,
  Award,
  BarChart3,
  Brain,
  Check,
  CheckCircle2,
  ClipboardList,
  Globe,
  GraduationCap,
  Lightbulb,
  MessageCircle,
  PenLine,
  Sparkles,
  Target,
  TrendingUp,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import useAuthStore from '../../store/authStore';
import DailyInspiration from '../../components/home/DailyInspiration';
import { formatNumber } from '../../utils/format';
import PublicNavbar from '../../components/layout/PublicNavbar';

const Reveal = ({ children, delay = 0, className = '' }) => {
  const reduceMotion = useReducedMotion();
  return (
    <motion.div
      initial={reduceMotion ? false : { opacity: 0, y: 22 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '-60px' }}
      transition={{ duration: 0.5, delay, ease: 'easeOut' }}
      className={className}
    >
      {children}
    </motion.div>
  );
};

/* Animated number for the stats strip: counts up once when scrolled into
   view; renders the final value immediately with reduced motion. */
const Counter = ({ value }) => {
  const reduceMotion = useReducedMotion();
  const ref = useRef(null);
  const inView = useInView(ref, { once: true, margin: '-40px' });
  const match = String(value).match(/^(\d+)(.*)$/);
  // Only animate plain numbers with a non-numeric suffix (e.g. "100%");
  // values like "24/7" render as-is rather than counting through "12/7".
  const animatable = match && !/\d/.test(match[2]);
  const target = animatable ? parseInt(match[1], 10) : null;
  const suffix = animatable ? match[2] : '';
  const [display, setDisplay] = useState(target === null || reduceMotion ? value : `0${suffix}`);

  useEffect(() => {
    if (!inView || target === null) return;
    if (reduceMotion) {
      setDisplay(value);
      return undefined;
    }
    let raf;
    const start = performance.now();
    const duration = 1200;
    const tick = (now) => {
      const p = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      setDisplay(`${Math.round(target * eased)}${suffix}`);
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    // Safety net: guarantee the final value even if rAF is throttled
    // (background tab, battery saver) and the count never gets frames.
    const fallback = setTimeout(() => setDisplay(value), duration + 400);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(fallback);
    };
  }, [inView, target, suffix, value, reduceMotion]);

  return <span ref={ref}>{display}</span>;
};

const heroContainer = {
  hidden: {},
  show: { transition: { staggerChildren: 0.12, delayChildren: 0.08 } },
};
const heroItem = {
  hidden: { opacity: 0, y: 26 },
  show: { opacity: 1, y: 0, transition: { duration: 0.55, ease: 'easeOut' } },
};

const Home = () => {
  const { t } = useTranslation();
  const { user } = useAuthStore();
  const reduceMotion = useReducedMotion();
  const [heroImageFailed, setHeroImageFailed] = useState(false);
  const [studyImageFailed, setStudyImageFailed] = useState(false);

  const startPath = user ? (user.role === 'admin' ? '/admin' : '/dashboard') : '/register';
  const quizPath = user ? '/quiz' : '/register';

  const features = [
    {
      icon: Brain,
      color: 'bg-primary-50 text-primary-600 ring-primary-100',
      title: t('home.featureAiTitle'),
      description: t('home.featureAiDescription'),
      cta: { label: t('home.featureAiCta'), to: quizPath },
    },
    {
      icon: ClipboardList,
      color: 'bg-blue-50 text-blue-600 ring-blue-100',
      title: t('home.featurePersonalizedQuizTitle'),
      description: t('home.featurePersonalizedQuizDescription'),
      cta: { label: t('home.featurePersonalizedQuizCta'), to: quizPath },
    },
    {
      icon: PenLine,
      color: 'bg-violet-50 text-violet-600 ring-violet-100',
      title: t('home.featureCustomTopicTitle'),
      description: t('home.featureCustomTopicDescription'),
      cta: { label: t('home.featureCustomTopicCta'), to: user ? '/quiz?mode=custom' : '/register' },
    },
    {
      icon: BarChart3,
      color: 'bg-cyan-50 text-cyan-700 ring-cyan-100',
      title: t('home.featurePerformanceTitle'),
      description: t('home.featurePerformanceDescription'),
      cta: { label: t('home.featurePerformanceCta'), to: user ? '/performance' : '/register' },
    },
    {
      icon: Lightbulb,
      color: 'bg-amber-50 text-amber-600 ring-amber-100',
      title: t('home.featureRecommendationsTitle'),
      description: t('home.featureRecommendationsDescription'),
      cta: { label: t('home.featureRecommendationsCta'), to: user ? '/learning-plan' : '/register' },
    },
    {
      icon: MessageCircle,
      color: 'bg-pink-50 text-pink-600 ring-pink-100',
      title: t('nav.aiAssistant'),
      description: t('home.featureAssistantDescription'),
      cta: { label: t('home.featureAssistantCta'), to: user ? '/chat' : '/register' },
    },
    {
      icon: Award,
      color: 'bg-emerald-50 text-emerald-700 ring-emerald-100',
      title: t('home.featureCertificateTitle'),
      description: t('home.featureCertificateDescription'),
      cta: { label: t('home.featureCertificateCta'), to: user ? '/certificates' : '/register' },
    },
    {
      icon: TrendingUp,
      color: 'bg-indigo-50 text-indigo-600 ring-indigo-100',
      title: t('home.featureProgressTitle'),
      description: t('home.featureProgressDescription'),
      cta: { label: t('home.featureProgressCta'), to: user ? '/dashboard' : '/register' },
    },
    {
      icon: Globe,
      color: 'bg-teal-50 text-teal-700 ring-teal-100',
      title: t('home.featureMultilingualTitle'),
      description: t('home.featureMultilingualDescription'),
      cta: { label: t('home.featureMultilingualCta'), to: quizPath },
    },
  ];

  const steps = [
    {
      icon: Target,
      title: t('home.stepChooseTopicTitle'),
      description: t('home.stepChooseTopicDescription'),
    },
    {
      icon: Sparkles,
      title: t('home.stepLearnWithAiTitle'),
      description: t('home.stepLearnWithAiDescription'),
    },
    {
      icon: ClipboardList,
      title: t('home.stepTestKnowledgeTitle'),
      description: t('home.stepTestKnowledgeDescription'),
    },
    {
      icon: BarChart3,
      title: t('home.stepAnalysePerformanceTitle'),
      description: t('home.stepAnalysePerformanceDescription'),
    },
    {
      icon: Lightbulb,
      title: t('home.stepImproveRecommendationsTitle'),
      description: t('home.stepImproveRecommendationsDescription'),
    },
    {
      icon: Award,
      title: t('home.stepEarnCertificatesTitle'),
      description: t('home.stepEarnCertificatesDescription'),
    },
  ];

  const whyChoose = [
    t('home.whyChooseItem1'),
    t('home.whyChooseItem2'),
    t('home.whyChooseItem3'),
    t('home.whyChooseItem4'),
    t('home.whyChooseItem5'),
    t('home.whyChooseItem6'),
  ];

  const stats = [
    { value: '3', label: t('home.statLevels') },
    { value: '9', label: t('home.statFeatures') },
    { value: '24/7', label: t('home.statAssistant') },
    { value: '100%', label: t('home.statFeedback') },
  ];

  // Python/JavaScript are proper names and intentionally left untranslated.
  const marqueeTopics = [
    t('home.topicMathematics'),
    t('home.topicScience'),
    'Python',
    'JavaScript',
    t('home.topicEnglish'),
    t('home.topicHistory'),
    t('home.topicGeography'),
    t('home.topicComputerScience'),
    t('home.topicPhysics'),
    t('home.topicChemistry'),
    t('home.topicBiology'),
    t('home.topicEconomics'),
  ];

  const loopSteps = [
    { icon: Brain, label: t('home.loopGenerateLabel'), detail: t('home.loopGenerateDetail') },
    { icon: BarChart3, label: t('home.loopAnalyseLabel'), detail: t('home.loopAnalyseDetail') },
    { icon: Lightbulb, label: t('home.loopPracticeLabel'), detail: t('home.loopPracticeDetail') },
    { icon: Award, label: t('home.loopEarnCertificatesLabel'), detail: t('home.loopEarnCertificatesDetail') },
  ];

  return (
    <div className="min-h-screen bg-white">
      <PublicNavbar />
      {/* ---------- Hero ---------- */}
      <section className="relative overflow-hidden bg-navy-950">
        <div className="absolute inset-0 bg-gradient-to-br from-navy-950 via-navy-800 to-primary-900" aria-hidden="true" />
        {!heroImageFailed && (
          <img
            src="/images/hero-learning.jpg"
            alt=""
            aria-hidden="true"
            onError={() => setHeroImageFailed(true)}
            className="animate-hero-zoom absolute inset-0 h-full w-full object-cover opacity-45"
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-r from-navy-950/95 via-navy-950/70 to-primary-900/30" aria-hidden="true" />
        <div className="bg-blueprint absolute inset-0" aria-hidden="true" />
        <div
          className="animate-float-soft pointer-events-none absolute -left-24 top-24 h-72 w-72 rounded-full bg-primary-500/20 blur-3xl"
          style={{ animationDuration: '9s' }}
          aria-hidden="true"
        />
        <div
          className="animate-float-soft pointer-events-none absolute -bottom-24 right-10 h-80 w-80 rounded-full bg-secondary-500/20 blur-3xl"
          style={{ animationDuration: '12s', animationDelay: '1.2s' }}
          aria-hidden="true"
        />

        <div className="relative mx-auto grid max-w-7xl items-center gap-14 px-4 py-20 sm:px-6 lg:grid-cols-[1.1fr_0.9fr] lg:px-8 lg:py-28">
          <motion.div
            variants={heroContainer}
            initial={reduceMotion ? 'show' : 'hidden'}
            animate="show"
          >
            <motion.span
              variants={heroItem}
              className="glass-dark inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-sm font-semibold text-indigo-200"
            >
              <Sparkles size={15} className="text-indigo-300" />
              {t('home.heroBadge')}
            </motion.span>
            <motion.h1
              variants={heroItem}
              className="mt-6 font-display text-4xl font-bold leading-[1.08] text-white sm:text-5xl lg:text-6xl"
            >
              {t('home.heroTitleLine1')}
              <br />
              <span className="text-gradient-light">{t('home.heroTitleLine2')}</span>
            </motion.h1>
            <motion.p
              variants={heroItem}
              className="mt-6 max-w-xl text-lg leading-relaxed text-slate-300"
            >
              {t('home.heroSubtitle')}
            </motion.p>
            <motion.div variants={heroItem} className="mt-9 flex flex-col gap-4 sm:flex-row">
              <Link
                to={startPath}
                className="btn-primary px-7 py-3.5 text-base transition-transform duration-200 hover:scale-[1.03] active:scale-[0.98]"
              >
                {t('home.startLearning')} <ArrowRight size={19} className="ms-2 rtl:-scale-x-100" />
              </Link>
              <a
                href="#features"
                className="inline-flex items-center justify-center rounded-xl border border-white/35 bg-white/10 px-7 py-3.5 text-base font-semibold text-white backdrop-blur transition-all duration-200 hover:scale-[1.03] hover:bg-white/20 active:scale-[0.98]"
              >
                {t('home.exploreFeatures')}
              </a>
            </motion.div>
            <motion.ul
              variants={heroItem}
              className="mt-9 flex flex-wrap gap-x-6 gap-y-2 text-sm font-medium text-slate-300"
            >
              {[t('home.heroPoint1'), t('home.heroPoint2'), t('home.heroPoint3')].map((item) => (
                <li key={item} className="flex items-center gap-2">
                  <Check size={16} className="text-emerald-400" /> {item}
                </li>
              ))}
            </motion.ul>
          </motion.div>

          <motion.div
            className="relative hidden lg:block"
            aria-hidden="true"
            variants={heroContainer}
            initial={reduceMotion ? 'show' : 'hidden'}
            animate="show"
          >
            <div className="glass-panel animate-float-soft rounded-3xl p-6 shadow-lift">
              <p className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-primary-700">
                <GraduationCap size={18} /> {t('home.learningLoopTitle')}
              </p>
              <ul className="mt-5 space-y-4">
                {loopSteps.map((step, i) => {
                  const Icon = step.icon;
                  return (
                    <motion.li
                      key={step.label}
                      variants={heroItem}
                      whileHover={reduceMotion ? undefined : { x: 6 }}
                      transition={{ type: 'spring', stiffness: 300, damping: 20 }}
                      className="group flex items-center gap-4"
                    >
                      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-primary-600 to-secondary-600 text-white shadow-glow transition-transform duration-300 group-hover:-rotate-6 group-hover:scale-110">
                        <Icon size={19} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-navy">
                          {formatNumber(i + 1)}. {step.label}
                        </span>
                        <span className="block text-xs text-slate-500">{step.detail}</span>
                      </span>
                    </motion.li>
                  );
                })}
              </ul>
            </div>
          </motion.div>
        </div>
      </section>

      {/* ---------- Stats ---------- */}
      <section className="border-b border-slate-100 bg-white py-10">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-2 gap-6 md:grid-cols-4">
            {stats.map((stat, i) => (
              <Reveal key={stat.label} delay={i * 0.08}>
                <div className="text-center">
                  <div className="font-display text-3xl font-bold text-navy">
                    <Counter value={stat.value} />
                  </div>
                  <div className="mt-1 text-sm text-slate-500">{stat.label}</div>
                </div>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* ---------- Topics marquee (pauses on hover/focus) ---------- */}
      <section className="overflow-hidden border-b border-slate-100 bg-white py-6" aria-label={t('home.topicsMarqueeAriaLabel')}>
        <p className="mb-4 text-center text-xs font-bold uppercase tracking-[0.18em] text-slate-500">
          {t('home.topicsMarqueeHeading')}
        </p>
        <div className="marquee-hover relative">
          <div
            className="pointer-events-none absolute inset-y-0 left-0 z-10 w-16 bg-gradient-to-r from-white to-transparent dark:from-[#0d1526]"
            aria-hidden="true"
          />
          <div
            className="pointer-events-none absolute inset-y-0 right-0 z-10 w-16 bg-gradient-to-l from-white to-transparent dark:from-[#0d1526]"
            aria-hidden="true"
          />
          <div className="animate-marquee marquee-track flex w-max">
            {[0, 1].map((group) => (
              <div key={group} className="flex shrink-0 items-center gap-3 pr-3" aria-hidden={group === 1}>
                {marqueeTopics.map((topic) => (
                  <Link
                    key={`${group}-${topic}`}
                    to={quizPath}
                    tabIndex={group === 1 ? -1 : undefined}
                    className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-primary-100 bg-primary-50 px-4 py-2 text-sm font-semibold text-primary-700 ring-primary-100 transition-all duration-200 hover:-translate-y-0.5 hover:bg-primary-600 hover:text-white hover:shadow-glow"
                  >
                    <Sparkles size={13} aria-hidden="true" /> {topic}
                  </Link>
                ))}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ---------- Daily inspiration (home page only) ---------- */}
      <div className="bg-gradient-to-b from-white via-primary-50/60 to-white dark:from-[#0d1526] dark:via-[#141f38] dark:to-[#0d1526]">
        <DailyInspiration />
      </div>

      {/* ---------- Features ---------- */}
      <section id="features" className="scroll-mt-24 bg-slate-50 py-20 lg:py-24">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <Reveal className="mx-auto mb-14 max-w-2xl text-center">
            <p className="eyebrow justify-center">{t('home.platformFeatures')}</p>
            <h2 className="mt-3 font-display text-3xl font-bold text-navy sm:text-4xl">
              {t('home.featuresTitle')}
            </h2>
            <p className="mt-4 text-lg text-slate-600">
              {t('home.featuresSubtitle')}
            </p>
          </Reveal>

          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {features.map((feature, i) => {
              const Icon = feature.icon;
              return (
                <Reveal key={feature.title} delay={(i % 3) * 0.08}>
                  <article className="card card-hover group flex h-full flex-col p-7">
                    <span
                      className={`mb-5 flex h-12 w-12 items-center justify-center rounded-2xl ring-1 transition-transform duration-300 group-hover:-rotate-6 group-hover:scale-110 ${feature.color}`}
                    >
                      <Icon size={24} />
                    </span>
                    <h3 className="font-display text-lg font-semibold text-navy">{feature.title}</h3>
                    <p className="mt-2 flex-1 text-sm leading-relaxed text-slate-600">{feature.description}</p>
                    <Link
                      to={feature.cta.to}
                      className="mt-5 inline-flex items-center gap-1.5 text-sm font-semibold text-primary-700 transition-colors hover:text-primary-600"
                    >
                      {feature.cta.label} <ArrowRight size={15} className="transition-transform group-hover:translate-x-0.5" />
                    </Link>
                  </article>
                </Reveal>
              );
            })}
          </div>
        </div>
      </section>

      {/* ---------- How ARETE works ---------- */}
      <section className="bg-white py-20 lg:py-24">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <Reveal className="mx-auto mb-16 max-w-2xl text-center">
            <p className="eyebrow justify-center">{t('home.howItWorks')}</p>
            <h2 className="mt-3 font-display text-3xl font-bold text-navy sm:text-4xl">{t('home.howTitle')}</h2>
            <p className="mt-4 text-lg text-slate-600">
              {t('home.howSubtitle')}
            </p>
          </Reveal>

          <ol className="relative grid gap-10 sm:grid-cols-2 lg:grid-cols-3">
            <div
              className="absolute left-0 right-0 top-7 hidden border-t-2 border-dashed border-primary-200 lg:block"
              aria-hidden="true"
            />
            {steps.map((step, i) => {
              const Icon = step.icon;
              return (
                <Reveal key={step.title} delay={(i % 3) * 0.08}>
                  <li className="group relative text-center lg:px-4">
                    <span className="relative z-10 mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-primary-600 to-secondary-600 font-display text-lg font-bold text-white shadow-glow transition-transform duration-300 group-hover:-rotate-3 group-hover:scale-110">
                      {formatNumber(i + 1)}
                    </span>
                    <span className="mx-auto mt-5 flex h-11 w-11 items-center justify-center rounded-full bg-primary-50 text-primary-700 ring-1 ring-primary-100 transition-transform duration-300 group-hover:scale-110">
                      <Icon size={20} />
                    </span>
                    <h3 className="mt-3 font-display text-lg font-semibold text-navy">{step.title}</h3>
                    <p className="mx-auto mt-2 max-w-xs text-sm leading-relaxed text-slate-600">{step.description}</p>
                  </li>
                </Reveal>
              );
            })}
          </ol>
        </div>
      </section>

      {/* ---------- Why choose ARETE ---------- */}
      <section className="bg-slate-50 py-20 lg:py-24">
        <div className="mx-auto grid max-w-7xl items-center gap-12 px-4 sm:px-6 lg:grid-cols-2 lg:px-8">
          <Reveal>
            <p className="eyebrow">{t('home.whyChoose')}</p>
            <h2 className="mt-3 font-display text-3xl font-bold text-navy sm:text-4xl">
              {t('home.whyChooseTitle')}
            </h2>
            <p className="mt-4 text-lg leading-relaxed text-slate-600">
              {t('home.whyChooseSubtitle')}
            </p>
            <ul className="mt-8 space-y-4">
              {whyChoose.map((item) => (
                <li
                  key={item}
                  className="group flex items-start gap-3 text-[15px] font-medium text-slate-700 transition-transform duration-200 hover:translate-x-1"
                >
                  <CheckCircle2
                    size={20}
                    className="mt-0.5 shrink-0 text-emerald-600 transition-transform duration-200 group-hover:scale-125"
                  />
                  {item}
                </li>
              ))}
            </ul>
          </Reveal>

          <Reveal delay={0.1}>
            <div className="group relative overflow-hidden rounded-3xl bg-gradient-to-br from-primary-700 via-navy-800 to-navy-950 shadow-lift">
              {!studyImageFailed && (
                <img
                  src="/images/study-learning.jpg"
                  alt={t('home.studyImageAlt')}
                  loading="lazy"
                  onError={() => setStudyImageFailed(true)}
                  className="h-full min-h-[320px] w-full object-cover opacity-90 transition-transform duration-700 ease-out group-hover:scale-105 lg:min-h-[420px]"
                />
              )}
              <span className="glass-panel animate-float-soft absolute end-5 top-5 inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold text-primary-700 shadow-glow">
                <Sparkles size={13} aria-hidden="true" /> {t('home.aiFeedbackBadge')}
              </span>
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-navy-950/90 to-transparent p-6 pt-20">
                <p className="font-display text-lg font-semibold text-white">{t('home.learnFromOwnTitle')}</p>
                <p className="mt-1 max-w-sm text-sm text-slate-300">
                  {t('home.learnFromOwnDescription')}
                </p>
              </div>
            </div>
          </Reveal>
        </div>
      </section>

      {/* ---------- Final CTA ---------- */}
      <section className="bg-white py-20 lg:py-24">
        <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8">
          <Reveal>
            <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-primary-700 via-navy-800 to-navy-950 p-10 text-center text-white shadow-lift sm:p-14">
              <div
                className="animate-float-soft absolute -right-16 -top-16 h-56 w-56 rounded-full bg-primary-500/30 blur-3xl"
                style={{ animationDuration: '9s' }}
                aria-hidden="true"
              />
              <div
                className="animate-float-soft absolute -bottom-20 -left-16 h-56 w-56 rounded-full bg-secondary-500/25 blur-3xl"
                style={{ animationDuration: '11s', animationDelay: '1s' }}
                aria-hidden="true"
              />
              <div className="relative">
                <h2 className="font-display text-3xl font-bold sm:text-4xl">{t('home.ctaTitle')}</h2>
                <p className="mx-auto mt-4 max-w-xl text-lg text-indigo-100">
                  {t('home.ctaSubtitle')}
                </p>
                <Link
                  to={startPath}
                  className="btn-primary mt-9 px-8 py-3.5 text-base transition-transform duration-200 hover:scale-[1.04] active:scale-[0.98]"
                >
                  {t('home.ctaStartToday')} <ArrowRight size={19} className="ms-2 rtl:-scale-x-100" />
                </Link>
              </div>
            </div>
          </Reveal>
        </div>
      </section>
    </div>
  );
};

export default Home;
