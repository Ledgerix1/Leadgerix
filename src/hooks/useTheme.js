import { useState } from "react";
import { THEMES } from "../data/constants";

export default function useTheme() {
  const [themeName, setThemeName] = useState("LIGHT");
  const theme = THEMES[themeName];
  const toggleTheme = () => setThemeName((current) => current === "LIGHT" ? "DARK" : "LIGHT");

  return { themeName, setThemeName, theme, toggleTheme };
}
