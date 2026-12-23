import { expect, test } from "@playwright/test";

test("opens the default project and displays empty conversation and artifact states", async ({
  page,
}) => {
  await page.goto("/");

  await expect(page).toHaveURL(
    /\/workspaces\/demo\/projects\/product-engineering$/,
  );
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "Product Engineering Intelligence",
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("status", { name: "Conversation empty state" }),
  ).toContainText("No conversation selected");
  await expect(
    page.getByRole("complementary", { name: "Artifact panel" }),
  ).toContainText("No artifact selected");
});

test("project navigation opens another project and marks it as current", async ({
  page,
}) => {
  await page.goto("/");

  await page.getByRole("link", { name: /Design System Lab/ }).click();

  await expect(page).toHaveURL(/\/workspaces\/demo\/projects\/design-system$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "Design System Lab" }),
  ).toBeVisible();
  await expect(
    page
      .getByRole("navigation", { name: "Project navigation" })
      .getByRole("link", { name: /Design System Lab/ })
      .first(),
  ).toHaveAttribute("aria-current", "page");
});

test("renders the not-found state for unknown workspaces and projects", async ({
  page,
}) => {
  const unknownRoutes = [
    "/workspaces/unknown/projects/product-engineering",
    "/workspaces/demo/projects/unknown",
  ];

  for (const route of unknownRoutes) {
    const response = await page.goto(route);

    expect(response?.status()).toBe(404);
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: "This project does not exist",
      }),
    ).toBeVisible();
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
      "content",
      /noindex/,
    );
  }
});

test("shows the permission state without implying client-side authorization", async ({
  page,
}) => {
  await page.goto("/access-denied");

  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "You do not have access to this workspace",
    }),
  ).toBeVisible();
  await expect(
    page.getByText(/Access decisions are made by the server API/),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Return to workspace" }),
  ).toHaveAttribute("href", "/");
});

test("keeps project navigation usable on a narrow screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");

  const mobileNavigation = page.locator(".mobile-navigation");
  await expect(mobileNavigation).toBeVisible();

  const menu = mobileNavigation.locator("summary");
  await expect(menu).toBeVisible();
  await menu.click();
  await expect(
    page.getByRole("navigation", { name: "Project navigation" }).last(),
  ).toBeVisible();
});

const axePath = require.resolve("axe-core/axe.min.js");

for (const colorScheme of ["light", "dark"] as const) {
  for (const width of [390, 1280]) {
    test(`is accessible and readable at ${width}px in ${colorScheme} mode`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme });
      await page.setViewportSize({ width, height: 860 });

      for (const route of [
        "/workspaces/demo/projects/product-engineering",
        "/access-denied",
      ]) {
        await page.goto(route);
        await page.addScriptTag({ path: axePath });
        const result = await page.evaluate(async () => {
          const { axe } = window as unknown as {
            axe: {
              run(): Promise<{
                violations: { id: string; nodes: { target: string[] }[] }[];
              }>;
            };
          };
          const texts = document.createTreeWalker(
            document.body,
            NodeFilter.SHOW_TEXT,
          );
          const tooSmall: string[] = [];
          while (texts.nextNode()) {
            const parent = texts.currentNode.parentElement;
            const text = texts.currentNode.textContent?.trim();
            if (!parent || !text || !parent.checkVisibility()) continue;
            if (parseFloat(getComputedStyle(parent).fontSize) < 12) {
              tooSmall.push(text);
            }
          }
          return {
            tooSmall,
            overflow: document.documentElement.scrollWidth - innerWidth,
            violations: (await axe.run()).violations.map(
              ({ id, nodes }) =>
                `${id}: ${nodes.map((node) => node.target.join(" ")).join(", ")}`,
            ),
          };
        });
        expect(result).toEqual({ tooSmall: [], overflow: 0, violations: [] });
      }
    });
  }
}
