/**
 * Chalk lines of several playing surfaces (basketball key, volleyball court, pool lanes, football
 * centre circle, tatami) behind the hero: the page is about every sport, not one.
 */
export function CourtLines() {
  return (
    <svg
      className="court-lines"
      viewBox="0 0 1440 760"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      focusable="false"
    >
      <g data-court>
        <path d="M-10 610 H250 V760" />
        <path d="M60 760 V560 H190 V760" />
        <path d="M60 560 A65 65 0 0 1 190 560" />
        <path d="M-10 300 A330 330 0 0 1 320 630 V760" />
      </g>
      <g data-court>
        <rect x="1010" y="40" width="380" height="190" />
        <path d="M1200 40 V230" />
        <path d="M1137 40 V230 M1263 40 V230" />
      </g>
      <g data-court>
        <path d="M900 640 H1450 M900 690 H1450 M900 740 H1450" />
        <path d="M1380 620 V760" />
      </g>
      <g data-court>
        <circle cx="560" cy="80" r="95" />
        <path d="M560 -20 V180" />
      </g>
      <g data-court>
        <rect x="660" y="560" width="170" height="170" />
        <rect x="700" y="600" width="90" height="90" />
      </g>
    </svg>
  );
}
