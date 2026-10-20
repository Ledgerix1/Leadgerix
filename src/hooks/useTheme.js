import { useCallback, useEffect, useState } from "react";
import { THEMES } from "../data/constants";

export const THEME_STORAGE_KEY = "ledgerix-theme-override";

function getSavedThemeOverride() {
  if (typeof window === "undefined") return null;
  try {
    const savedTheme = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (savedTheme === "LIGHT" || savedTheme === "DARK") return savedTheme;
  } catch {
    // Storage can be unavailable in private browsing contexts; follow the browser preference.
  }
  return null;
}

function getSystemTheme() {
  if (typeof window === "undefined") return "LIGHT";
  return window.matchMedia?.("(prefers-color-scheme: dark)")?.matches ? "DARK" : "LIGHT";
}

export default function useTheme() {
  const [themeOverride, setThemeOverride] = useState(getSavedThemeOverride);
  const [systemTheme, setSystemTheme] = useState(getSystemTheme);
  const themeName = themeOverride ?? systemTheme;
  const theme = THEMES[themeName];
  const setThemeName = useCallback((nextTheme) => {
    if (nextTheme !== "LIGHT" && nextTheme !== "DARK") return;
    setThemeOverride(nextTheme);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, nextTheme);
    } catch {
      // The current session still keeps the selected theme when storage is unavailable.
    }
  }, []);
  const toggleTheme = useCallback(() => {
    setThemeName(themeName === "LIGHT" ? "DARK" : "LIGHT");
  }, [setThemeName, themeName]);

  useEffect(() => {
    const mediaQuery = window.matchMedia?.("(prefers-color-scheme: dark)");
    if (!mediaQuery) return undefined;

    const updateSystemTheme = (event) => setSystemTheme(event.matches ? "DARK" : "LIGHT");
    if (mediaQuery.addEventListener) {
      mediaQuery.addEventListener("change", updateSystemTheme);
      return () => mediaQuery.removeEventListener("change", updateSystemTheme);
    }
    mediaQuery.addListener?.(updateSystemTheme);
    return () => mediaQuery.removeListener?.(updateSystemTheme);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = themeName;
    document.documentElement.style.colorScheme = themeName === "DARK" ? "dark" : "light";
    const themeColorMeta = document.querySelector('meta[name="theme-color"]');
    if (themeColorMeta) themeColorMeta.content = themeName === "DARK" ? "#191619" : "#eeeeee";
  }, [themeName]);

  return { themeName, setThemeName, theme, toggleTheme };
}
