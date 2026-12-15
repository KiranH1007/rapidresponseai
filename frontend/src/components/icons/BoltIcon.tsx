import React from 'react';

/**
 * Lightning bolt icon representing high-voltage electrical and arc-flash hazards.
 */
export const BoltIcon: React.FC<React.SVGProps<SVGSVGElement>> = (props) => (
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
    <path d="M13 2 4 14h7l-1 8 9-12h-7l1-8z" />
  </svg>
);
