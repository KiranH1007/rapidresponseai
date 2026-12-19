import React from 'react';

/**
 * Industrial press/crush hazard symbol (top ram pressing downward onto anvil)
 * so workers never confuse machinery entrapment with a smartphone "Settings" gear.
 */
export const MachineryCrushIcon: React.FC<React.SVGProps<SVGSVGElement>> = (props) => (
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
    <path d="M4 5h16" />
    <path d="M8 5v4h8V5" />
    <path d="M12 9v5" />
    <path d="m9.5 11.5 2.5 2.5 2.5-2.5" />
    <rect x="4" y="17" width="16" height="3" rx="1" />
  </svg>
);
