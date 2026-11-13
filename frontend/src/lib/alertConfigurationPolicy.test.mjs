import assert from "node:assert/strict";
import test from "node:test";
import { alertConfigurationPolicy } from "./alertConfigurationPolicy.mjs";

test("restricted geofences show the all-vehicle automatic alert policy", () => {
  const policy = alertConfigurationPolicy({ category: "restricted_zone" });
  assert.equal(policy.mode, "automatic");
  assert.match(policy.notice, /entry and exit alerts/i);
  assert.match(policy.notice, /all vehicles/i);
});

test("other geofence categories continue to use configurable alert rules", () => {
  assert.deepEqual(alertConfigurationPolicy({ category: "delivery_zone" }), { mode: "configurable", notice: "" });
  assert.deepEqual(alertConfigurationPolicy(undefined), { mode: "configurable", notice: "" });
});
