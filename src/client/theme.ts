import { useCallback, useEffect, useLayoutEffect, useState } from "react";

export type ThemePreference = "system" | "light" | "dark";
export type ResolvedTheme = "light" | "dark";

export const THEME_STORAGE_KEY = "shinpoku-theme";

const THEME_COLORS: Record<ResolvedTheme, string> = {
  dark: "#0a0d12",
  light: "#f5f6fa",
};

export function isThemePreference(
  value: string | null
): value is ThemePreference {
  return value === "system" || value === "light" || value === "dark";
}

export function resolveTheme(
  preference: ThemePreference,
  systemPrefersDark: boolean
): ResolvedTheme {
  if (preference === "system") {
    return systemPrefersDark ? "dark" : "light";
  }
  return preference;
}

export function nextThemePreference(
  preference: ThemePreference
): ThemePreference {
  if (preference === "system") {
    return "light";
  }
  if (preference === "light") {
    return "dark";
  }
  return "system";
}

export function readStoredPreference(): ThemePreference {
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    return isThemePreference(stored) ? stored : "system";
  } catch {
    return "system";
  }
}

export function applyTheme(theme: ResolvedTheme): void {
  document.documentElement.dataset.theme = theme;
  const meta = document.querySelector<HTMLMetaElement>(
    'meta[name="theme-color"]'
  );
  if (meta) {
    meta.content = THEME_COLORS[theme];
  }
}

function subscribeToColorScheme(
  onChange: (prefersDark: boolean) => void
): () => void {
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  const handleChange = (event: MediaQueryListEvent) => onChange(event.matches);
  media.addEventListener("change", handleChange);
  return () => media.removeEventListener("change", handleChange);
}

export function useTheme() {
  const [preference, setPreference] =
    useState<ThemePreference>(readStoredPreference);
  const [systemPrefersDark, setSystemPrefersDark] = useState(
    () => window.matchMedia("(prefers-color-scheme: dark)").matches
  );

  useEffect(() => subscribeToColorScheme(setSystemPrefersDark), []);

  const resolved = resolveTheme(preference, systemPrefersDark);

  useLayoutEffect(() => {
    applyTheme(resolved);
  }, [resolved]);

  const cycle = useCallback(() => {
    setPreference((previous) => {
      const next = nextThemePreference(previous);
      try {
        if (next === "system") {
          window.localStorage.removeItem(THEME_STORAGE_KEY);
        } else {
          window.localStorage.setItem(THEME_STORAGE_KEY, next);
        }
      } catch {
        // localStorage bisa diblokir; preferensi tetap berlaku untuk sesi ini.
      }
      return next;
    });
  }, []);

  return { preference, resolved, cycle };
}
