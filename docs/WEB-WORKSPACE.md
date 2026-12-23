# Web Workspace

## Readability and themes

Text is at least 12 px and controls are at least 44 px high. Colors come from the variables at the top of `globals.css`, which also defines the dark theme. The browser tests run axe-core in both themes at phone and desktop width, so use the variables instead of fixed colors.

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

## Server-side conversation API client

The current branch contains a server-only API client foundation at `apps/web/src/server/conversation-api.server.ts`. It exposes only the six existing authenticated conversation API operations and builds upstream paths/methods internally. It validates resource identifiers and bounded request fields, keeps the upstream origin fixed, disables redirects and caching, and sanitizes invalid or unsafe error responses.

The client requires an injected server-side access-token resolver. No browser storage, React state, request body, query parameter, or caller-provided Authorization header is accepted as the source of the upstream token. The configured `PEI_API_BASE_URL` must be an origin; production requires HTTPS and local HTTP is restricted to loopback.

**Not implemented in this slice:** login/callback, durable sessions, token encryption/KMS/Vault, CSRF/Origin/Host enforcement, trusted-proxy policy, BFF route handlers, logout, refresh, rate limiting, or a live IdP integration. The preview shell remains disconnected and the composer remains disabled until those controls are implemented and reviewed.
