import Link from "next/link";

export default function NotFound() {
  return (
    <main className="state-page">
      <div className="state-card">
        <div aria-hidden="true" className="state-icon">
          404
        </div>
        <p className="eyebrow">PAGE NOT FOUND</p>
        <h1>This project does not exist</h1>
        <p>
          The workspace or project address may be incorrect, or the project
          may no longer be available.
        </p>
        <Link className="primary-link" href="/">
          Return to workspace
        </Link>
      </div>
    </main>
  );
}
