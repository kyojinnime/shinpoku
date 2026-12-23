import { AdapterError, isRetryableStatus } from "./types";

export const REQUEST_TIMEOUT_MS = 60_000;

export type JsonRecord = Record<string, unknown>;

export function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function readNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value)
    ? value
    : undefined;
}

export function readString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

export function readErrorMessage(body: unknown, fallback: string): string {
  if (isRecord(body)) {
    const { error } = body;
    if (typeof error === "string" && error.trim()) {
      return error;
    }
    if (isRecord(error)) {
      const message = readString(error.message);
      if (message?.trim()) {
        return message;
      }
      const code = readString(error.code) ?? readString(error.type);
      if (code) {
        return `${fallback} (${code})`;
      }
    }
    const message = readString(body.message);
    if (message?.trim()) {
      return message;
    }
  }
  return fallback;
}

export async function httpErrorFromResponse(
  response: Response,
  providerId: string
): Promise<AdapterError> {
  let body: unknown = null;
  try {
    const text = await response.text();
    if (text) {
      try {
        body = JSON.parse(text);
      } catch {
        body = text;
      }
    }
  } catch {
    body = null;
  }
  const fallback = `HTTP ${response.status}`;
  let message = readErrorMessage(body, fallback);
  if (typeof body === "string" && body.trim() && body.length < 300) {
    message = `${fallback}: ${body.trim()}`;
  }
  const { status } = response;
  return new AdapterError(message, {
    code: status === 401 || status === 403 ? "auth_error" : `http_${status}`,
    providerId,
    retryable: isRetryableStatus(status),
    status,
  });
}

export async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  providerId: string
): Promise<Response> {
  try {
    return await fetch(url, {
      ...init,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    const name = error instanceof Error ? error.name : "";
    const timedOut = name === "TimeoutError" || name === "AbortError";
    throw new AdapterError(
      timedOut
        ? "Waktu permintaan ke provider habis (timeout)."
        : "Tidak dapat terhubung ke provider.",
      {
        cause: error,
        code: timedOut ? "timeout" : "network_error",
        providerId,
        retryable: true,
        status: null,
      }
    );
  }
}

export function invalidResponseError(
  providerId: string,
  message: string,
  cause?: unknown
): AdapterError {
  return new AdapterError(message, {
    cause,
    code: "invalid_response",
    providerId,
    retryable: false,
    status: null,
  });
}
