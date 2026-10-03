export const THEMES = {
  LIGHT: { bg: "#f1efe9", panel: "#f8f6f1", border: "#e0dcd0", text: "#3a3835", muted: "#7c786f", accent: "#5e7a63", danger: "#a75d4f", good: "#5e7a63" },
  DARK:  { bg: "#20211f", panel: "#282a27", border: "#3a3c38", text: "#cfccc3", muted: "#8d8a80", accent: "#7f9c81", danger: "#c07b6a", good: "#7f9c81" },
};

const uid = () => Math.random().toString(36).slice(2, 10);

export const INITIAL_PARTS = [];

export const nowStamp = () => {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${p(d.getDate())}-${p(d.getMonth() + 1)}-${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
};

export const money = (v) => `₹${Number(v || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
export { uid };
