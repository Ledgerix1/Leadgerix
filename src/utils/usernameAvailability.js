import { normalizeOrganisationUsername } from "../../supabase/functions/_shared/userProfile.js";

export function usernameInputState(value, { currentUsername = "", enabled = true } = {}) {
  const username = String(value ?? "").trim().toLowerCase();
  const current = String(currentUsername ?? "").trim().toLowerCase();
  if (!enabled) return { username: "", status: "empty", message: "Enter a username to check availability." };
  if (!username) return { username, status: "empty", message: "Enter a username to check availability." };
  if (username === current && current) return { username, status: "current", message: "Current username." };
  if (normalizeOrganisationUsername(username) !== username) return { username, status: "invalid", message: "Enter a valid username." };
  return { username, status: "checking", message: "Checking availability..." };
}

export function usernameResponseState(response) {
  if (typeof response?.available !== "boolean") return usernameErrorState();
  return response.available
    ? { status: "available", message: "Username is available." }
    : { status: "unavailable", message: "Username is already taken." };
}

export function usernameErrorState() {
  return { status: "error", message: "Unable to check availability. Please try again." };
}

export function createLatestRequestGate() {
  let version = 0;
  return {
    begin() { version += 1; return version; },
    isLatest(requestVersion) { return requestVersion === version; },
    cancel(requestVersion) { if (requestVersion === version) version += 1; },
  };
}
