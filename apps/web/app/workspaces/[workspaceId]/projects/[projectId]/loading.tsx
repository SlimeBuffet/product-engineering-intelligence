export default function ProjectLoading() {
  return (
    <main
      aria-busy="true"
      aria-label="Loading project"
      className="loading-page"
    >
      <div className="loading-main loading-main-project">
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
