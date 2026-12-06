import { initializeApp, getApps, FirebaseApp } from "firebase/app";
import {
  getAuth,
  signInWithEmailAndPassword,
  signInWithPopup,
  GoogleAuthProvider,
  signOut,
  Auth,
} from "firebase/auth";
import { getFirestore, Firestore } from "firebase/firestore";

export interface DynamicFirebaseConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId?: string;
}

export const SESSION_TOKEN_KEY = "charity_auth_token";
export const SESSION_USER_KEY = "charity_auth_user";

let cachedConfig: DynamicFirebaseConfig | null | undefined = undefined;

function readEnvFirebaseConfig(): DynamicFirebaseConfig | null {
  const env = (import.meta as any).env || {};
  const apiKey = env.VITE_FIREBASE_API_KEY || "";
  const projectId = env.VITE_FIREBASE_PROJECT_ID || "";
  if (!apiKey || !projectId) return null;

  return {
    apiKey,
    authDomain: env.VITE_FIREBASE_AUTH_DOMAIN || `${projectId}.firebaseapp.com`,
    projectId,
    storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET || `${projectId}.appspot.com`,
    messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID || "",
    appId: env.VITE_FIREBASE_APP_ID || "",
  };
}

export async function loadFirebaseConfig(): Promise<DynamicFirebaseConfig | null> {
  if (cachedConfig !== undefined) return cachedConfig;

  const envCfg = readEnvFirebaseConfig();
  if (envCfg) {
    cachedConfig = envCfg;
    return cachedConfig;
  }

  try {
    const res = await fetch("/api/auth/config");
    if (res.ok) {
      const data = await res.json();
      if (data?.firebaseConfigured && data?.firebaseConfig?.apiKey && data?.firebaseConfig?.projectId) {
        cachedConfig = data.firebaseConfig;
        return cachedConfig!;
      }
    }
  } catch {
    // Ignore network error during config probe
  }

  cachedConfig = null;
  return null;
}

export async function getFirebaseApp(): Promise<FirebaseApp> {
  const existing = getApps();
  if (existing.length > 0) return existing[0];

  const config = await loadFirebaseConfig();
  if (!config) {
    throw new Error(
      "لم يتم ربط مشروع Firebase بعد. يرجى تهيئة إعدادات Firebase من Google AI Studio أو عبر متغيرات البيئة VITE_FIREBASE_* (راجع SETUP_GUIDE.md)."
    );
  }
  return initializeApp(config);
}

export async function getFirebaseAuth(): Promise<Auth> {
  const app = await getFirebaseApp();
  return getAuth(app);
}

export async function getFirebaseDb(): Promise<Firestore> {
  const app = await getFirebaseApp();
  return getFirestore(app);
}

export async function signInWithFirebaseEmail(email: string, password: string): Promise<string> {
  const auth = await getFirebaseAuth();
  const cred = await signInWithEmailAndPassword(auth, email, password);
  const token = await cred.user.getIdToken();
  saveSessionToken(token);
  return token;
}

export async function signInWithFirebaseGoogle(): Promise<string> {
  const auth = await getFirebaseAuth();
  const provider = new GoogleAuthProvider();
  const cred = await signInWithPopup(auth, provider);
  const token = await cred.user.getIdToken();
  saveSessionToken(token);
  return token;
}

export async function signOutFirebaseSession(): Promise<void> {
  try {
    if (getApps().length > 0) {
      await signOut(getAuth(getApps()[0]));
    }
  } catch {
    // Ignore if Firebase is not initialized
  }
  clearSessionStorage();
}

export function saveSessionToken(token: string): void {
  localStorage.setItem(SESSION_TOKEN_KEY, token);
}

export function getSessionToken(): string | null {
  return localStorage.getItem(SESSION_TOKEN_KEY);
}

export function saveSessionUser(user: any): void {
  localStorage.setItem(SESSION_USER_KEY, JSON.stringify(user));
}

export function getSessionUser<T = any>(): T | null {
  try {
    const raw = localStorage.getItem(SESSION_USER_KEY);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export function clearSessionStorage(): void {
  localStorage.removeItem(SESSION_TOKEN_KEY);
  localStorage.removeItem(SESSION_USER_KEY);
}

export async function uploadVolunteerDocumentsToDrive(formData: FormData) {
  const res = await fetch("/api/volunteers/upload-documents", {
    method: "POST",
    body: formData,
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error || "فشل رفع المستندات");
  }
  return data;
}
