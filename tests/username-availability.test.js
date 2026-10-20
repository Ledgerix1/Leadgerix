import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createLatestRequestGate,
  usernameErrorState,
  usernameInputState,
  usernameResponseState,
} from "../src/utils/usernameAvailability.js";

test("organisation-code availability messages cover empty, invalid, current, and checking values", () => {
  assert.equal(usernameInputState("").message, "Enter an organisation code.");
  assert.equal(usernameInputState("bad name").message, "Enter a valid organisation code.");
  assert.deepEqual(usernameInputState("Shop-01", { currentUsername: "shop-01" }), {
    username: "shop-01", status: "current", message: "Current organisation code.",
  });
  assert.deepEqual(usernameInputState("shop-01"), {
    username: "shop-01", status: "checking", message: "Checking availability...",
  });
});

test("only a boolean backend response can mark an organisation code available or unavailable", () => {
  assert.deepEqual(usernameResponseState({ available: true }), { status: "available", message: "Organisation code is available." });
  assert.deepEqual(usernameResponseState({ available: false }), { status: "unavailable", message: "This organisation code is already registered." });
  assert.deepEqual(usernameResponseState({}), usernameErrorState());
  assert.equal(usernameErrorState().message, "Unable to check availability. Please try again.");
});

test("a delayed response from an older username check is stale", () => {
  const gate = createLatestRequestGate();
  const olderRequest = gate.begin();
  const latestRequest = gate.begin();
  assert.equal(gate.isLatest(olderRequest), false);
  assert.equal(gate.isLatest(latestRequest), true);
  gate.cancel(latestRequest);
  assert.equal(gate.isLatest(latestRequest), false);
});
