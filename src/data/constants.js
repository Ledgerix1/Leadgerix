export const THEMES = {
  LIGHT: {
    bg: "#eeeeee", panel: "#ffffff", border: "#e5dce0", text: "#262127", muted: "#71676d",
    accent: "#ff597b", primaryVivid: "#ff8e9e", primaryStrong: "#c92c55", primaryInk: "#3d1020",
    danger: "#c43e53", good: "#287454",
  },
  DARK: {
    bg: "#191619", panel: "#231e22", border: "#40353b", text: "#f4edf0", muted: "#c3b4bb",
    accent: "#ff7796", primaryVivid: "#ff9caf", primaryStrong: "#ff9caf", primaryInk: "#34111b",
    danger: "#f17882", good: "#7bc19b",
  },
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
