import { useEffect, useState } from "react";
import { THEMES } from "../data/constants";

export const THEME_STORAGE_KEY = "ledgerix-theme";

function getInitialTheme() {
  if (typeof window === "undefined") return "LIGHT";
  try {
    const savedTheme = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (savedTheme === "LIGHT" || savedTheme === "DARK") return savedTheme;
  } catch {
    // Storage can be unavailable in private browsing contexts; use system preference instead.
  }
  return window.matchMedia?.("(prefers-color-scheme: dark)")?.matches ? "DARK" : "LIGHT";
}

export default function useTheme() {
  const [themeName, setThemeName] = useState(getInitialTheme);
  const theme = THEMES[themeName];
  const toggleTheme = () => setThemeName((current) => current === "LIGHT" ? "DARK" : "LIGHT");

  useEffect(() => {
    document.documentElement.dataset.theme = themeName;
    document.documentElement.style.colorScheme = themeName === "DARK" ? "dark" : "light";
    const themeColorMeta = document.querySelector('meta[name="theme-color"]');
    if (themeColorMeta) themeColorMeta.content = themeName === "DARK" ? "#191619" : "#eeeeee";
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, themeName);
    } catch {
      // The current session still keeps the selected theme when storage is unavailable.
    }
  }, [themeName]);

  return { themeName, setThemeName, theme, toggleTheme };
}
