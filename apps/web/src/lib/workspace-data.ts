export const DEMO_WORKSPACE = {
  slug: "demo",
  name: "Demo workspace",
} as const;

export const DEMO_PROJECTS = [
  {
    slug: "product-engineering",
    name: "Product Engineering Intelligence",
    initials: "PE",
    summary:
      "Shape a product idea, keep its decisions connected, and prepare a clear path to delivery.",
  },
  {
    slug: "design-system",
    name: "Design System Lab",
    initials: "DS",
    summary:
      "Explore user journeys, screen structure, and reusable interface decisions in one place.",
  },
] as const;

export type DemoProject = (typeof DEMO_PROJECTS)[number];

export function findDemoProject(slug: string): DemoProject | undefined {
  return DEMO_PROJECTS.find((project) => project.slug === slug);
}
