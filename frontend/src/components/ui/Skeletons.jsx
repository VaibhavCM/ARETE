import React from 'react';

const Skeletons = () => {
  return (
    <div className="space-y-4">
      {/* Course skeleton */}
      <div className="h-96 rounded-md bg-gray-200 animate-pulse"></div>

      {/* Progress bar skeleton */}
      <div className="h-2.5 rounded-full bg-gray-200 animate-pulse w-3/4"></div>

      {/* Card skeleton */}
      <div className="rounded-lg bg-gray-200 h-40 animate-pulse"></div>

      {/* Text skeleton */}
      <div className="h-6 rounded bg-gray-200 w-full animate-pulse mb-2"></div>
      <div className="h-6 rounded bg-gray-200 w-full/2 animate-pulse mb-1"></div>
      <div className="h-6 rounded bg-gray-200 w-full/3 animate-pulse"></div>
    </div>
  );
};

export default Skeletons;