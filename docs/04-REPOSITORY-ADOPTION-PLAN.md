# Open-Source Repository Adoption Plan

## 1. Policy

Repository references are candidates, not endorsements or approved dependencies. Before adopting code, verify the canonical repository, exact commit/tag, license, security posture, maintenance, package health, runtime requirements, and compatibility.

Disposition:
- ADOPT: use as a dependency or supported integration.
- ADAPT: implement a narrow adapter or selected pattern.
- STUDY: inspect architecture and methods; do not import code.
- OPTIONAL: use only when a defined requirement appears.
- REJECT: incompatible, unmaintained, unsafe, redundant, or license-incompatible.

## 2. Shortlist by domain

| Domain | Primary candidates | Initial stance |
|---|---|---|
| Conversation | vercel/ai; assistant-ui/assistant-ui | STUDY → ADOPT after spike |
| Chat workspace | LibreChat; LobeHub; Open WebUI | STUDY UX/architecture |
| Memory | getzep/graphiti; mem0ai/mem0; cognee | STUDY; preserve CPM as authority |
| Discovery | BMAD-METHOD; open_deep_research; Firecrawl; browser-use | STUDY/adapt workflows |
| PRD/spec | github/spec-kit; Fission-AI/OpenSpec; obra/superpowers; BMAD | STUDY deeply |
| Stitch | google-labs-code/stitch-skills; google-labs-code/stitch-sdk | ADOPT supported integration |
| UX/UI | ui-ux-pro-max-skill; impeccable; shadcn/ui; Radix; Storybook | ADAPT selected knowledge/components |
| Codebase | Tree-sitter; SCIP; ast-grep; Serena; Repomix | ADOPT selectively |
| Task management | Task Master; Plane; Leantime; Vikunja | STUDY; own task model |
| Workflow | Temporal TS SDK; LangGraphJS; Mastra; Trigger.dev; Hatchet | Temporal candidate; compare before lock-in |
| Agent protocols | MCP TS SDK; A2A; ACP; AG-UI | ADOPT standards via adapters |
| Coding agents | OpenHands SDK; OpenCode; GitHub MCP server | ADAPT through gateway |
| Sandbox | OpenSandbox; E2B; Firecracker; gVisor; Kata | STUDY and security spike |
| Evaluation | Promptfoo; DeepEval; Phoenix; Langfuse | ADOPT selected tools |
| Testing | Playwright; Vitest; axe-core | ADOPT |
| Security scans | Semgrep; Trivy; Grype; Gitleaks | ADOPT selected tools after policy review |
| Operations | Argo CD; Flux; Dagger; Unleash; PostHog; Grafana; Prometheus; Sentry | OPTIONAL by deployment needs |
| Governance | OPA; OpenFGA; Casbin; Cerbos; Infisical; Keycloak | STUDY; select one per boundary |
| Model gateway | LiteLLM; Portkey; Helicone; Ollama; vLLM | STUDY; keep internal provider contract |
| Backend | Fastify; Drizzle; PostgreSQL; Redis; Zod | Initial technical candidates |
| Contracts/docs | TypeSpec; OpenAPI Generator; Pact; Backstage | STUDY/ADOPT by need |

## 3. Integrated benchmark repositories

These projects overlap with the platform's product-engineering control-plane vision and must be reviewed before duplicating their design:

- https://github.com/rugan01/product-engineering-os
- https://github.com/pomazanbohdan/vida-stack
- https://github.com/aleka7sk/PEOS
- https://github.com/AVIDS2/avid-skill

Study lifecycle, definitions, gates, traceability, runtime boundaries, receipts, adapters, and verification design. Do not assume their implementation or license is suitable without inspection.

## 4. Required audit record per repository

Record:
- canonical URL and owner.
- repository description and domain.
- default branch and exact commit SHA/tag audited.
- verification timestamp.
- license identifier and license file evidence.
- archived status and latest relevant activity.
- languages, package manifests, runtime versions.
- CI/tests and security policy.
- APIs, SDKs, MCP/A2A/CLI interfaces.
- infrastructure dependencies.
- multi-tenancy and isolation assumptions.
- known limitations and open issues.
- integration and migration complexity.
- overlap with other candidates.
- disposition and rationale.
- evidence links and reviewer.

## 5. License review

Do not infer licensing from the GitHub badge or README. Inspect LICENSE and package-level license metadata. Pay particular attention to AGPL, SSPL, BSL, source-available terms, enterprise-only features, trademarks, model/data terms, and transitive dependencies. Legal review may be required before redistribution or commercial hosting.

## 6. Adoption rules

- Prefer official SDK/protocol implementations over copying internal source.
- Pin versions and use lockfiles.
- Wrap adopted libraries behind internal interfaces where practical.
- Keep adapters small and replaceable.
- Do not run competing orchestrators for the same lifecycle.
- Do not adopt an entire platform when only a skill or library is needed.
- Preserve notices and attribution.
- Perform dependency and container scans.
- Create ADR for each foundational adoption.

## 7. First audit order

1. Integrated benchmark projects (Product Engineering OS, VIDA, PEOS, AVID).
2. Spec Kit, OpenSpec, BMAD, Superpowers.
3. Google Stitch Skills and SDK.
4. Graphiti, Mem0, Cognee.
5. Tree-sitter, SCIP, Serena, Repomix.
6. Temporal, LangGraphJS, Mastra.
7. MCP, A2A, OpenHands SDK, OpenCode.
8. OpenSandbox, E2B, Firecracker.
9. Promptfoo, DeepEval, Playwright.
10. OPA, OpenFGA, Infisical.
11. LiteLLM, Langfuse, OpenTelemetry.
12. Operations and developer portal components.

## 8. No unverified claims

This register is a research plan. It does not claim that every candidate has been source-audited, license-approved, benchmarked, or tested with this codebase. Those claims may only be made after evidence is recorded.
