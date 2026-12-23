import { describe, expect, it } from "vitest";
import {
  decryptSecret,
  encryptSecret,
  maskSecret,
  SecretBoxError,
  timingSafeEqual,
} from "../src/worker/lib/crypto";

const SECRET = "app-secret-uji-yang-panjang-sekali-1234567890";

describe("enkripsi secret", () => {
  it("round-trip enkripsi lalu dekripsi mengembalikan teks asli", async () => {
    const token = await encryptSecret("sk-abc123456789", SECRET);
    await expect(decryptSecret(token, SECRET)).resolves.toBe("sk-abc123456789");
  });

  it("menghasilkan ciphertext berbeda untuk plaintext yang sama (IV acak)", async () => {
    const first = await encryptSecret("key-sama", SECRET);
    const second = await encryptSecret("key-sama", SECRET);
    expect(first).not.toBe(second);
    expect(first.startsWith("v1.")).toBe(true);
    expect(first.split(".")).toHaveLength(3);
  });

  it("menolak dekripsi dengan APP_SECRET yang salah", async () => {
    const token = await encryptSecret("rahasia", SECRET);
    await expect(decryptSecret(token, "secret-lain")).rejects.toBeInstanceOf(
      SecretBoxError
    );
  });

  it("menolak token dengan format rusak", async () => {
    await expect(decryptSecret("bukan-token", SECRET)).rejects.toBeInstanceOf(
      SecretBoxError
    );
    await expect(decryptSecret("v2.aaaa.bbbb", SECRET)).rejects.toBeInstanceOf(
      SecretBoxError
    );
    await expect(decryptSecret("v1.aaa", SECRET)).rejects.toBeInstanceOf(
      SecretBoxError
    );
  });

  it("menolak APP_SECRET kosong", async () => {
    await expect(encryptSecret("x", "")).rejects.toBeInstanceOf(SecretBoxError);
  });
});

describe("maskSecret", () => {
  it("menampilkan 4 karakter terakhir untuk key panjang", () => {
    expect(maskSecret("sk-abc123456789")).toBe("••••6789");
  });

  it("menyamarkan penuh key pendek dan kosong", () => {
    expect(maskSecret("12345678")).toBe("••••");
    expect(maskSecret("")).toBe("");
    expect(maskSecret(null)).toBe("");
  });
});

describe("timingSafeEqual", () => {
  it("true untuk string identik", () => {
    expect(timingSafeEqual("token-rahasia", "token-rahasia")).toBe(true);
  });

  it("false untuk isi berbeda dengan panjang sama", () => {
    expect(timingSafeEqual("token-rahasia", "token-rahasla")).toBe(false);
  });

  it("false untuk panjang berbeda", () => {
    expect(timingSafeEqual("token", "token-rahasia")).toBe(false);
  });
});
