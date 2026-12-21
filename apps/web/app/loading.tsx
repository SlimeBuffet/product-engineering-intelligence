export default function Loading() {
  return (
    <main
      aria-busy="true"
      aria-label="Loading workspace"
      className="loading-page"
    >
      <div className="loading-sidebar">
        <span className="skeleton skeleton-brand" />
        <span className="skeleton skeleton-line" />
        <span className="skeleton skeleton-project" />
        <span className="skeleton skeleton-project" />
      </div>
      <div className="loading-main">
        <span className="skeleton skeleton-heading" />
        <span className="skeleton skeleton-subheading" />
        <div className="loading-panel">
          <span className="skeleton skeleton-icon" />
          <span className="skeleton skeleton-heading" />
          <span className="skeleton skeleton-subheading" />
        </div>
      </div>
    </main>
  );
}
