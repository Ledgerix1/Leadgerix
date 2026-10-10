import { requestApi } from "./api";

export function loadInventory() {
  return requestApi("/inventory");
}

export function createPart(part) {
  return requestApi("/parts", { method: "POST", body: part });
}

export function updatePart(id, part) {
  return requestApi(`/parts/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: part,
  });
}

export function deletePart(id) {
  return requestApi(`/parts/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export function importParts(parts) {
  return requestApi("/parts/import", { method: "POST", body: { parts } });
}

export function createRecord(record) {
  return requestApi("/records", { method: "POST", body: record });
}

export function updateRecord(id, patch) {
  return requestApi(`/records/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: patch,
  });
}

export function deleteRecord(id) {
  return requestApi(`/records/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export function restoreBackup(backup) {
  return requestApi("/backup/restore", { method: "POST", body: backup });
}
