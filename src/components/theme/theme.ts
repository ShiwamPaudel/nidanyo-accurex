export const THEMES = ["light", "dark", "system"] as const;
export type Theme = (typeof THEMES)[number];

const DARK_QUERY = "(prefers-color-scheme: dark)";

/** Runs in the page before anything is painted, so a dark screen never flashes white. */
export const themeScript = (theme: Theme) =>
  `document.documentElement.classList.toggle("dark",${theme === "system" ? `matchMedia("${DARK_QUERY}").matches` : theme === "dark"})`;

/** Puts the theme on the page and, for "system", follows the device. Returns the clean-up. */
export function applyTheme(theme: Theme): () => void {
  const media = window.matchMedia(DARK_QUERY);
  const paint = () => document.documentElement.classList.toggle("dark", theme === "dark" || (theme === "system" && media.matches));
  paint();
  media.addEventListener("change", paint);
  return () => media.removeEventListener("change", paint);
}
