export const THEMES = {
  LIGHT: { bg: "#f7faf7", panel: "#ffffff", border: "#dce8dc", text: "#0f1f0f", muted: "#4a5c4a", accent: "#059212", danger: "#dc2626", good: "#059212" },
  DARK:  { bg: "#141a15", panel: "#1c251d", border: "#344536", text: "#eaf3e9", muted: "#a5b7a4", accent: "#06d001", danger: "#dc2626", good: "#9bec00" },
};

const uid = () => Math.random().toString(36).slice(2, 10);

export const INITIAL_PARTS = [];

export const nowStamp = () => {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${p(d.getDate())}-${p(d.getMonth() + 1)}-${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
};

export const timestampValue = (value) => {
  const match = String(value || "").match(/^(\d{2})-(\d{2})-(\d{4})(?:\s+(\d{2}):(\d{2}):(\d{2}))?$/);
  if (match) return new Date(+match[3], +match[2] - 1, +match[1], +(match[4] || 0), +(match[5] || 0), +(match[6] || 0)).getTime();
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? 0 : parsed;
};

export const money = (v) => `₹${Number(v || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
export { uid };
