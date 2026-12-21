import Link from "next/link";

export const metadata = {
  title: "Access restricted",
};

export default function AccessDeniedPage() {
  return (
    <main className="state-page">
      <div className="state-card">
        <div aria-hidden="true" className="state-icon state-icon-lock">
          ◈
        </div>
        <p className="eyebrow">PERMISSION REQUIRED</p>
        <h1>You do not have access to this workspace</h1>
        <p>
          Your account needs an active workspace membership and the required
          project permission. Access decisions are made by the server API, not
          by this page.
        </p>
        <Link className="primary-link" href="/">
          Return to workspace
        </Link>
      </div>
    </main>
  );
}
