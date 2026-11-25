/** Acadexy logo (public/brand/logo.png, 591×120, drawn for light backgrounds). */
export function Logo({ plate = false, className }: { plate?: boolean; className?: string }) {
  return (
    <span className={`logo${plate ? ' logo-plate' : ''} ${className ?? ''}`}>
      {/* biome-ignore lint/performance/noImgElement: static export, small local brand file */}
      <img src="/brand/logo.png" alt="Acadexy" width={591} height={120} />
    </span>
  );
}
