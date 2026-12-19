import React from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, Target, Gift, Clock, User } from 'lucide-react';

const CourseCard = ({ course, user, onEnroll, t, navigate }) => {
  // Determine enrollment status from user's enrollments
  let isEnrolled = false;
  let accessType = course.accessType;
  let progress = 0;
  let totalLessons = course.totalLessons || 0;
  let completedLessons = 0;

  if (user) {
    // Check if user is enrolled in this course
    const enrollmentKey = course._id?.toString();
    if (enrollmentKey) {
      // Simple check - in a real app, would query the backend
      // For now, assume not enrolled unless we have explicit data
      isEnrolled = false;
      progress = 0;
    }
  }

  const isFree = accessType === 'free';
  const isPremium = accessType === 'premium';

  // Determine action button text
  let actionText = '';
  let actionClass = '';
  let actionDisabled = false;

  if (isFree && !isEnrolled) {
    actionText = t('courses.enrollForFree');
    actionClass = 'btn-primary';
  } else if (isPremium && !isEnrolled) {
    actionText = t('courses.buyCourse');
    actionClass = 'btn-secondary';
  } else if (isEnrolled) {
    // Check progress
    if (totalLessons > 0 && completedLessons >= totalLessons) {
      actionText = t('courses.courseCompleted');
      actionClass = 'btn-success';
      actionDisabled = true;
    } else {
      actionText = `${t('courses.continueLearning')} (${completedLessons}/${totalLessons})`;
      actionClass = 'btn-primary';
      actionDisabled = false;
    }
  }

  return (
    <Link
      to={`/courses/${course._id}`}
      className="group card p-5 hover:shadow-lg transition-shadow cursor-pointer"
    >
      <img
        src={course.thumbnail || '/images/placeholder-course.jpg'}
        alt={course.title}
        className="w-full h-48 object-cover rounded-md mb-4 group-hover:opacity-90 transition-opacity"
      />
      <div className="flex flex-col flex-1">
        <h3 className="font-medium text-gray-900 truncate line-clamp-2">{course.title}</h3>
        <p className="text-xs text-gray-500 line-clamp-3">{course.description.substring(0, 80)}...</p>
        <div className="mt-2 flex items-baseline justify-between">
          <div className="flex items-center gap-2">
            <span className="text-xs text-indigo-600">{course.instructor}</span>
            <span className="text-xs text-gray-400 bg-gray-100 px-2 py-0.5 rounded">{course.category}</span>
          </div>
          <div className="flex items-center gap-1">
            <span className="text-[10px] font-bold uppercase text-indigo-500">{course.difficulty}</span>
            {isPremium && <span className="text-xs text-red-600">₹{course.price}</span>}
          </div>
        </div>
        {isEnrolled && totalLessons > 0 && (
          <div className="mt-2 text-xs text-gray-400">
            {t('courses.progressPercentage', { value: progress })} {t('courses.of', { value: totalLessons })}
          </div>
        )}
      </div>
      <div className="mt-3 pt-3 border-t">
        <Link
          to={`/courses/${course._id}`}
          className={`w-full text-sm font-medium ${actionClass} ${actionDisabled ? 'opacity-50 cursor-not-allowed' : ''} ${actionDisabled ? 'pointer-events-none' : ''}`}
          disabled={actionDisabled}
        >
          {actionText}
        </Link>
      </div>
    </Link>
  );
};

export default CourseCard;