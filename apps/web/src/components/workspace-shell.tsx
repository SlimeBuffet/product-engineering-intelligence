import Link from "next/link";
import type { DemoProject } from "../lib/workspace-data";
import { DEMO_PROJECTS } from "../lib/workspace-data";

type WorkspaceShellProps = {
  project: DemoProject;
  workspace: {
    slug: string;
    name: string;
  };
};

function ProjectLinks({
  activeProject,
  workspaceSlug,
}: {
  activeProject: string;
  workspaceSlug: string;
}) {
  return (
    <nav aria-label="Project navigation" className="project-navigation">
      {DEMO_PROJECTS.map((project) => {
        const isActive = project.slug === activeProject;

        return (
          <Link
            aria-current={isActive ? "page" : undefined}
            className={isActive ? "project-link is-active" : "project-link"}
            href={`/workspaces/${workspaceSlug}/projects/${project.slug}`}
            key={project.slug}
          >
            <span aria-hidden="true" className="project-avatar">
              {project.initials}
            </span>
            <span className="project-link-copy">
              <span className="project-link-name">{project.name}</span>
              <span className="project-link-kind">Project workspace</span>
            </span>
          </Link>
        );
      })}
    </nav>
  );
}

export function WorkspaceShell({ project, workspace }: WorkspaceShellProps) {
  return (
    <div className="application-shell">
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>

      <header className="topbar">
        <Link
          aria-label="Product Engineering Intelligence home"
          className="brand"
          href="/"
        >
          <span aria-hidden="true" className="brand-mark">
            <span />
            <span />
            <span />
          </span>
          <span className="brand-name">Product Engineering Intelligence</span>
        </Link>

        <div className="topbar-meta">
          <span className="preview-pill">Preview workspace</span>
          <span className="connection-indicator">
            <span aria-hidden="true" className="connection-dot" />
            Backend not connected
          </span>
        </div>
      </header>

      <div className="app-layout">
        <aside aria-label="Desktop workspace sidebar" className="sidebar">
          <div className="sidebar-section">
            <p className="sidebar-label">WORKSPACE</p>
            <div className="workspace-switcher">
              <span aria-hidden="true" className="workspace-avatar">
                {workspace.name.slice(0, 1)}
              </span>
              <span className="workspace-switcher-copy">
                <strong>{workspace.name}</strong>
                <span>Personal workspace preview</span>
              </span>
              <span aria-hidden="true" className="switcher-chevron">
                ▾
              </span>
            </div>
          </div>

          <div className="sidebar-section project-section">
            <div className="sidebar-label-row">
              <p className="sidebar-label">PROJECTS</p>
              <span className="sidebar-count">{DEMO_PROJECTS.length}</span>
            </div>
            <ProjectLinks
              activeProject={project.slug}
              workspaceSlug={workspace.slug}
            />
          </div>

          <div className="sidebar-bottom">
            <div className="sidebar-bottom-icon" aria-hidden="true">
              ◈
            </div>
            <div>
              <strong>Workspace preview</strong>
              <p>
                Project navigation is local sample data. Access control is
                enforced by the API, not this interface.
              </p>
            </div>
          </div>
        </aside>

        <div className="mobile-navigation">
          <details>
            <summary aria-label="Browse workspace">
              <span aria-hidden="true" className="mobile-menu-icon">
                ☰
              </span>
              Browse workspace
            </summary>
            <div className="mobile-navigation-content">
              <p className="sidebar-label">{workspace.name}</p>
              <ProjectLinks
                activeProject={project.slug}
                workspaceSlug={workspace.slug}
              />
            </div>
          </details>
        </div>

        <main className="main-content" id="main-content">
          <div className="main-toolbar">
            <nav aria-label="Breadcrumb" className="breadcrumbs">
              <Link href="/">Workspace</Link>
              <span aria-hidden="true">/</span>
              <span aria-current="page">{project.name}</span>
            </nav>
            <button
              className="quiet-button"
              disabled
              title="Conversation creation will be enabled when the conversation API is integrated."
              type="button"
            >
              <span aria-hidden="true">＋</span>
              New conversation
            </button>
          </div>

          <div className="workspace-grid">
            <section
              aria-labelledby="project-heading"
              className="conversation-section"
              id="conversation"
            >
              <div className="project-heading">
                <p className="eyebrow">PROJECT WORKSPACE</p>
                <h1 id="project-heading">{project.name}</h1>
                <p className="project-summary">{project.summary}</p>
              </div>

              <div className="conversation-canvas">
                <div
                  aria-label="Conversation empty state"
                  className="empty-conversation"
                  role="status"
                >
                  <div aria-hidden="true" className="empty-state-icon">
                    <span>✳</span>
                  </div>
                  <p className="eyebrow">A CLEAR PLACE TO START</p>
                  <h2>No conversation selected</h2>
                  <p className="empty-state-description">
                    Start with a product idea, a problem to solve, or a change
                    you want to explore. Your conversation history will live
                    here.
                  </p>
                  <div
                    aria-label="Example starting points"
                    className="prompt-examples"
                  >
                    <span>Turn an idea into a product brief</span>
                    <span>Explore a user journey</span>
                    <span>Review an existing product</span>
                  </div>
                </div>

                <div aria-label="Conversation composer" className="composer">
                  <label className="visually-hidden" htmlFor="message-draft">
                    Message composer
                  </label>
                  <textarea
                    disabled
                    id="message-draft"
                    placeholder="Conversation messaging will be available after the conversation API is integrated."
                    rows={2}
                  />
                  <div className="composer-footer">
                    <span>Conversation runtime is not connected yet.</span>
                    <button disabled type="button">
                      Send message
                      <span aria-hidden="true">↗</span>
                    </button>
                  </div>
                </div>
              </div>
            </section>

            <aside
              aria-label="Artifact panel"
              className="artifact-panel"
              id="artifacts"
            >
              <div className="artifact-panel-heading">
                <div>
                  <p className="eyebrow">PROJECT OUTPUT</p>
                  <h2>Artifacts</h2>
                </div>
                <span className="artifact-count">0</span>
              </div>

              <div
                aria-label="Artifact empty state"
                className="empty-artifacts"
                role="status"
              >
                <div aria-hidden="true" className="artifact-empty-icon">
                  <span />
                  <span />
                  <span />
                </div>
                <h3>No artifact selected</h3>
                <p>
                  Product briefs, requirements, decisions, and designs will
                  appear here as the project takes shape.
                </p>
              </div>

              <div className="artifact-types">
                <p className="sidebar-label">SUPPORTED OUTPUTS</p>
                <span>Product brief</span>
                <span>Requirements &amp; PRD</span>
                <span>UX and design</span>
                <span>Engineering tasks</span>
              </div>
            </aside>
          </div>
        </main>
      </div>
    </div>
  );
}
