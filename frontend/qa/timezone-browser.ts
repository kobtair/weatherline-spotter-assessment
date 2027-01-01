import { chromium } from "playwright";
import assert from "node:assert/strict";
import { stamp } from "../src/domain";

const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.QA_CHROMIUM,
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
const page = await browser.newPage({
  timezoneId: "Asia/Karachi",
  viewport: { width: 1440, height: 1000 },
});
const errors: string[] = [];
page.on("pageerror", (error) => errors.push(error.message));
try {
  await page.goto(process.env.QA_URL || "http://127.0.0.1:5174/", {
    waitUntil: "domcontentloaded",
  });
  assert.equal(
    await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone),
    "Asia/Karachi",
  );
  await page
    .getByText("Now to +48 hours", { exact: false })
    .filter({ hasText: "America/Chicago" })
    .waitFor();
  const departure = page.locator("#departure");
  const chicagoWall = await departure.innerText();
  async function choose(label: string, q: string, match: RegExp) {
    await page.locator("#" + label.toLowerCase()).click();
    await page.getByLabel("Search " + label.toLowerCase() + " cities").fill(q);
    await page
      .getByRole("option", { name: match })
      .first()
      .click({ timeout: 30000 });
  }
  await choose("Origin", "Los Angeles", /Los Angeles, California/);
  await page
    .getByText("Now to +48 hours", { exact: false })
    .filter({ hasText: "America/Los_Angeles" })
    .waitFor();
  assert.notEqual(await departure.innerText(), chicagoWall);
  await choose("Destination", "San Diego", /San Diego, California/);
  const response = page.waitForResponse(
    (r) => r.url().endsWith("/api/compare") && r.request().method() === "POST",
    { timeout: 120000 },
  );
  await page.getByRole("button", { name: "Compare routes" }).click();
  const live = await response;
  assert.equal(live.status(), 200);
  const sent = live.request().postDataJSON();
  assert.ok(
    Math.abs(Date.parse(sent.departure) - Date.now() - 15 * 60000) < 2 * 60000,
  );
  const data = await live.json();
  await page.locator(".route-card").first().waitFor();
  const zone = "America/Los_Angeles";
  assert.ok(
    (await page.locator(".trip-context").innerText()).includes(
      stamp(sent.departure, zone),
    ),
  );
  assert.ok(
    (await page.locator("tbody tr").first().innerText()).includes(
      stamp(
        data.routes.find(
          (r: any) => r.id === (data.recommended_id ?? data.routes[0].id),
        ).checkpoints[0].eta,
        zone,
      ),
    ),
  );
  const previous = await page.locator(".trip-context").innerText();
  await choose("Origin", "Chicago", /Chicago, Illinois/);
  assert.ok(
    (await page.locator(".trip-context").innerText()).includes(
      stamp(sent.departure, zone),
    ),
  );
  assert.ok(previous.includes("PST"));
  assert.deepEqual(errors, []);
  console.log(
    "PAKISTAN BROWSER / CHICAGO TO PACIFIC / UTC REQUEST / ORIGIN ETA / STALE RESULT ZONE PASS",
  );
} finally {
  await browser.close();
}
