"use client";

export default function GlobalError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main className="state-page">
      <div className="state-card">
        <div aria-hidden="true" className="state-icon state-icon-error">
          !
        </div>
        <p className="eyebrow">SOMETHING WENT WRONG</p>
        <h1>We could not load this workspace</h1>
        <p>
          The page hit an unexpected problem. Your project data has not been
          changed by this screen.
        </p>
        <button
          className="primary-button"
          onClick={() => reset()}
          type="button"
        >
          Try again
        </button>
      </div>
    </main>
  );
}
