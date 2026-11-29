import { test, expect } from "@playwright/test";

// Smoke coverage: the app boots and serves its core routes without a server
// error, and the shell renders. No Instagram/network access — a fresh checkout
// has no manifests, which the server treats as an empty collection.

test("core routes respond without a server error", async ({ page }) => {
  // includes a library route (empty account) — guards the page that "wouldn't open"
  for (const path of ["/", "/gallery", "/search", "/library/_smoke"]) {
    const res = await page.goto(path, { waitUntil: "domcontentloaded" });
    expect(res, `${path} returned a response`).not.toBeNull();
    expect(res!.status(), `${path} should not be a server error`).toBeLessThan(400);
  }
});

test("dashboard renders its title", async ({ page }) => {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});

test("a library route renders its shell (header)", async ({ page }) => {
  await page.goto("/library/_smoke", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});

test("theme toggle switches to light and survives a reload", async ({ page }) => {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  const html = page.locator("html");
  await expect(html).toHaveClass(/\bdark\b/); // default theme

  // Retry the click until React has hydrated the button (a click before that is a no-op).
  const toggle = page.getByRole("button", { name: /light\/dark theme|tema claro\/escuro/i });
  await expect(async () => {
    await toggle.click();
    await expect(html).toHaveClass(/\blight\b/, { timeout: 1000 });
  }).toPass();
  await expect(html).not.toHaveClass(/\bdark\b/);

  // The saved choice is applied before paint on the next load (no flash back to
  // dark): with the JS bundles blocked React never runs, so "light" can only come
  // from the inline next-themes script.
  await page.route("**/_next/static/chunks/**", (route) => route.abort());
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(html).toHaveClass(/\blight\b/);
  await expect(html).not.toHaveClass(/\bdark\b/);
});
