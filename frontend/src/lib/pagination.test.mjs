import assert from "node:assert/strict";
import test from "node:test";
import { pageItems, validPage } from "./pagination.mjs";

test("paginates five items and reports the visible range", () => {
  const result = pageItems(Array.from({ length: 12 }, (_, i) => i + 1), 1);
  assert.deepEqual(result.items, [1, 2, 3, 4, 5]);
  assert.deepEqual([result.start, result.end, result.total, result.pageCount], [1, 5, 12, 3]);
});

test("navigation respects first/last page boundaries and clamps after removals", () => {
  assert.equal(validPage(0, 12), 1);
  assert.equal(validPage(9, 12), 3);
  assert.deepEqual(pageItems([1, 2, 3], 3).items, [1, 2, 3]);
});

test("filtering paginates only the filtered results", () => {
  const filtered = ["entry-a", "exit-a", "entry-b", "entry-c", "exit-c", "entry-d", "entry-e", "exit-e", "entry-f"].filter((item) => item.startsWith("entry"));
  const result = pageItems(filtered, 2);
  assert.deepEqual(result.items, ["entry-f"]);
  assert.equal(result.total, 6);
});

test("new live alerts prepended to the feed appear first on page one", () => {
  const prior = Array.from({ length: 7 }, (_, i) => `old-${i}`);
  const incoming = ["new-live-event", ...prior];
  assert.deepEqual(pageItems(incoming, 1).items, ["new-live-event", "old-0", "old-1", "old-2", "old-3"]);
});
