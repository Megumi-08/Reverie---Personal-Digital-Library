import React from 'react';

interface LoaderProps {
  className?: string;
  label?: string;
}

/**
 * Paper Cube Jumping Loader (scoped from alexruix/white-cat-50)
 * Used across REVERIE for general app loading states (outside Reading Room book opening).
 */
export const PaperCubeLoader: React.FC<LoaderProps> = ({
  className = '',
  label = 'Loading...',
}) => {
  return (
    <div
      className={`rev-paper-loader-wrap ${className}`}
      role="status"
      aria-live="polite"
      aria-label={label}
    >
      <div className="rev-paper-loader" aria-hidden="true" />
      <span className="sr-only">{label}</span>
    </div>
  );
};

/**
 * Animated Pencil SVG Loader (scoped from gustavofusco/rare-pug-90)
 * Used EXCLUSIVELY for loading/opening a book inside the Reading Room.
 */
export const ReadingPencilLoader: React.FC<LoaderProps & { size?: number }> = ({
  className = '',
  label = 'Opening book...',
  size = 112,
}) => {
  return (
    <div
      className={`inline-flex items-center justify-center ${className}`}
      role="status"
      aria-live="polite"
      aria-label={label}
    >
      <svg
        xmlns="http://www.w3.org/2000/svg"
        height={size}
        width={size}
        viewBox="0 0 200 200"
        className="rev-pencil"
        aria-hidden="true"
      >
        <defs>
          <clipPath id="rev-pencil-eraser">
            <rect height="30" width="30" ry="5" rx="5" />
          </clipPath>
        </defs>
        <circle
          transform="rotate(-113,100,100)"
          strokeLinecap="round"
          strokeDashoffset="439.82"
          strokeDasharray="439.82 439.82"
          strokeWidth="2"
          stroke="currentColor"
          fill="none"
          r="70"
          className="rev-pencil__stroke"
        />
        <g transform="translate(100,100)" className="rev-pencil__rotate">
          <g fill="none">
            <circle
              transform="rotate(-90)"
              strokeDashoffset="402"
              strokeDasharray="402.12 402.12"
              strokeWidth="30"
              stroke="var(--pal-primary)"
              r="64"
              className="rev-pencil__body1"
            />
            <circle
              transform="rotate(-90)"
              strokeDashoffset="465"
              strokeDasharray="464.96 464.96"
              strokeWidth="10"
              stroke="var(--pal-secondary)"
              r="74"
              className="rev-pencil__body2"
            />
            <circle
              transform="rotate(-90)"
              strokeDashoffset="339"
              strokeDasharray="339.29 339.29"
              strokeWidth="10"
              stroke="var(--pal-tertiary)"
              r="54"
              className="rev-pencil__body3"
            />
          </g>
          <g transform="rotate(-90) translate(49,0)" className="rev-pencil__eraser">
            <g className="rev-pencil__eraser-skew">
              <rect height="30" width="30" ry="5" rx="5" fill="var(--pal-secondary)" />
              <rect
                clipPath="url(#rev-pencil-eraser)"
                height="30"
                width="5"
                fill="var(--pal-primary)"
              />
              <rect height="20" width="30" fill="#E5DCEB" />
              <rect height="20" width="15" fill="#CFC2DA" />
              <rect height="20" width="5" fill="#B5A9C4" />
              <rect height="2" width="30" y="6" fill="rgba(23,19,33,0.18)" />
              <rect height="2" width="30" y="13" fill="rgba(23,19,33,0.18)" />
            </g>
          </g>
          <g transform="rotate(-90) translate(49,-30)" className="rev-pencil__point">
            <polygon points="15 0,30 30,0 30" fill="#F2C69B" />
            <polygon points="15 0,6 30,0 30" fill="#DFAA7B" />
            <polygon points="15 0,20 10,10 10" fill="var(--pal-ink)" />
          </g>
        </g>
      </svg>
      <span className="sr-only">{label}</span>
    </div>
  );
};
