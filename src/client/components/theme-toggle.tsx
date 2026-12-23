import type { ThemePreference } from "../theme";
import { useTheme } from "../theme";

const LABELS: Record<ThemePreference, string> = {
  system: "Sistem",
  light: "Terang",
  dark: "Gelap",
};

const NEXT_LABELS: Record<ThemePreference, string> = {
  system: "Terang",
  light: "Gelap",
  dark: "Sistem",
};

export function ThemeToggle() {
  const { preference, cycle } = useTheme();

  return (
    <button
      aria-label={`Tema ${LABELS[preference]}. Ganti ke ${NEXT_LABELS[preference]}.`}
      className="theme-toggle"
      onClick={cycle}
      type="button"
    >
      <svg
        aria-hidden="true"
        fill="none"
        height="12"
        viewBox="0 0 12 12"
        width="12"
      >
        <circle cx="6" cy="6" r="5" stroke="currentColor" strokeWidth="1.3" />
        <path d="M6 1a5 5 0 0 0 0 10V1Z" fill="currentColor" />
      </svg>
      <span>{LABELS[preference]}</span>
    </button>
  );
}
