import { CHARITY_CONFIG } from "../config/charityConfig";
import {
  clearSessionStorage,
  getSessionToken,
  getSessionUser,
  loadFirebaseConfig,
  saveSessionToken,
  saveSessionUser,
  signInWithFirebaseEmail,
  signInWithFirebaseGoogle,
  signOutFirebaseSession,
} from "../lib/firebase";

export interface AuthUser {
  uid: string;
  email: string;
  name: string;
  role: string;
}

export interface CharitySettings {
  general: {
    associationName: string;
    shortName: string;
    registrationNumber: string;
    governorate: string;
    address: string;
    phone: string;
    slogan: string;
    logoUrl: string;
    socialLinks: {
      facebook: string;
      whatsapp: string;
      website: string;
      mapsUrl: string;
    };
  };
  lookups: {
    centers: string[];
    caseTypes: string[];
  };
}

export const DEFAULT_SETTINGS: CharitySettings = {
  general: {
    associationName: CHARITY_CONFIG.name,
    shortName: CHARITY_CONFIG.shortName,
    registrationNumber: CHARITY_CONFIG.registrationNumber,
    governorate: CHARITY_CONFIG.governorate,
    address: CHARITY_CONFIG.address,
    phone: CHARITY_CONFIG.phone,
    slogan: CHARITY_CONFIG.slogan,
    logoUrl: CHARITY_CONFIG.logoUrl,
    socialLinks: { ...CHARITY_CONFIG.socialLinks },
  },
  lookups: {
    centers: [...CHARITY_CONFIG.defaultCenters],
    caseTypes: [...CHARITY_CONFIG.defaultCaseTypes],
  },
};

export async function getAuthConfig() {
  const cfg = await loadFirebaseConfig();
  return {
    firebaseConfigured: Boolean(cfg),
    firebaseConfig: cfg,
  };
}

export function getStoredToken(): string | null {
  return getSessionToken();
}

export function getStoredUser(): AuthUser | null {
  return getSessionUser<AuthUser>();
}

export function clearSession() {
  clearSessionStorage();
}

export async function fetchPublicSettings(): Promise<CharitySettings> {
  try {
    const res = await fetch("/api/public/settings");
    if (!res.ok) return DEFAULT_SETTINGS;
    return (await res.json()) as CharitySettings;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export async function saveSystemSettings(settings: CharitySettings) {
  return apiRequest<{ success: boolean }>("/api/settings", {
    method: "PUT",
    body: JSON.stringify(settings),
  });
}

export async function loginStaff(email: string, password: string): Promise<AuthUser> {
  const cfg = await loadFirebaseConfig();
  if (cfg) {
    await signInWithFirebaseEmail(email, password);
    const me = await apiRequest<AuthUser>("/api/auth/me");
    saveSessionUser(me);
    return me;
  }

  const res = await fetch("/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || "فشل تسجيل الدخول");
  }
  saveSessionToken(data.token);
  saveSessionUser(data.user);
  return data.user;
}

export async function loginWithGoogle(): Promise<AuthUser> {
  await signInWithFirebaseGoogle();
  const me = await apiRequest<AuthUser>("/api/auth/me");
  saveSessionUser(me);
  return me;
}

export async function registerStaff(payload: {
  name: string;
  email: string;
  password: string;
  phone?: string;
  address?: string;
}) {
  const res = await fetch("/api/users/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || "فشل إنشاء الحساب");
  }
  return data;
}

export async function logoutStaff() {
  await signOutFirebaseSession();
}

export async function apiRequest<T = any>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(options.headers || {});
  if (!(options.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  const res = await fetch(url, { ...options, headers });
  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { error: text };
  }
  if (!res.ok) {
    throw new Error(data?.error || `خطأ في الطلب (${res.status})`);
  }
  return data as T;
}
