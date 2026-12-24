import type { TutorChatContextDto } from "../../shared/chat";

const STORAGE_KEY = "shinpoku:tutor-context";

function isContext(value: unknown): value is TutorChatContextDto {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const record = value as Record<string, unknown>;
  return (
    typeof record.conceptTitle === "string" &&
    typeof record.lessonSummary === "string" &&
    typeof record.prompt === "string" &&
    typeof record.answer === "string" &&
    typeof record.feedback === "string"
  );
}

export function saveTutorContext(context: TutorChatContextDto): void {
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(context));
  } catch {
    // sessionStorage bisa ditolak browser; chat tetap jalan tanpa konteks.
  }
}

export function readTutorContext(): TutorChatContextDto | null {
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return null;
    }
    const parsed: unknown = JSON.parse(raw);
    return isContext(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function clearTutorContext(): void {
  try {
    window.sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // abaikan
  }
}
