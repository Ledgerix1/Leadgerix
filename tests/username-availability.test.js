import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createLatestRequestGate,
  usernameErrorState,
  usernameInputState,
  usernameResponseState,
} from "../src/utils/usernameAvailability.js";

test("availability messages cover empty, invalid, current, and checking values", () => {
  assert.equal(usernameInputState("").message, "Enter a username to check availability.");
  assert.equal(usernameInputState("bad name").message, "Enter a valid username.");
  assert.deepEqual(usernameInputState("Shop-01", { currentUsername: "shop-01" }), {
    username: "shop-01", status: "current", message: "Current username.",
  });
  assert.deepEqual(usernameInputState("shop-01"), {
    username: "shop-01", status: "checking", message: "Checking availability...",
  });
});

test("only a boolean backend response can mark a username available or unavailable", () => {
  assert.deepEqual(usernameResponseState({ available: true }), { status: "available", message: "Username is available." });
  assert.deepEqual(usernameResponseState({ available: false }), { status: "unavailable", message: "Username is already taken." });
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
