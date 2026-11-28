import * as React from "react";

interface StarProps {
  className?: string;
  fill?: string;
}

/** Four-point neobrutalist sticker star (inspired by neobrutalism.dev/docs/stars). */
export function StarFour({ className = "size-8", fill = "#FFBF00" }: StarProps) {
  return (
    <svg viewBox="0 0 100 100" fill="none" aria-hidden="true" className={className}>
      <path
        d="M50 4L61.5 38.5L96 50L61.5 61.5L50 96L38.5 61.5L4 50L38.5 38.5L50 4Z"
        fill={fill}
        stroke="#000000"
        strokeWidth="5"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Eight-point neobrutalist burst sticker (inspired by neobrutalism.dev/docs/stars). */
export function StarBurst({ className = "size-10", fill = "#FF7A05" }: StarProps) {
  return (
    <svg viewBox="0 0 100 100" fill="none" aria-hidden="true" className={className}>
      <path
        d="M50 4L59.5 27.5L82.5 17.5L72.5 40.5L96 50L72.5 59.5L82.5 82.5L59.5 72.5L50 96L40.5 72.5L17.5 82.5L27.5 59.5L4 50L27.5 40.5L17.5 17.5L40.5 27.5L50 4Z"
        fill={fill}
        stroke="#000000"
        strokeWidth="4.5"
        strokeLinejoin="round"
      />
    </svg>
  );
}
