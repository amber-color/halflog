import test from "node:test";
import assert from "node:assert/strict";
import { moment } from "../src/dates.js";
import { imageType, withoutDetails } from "../src/media.js";

test("times", () => {
  assert.equal(new Date(moment("2026-12-23 00:30", "Asia/Tokyo")).toISOString(), "2026-12-22T15:30:00.000Z");
  for (const s of ["2026-02-30 10:00", "2026-13-01", "x", "2026-12-23 24:00"]) assert.equal(moment(s, "Asia/Tokyo"), null);
});
test("photo details are removed but not which way up it goes", () => {
  const exif = [69, 120, 105, 102, 0, 0, 73, 73, 42, 0, 8, 0, 0, 0, 1, 0, 0x12, 1, 3, 0, 1, 0, 0, 0, 6, 0, 0, 0, 0, 0, 0, 0, ...Buffer.from("GPS secret")];
  const jpg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 1, 2, 0xff, 0xe1, 0, exif.length + 2, ...exif, 0xff, 0xda, 0, 2, 9, 9, 0xff, 0xd9]);
  const out = withoutDetails(jpg.buffer);
  assert.ok(!Buffer.from(out).includes("GPS secret"));
  assert.equal(imageType(out.buffer)[0], "jpg");
  assert.equal(out[2 + 2 + 2 + 6 + 8 + 2 + 9], 6);
  assert.deepEqual([...out.slice(-6)], [9, 9, 0xff, 0xd9].length === 4 ? [0, 2, 9, 9, 0xff, 0xd9] : []);
  assert.deepEqual([...withoutDetails(out.buffer)], [...out]);
});
