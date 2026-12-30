import { useCallback, useEffect, useState } from "react";

export const STUDIO_THEME_STORAGE_KEY = "skill-studio.ui.theme-preference";

export type StudioThemePreference = "dark" | "light" | "system";
export type ResolvedStudioTheme = "dark" | "light";

export interface StudioThemeState {
  readonly preference: StudioThemePreference;
  readonly resolvedTheme: ResolvedStudioTheme;
  readonly setPreference: (next: StudioThemePreference) => void;
}

function isValidPreference(raw: string | null): raw is StudioThemePreference {
  return raw === "dark" || raw === "light" || raw === "system";
}

export function readStoredThemePreference(): StudioThemePreference {
  try {
    const raw = window.localStorage.getItem(STUDIO_THEME_STORAGE_KEY);
    if (isValidPreference(raw)) {
      return raw;
    }
  } catch {
    // Restricted storage environments fall back safely to default dark mode.
  }
  return "dark";
}

export function resolveStudioTheme(preference: StudioThemePreference): ResolvedStudioTheme {
  if (preference === "dark" || preference === "light") {
    return preference;
  }
  try {
    if (
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-color-scheme: light)").matches
    ) {
      return "light";
    }
  } catch {
    // Fallback to dark when media query probing is unavailable.
  }
  return "dark";
}

export function applyStudioThemeToDocument(
  preference: StudioThemePreference,
  resolvedTheme: ResolvedStudioTheme,
): void {
  if (typeof document === "undefined") {
    return;
  }
  const root = document.documentElement;
  root.dataset.theme = resolvedTheme;
  root.dataset.themePreference = preference;
  root.style.colorScheme = resolvedTheme;
}

export function initStudioThemeOnBoot(): {
  preference: StudioThemePreference;
  resolvedTheme: ResolvedStudioTheme;
} {
  const preference = readStoredThemePreference();
  const resolvedTheme = resolveStudioTheme(preference);
  applyStudioThemeToDocument(preference, resolvedTheme);
  return { preference, resolvedTheme };
}

export function useStudioTheme(): StudioThemeState {
  const [preference, setPreferenceState] = useState<StudioThemePreference>(() =>
    readStoredThemePreference(),
  );
  const [resolvedTheme, setResolvedTheme] = useState<ResolvedStudioTheme>(() =>
    resolveStudioTheme(readStoredThemePreference()),
  );

  const setPreference = useCallback((next: StudioThemePreference) => {
    const normalized: StudioThemePreference = isValidPreference(next) ? next : "dark";
    try {
      window.localStorage.setItem(STUDIO_THEME_STORAGE_KEY, normalized);
    } catch {
      // Ignore write failures while still applying live theme state.
    }
    const nextResolved = resolveStudioTheme(normalized);
    setPreferenceState(normalized);
    setResolvedTheme(nextResolved);
    applyStudioThemeToDocument(normalized, nextResolved);
  }, []);

  useEffect(() => {
    const nextResolved = resolveStudioTheme(preference);
    setResolvedTheme(nextResolved);
    applyStudioThemeToDocument(preference, nextResolved);

    if (preference !== "system" || typeof window.matchMedia !== "function") {
      return;
    }

    const mediaQuery = window.matchMedia("(prefers-color-scheme: light)");
    const handleChange = () => {
      const updated = mediaQuery.matches ? "light" : "dark";
      setResolvedTheme(updated);
      applyStudioThemeToDocument("system", updated);
    };

    mediaQuery.addEventListener("change", handleChange);
    return () => {
      mediaQuery.removeEventListener("change", handleChange);
    };
  }, [preference]);

  return { preference, resolvedTheme, setPreference };
}
