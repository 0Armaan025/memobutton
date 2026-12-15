import { describe, it, expect, afterEach } from "vitest";
import {
  DecryptionError,
  EncryptionError,
  decryptJson,
  decryptToBlob,
  encryptBlob,
  encryptJson,
  getOrCreateDeviceKey,
  isEncryptionAvailable,
  type EncryptedBlob,
} from "../secureStore";

async function blobBytes(b: Blob): Promise<Uint8Array> {
  return new Uint8Array(await b.arrayBuffer());
}

/** Swaps globalThis.crypto for a stub lacking subtle, and restores it after. */
let savedCrypto: unknown;
function installCryptoWithoutSubtle(): void {
  savedCrypto = (globalThis as { crypto?: unknown }).crypto;
  Object.defineProperty(globalThis, "crypto", {
    value: { getRandomValues: (arr: Uint8Array) => arr },
    configurable: true,
    writable: true,
  });
}
function restoreCrypto(): void {
  Object.defineProperty(globalThis, "crypto", {
    value: savedCrypto,
    configurable: true,
    writable: true,
  });
}

afterEach(() => {
  if (savedCrypto !== undefined) restoreCrypto();
});

describe("isEncryptionAvailable", () => {
  it("is true where WebCrypto subtle exists", () => {
    expect(isEncryptionAvailable()).toBe(true);
  });

  it("is false when crypto.subtle is missing", () => {
    installCryptoWithoutSubtle();
    expect(isEncryptionAvailable()).toBe(false);
  });
});

describe("getOrCreateDeviceKey", () => {
  it("mints a stable AES-GCM 256-bit key", async () => {
    const key = await getOrCreateDeviceKey();
    expect(key.algorithm.name).toBe("AES-GCM");
    expect(key.usages).toContain("encrypt");
    expect(key.usages).toContain("decrypt");
    expect((key.algorithm as AesKeyAlgorithm).length).toBe(256);

    const again = await getOrCreateDeviceKey();
    expect(await crypto.subtle.exportKey("raw", again)).toEqual(await crypto.subtle.exportKey("raw", key));
  });

  it("rejects with EncryptionError when subtle is unavailable", async () => {
    installCryptoWithoutSubtle();
    await expect(getOrCreateDeviceKey()).rejects.toThrow(EncryptionError);
  });
});

describe("encryptBlob / decryptToBlob", () => {
  it("round-trips blob bytes and mime type through Uint8Array wrappers", async () => {
    const plain = new Uint8Array([1, 2, 3, 4, 0, 255, 128, 64]);
    const original = new Blob([plain], { type: "image/jpeg" });

    const payload = await encryptBlob(original);
    const restored = await decryptToBlob(payload, "image/jpeg");

    expect(await blobBytes(restored)).toEqual(plain);
    expect(restored.type).toBe("image/jpeg");
  });

  it("round-trips an empty blob", async () => {
    const payload = await encryptBlob(new Blob([], { type: "application/octet-stream" }));
    const restored = await decryptToBlob(payload, "application/octet-stream");
    expect(restored.size).toBe(0);
    expect(await blobBytes(restored)).toEqual(new Uint8Array([]));
  });

  it("hides plaintext: ciphertext differs from the raw bytes", async () => {
    const plain = new Uint8Array([1, 2, 3, 4, 5]);
    const payload = await encryptBlob(new Blob([plain]));
    const cipher = new Uint8Array(payload.data);
    expect(cipher).not.toEqual(plain);
    expect(cipher.length).toBeGreaterThan(plain.length); // plaintext + 16-byte tag
  });

  it("uses a fresh 12-byte IV per call — same input encrypts differently", async () => {
    const blob = new Blob([new Uint8Array([9, 9, 9, 9])], { type: "image/png" });
    const a = await encryptBlob(blob);
    const b = await encryptBlob(blob);

    expect(a.iv.length).toBe(12);
    expect(b.iv.length).toBe(12);
    expect(a.iv).not.toEqual(b.iv);
    expect(new Uint8Array(a.data)).not.toEqual(new Uint8Array(b.data));

    // both still decrypt to the same plaintext
    expect(await blobBytes(await decryptToBlob(a, "image/png"))).toEqual(new Uint8Array([9, 9, 9, 9]));
    expect(await blobBytes(await decryptToBlob(b, "image/png"))).toEqual(new Uint8Array([9, 9, 9, 9]));
  });

  it("throws DecryptionError on a tampered blob payload", async () => {
    const payload = await encryptBlob(new Blob([new Uint8Array([1, 2, 3, 4, 5, 6])]));
    const tampered: EncryptedBlob = {
      iv: payload.iv,
      data: (() => {
        const copy = new Uint8Array(payload.data.byteLength);
        copy.set(new Uint8Array(payload.data));
        copy[0] ^= 0xff; // flip bits in the ciphertext
        return copy.buffer;
      })(),
    };
    await expect(decryptToBlob(tampered, "image/jpeg")).rejects.toThrow(DecryptionError);
  });
});

describe("encryptJson / decryptJson", () => {
  it("round-trips a nested object", async () => {
    const value = {
      name: "blue bottle",
      confidence: 0.91,
      tags: ["kitchen", "plastic"],
      nested: { ok: true, empty: null as null | number },
    };
    const payload = await encryptJson(value);
    expect(typeof payload).toBe("string");
    expect(payload.startsWith("mbv1.")).toBe(true);
    expect(await decryptJson<typeof value>(payload)).toEqual(value);
  });

  it("round-trips primitives, arrays and null", async () => {
    for (const value of [42, "hello", true, null, [1, "two", { three: 3 }], { unicode: "héllo ✓" }]) {
      expect(await decryptJson<unknown>(await encryptJson(value))).toEqual(value);
    }
  });

  it("uses a fresh IV per call — identical input yields different envelopes", async () => {
    const value = { a: 1, b: "same" };
    const first = await encryptJson(value);
    const second = await encryptJson(value);
    expect(first).not.toBe(second);
    expect(first.split(".")[1]).not.toBe(second.split(".")[1]);
    expect(await decryptJson<typeof value>(first)).toEqual(value);
    expect(await decryptJson<typeof value>(second)).toEqual(value);
  });

  it("throws DecryptionError when the ciphertext is tampered with", async () => {
    const payload = await encryptJson({ secret: "do not leak", n: 1 });
    const [version, iv, data] = payload.split(".");
    const raw = Uint8Array.from(atob(data), (ch) => ch.charCodeAt(0));
    raw[raw.length - 1] ^= 0x01; // corrupt the auth tag
    const tampered = [version, iv, btoa(String.fromCharCode(...raw))].join(".");
    await expect(decryptJson(tampered)).rejects.toThrow(DecryptionError);
  });

  it("throws DecryptionError on a wrong version prefix", async () => {
    const payload = await encryptJson({ a: 1 });
    await expect(decryptJson(payload.replace("mbv1", "mbv9"))).rejects.toThrow(DecryptionError);
  });

  it("throws DecryptionError on a malformed envelope", async () => {
    await expect(decryptJson("mbv1.not-an-envelope")).rejects.toThrow(DecryptionError);
    await expect(decryptJson("")).rejects.toThrow(DecryptionError);
  });

  it("rejects with EncryptionError when subtle is unavailable", async () => {
    installCryptoWithoutSubtle();
    await expect(encryptJson({ a: 1 })).rejects.toThrow(EncryptionError);
  });
});