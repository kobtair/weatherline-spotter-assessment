import { chromium, type Page } from "playwright";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";

const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.QA_CHROMIUM,
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
const url = process.env.QA_URL || "http://127.0.0.1:5174/";
const shell = ".map-shell";
const canvas = ".maplibregl-canvas";
await mkdir("qa-artifacts", { recursive: true });

async function zoom(page: Page) {
  return Number(await page.locator(shell).getAttribute("data-map-zoom"));
}
async function center(page: Page) {
  return await page.locator(shell).getAttribute("data-map-center");
}
async function waitZoom(page: Page, previous: number, direction: 1 | -1) {
  await page.waitForFunction(
    ({ previous, direction }) =>
      (Number(
        document.querySelector<HTMLElement>(".map-shell")?.dataset.mapZoom,
      ) -
        previous) *
        direction >
      0.05,
    { previous, direction },
    { timeout: 15000 },
  );
  await page.waitForTimeout(400);
}
async function mapPosition(page: Page) {
  await page.locator(canvas).scrollIntoViewIfNeeded();
  const rect = await page.locator(canvas).boundingBox();
  assert.ok(rect);
  return { x: rect.x + rect.width * 0.45, y: rect.y + rect.height * 0.45 };
}
try {
  const desktop = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
    reducedMotion: "reduce",
  });
  const errors: string[] = [];
  desktop.on("pageerror", (error) => errors.push(error.message));
  await desktop.goto(url, { waitUntil: "domcontentloaded" });
  await desktop
    .locator(shell + '[data-map-ready="true"]')
    .waitFor({ timeout: 45000 });
  const comparison = desktop.waitForResponse(
    (response) =>
      response.url().endsWith("/api/compare") &&
      response.request().method() === "POST",
    { timeout: 120000 },
  );
  await desktop.getByRole("button", { name: "Compare routes" }).click();
  const response = await comparison;
  assert.equal(response.status(), 200);
  const live = await response.json();
  await desktop
    .getByRole("button", { name: "Fit routes" })
    .waitFor({ timeout: 120000 });
  await desktop.waitForTimeout(800);
  const p = await mapPosition(desktop);
  const fitZoom = await zoom(desktop);
  const fitCenter = await center(desktop);
  const pageY = await desktop.evaluate(() => window.scrollY);
  const selectMapRoute = (letter: string) =>
    desktop.getByRole("button", { name: "Select map route " + letter });
  await selectMapRoute("B").click();
  assert.equal(await selectMapRoute("B").getAttribute("aria-pressed"), "true");
  assert.equal(
    await desktop.locator(".route-card.active .route-top strong").textContent(),
    "Route B",
  );
  await selectMapRoute("C").focus();
  await desktop.keyboard.press("Enter");
  assert.equal(await selectMapRoute("C").getAttribute("aria-pressed"), "true");
  await selectMapRoute("A").click();
  await desktop.waitForTimeout(500);
  // Compute screen-space locations from the current unrotated Mercator camera.
  // Choose a genuinely separated segment of an inactive route and click 8px off it.
  const rect = await desktop.locator(canvas).boundingBox();
  assert.ok(rect && fitCenter);
  const [cx, cy] = JSON.parse(fitCenter);
  const world = 512 * 2 ** fitZoom;
  const mercatorY = (lat: number) =>
    (1 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / Math.PI) / 2;
  const project = ([lon, lat]: number[]) => ({
    x: rect.width / 2 + ((lon - cx) / 360) * world,
    y: rect.height / 2 + (mercatorY(lat) - mercatorY(cy)) * world,
  });
  const lines = live.routes.map((r: any) => r.geometry.map(project));
  const distance = (
    p: { x: number; y: number },
    line: { x: number; y: number }[],
  ) => {
    let best = Infinity;
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1],
        b = line[i],
        dx = b.x - a.x,
        dy = b.y - a.y;
      const t = Math.max(
        0,
        Math.min(
          1,
          ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1),
        ),
      );
      best = Math.min(best, Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy));
    }
    return best;
  };
  let hit: { x: number; y: number; id: number } | undefined;
  for (const id of [1, 2]) {
    for (const q of lines[id]) {
      if (
        q.x < 30 ||
        q.x > rect.width - 40 ||
        q.y < 100 ||
        q.y > rect.height - 25
      )
        continue;
      const shifted = { x: q.x + 8, y: q.y };
      if (
        distance(shifted, lines[id]) < 12 &&
        lines.every(
          (l: any, i: number) => i === id || distance(shifted, l) > 24,
        )
      ) {
        hit = { ...shifted, id };
        break;
      }
    }
    if (hit) break;
  }
  assert.ok(hit, "Expected a separated alternative segment");
  await desktop.mouse.click(rect.x + hit.x, rect.y + hit.y);
  await desktop.waitForFunction(
    (id) =>
      document.querySelector(".route-card.active .route-top strong")
        ?.textContent ===
      "Route " + String.fromCharCode(65 + id),
    hit.id,
  );
  console.log("IN-MAP ROUTE SWITCH / KEYBOARD / EXPANDED LINE TARGET PASS");

  await desktop.mouse.move(p.x, p.y);
  await desktop.mouse.wheel(0, -480);
  await waitZoom(desktop, fitZoom, 1);
  assert.equal(await desktop.evaluate(() => window.scrollY), pageY);
  const zoomed = await zoom(desktop);
  await desktop.mouse.wheel(0, 480);
  await waitZoom(desktop, zoomed, -1);

  const beforeDouble = await zoom(desktop);
  await desktop.mouse.dblclick(p.x, p.y);
  await waitZoom(desktop, beforeDouble, 1);

  const beforePan = await center(desktop);
  await desktop.mouse.move(p.x, p.y);
  await desktop.mouse.down();
  await desktop.mouse.move(p.x + 100, p.y + 50, { steps: 10 });
  await desktop.mouse.up();
  await desktop.waitForFunction(
    (previous) =>
      document.querySelector<HTMLElement>(".map-shell")?.dataset.mapCenter !==
      previous,
    beforePan,
  );

  await desktop.locator(canvas).focus();
  const beforeKey = await zoom(desktop);
  await desktop.keyboard.press("Equal");
  await waitZoom(desktop, beforeKey, 1);

  await desktop.getByRole("button", { name: "Fit routes" }).click();
  await desktop.waitForFunction(
    ({ fitZoom, fitCenter }) =>
      Math.abs(
        Number(
          document.querySelector<HTMLElement>(".map-shell")?.dataset.mapZoom,
        ) - fitZoom,
      ) < 0.02 &&
      document.querySelector<HTMLElement>(".map-shell")?.dataset.mapCenter ===
        fitCenter,
    { fitZoom, fitCenter },
  );

  await desktop.locator(".maplibregl-ctrl-fullscreen").click();
  await desktop.waitForFunction(
    () =>
      !!document.fullscreenElement ||
      !!document.querySelector(".maplibregl-pseudo-fullscreen"),
  );
  await desktop.waitForFunction(
    () =>
      (document.querySelector(".maplibregl-canvas")?.getBoundingClientRect()
        .height ?? 0) >= 900,
    undefined,
    { timeout: 10000 },
  );
  await desktop.screenshot({ path: "qa-artifacts/map-fullscreen.png" });
  await desktop.locator(".maplibregl-ctrl-shrink").click();
  await desktop.waitForFunction(
    () =>
      !document.fullscreenElement &&
      !document.querySelector(".maplibregl-pseudo-fullscreen"),
  );
  await desktop.screenshot({ path: "qa-artifacts/map-gestures.png" });
  assert.deepEqual(errors, []);
  console.log(
    "DESKTOP WHEEL BOTH DIRECTIONS / PAN / DOUBLE-CLICK / KEYBOARD / FIT ROUTES / FULLSCREEN PASS",
  );

  const mobile = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 1,
    reducedMotion: "reduce",
  });
  await mobile.goto(url, { waitUntil: "domcontentloaded" });
  await mobile
    .locator(shell + '[data-map-ready="true"]')
    .waitFor({ timeout: 45000 });
  const q = await mapPosition(mobile);
  const session = await mobile.context().newCDPSession(mobile);
  const startZoom = await zoom(mobile);
  const initialScroll = await mobile.evaluate(() => window.scrollY);
  const points = (distance: number) => [
    { x: q.x - distance, y: q.y, id: 1 },
    { x: q.x + distance, y: q.y, id: 2 },
  ];
  await session.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: points(30),
  });
  for (let i = 1; i <= 8; i++) {
    await session.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: points(30 + i * 8),
    });
    await mobile.waitForTimeout(35);
  }
  await session.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  await waitZoom(mobile, startZoom, 1);
  assert.ok(
    Math.abs((await mobile.evaluate(() => window.scrollY)) - initialScroll) < 3,
  );
  const r = await mapPosition(mobile);
  const scrollStart = await mobile.evaluate(() => window.scrollY);
  const singleStart = await zoom(mobile);
  await session.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x: r.x, y: r.y + 45, id: 1 }],
  });
  for (let i = 1; i <= 8; i++) {
    await session.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: r.x, y: r.y + 45 - i * 15, id: 1 }],
    });
    await mobile.waitForTimeout(35);
  }
  await session.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  await mobile.waitForFunction((y) => window.scrollY > y + 30, scrollStart);
  assert.equal(await zoom(mobile), singleStart);
  console.log("MOBILE PINCH ZOOM / ONE-FINGER DOCUMENT SCROLL PASS");
  await mobile.screenshot({ path: "qa-artifacts/map-mobile-gestures.png" });
} finally {
  await browser.close();
}
