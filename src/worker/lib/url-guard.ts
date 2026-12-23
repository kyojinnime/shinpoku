const BLOCKED_SUFFIXES = [".localhost", ".local", ".internal", ".home.arpa"];
const IPV4_PATTERN =
  /^(?<a>\d{1,3})\.(?<b>\d{1,3})\.(?<c>\d{1,3})\.(?<d>\d{1,3})$/u;
const IPV6_MAPPED_PATTERN = /^::ffff:(?<tail>.+)$/u;
const IPV6_PREFIX_PATTERN = /^fe[89ab]/u;

export class UrlGuardError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "UrlGuardError";
  }
}

type Octets = [number, number, number, number];

function parseIpv4(value: string): Octets | null {
  const match = IPV4_PATTERN.exec(value);
  const groups = match?.groups;
  if (!groups) {
    return null;
  }
  const { a, b, c, d } = groups;
  if (!(a && b && c && d)) {
    return null;
  }
  const octets = [a, b, c, d].map((part) => Number(part));
  if (octets.some((octet) => !Number.isInteger(octet) || octet > 255)) {
    return null;
  }
  const [first = 0, second = 0, third = 0, fourth = 0] = octets;
  return [first, second, third, fourth];
}

function isPrivateFirstOctet(a: number): boolean {
  return a === 0 || a === 10 || a === 127 || a >= 224;
}

function isPrivate172(a: number, b: number): boolean {
  return a === 172 && b >= 16 && b <= 31;
}

function isPrivate192(a: number, b: number, c: number): boolean {
  if (a !== 192) {
    return false;
  }
  return b === 168 || (b === 0 && (c === 0 || c === 2));
}

function isPrivate198(a: number, b: number, c: number): boolean {
  if (a !== 198) {
    return false;
  }
  return b === 18 || b === 19 || (b === 51 && c === 100);
}

function isPrivateIpv4(a: number, b: number, c: number, d: number): boolean {
  if (isPrivateFirstOctet(a)) {
    return true;
  }
  if (a === 100 && b >= 64 && b <= 127) {
    return true;
  }
  if (a === 169 && b === 254) {
    return true;
  }
  if (isPrivate172(a, b) || isPrivate192(a, b, c) || isPrivate198(a, b, c)) {
    return true;
  }
  return a === 203 && b === 0 && c === 113 && d >= 0;
}

function isPrivateMappedIpv6(tail: string): boolean {
  if (tail.includes(".")) {
    const octets = parseIpv4(tail);
    return octets ? isPrivateIpv4(...octets) : true;
  }
  const [highHex = "", lowHex = ""] = tail.split(":");
  const high = Number.parseInt(highHex, 16);
  const low = Number.parseInt(lowHex, 16);
  if (Number.isNaN(high) || Number.isNaN(low)) {
    return true;
  }
  const a = Math.floor(high / 256);
  const b = high % 256;
  const c = Math.floor(low / 256);
  const d = low % 256;
  return isPrivateIpv4(a, b, c, d);
}

function isPrivateIpv6(rawHost: string): boolean {
  const host = rawHost.replace(/^\[|\]$/gu, "").toLowerCase();
  if (host === "::" || host === "::1" || host === "::0") {
    return true;
  }
  const mapped = IPV6_MAPPED_PATTERN.exec(host);
  if (mapped?.groups?.tail) {
    return isPrivateMappedIpv6(mapped.groups.tail);
  }
  if (host.startsWith("fc") || host.startsWith("fd")) {
    return true;
  }
  if (IPV6_PREFIX_PATTERN.test(host)) {
    return true;
  }
  return host.startsWith("ff");
}

/** Validasi URL untuk diambil Worker: hanya http(s) publik, tolak host privat/internal. */
export function validatePublicUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch (error) {
    throw new UrlGuardError("URL tidak valid", { cause: error });
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new UrlGuardError("Hanya URL http/https yang diizinkan");
  }
  if (url.username || url.password) {
    throw new UrlGuardError("URL dengan kredensial tidak diizinkan");
  }
  const host = url.hostname.toLowerCase();
  if (!host) {
    throw new UrlGuardError("Host URL kosong");
  }
  if (host.startsWith("[") || host.includes(":")) {
    if (isPrivateIpv6(host)) {
      throw new UrlGuardError("Host IPv6 privat/internal ditolak");
    }
    return url;
  }
  if (host === "localhost" || BLOCKED_SUFFIXES.some((s) => host.endsWith(s))) {
    throw new UrlGuardError("Host lokal/internal ditolak");
  }
  if (!host.includes(".")) {
    throw new UrlGuardError("Host single-label ditolak");
  }
  const ipv4 = parseIpv4(host);
  if (ipv4 && isPrivateIpv4(...ipv4)) {
    throw new UrlGuardError("Alamat IPv4 privat/internal ditolak");
  }
  return url;
}

export function isPublicHttpUrl(raw: string): boolean {
  try {
    validatePublicUrl(raw);
    return true;
  } catch {
    return false;
  }
}
