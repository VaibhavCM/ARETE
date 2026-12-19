import React from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  UserPlus,
  BookOpen,
  Brain,
  ClipboardList,
  BarChart3,
  Target,
  Lightbulb,
  TrendingUp,
  ArrowRight,
} from 'lucide-react';

const HowItWorks = () => {
  const { t } = useTranslation();

  const steps = [
    {
      icon: UserPlus,
      title: t('info.howItWorks.steps.register.title'),
      description: t('info.howItWorks.steps.register.description'),
    },
    {
      icon: BookOpen,
      title: t('info.howItWorks.steps.chooseSubject.title'),
      description: t('info.howItWorks.steps.chooseSubject.description'),
    },
    {
      icon: Brain,
      title: t('info.howItWorks.steps.generateQuiz.title'),
      description: t('info.howItWorks.steps.generateQuiz.description'),
    },
    {
      icon: ClipboardList,
      title: t('info.howItWorks.steps.attendAssessment.title'),
      description: t('info.howItWorks.steps.attendAssessment.description'),
    },
    {
      icon: BarChart3,
      title: t('info.howItWorks.steps.performanceAnalysis.title'),
      description: t('info.howItWorks.steps.performanceAnalysis.description'),
    },
    {
      icon: Target,
      title: t('info.howItWorks.steps.identifyWeakTopics.title'),
      description: t('info.howItWorks.steps.identifyWeakTopics.description'),
    },
    {
      icon: Lightbulb,
      title: t('info.howItWorks.steps.personalizedResources.title'),
      description: t('info.howItWorks.steps.personalizedResources.description'),
    },
    {
      icon: TrendingUp,
      title: t('info.howItWorks.steps.practiceAgain.title'),
      description: t('info.howItWorks.steps.practiceAgain.description'),
    },
  ];

  return (
    <>
      <section className="bg-white py-16 lg:py-20">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-3xl text-center">
            <h1 className="text-3xl font-bold text-gray-900 sm:text-4xl">{t('home.howTitle')}</h1>
            <p className="mt-4 text-lg leading-relaxed text-gray-600">{t('info.howItWorks.subtitle')}</p>
          </div>
        </div>
      </section>

      <section className="bg-gray-50 py-16">
        <div className="relative mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div
            className="absolute left-0 right-0 top-6 hidden border-t-2 border-dashed border-gray-200 lg:block"
            aria-hidden="true"
          />
          <ol className="relative grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {steps.map((step, index) => {
              const Icon = step.icon;
              return (
                <li key={step.title} className="card relative p-6">
                  <span className="relative z-10 flex h-12 w-12 items-center justify-center rounded-full bg-primary text-base font-bold text-white shadow-md">
                    {index + 1}
                  </span>
                  <span className="mt-4 flex h-10 w-10 items-center justify-center rounded-lg bg-primary-50 text-primaryDark">
                    <Icon size={20} />
                  </span>
                  <h2 className="mt-3 text-base font-semibold text-gray-900">{step.title}</h2>
                  <p className="mt-2 text-sm leading-relaxed text-gray-600">{step.description}</p>
                </li>
              );
            })}
          </ol>
        </div>
      </section>

      <section className="bg-white py-16">
        <div className="mx-auto max-w-4xl px-4 text-center sm:px-6 lg:px-8">
          <h2 className="text-2xl font-bold text-gray-900">{t('info.howItWorks.ctaTitle')}</h2>
          <p className="mx-auto mt-3 max-w-xl text-gray-600">{t('info.howItWorks.ctaDescription')}</p>
          <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
            <Link to="/register" className="btn-primary">
              {t('info.howItWorks.createFreeAccount')} <ArrowRight size={18} className="ml-2" />
            </Link>
            <Link to="/features" className="btn-secondary">
              {t('home.exploreFeatures')}
            </Link>
          </div>
        </div>
      </section>
    </>
  );
};

export default HowItWorks;
