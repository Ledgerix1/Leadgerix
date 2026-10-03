import crypto from "node:crypto";

const events = [];

export function recordActivity({ userId, action, entityType, entityId, description, metadata = {} }) {
  const event = {
    id: crypto.randomUUID(),
    userId: userId || null,
    action,
    entityType,
    entityId: entityId || null,
    description,
    metadata,
    createdAt: new Date().toISOString(),
  };
  events.unshift(event);
  return event;
}

export function listActivity({ limit = 100 } = {}) {
  return events.slice(0, Math.min(Number(limit) || 100, 500));
}
