const LINE_BREAKS = /\r\n|\n|\r/u;
const DATA_PREFIX_SPACE = /^ /u;

export interface SseEvent {
  data: string;
  event: string;
}

interface Boundary {
  index: number;
  length: number;
}

const BOUNDARY_PATTERNS: Array<{ length: number; token: string }> = [
  { length: 4, token: "\r\n\r\n" },
  { length: 2, token: "\n\n" },
  { length: 2, token: "\r\r" },
];

function findBoundary(buffer: string): Boundary | null {
  let best: Boundary | null = null;
  for (const pattern of BOUNDARY_PATTERNS) {
    const index = buffer.indexOf(pattern.token);
    if (index !== -1 && (best === null || index < best.index)) {
      best = { index, length: pattern.length };
    }
  }
  return best;
}

function parseBlock(raw: string): SseEvent | null {
  let event = "message";
  const dataLines: string[] = [];
  for (const line of raw.split(LINE_BREAKS)) {
    if (!line || line.startsWith(":")) {
      continue;
    }
    if (line.startsWith("event:")) {
      event = line.slice(6).trim();
    } else if (line.startsWith("data:")) {
      dataLines.push(line.slice(5).replace(DATA_PREFIX_SPACE, ""));
    }
  }
  if (dataLines.length === 0) {
    return null;
  }
  return { event, data: dataLines.join("\n") };
}

/** Membaca Server-Sent Events dari body Response menjadi objek { event, data }. */
export async function* readSse(
  body: ReadableStream<Uint8Array>
): AsyncGenerator<SseEvent, void, void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    while (true) {
      // biome-ignore lint/performance/noAwaitInLoops: membaca stream memang berurutan per chunk
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      buffer += decoder.decode(value, { stream: true });
      let boundary = findBoundary(buffer);
      while (boundary !== null) {
        const raw = buffer.slice(0, boundary.index);
        buffer = buffer.slice(boundary.index + boundary.length);
        const parsed = parseBlock(raw);
        if (parsed) {
          yield parsed;
        }
        boundary = findBoundary(buffer);
      }
    }
    buffer += decoder.decode();
    const tail = parseBlock(buffer);
    if (tail) {
      yield tail;
    }
  } finally {
    reader.releaseLock();
  }
}
