# Web Workspace

## Purpose

`apps/web` is the user-facing Next.js App Router application. It owns presentation, navigation, responsive layout, and browser interactions. API authentication, authorization, workspace membership, and product rules remain server-owned responsibilities.

The workspace is part of the root npm workspace and uses the same pinned Node.js and npm versions as the rest of the repository.

## Local development

From the repository root:

```bash
npm ci
npm run dev:web
```

Open http://localhost:3000. The first workspace route redirects to the sample workspace at `/workspaces/demo/projects/product-engineering`.

The current shell uses clearly labelled demo workspace/project data. It does not persist conversations, call the API, or establish an authenticated session. The disabled composer is intentional until the authenticated conversation API and runtime are integrated.

## Browser smoke tests

Install the Chromium browser once:

```bash
npx playwright install chromium
```

Run the browser tests:

```bash
npm run test:e2e
```

The Playwright suite starts the Next.js development server on port 3200 and verifies:

- default workspace navigation and the empty conversation/artifact states;
- project-to-project navigation;
- unknown workspace and project routes returning HTTP `404` and rendering the not-found UI with `noindex` metadata;
- the access-restricted presentation state; and
- project navigation on a narrow viewport.

The preview route exports `generateStaticParams()` for the known demo workspace/project combinations and sets `dynamicParams = false`. Next.js therefore returns HTTP `404` for combinations not generated at build time, before rendering the streaming page boundary. This is appropriate for the current static preview data only. It does not make authentication or authorization decisions; protected operations remain the responsibility of the server API.

CI installs Chromium with its operating-system dependencies and runs the same suite after the quality-gate build.

## UI state boundaries

The shell includes:

- a loading skeleton while a workspace route is resolving;
- an empty state when no conversation or artifact is selected;
- an error boundary with a retry action;
- a not-found state for unknown workspace/project routes; and
- an access-restricted state for permission-denied presentation.

These are presentation states only. The `/access-denied` route does not simulate or replace authorization. Protected API operations must continue to verify the authenticated actor and workspace/project membership on the server.

## Responsive and accessibility notes

Desktop uses a project sidebar, central conversation area, and artifact panel. Tablet/mobile layouts replace the desktop sidebar with a disclosure-based project menu and stack the artifact panel below the conversation area.

Use semantic landmarks, descriptive navigation labels, a skip link, visible keyboard focus, and reduced-motion-aware loading feedback when extending the shell. Keep browser-only behavior in the web app; do not import database or domain implementation modules into `apps/web`.
