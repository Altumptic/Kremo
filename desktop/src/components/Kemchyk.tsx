import React from "react";

/** The mascot's outline with its eyes cut out, in the color of the text around it. */
export const KemchykMark: React.FC<{ size?: number }> = ({ size = 18 }) => (
  <svg
    className="kemchyk-mark"
    width={(size * 40) / 48}
    height={size}
    viewBox="0 0 40 48"
    fill="currentColor"
    fillRule="evenodd"
    aria-hidden="true"
  >
    <path d="M20 0C11.5 0 6 8 5.4 17c-.2 3.2.8 5 .8 7.6C6.2 28.5 2.8 29 1.7 33 .4 35.8 0 38.3 0 41c2.6 4.4 10.4 7 20 7s17.4-2.6 20-7c0-2.7-.4-5.2-1.7-8-1.1-4-4.5-4.5-4.5-8.4 0-2.6 1-4.4.8-7.6C34 8 28.5 0 20 0ZM13.3 11.6c1.9 0 3.2 2.3 3.2 5s-1.3 4.7-3.2 4.7-3.3-2-3.3-4.7 1.4-5 3.3-5Zm13.4 0c1.9 0 3.3 2.3 3.3 5s-1.4 4.7-3.3 4.7-3.2-2-3.2-4.7 1.3-5 3.2-5Z" />
  </svg>
);
