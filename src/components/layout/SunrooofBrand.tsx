import "./sunrooof-brand.css";

/**
 * The Sunrooof wordmark. The supplied PNG is unmodified and served from /public (not bundled into JS);
 * the viewBox frames its wordmark and trademark.
 */
export function SunrooofBrand() {
  return (
    <span className="sunrooof-brand" role="img" aria-label="Sunrooof">
      <svg viewBox="720 2460 4720 750" aria-hidden="true" focusable="false">
        <image href="/sunrooof-logo.png" width="6000" height="6000" />
      </svg>
    </span>
  );
}
