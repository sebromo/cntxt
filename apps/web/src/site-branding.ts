import type { SiteBrandingTheme } from "@cntxt/shared";

export const DEFAULT_INSTITUTION_BANNER_URL = "https://lh3.googleusercontent.com/d/1hUwddEefG1UiQgir6NPqTWfjC77BH8-H";

export const applySiteBrandingTheme = (theme: SiteBrandingTheme): void => {
  const root = document.documentElement;
  root.style.setProperty("--primary", theme.primary);
  root.style.setProperty("--page-background", theme.pageBackground);
  root.style.setProperty("--surface", theme.surface);
  root.style.setProperty("--text", theme.text);
  root.style.setProperty("--muted", theme.muted);
  root.style.setProperty("--border", theme.border);
};
