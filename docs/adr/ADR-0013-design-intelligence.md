# ADR-0013: Design intelligence from reviewed open-source references

- Status: Proposed pending maintainer review
- Date: 2026-12-23
- Decision owners: Project maintainers
- Scope: design knowledge, quality review, screen previews and Google Stitch in the product lifecycle

## Context

A comparison with the UX/UI references in the adoption plan showed that the lifecycle rules were sound but design guidance was four prompt lines, contrast was requested without being checked, and Stitch required copying a prompt by hand.

## Decision

| Reference                           | Disposition       | What is used                                                                                                      |
| ----------------------------------- | ----------------- | ----------------------------------------------------------------------------------------------------------------- |
| ui-ux-pro-max-skill (MIT)           | ADOPT data        | Product, font and guideline tables, imported by script at a recorded commit with the license kept beside the data |
| product-engineering-os (Apache-2.0) | ADAPT idea        | Scored, advisory review dimensions, written for this product                                                      |
| Impeccable (Apache-2.0)             | ADAPT idea        | Deterministic checks and an explicit list of patterns to avoid, written for this product                          |
| stitch-skills (Apache-2.0)          | ADAPT idea        | A compiled `DESIGN.md` and one prompt per screen                                                                  |
| stitch-sdk (Apache-2.0)             | REJECT dependency | Its published dependencies had known high-severity vulnerabilities; two protocol calls are implemented directly   |
| shadcn/ui, Radix, Storybook         | DEFER             | Neither interface has components that need them yet                                                               |

- Reject a UX revision when a declared color pair fails WCAG AA contrast.
- Report every other quality finding without blocking. Approval stays a human decision.
- Keep a model's review advisory and attached to the exact revision it read.
- Send a screen to Stitch only on an explicit action, and mark its picture outdated when the specification changes. Pictures are identified by content, and generated HTML is stored but never served.

## Alternatives considered

1. Install the reference skills into the repository. Rejected because they target coding agents, not this product's users.
2. Block approval on quality findings. Rejected because word lists and heuristics produce false alarms.
3. Copy component libraries now. Rejected because unused code adds maintenance without improving the product.

## Consequences

- The imported data is opinionated and in English. The prompt tells the model to adapt it and to put requirements first.
- Palettes that failed our own contrast measurement are left out of the import.
- New design fields are optional so that existing products still load; the review reports what is missing.

## Evidence and validation

- Tests cover contrast, every stage's review, backward compatibility, catalog lookup, the Stitch protocol against a fake server, and stored pictures.
- axe-core runs on both interfaces in light and dark mode at 390 and 1280 pixels.
- Stitch has not been called with a real key, and the effect on real model output has not been measured.
