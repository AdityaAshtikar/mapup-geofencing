import assert from "node:assert/strict";
import test from "node:test";
import { formatLocalTimestamp } from "./formatTimestamp.mjs";

test("formats the actual timestamp with seconds in the requested local timezone", () => {
  const value = "2026-11-12T10:15:37Z";
  const shown = formatLocalTimestamp(value, "en-US", "America/Los_Angeles");
  const expected = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "medium", timeZone: "America/Los_Angeles" }).format(new Date(value));
  assert.equal(shown, expected);
  assert.match(shown, /:37/);
  assert.notEqual(shown, formatLocalTimestamp("2026-11-12T10:15:04Z", "en-US", "America/Los_Angeles"));
});

test("leaves invalid timestamp strings readable", () => {
  assert.equal(formatLocalTimestamp("unknown timestamp"), "unknown timestamp");
});
