import { expect, test } from "bun:test";
import { departureInstant, wallTime, stamp } from "../src/domain";

test("origin wall-clock time is independent of browser time", () => {
  const instant = departureInstant("2027-01-01T14:00", "America/Los_Angeles");
  expect(new Date(instant).toISOString()).toBe("2027-01-01T22:00:00.000Z");
  expect(wallTime(instant, "America/Chicago")).toBe("2027-01-01T16:00");
  expect(
    stamp(new Date(instant).toISOString(), "America/Los_Angeles"),
  ).toContain("2:00 PM PST");
});

test("summer daylight saving and Arizona fixed offset", () => {
  expect(
    new Date(
      departureInstant("2027-07-01T14:00", "America/Los_Angeles"),
    ).toISOString(),
  ).toBe("2027-07-01T21:00:00.000Z");
  expect(
    new Date(
      departureInstant("2027-07-01T14:00", "America/Phoenix"),
    ).toISOString(),
  ).toBe("2027-07-01T21:00:00.000Z");
});

test("reject gaps, folds, invalid dates and invalid zones", () => {
  expect(departureInstant("2027-03-14T02:30", "America/Los_Angeles")).toBeNaN();
  expect(departureInstant("2027-11-07T01:30", "America/Los_Angeles")).toBeNaN();
  expect(departureInstant("2027-02-30T02:00", "America/Los_Angeles")).toBeNaN();
  expect(departureInstant("2027-01-01T14:00", "invalid/zone")).toBeNaN();
});
