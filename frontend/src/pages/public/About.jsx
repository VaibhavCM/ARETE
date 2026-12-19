import React from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Eye,
  Flag,
  CheckCircle2,
  Brain,
  Target,
  TrendingUp,
  BookOpen,
  ArrowRight,
} from 'lucide-react';

const About = () => {
  const { t } = useTranslation();

  const objectives = [
    t('info.about.objective1'),
    t('info.about.objective2'),
    t('info.about.objective3'),
    t('info.about.objective4'),
    t('info.about.objective5'),
  ];

  const benefits = [
    {
      icon: Brain,
      title: t('info.about.benefits.adaptivePractice.title'),
      description: t('info.about.benefits.adaptivePractice.description'),
    },
    {
      icon: Target,
      title: t('info.about.benefits.noBlindRevision.title'),
      description: t('info.about.benefits.noBlindRevision.description'),
    },
    {
      icon: BookOpen,
      title: t('info.about.benefits.learnFromYourMaterial.title'),
      description: t('info.about.benefits.learnFromYourMaterial.description'),
    },
    {
      icon: TrendingUp,
      title: t('info.about.benefits.visibleImprovement.title'),
      description: t('info.about.benefits.visibleImprovement.description'),
    },
  ];

  return (
    <>
      <section className="bg-white py-16 lg:py-20">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-3xl text-center">
            <h1 className="text-3xl font-bold text-gray-900 sm:text-4xl">{t('info.about.title')}</h1>
            <p className="mt-4 text-lg leading-relaxed text-gray-600">{t('info.about.subtitle')}</p>
          </div>

          <div className="mx-auto mt-12 grid max-w-5xl gap-6 md:grid-cols-2">
            <article className="card p-6 sm:p-8">
              <span className="mb-4 flex h-12 w-12 items-center justify-center rounded-lg bg-primary-50 text-primaryDark">
                <Eye size={24} />
              </span>
              <h2 className="text-xl font-semibold text-gray-900">{t('info.about.visionTitle')}</h2>
              <p className="mt-3 text-sm leading-relaxed text-gray-600">{t('info.about.visionDescription')}</p>
            </article>

            <article className="card p-6 sm:p-8">
              <span className="mb-4 flex h-12 w-12 items-center justify-center rounded-lg bg-blue-100 text-blue-600">
                <Flag size={24} />
              </span>
              <h2 className="text-xl font-semibold text-gray-900">{t('info.about.missionTitle')}</h2>
              <p className="mt-3 text-sm leading-relaxed text-gray-600">{t('info.about.missionDescription')}</p>
            </article>
          </div>
        </div>
      </section>

      <section className="bg-gray-50 py-16">
        <div className="mx-auto grid max-w-7xl gap-10 px-4 sm:px-6 lg:grid-cols-2 lg:px-8">
          <div>
            <h2 className="text-2xl font-bold text-gray-900">{t('info.about.objectivesTitle')}</h2>
            <ul className="mt-6 space-y-3">
              {objectives.map((objective) => (
                <li key={objective} className="flex items-start gap-3">
                  <CheckCircle2 size={20} className="mt-0.5 shrink-0 text-green-600" />
                  <span className="text-sm leading-relaxed text-gray-700">{objective}</span>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h2 className="text-2xl font-bold text-gray-900">{t('info.about.adaptiveApproachTitle')}</h2>
            <p className="mt-6 text-sm leading-relaxed text-gray-600">{t('info.about.adaptiveApproachDescription')}</p>
            <Link to="/how-it-works" className="btn-outline mt-6 inline-flex">
              {t('info.about.seeHowItWorks')} <ArrowRight size={18} className="ml-2" />
            </Link>
          </div>
        </div>
      </section>

      <section className="bg-white py-16">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <h2 className="text-center text-2xl font-bold text-gray-900 sm:text-3xl">
            {t('info.about.benefitsTitle')}
          </h2>
          <div className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {benefits.map((benefit) => {
              const Icon = benefit.icon;
              return (
                <article key={benefit.title} className="card p-6">
                  <span className="mb-4 flex h-12 w-12 items-center justify-center rounded-lg bg-primary-50 text-primaryDark">
                    <Icon size={24} />
                  </span>
                  <h3 className="text-base font-semibold text-gray-900">{benefit.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-gray-600">{benefit.description}</p>
                </article>
              );
            })}
          </div>

          <div className="mt-14 text-center">
            <Link to="/register" className="btn-primary">
              {t('info.about.ctaStartLearning')} <ArrowRight size={18} className="ml-2" />
            </Link>
          </div>
        </div>
      </section>
    </>
  );
};

export default About;
