import React from 'react';

/**
 * Chemical flask icon representing hazardous chemical spills, fumes, and hazmat leaks.
 */
export const FlaskHazardIcon: React.FC<React.SVGProps<SVGSVGElement>> = (props) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width="24"
    height="24"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    {...props}
  >
    <path d="M10 2v7.31L4.72 18.5A2 2 0 0 0 6.45 21.5h11.1a2 2 0 0 0 1.73-3L14 9.31V2" />
    <path d="M8.5 2h7" />
    <path d="M7 16h10" />
  </svg>
);
