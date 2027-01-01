import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";

const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.QA_CHROMIUM,
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
const page = await browser.newPage({
  viewport: { width: 1440, height: 1000 },
  deviceScaleFactor: 1,
});
const errors: string[] = [];
page.on("pageerror", (e) => errors.push(e.message));
const logs: string[] = [];
page.on("console", (m) => {
  if (m.type() === "error") logs.push(m.text());
});
await mkdir("qa-artifacts", { recursive: true });
try {
  const url = process.env.QA_URL || "http://127.0.0.1:5174/";
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Compare routes" }).waitFor();
  await page.evaluate(() => document.fonts.ready);
  assert.equal(
    await page.evaluate(() => document.fonts.check('400 13px "IBM Plex Sans"')),
    true,
  );
  const toolbar = page.locator(".app-toolbar");
  await toolbar.getByText("Not yet checked").waitFor();
  assert.equal(
    await toolbar.evaluate((el) => getComputedStyle(el).backgroundColor),
    "rgb(255, 255, 255)",
  );
  assert.ok((await toolbar.boundingBox())!.height <= 60);
  await page.screenshot({ path: "qa-artifacts/toolbar-desktop.png" });
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(
    await toolbar.getByRole("link", { name: "Open-Meteo" }).isVisible(),
    true,
  );
  assert.ok(
    await toolbar.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
  );
  await page.screenshot({ path: "qa-artifacts/toolbar-mobile.png" });
  await page.setViewportSize({ width: 1440, height: 1000 });
  console.log("COMPACT WHITE TOOLBAR / SOURCE / MOBILE FIT PASS");
  // Short desktop window must use document scroll, never a clipping planner scrollport.
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.locator(".aside-footer").scrollIntoViewIfNeeded();
  const planner = await page.locator("aside").evaluate((el) => ({
    scrollHeight: el.scrollHeight,
    clientHeight: el.clientHeight,
    overflow: getComputedStyle(el).overflowY,
    scrollTop: el.scrollTop,
    footerBottom: el.querySelector(".aside-footer")!.getBoundingClientRect()
      .bottom,
  }));
  assert.ok(planner.scrollHeight <= planner.clientHeight + 1);
  assert.equal(planner.overflow, "visible");
  assert.equal(planner.scrollTop, 0);
  assert.ok(planner.footerBottom <= 720);
  await page.evaluate(() => window.scrollTo(0, 0));
  const action = await page
    .getByRole("button", { name: "Compare routes" })
    .boundingBox();
  assert.ok(
    action && action.y + action.height <= 720,
    "Compare action should fit a 720px-tall desktop window",
  );
  await page.screenshot({
    path: "qa-artifacts/short-desktop.png",
    fullPage: false,
  });
  await page.setViewportSize({ width: 1440, height: 1000 });
  console.log("SELF-HOSTED FONT / SINGLE DOCUMENT SCROLL / SHORT WINDOW PASS");
  assert.equal(
    await page.locator(".mantine-Slider-thumb").getAttribute("data-disabled"),
    "true",
  );
  await page.getByLabel("Cargo weight").fill("-1");
  await page.getByRole("button", { name: "Compare routes" }).click();
  await page.getByText("Enter a load from 0 to 100,000 lb.").waitFor();
  assert.equal(
    await page.getByLabel("Cargo weight").getAttribute("aria-invalid"),
    "true",
  );
  await page.getByRole("button", { name: "Reset example" }).click();
  await page.locator("#origin").click();
  await page
    .getByRole("option", { name: "Chicago, Illinois, US", exact: true })
    .waitFor();
  await page
    .getByRole("option", { name: "Columbus, Ohio, US", exact: true })
    .waitFor();
  await page.screenshot({ path: "qa-artifacts/city-default.png" });
  await page
    .getByRole("option", { name: "Indianapolis, Indiana, US", exact: true })
    .click();
  assert.match(await page.locator("#origin").innerText(), /Indianapolis/);
  await page.getByRole("button", { name: "Compare routes" }).click();
  await page.getByText("Choose a different city from the origin.").waitFor();
  await page.getByRole("button", { name: "Reset example" }).click();
  await page.locator("#origin").click();
  await page.getByRole("button", { name: "Clear selected city" }).click();
  await page.getByRole("button", { name: "Compare routes" }).click();
  await page.getByText("Select an origin from the US city matches.").waitFor();
  await page.getByRole("button", { name: "Reset example" }).click();
  await page.waitForFunction(() =>
    document.getElementById("origin")!.textContent!.includes("Chicago"),
  );
  assert.match(await page.locator("#origin").innerText(), /Chicago/);
  await page.locator("#origin").click();
  await page.getByLabel("Search origin cities").fill("x");
  await page.keyboard.press("Escape");
  assert.match(await page.locator("#origin").innerText(), /Chicago/);
  const departure = page.locator("#departure");
  async function checkCalendar(width: number, height: number) {
    await page.setViewportSize({ width, height });
    await departure.click();
    const calendar = page.locator("#departure-dropdown");
    await calendar.waitFor();
    await page.waitForTimeout(300);
    const layout = await calendar.evaluate((el) => {
      const b = el.getBoundingClientRect();
      const weekdays = [...el.querySelectorAll("thead th")].map(
        (cell) => cell.getBoundingClientRect().left,
      );
      return {
        width: b.width,
        left: b.left,
        right: b.right,
        top: b.top,
        bottom: b.bottom,
        weekdays,
      };
    });
    assert.ok(layout.width < 350 && layout.left >= 0 && layout.right <= width);
    assert.ok(layout.top >= 0 && layout.bottom <= height);
    assert.equal(layout.weekdays.length, 7);
    assert.ok(
      layout.weekdays.every(
        (left, i) => !i || left > layout.weekdays[i - 1] + 15,
      ),
    );
    assert.ok(
      (await calendar.locator(".mantine-DateTimePicker-day:disabled").count()) >
        0,
    );
    await page.screenshot({ path: "qa-artifacts/calendar-" + width + ".png" });
    await page.keyboard.press("Escape");
    await calendar.waitFor({ state: "hidden" });
  }
  await checkCalendar(1914, 519);
  await checkCalendar(390, 844);
  await page.setViewportSize({ width: 1440, height: 1000 });
  const originalDate = await departure.innerText();
  await departure.click();
  const dateDropdown = page.locator("#departure-dropdown");
  await dateDropdown
    .locator(".mantine-DateTimePicker-day:not(:disabled)")
    .nth(1)
    .click();
  await page
    .getByRole("button", { name: "Apply departure date and time" })
    .click();
  await dateDropdown.waitFor({ state: "hidden" });
  assert.notEqual(await departure.innerText(), originalDate);
  console.log(
    "COMPACT CALENDAR / SEVEN VISIBLE COLUMNS / MOBILE / DATE SELECTION PASS",
  );
  await page.getByRole("button", { name: "Clear departure" }).click();
  await page.getByRole("button", { name: "Compare routes" }).click();
  await page
    .getByText("Choose a departure from now through the next 48 hours.")
    .waitFor();
  await page.getByRole("button", { name: "Reset example" }).click();
  console.log(
    "INITIAL STATE / WEIGHT / UNSELECTED CITY / DATE CONSTRAINTS PASS",
  );
  const responsePromise = page.waitForResponse(
    (r) => r.url().endsWith("/api/compare") && r.request().method() === "POST",
    { timeout: 120000 },
  );
  const start = Date.now();
  await page.getByRole("button", { name: "Compare routes" }).click();
  const resp = await responsePromise;
  assert.equal(resp.status(), 200);
  const live = await resp.json();
  await toolbar.locator("time").waitFor();
  assert.match(await toolbar.locator("time").innerText(), /\d{2}:\d{2} UTC/);
  assert.ok(
    Date.now() -
      Date.parse((await toolbar.locator("time").getAttribute("datetime"))!) <
      60_000,
  );
  await page.locator(".route-card").first().waitFor({ timeout: 120000 });
  console.log("LIVE REQUEST MS", Date.now() - start);
  assert.equal(await page.locator(".route-card").count(), 3);
  assert.equal(await page.locator(".recommended").count(), 1);
  assert.equal(
    await page.locator("tbody tr").count(),
    live.routes[live.recommended_id].checkpoints.length,
  );
  assert.equal(
    new Set(live.routes.map((r: any) => JSON.stringify(r.geometry))).size,
    3,
  );
  for (const r of live.routes) {
    assert.equal(r.summary.unknown_miles, 0);
    assert.equal(r.checkpoints[0].mile, 0);
    assert.equal(r.checkpoints.at(-1).mile, r.miles);
    assert.ok(
      Math.abs(
        r.segments.reduce((s: number, x: any) => s + x.miles, 0) - r.miles,
      ) < 0.001,
    );
    assert.ok(
      Math.abs(
        (Date.parse(r.checkpoints.at(-1).eta) -
          Date.parse(r.checkpoints[0].eta)) /
          1000 -
          r.duration_seconds,
      ) < 0.002,
    );
  }
  console.log(
    "LIVE THREE DISTINCT ROUTES / CHECKPOINTS / EXACT ENDPOINT ETA PASS",
  );
  await page
    .locator('.map-shell[data-map-ready="true"]')
    .waitFor({ timeout: 45000 });
  // The user must be able to change a trip when viewing checkpoints, without a nested scrollbar.
  for (const viewport of [
    { width: 1440, height: 1000 },
    { width: 1280, height: 720 },
  ]) {
    await page.setViewportSize(viewport);
    await page.waitForFunction(
      () =>
        document
          .querySelector(".planner-panel")
          ?.getAttribute("data-sticky") === "true",
    );
    await page.evaluate(() =>
      window.scrollTo(0, document.documentElement.scrollHeight),
    );
    const position = await page.locator(".planner-panel").evaluate((el) => ({
      origin: el.querySelector("#origin")!.getBoundingClientRect().top,
      action: el.querySelector(".compare-action")!.getBoundingClientRect()
        .bottom,
      mode: getComputedStyle(el).position,
      overflow: getComputedStyle(el).overflowY,
      scrollTop: el.scrollTop,
      scrollY: window.scrollY,
      height: window.innerHeight,
    }));
    assert.ok(position.scrollY > 100, "Results must actually scroll");
    assert.equal(position.mode, "sticky");
    assert.equal(position.overflow, "visible");
    assert.equal(position.scrollTop, 0);
    assert.ok(
      position.origin >= 0 && position.action <= position.height,
      JSON.stringify(position),
    );
    await page.screenshot({
      path: "qa-artifacts/sticky-" + viewport.height + ".png",
    });
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.evaluate(() => window.scrollTo(0, 0));
  console.log("STICKY PLANNER / VISIBLE FIELDS AT CHECKPOINTS PASS");
  await page.waitForTimeout(3000);
  assert.equal(await page.locator(".maplibregl-canvas").count(), 1);
  assert.equal(await page.locator(".map-error").count(), 0);
  await page.screenshot({
    path: "qa-artifacts/desktop-live.png",
    fullPage: true,
  });
  await page.getByLabel("Cargo weight").fill("41000");
  await page.getByText("Inputs changed · previous results").waitFor();
  await page.getByRole("button", { name: "Recompare routes" }).waitFor();
  await page.getByLabel("Cargo weight").fill("32000");
  await page.getByText("Compared trip", { exact: true }).waitFor();
  assert.equal(
    await page.getByRole("slider", { name: "Forecast hour" }).isEnabled(),
    true,
  );
  console.log("STALE-RESULT WARNING AND RECOVERY PASS");
  await page.locator(".route-card").nth(1).click();
  assert.equal(
    await page.locator(".route-card.active .route-top strong").textContent(),
    "Route B",
  );
  await page.getByRole("slider", { name: "Forecast hour" }).press("End");
  assert.match(await page.locator(".time-value").innerText(), /\+48h/);
  await page.getByRole("button", { name: "Inspect mile 0.0" }).focus();
  await page.keyboard.press("Enter");
  assert.equal(await page.locator(".checkpoint-overlay").count(), 1);
  await page
    .getByRole("button", { name: "Close checkpoint", exact: true })
    .click();
  assert.equal(await page.locator(".checkpoint-overlay").count(), 0);
  console.log(
    "MAP / ROUTE SELECTION / FORECAST SCRUBBER / CHECKPOINT DETAIL PASS",
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(600);
  await page.screenshot({
    path: "qa-artifacts/mobile-live.png",
    fullPage: true,
  });
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth > innerWidth,
    ),
    false,
  );
  assert.equal(
    await page
      .locator("aside")
      .evaluate((el) => el.scrollHeight > el.clientHeight + 1),
    false,
  );
  await page.locator("#origin").click();
  await page
    .getByRole("option", { name: "Chicago, Illinois, US", exact: true })
    .waitFor();
  const menu = page.getByRole("option", {
    name: "Chicago, Illinois, US",
    exact: true,
  });
  const mobileBounds = await menu.boundingBox();
  assert.ok(
    mobileBounds &&
      mobileBounds.x >= 0 &&
      mobileBounds.x + mobileBounds.width <= 390,
  );
  await page.screenshot({ path: "qa-artifacts/city-mobile.png" });
  await page.keyboard.press("Escape");
  console.log("MOBILE NO PAGE OVERFLOW OR NESTED PLANNER SCROLL PASS");
  // Explicitly simulated provider failure: no change to the real source data.
  await page.route("**/api/compare", (r) =>
    r.fulfill({
      status: 503,
      json: { error: "Forecast unavailable. Try again shortly." },
    }),
  );
  await page.getByRole("button", { name: "Compare routes" }).click();
  await page
    .getByText("Forecast unavailable. Try again shortly.", { exact: false })
    .waitFor();
  console.log("SIMULATED PROVIDER FAILURE PASS");
  await page.unroute("**/api/compare");
  const blocked = structuredClone(live);
  blocked.recommended_id = null;
  blocked.routes = blocked.routes.slice(0, 2);
  blocked.warning = "Routing service returned 2 distinct routes.";
  for (const r of blocked.routes) {
    r.summary.eligible = false;
    r.summary.no_travel_miles = r.miles;
    r.segments.forEach((s: any) => (s.risk = "NO_TRAVEL"));
    r.checkpoints.forEach((p: any) => {
      p.risk = "NO_TRAVEL";
      p.reasons = ["Wind exceeds travel threshold"];
      p.weather.wind_mph = 57;
    });
  }
  await page.route("**/api/compare", (r) =>
    r.fulfill({ status: 200, json: blocked }),
  );
  await page.getByRole("button", { name: "Compare routes" }).click();
  await page
    .getByText("No fully evaluated, safe route is available.", { exact: false })
    .waitFor();
  assert.equal(await page.locator(".recommended").count(), 0);
  assert.equal(await page.locator(".blocked-reason").count(), 2);
  assert.equal(await page.locator(".route-card").count(), 2);
  await page.getByText("Routing service returned 2 distinct routes.").waitFor();
  console.log("SIMULATED ALL NO-TRAVEL / FEWER ALTERNATIVES PASS");
  await page.unroute("**/api/compare");
  await page.locator("#origin").click();
  await page.getByLabel("Search origin cities").fill("Boston");
  await page
    .getByRole("option", { name: /Boston, Massachusetts/ })
    .waitFor({ timeout: 20000 });
  await page.getByRole("option", { name: /Boston, Massachusetts/ }).click();
  await page.waitForFunction(() =>
    document.getElementById("origin")!.textContent!.includes("Boston"),
  );
  assert.match(
    await page.locator("#origin").innerText(),
    /Boston, Massachusetts/,
  );
  const city = page.locator("#origin");
  await city.click();
  const search = page.getByLabel("Search origin cities");
  await search.fill("Boston");
  await page
    .getByRole("option", { name: /Boston, Massachusetts/ })
    .waitFor({ timeout: 20000 });
  await search.press("ArrowDown");
  await search.press("Enter");
  await page.waitForFunction(() =>
    document.getElementById("origin")!.textContent!.includes("Boston,"),
  );
  assert.equal(await city.getAttribute("aria-expanded"), "false");
  const sampling = page.getByRole("radio", { name: "25 mi" });
  await sampling.focus();
  await sampling.press("ArrowRight");
  assert.equal(
    await page.getByRole("radio", { name: "50 mi" }).isChecked(),
    true,
  );
  console.log("CITY AUTOCOMPLETE / KEYBOARD NAVIGATION / SAMPLING RADIO PASS");
  assert.deepEqual(errors, []);
  console.log("PAGE ERRORS NONE");
  console.log("EXPECTED CONSOLE LOGS", JSON.stringify(logs.slice(0, 6)));
} finally {
  await browser.close();
}
