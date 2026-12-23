const encoder = new TextEncoder();
const decoder = new TextDecoder();

const FORMAT_VERSION = "v1";
const IV_BYTES = 12;
const HKDF_SALT = "shinpoku:secret-box:salt:v1";
const HKDF_INFO = "shinpoku:secret-box:aes-gcm-256:v1";

export class SecretBoxError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "SecretBoxError";
  }
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

function fromBase64(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

async function deriveKey(
  appSecret: string,
  usages: Array<"encrypt" | "decrypt">
): Promise<CryptoKey> {
  if (!appSecret) {
    throw new SecretBoxError("APP_SECRET kosong");
  }
  const material = await crypto.subtle.importKey(
    "raw",
    encoder.encode(appSecret),
    "HKDF",
    false,
    ["deriveKey"]
  );
  return crypto.subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: encoder.encode(HKDF_SALT),
      info: encoder.encode(HKDF_INFO),
    },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    usages
  );
}

/** Enkripsi AES-GCM 256 dengan kunci turunan HKDF dari APP_SECRET. */
export async function encryptSecret(
  plaintext: string,
  appSecret: string
): Promise<string> {
  const key = await deriveKey(appSecret, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    encoder.encode(plaintext)
  );
  return `${FORMAT_VERSION}.${toBase64(iv)}.${toBase64(new Uint8Array(ciphertext))}`;
}

export async function decryptSecret(
  token: string,
  appSecret: string
): Promise<string> {
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== FORMAT_VERSION) {
    throw new SecretBoxError("Format secret tidak dikenal");
  }
  const iv = fromBase64(parts[1]);
  const ciphertext = fromBase64(parts[2]);
  if (iv.length !== IV_BYTES || ciphertext.length === 0) {
    throw new SecretBoxError("Format secret tidak dikenal");
  }
  try {
    const key = await deriveKey(appSecret, ["decrypt"]);
    const plaintext = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv },
      key,
      ciphertext
    );
    return decoder.decode(plaintext);
  } catch (error) {
    if (error instanceof SecretBoxError) {
      throw error;
    }
    throw new SecretBoxError("Gagal mendekripsi secret", { cause: error });
  }
}

/** Tampilkan hanya 4 karakter terakhir agar key bisa dikenali tanpa dibocorkan. */
export function maskSecret(secret: string | null | undefined): string {
  if (!secret) {
    return "";
  }
  if (secret.length <= 8) {
    return "••••";
  }
  return `••••${secret.slice(-4)}`;
}

/** Perbandingan string yang tidak bocor lewat waktu (panjang berbeda tetap dipindai). */
export function timingSafeEqual(a: string, b: string): boolean {
  const aBytes = encoder.encode(a);
  const bBytes = encoder.encode(b);
  const length = Math.max(aBytes.length, bBytes.length);
  // biome-ignore lint/suspicious/noBitwiseOperators: perbandingan constant-time butuh bitwise XOR/OR
  let diff = aBytes.length ^ bBytes.length;
  for (let index = 0; index < length; index += 1) {
    // biome-ignore lint/suspicious/noBitwiseOperators: perbandingan constant-time butuh bitwise XOR/OR
    diff |= (aBytes[index] ?? 0) ^ (bBytes[index] ?? 0);
  }
  return diff === 0;
}
