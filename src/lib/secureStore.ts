// Local-only encryption at rest — AES-GCM via WebCrypto.
//
// The device never uploads anything and never ships a key: a raw 256-bit key is
// minted on first use with crypto.getRandomValues and kept in localStorage under
// "memobutton:device-key" (base64). Blobs and JSON going into memory storage can
// then be encrypted before they are persisted, so a stolen device export is not
// readable without the key.
//
// Everything in this module is browser-safe: window/localStorage accesses happen
// inside functions behind guards, never at module scope, so importing this file
// in a worker, during SSR, or in a node test never throws.

const DEVICE_KEY_STORAGE_KEY = "memobutton:device-key";
const KEY_LENGTH_BYTES = 32; // AES-256
const IV_LENGTH_BYTES = 12; // NIST SP 800-38D recommended IV size for GCM
const GCM_TAG_BITS = 128;
const ENVELOPE_VERSION = "mbv1";

/** Raised when a payload fails authentication (tamper, changed key, bad envelope). */
export class DecryptionError extends Error {
  constructor(
    message = "Decryption failed: payload was tampered with, the device key changed, or the envelope is malformed"
  ) {
    super(message);
    this.name = "DecryptionError";
  }
}

/** Raised when encryption is requested where WebCrypto is unavailable. */
export class EncryptionError extends Error {
  constructor(message = "WebCrypto subtle is unavailable in this environment") {
    super(message);
    this.name = "EncryptionError";
  }
}

export interface EncryptedBlob {
  iv: Uint8Array;
  data: ArrayBuffer;
}

function getCrypto(): Crypto | null {
  try {
    const c = globalThis.crypto as Crypto | undefined;
    return typeof c === "object" && c !== null ? c : null;
  } catch {
    return null;
  }
}

function hasSubtleCrypto(): boolean {
  const c = getCrypto();
  return (
    c !== null &&
    typeof c.subtle === "object" &&
    c.subtle !== null &&
    typeof c.subtle.encrypt === "function" &&
    typeof c.subtle.decrypt === "function" &&
    typeof c.subtle.importKey === "function" &&
    typeof c.getRandomValues === "function"
  );
}

/** False when this environment cannot do AES-GCM at all (callers must degrade). */
export function isEncryptionAvailable(): boolean {
  return hasSubtleCrypto();
}

/** localStorage is absent in node/SSR and throws in Safari private mode. */
function getLocalStorage(): Storage | null {
  try {
    const ls = globalThis.localStorage as Storage | undefined;
    if (!ls) return null;
    ls.getItem(DEVICE_KEY_STORAGE_KEY); // probe — throws when access is blocked
    return ls;
  } catch {
    return null;
  }
}

function toBase64(bytes: ArrayBuffer | Uint8Array): string {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let binary = "";
  for (let i = 0; i < view.length; i++) binary += String.fromCharCode(view[i]);
  return btoa(binary);
}

function fromBase64(value: string): Uint8Array {
  const binary = atob(value);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

/** Exact-length copy so the buffer never carries stray bytes beyond the view. */
function toExactBuffer(view: Uint8Array): ArrayBuffer {
  const out = new ArrayBuffer(view.byteLength);
  new Uint8Array(out).set(view);
  return out;
}

// Cached so repeated encrypt/decrypt calls do not re-read localStorage.
// Without localStorage the key is held in memory for the lifetime of the
// context only (sessions in workers/tests) — it still works, it is just not
// persisted across contexts.
let cachedDeviceKey: CryptoKey | null = null;

async function importRawKey(raw: Uint8Array): Promise<CryptoKey> {
  const subtle = getCrypto()!.subtle;
  // Copy into a standalone ArrayBuffer: some @types versions reject Uint8Array
  // views as BufferSource (variance), while browsers accept both.
  const bytes = new Uint8Array(Math.max(1, raw.byteLength));
  bytes.set(raw.length === bytes.length ? raw : raw.subarray(0, bytes.length));
  return subtle.importKey("raw", bytes.buffer, "AES-GCM", true, ["encrypt", "decrypt"]);
}

/** Returns the device key, minting and persisting one on first use. */
export async function getOrCreateDeviceKey(): Promise<CryptoKey> {
  if (!hasSubtleCrypto()) throw new EncryptionError();
  if (cachedDeviceKey) return cachedDeviceKey;

  const store = getLocalStorage();
  const stored = store?.getItem(DEVICE_KEY_STORAGE_KEY);
  if (stored) {
    try {
      cachedDeviceKey = await importRawKey(fromBase64(stored));
      return cachedDeviceKey;
    } catch {
      cachedDeviceKey = null; // wrong length / corrupt — mint a fresh key below
    }
  }

  const raw = new Uint8Array(KEY_LENGTH_BYTES);
  getCrypto()!.getRandomValues(raw);
  cachedDeviceKey = await importRawKey(raw);
  try {
    store?.setItem(DEVICE_KEY_STORAGE_KEY, toBase64(raw));
  } catch {
    // Storage full or blocked: the in-memory key above is still usable.
  }
  return cachedDeviceKey;
}

async function encryptBytes(plain: Uint8Array | ArrayBuffer): Promise<EncryptedBlob> {
  const subtle = getCrypto()!.subtle;
  const key = await getOrCreateDeviceKey();
  const iv = new Uint8Array(IV_LENGTH_BYTES); // fresh IV per call, never reused
  getCrypto()!.getRandomValues(iv);
  const data = await subtle.encrypt(
    { name: "AES-GCM", iv, tagLength: GCM_TAG_BITS },
    key,
    plain instanceof Uint8Array ? toExactBuffer(plain) : plain
  );
  return { iv, data };
}

async function decryptBytes(payload: EncryptedBlob): Promise<ArrayBuffer> {
  const subtle = getCrypto()!.subtle;
  const key = await getOrCreateDeviceKey();
  try {
    return await subtle.decrypt(
      { name: "AES-GCM", iv: toExactBuffer(payload.iv), tagLength: GCM_TAG_BITS },
      key,
      payload.data
    );
  } catch {
    throw new DecryptionError();
  }
}

export async function encryptBlob(blob: Blob): Promise<EncryptedBlob> {
  return encryptBytes(await blob.arrayBuffer());
}

export async function decryptToBlob(payload: EncryptedBlob, mime: string): Promise<Blob> {
  const plain = await decryptBytes(payload);
  return new Blob([plain], { type: mime });
}

/** Versioned envelope: `mbv1.<iv-b64>.<data-b64>`. */
export async function encryptJson(value: unknown): Promise<string> {
  const payload = await encryptBytes(new TextEncoder().encode(JSON.stringify(value)));
  return `${ENVELOPE_VERSION}.${toBase64(payload.iv)}.${toBase64(payload.data)}`;
}

export async function decryptJson<T>(payload: string): Promise<T> {
  const parts = payload.split(".");
  if (parts.length !== 3 || parts[0] !== ENVELOPE_VERSION) {
    throw new DecryptionError(`Decryption failed: unsupported envelope (expected ${ENVELOPE_VERSION})`);
  }
  try {
    const plain = await decryptBytes({ iv: fromBase64(parts[1]), data: toExactBuffer(fromBase64(parts[2])) });
    return JSON.parse(new TextDecoder().decode(plain)) as T;
  } catch (err) {
    if (err instanceof DecryptionError) throw err;
    throw new DecryptionError("Decryption failed: payload is not valid JSON after decryption");
  }
}