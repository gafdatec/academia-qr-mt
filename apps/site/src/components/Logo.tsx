/** Acadexy mark: the eye of a QR code with a ball in its corner. */
export function Logo({ className }: { className?: string }) {
  return (
    <span className={`logo ${className ?? ''}`}>
      <svg viewBox="0 0 32 32" width="30" height="30" aria-hidden="true" focusable="false">
        <rect
          x="2.5"
          y="2.5"
          width="27"
          height="27"
          rx="7"
          fill="none"
          stroke="currentColor"
          strokeWidth="3"
        />
        <rect x="10" y="10" width="12" height="12" rx="3.5" fill="currentColor" />
        <circle cx="25" cy="25" r="5.5" fill="var(--card)" stroke="currentColor" strokeWidth="2" />
      </svg>
      <span className="logo-word">acadexy</span>
    </span>
  );
}
