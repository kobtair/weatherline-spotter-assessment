import { chromium } from "playwright";
import assert from "node:assert/strict";

const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.QA_CHROMIUM,
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
const url = process.env.QA_URL || "http://127.0.0.1:5174/";
const page = await browser.newPage({
  viewport: { width: 1440, height: 1000 },
  reducedMotion: "no-preference",
});
const errors: string[] = [];
page.on("console", (message) => {
  if (
    message.type() === "error" &&
    /same key|unique.*key/i.test(message.text())
  )
    errors.push(message.text());
});
page.on("pageerror", (error) => errors.push(error.message));

try {
  await page.goto(url, { waitUntil: "domcontentloaded" });
  const compare = page.getByRole("button", { name: "Compare routes" });
  const response = page.waitForResponse(
    (r) => r.url().endsWith("/api/compare") && r.request().method() === "POST",
  );
  await compare.click();
  const live = await response;
  assert.equal(live.status(), 200);
  const result = await live.json();
  const cards = page.locator(".route-card");
  await cards.first().waitFor();
  assert.ok((await cards.count()) >= 2);
  assert.equal(
    await cards.first().evaluate((el) => getComputedStyle(el).animationName),
    "result-arrive",
  );
  assert.equal(
    await cards.nth(1).evaluate((el) => getComputedStyle(el).animationDelay),
    "0.045s",
  );

  const otherIndex = await cards.evaluateAll((elements) =>
    elements.findIndex((el) => el.getAttribute("aria-pressed") === "false"),
  );
  assert.ok(otherIndex >= 0);
  const other = cards.nth(otherIndex);
  await other.click();
  assert.equal(await other.getAttribute("aria-pressed"), "true");
  await page.locator(".motion-checkpoints").waitFor();
  assert.equal(
    await page
      .locator(".motion-checkpoints")
      .evaluate((el) => getComputedStyle(el).animationName),
    "detail-arrive",
  );
  await page
    .getByRole("button", { name: /Inspect mile/ })
    .first()
    .click();
  assert.equal(
    await page
      .locator(".checkpoint-overlay")
      .evaluate((el) => getComputedStyle(el).animationName),
    "detail-arrive",
  );

  // A held response proves loading feedback is visible without relying on network speed.
  // Use the real earlier response as a deterministic fixture, not synthetic weather.
  let release: () => void = () => {};
  let gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let replayRequests = 0;
  await page.route("**/api/compare", async (route) => {
    replayRequests++;
    await gate;
    await route.fulfill({ json: result });
  });
  await compare.click();
  // Even submit events issued while loading must not reach the API.
  await page.locator("form").evaluate((form) => {
    for (let i = 0; i < 10; i++)
      form.dispatchEvent(
        new Event("submit", { bubbles: true, cancelable: true }),
      );
  });
  const loading = page.locator('.comparison-progress[data-loading="true"]');
  await loading.waitFor();
  assert.equal(
    await loading.evaluate(
      (el) => getComputedStyle(el, "::after").animationName,
    ),
    "loading-sweep",
  );
  assert.equal(await cards.count(), result.routes.length);
  await page
    .getByText("Keeping the last comparison visible", { exact: false })
    .waitFor();
  release();
  await loading.waitFor({ state: "detached" });
  await cards.first().waitFor();
  console.log(
    "STAGGERED RESULTS / ROUTE & CHECKPOINT TRANSITIONS / INDETERMINATE LOADING PASS",
  );

  // Exercise the slider after a comparison; each render must preserve a single result.
  const slider = page.getByRole("slider", { name: "Forecast hour" });
  await slider.scrollIntoViewIfNeeded();
  const thumb = await slider.boundingBox();
  assert.ok(thumb);
  await page.mouse.move(thumb.x + thumb.width / 2, thumb.y + thumb.height / 2);
  await page.mouse.down();
  await page.mouse.move(thumb.x + 220, thumb.y + thumb.height / 2, {
    steps: 20,
  });
  await page.mouse.up();
  assert.ok(Number(await slider.getAttribute("aria-valuenow")) > 0);
  assert.equal(
    await page.locator(".decision").count(),
    result.recommended_id === null ? 0 : 1,
  );
  assert.equal(await page.locator(".route-cards").count(), 1);
  assert.equal(await cards.count(), result.routes.length);
  console.log("SLIDER DRAG / NO DUPLICATE RESULTS PASS");

  // Refresh the same trip repeatedly; only the latest result may remain mounted.
  const expectedDecisions = result.recommended_id === null ? 0 : 1;
  for (let i = 0; i < 10; i++) {
    gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await compare.click();
    await loading.waitFor();
    assert.equal(await page.locator(".decision").count(), expectedDecisions);
    release();
    await loading.waitFor({ state: "detached" });
    assert.equal(await page.locator(".decision").count(), expectedDecisions);
    assert.equal(await page.locator(".route-cards").count(), 1);
    assert.equal(await cards.count(), result.routes.length);
  }
  assert.equal(replayRequests, 11);
  console.log("TEN REPEATED COMPARISONS / NO DUPLICATE RESULTS PASS");

  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 390, height: 844 });
  gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await compare.click();
  await loading.waitFor();
  assert.equal(
    await loading.evaluate(
      (el) => getComputedStyle(el, "::after").animationName,
    ),
    "none",
  );
  release();
  await loading.waitFor({ state: "detached" });
  assert.equal(
    await cards.first().evaluate((el) => getComputedStyle(el).animationName),
    "none",
  );
  assert.equal(
    await cards
      .first()
      .evaluate((el) => getComputedStyle(el).transitionDuration),
    "0s",
  );
  assert.equal(
    await page
      .locator(".motion-checkpoints")
      .evaluate((el) => getComputedStyle(el).animationName),
    "none",
  );
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 1,
    ),
    true,
  );
  assert.deepEqual(errors, []);
  console.log("REDUCED MOTION / MOBILE LAYOUT / NO PAGE ERRORS PASS");
} finally {
  await browser.close();
}
