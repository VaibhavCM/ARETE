import React from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Brain,
  Layers,
  BookOpen,
  Target,
  Upload,
  TrendingUp,
  PieChart,
  Lightbulb,
  RefreshCw,
  ArrowRight,
} from 'lucide-react';

const Features = () => {
  const { t } = useTranslation();

  const features = [
    {
      icon: Brain,
      color: 'bg-indigo-100 text-indigo-600',
      title: t('info.features.items.aiQuizGeneration.title'),
      description: t('info.features.items.aiQuizGeneration.description'),
    },
    {
      icon: Layers,
      color: 'bg-blue-100 text-blue-600',
      title: t('info.features.items.difficultyLevels.title'),
      description: t('info.features.items.difficultyLevels.description'),
    },
    {
      icon: BookOpen,
      color: 'bg-purple-100 text-purple-600',
      title: t('info.features.items.personalizedResources.title'),
      description: t('info.features.items.personalizedResources.description'),
    },
    {
      icon: Target,
      color: 'bg-red-100 text-red-600',
      title: t('info.features.items.weakTopics.title'),
      description: t('info.features.items.weakTopics.description'),
    },
    {
      icon: Upload,
      color: 'bg-green-100 text-green-600',
      title: t('info.features.items.documentLearning.title'),
      description: t('info.features.items.documentLearning.description'),
    },
    {
      icon: TrendingUp,
      color: 'bg-cyan-100 text-cyan-600',
      title: t('info.features.items.performanceTracking.title'),
      description: t('info.features.items.performanceTracking.description'),
    },
    {
      icon: PieChart,
      color: 'bg-orange-100 text-orange-600',
      title: t('info.features.items.progressIndicators.title'),
      description: t('info.features.items.progressIndicators.description'),
    },
    {
      icon: Lightbulb,
      color: 'bg-yellow-100 text-yellow-600',
      title: t('info.features.items.recommendations.title'),
      description: t('info.features.items.recommendations.description'),
    },
    {
      icon: RefreshCw,
      color: 'bg-pink-100 text-pink-600',
      title: t('info.features.items.continuousAssessment.title'),
      description: t('info.features.items.continuousAssessment.description'),
    },
  ];

  return (
    <>
      <section className="bg-white py-16 lg:py-20">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-3xl text-center">
            <h1 className="text-3xl font-bold text-gray-900 sm:text-4xl">{t('info.features.title')}</h1>
            <p className="mt-4 text-lg leading-relaxed text-gray-600">{t('info.features.subtitle')}</p>
          </div>
        </div>
      </section>

      <section className="bg-gray-50 py-16">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {features.map((feature) => {
              const Icon = feature.icon;
              return (
                <article key={feature.title} className="card p-6">
                  <span
                    className={`mb-4 flex h-12 w-12 items-center justify-center rounded-lg ${feature.color}`}
                  >
                    <Icon size={24} />
                  </span>
                  <h2 className="mb-2 text-lg font-semibold text-gray-900">{feature.title}</h2>
                  <p className="text-sm leading-relaxed text-gray-600">{feature.description}</p>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      <section className="bg-white py-16">
        <div className="mx-auto max-w-4xl px-4 text-center sm:px-6 lg:px-8">
          <h2 className="text-2xl font-bold text-gray-900">{t('info.features.ctaTitle')}</h2>
          <p className="mx-auto mt-3 max-w-xl text-gray-600">{t('info.features.ctaDescription')}</p>
          <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
            <Link to="/register" className="btn-primary">
              {t('info.features.getStartedFree')} <ArrowRight size={18} className="ml-2" />
            </Link>
            <Link to="/how-it-works" className="btn-secondary">
              {t('info.features.seeHowItWorks')}
            </Link>
          </div>
        </div>
      </section>
    </>
  );
};

export default Features;
