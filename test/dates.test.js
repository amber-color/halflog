import test from "node:test";
import assert from "node:assert/strict";
import { daysIn, local, startOfDay, weekday } from "../src/dates.js";

test("a day starts at local midnight, across zones, clock changes and year ends", () => {
  const iso = (...a) => new Date(startOfDay(...a)).toISOString();
  assert.equal(iso(2026, 12, 1, "Asia/Tokyo"), "2026-11-30T15:00:00.000Z");
  assert.equal(iso(2026, 13, 1, "Asia/Tokyo"), "2026-12-31T15:00:00.000Z");
  assert.equal(iso(2026, 4, 1, "Europe/Paris"), "2026-03-31T22:00:00.000Z");
  assert.equal(iso(2026, 11, 2, "America/New_York"), "2026-11-02T05:00:00.000Z");
  assert.equal(local(Date.parse("2026-12-23T15:30:00Z"), "Asia/Tokyo").day, 24);
});
test("month shape", () => {
  assert.equal(daysIn(2028, 2), 29);
  assert.equal(weekday(2026, 12, 23), 3);
});
