import CryptoJS from "crypto-js";

const ENV_ENCRYPTION_KEY =
  (typeof import.meta !== "undefined" && (import.meta as any).env?.VITE_ENCRYPTION_KEY) || "";

function requireEncryptionKey(): string {
  if (!ENV_ENCRYPTION_KEY) {
    throw new Error(
      "مفتاح التشفير VITE_ENCRYPTION_KEY غير مُعرّف. يرجى توليد مفتاح فريد للجمعية وإضافته في إعدادات البيئة."
    );
  }
  return ENV_ENCRYPTION_KEY;
}

export function encryptValue(value: unknown): string {
  if (value === null || value === undefined || value === "") return "";
  return CryptoJS.AES.encrypt(String(value), requireEncryptionKey()).toString();
}

export function decryptValue(value: unknown): string {
  if (value === null || value === undefined || value === "") return "";
  const str = String(value);
  if (!ENV_ENCRYPTION_KEY) return str;
  try {
    const bytes = CryptoJS.AES.decrypt(str, ENV_ENCRYPTION_KEY);
    const decrypted = bytes.toString(CryptoJS.enc.Utf8);
    return decrypted || str;
  } catch {
    return str;
  }
}
