import React, { useEffect, useState } from "react";
import {
  ShieldCheck,
  LogOut,
  HeartHandshake,
  Home,
  UserCheck,
  X,
} from "lucide-react";
import PublicPortal from "./pages/PublicPortal";
import StaffDashboard from "./pages/StaffDashboard";
import {
  AuthUser,
  CharitySettings,
  DEFAULT_SETTINGS,
  fetchPublicSettings,
  getAuthConfig,
  getStoredUser,
  loginStaff,
  loginWithGoogle,
  logoutStaff,
  registerStaff,
} from "./services/api";

type ViewKey = "home" | "volunteer-register" | "volunteer-portal" | "dashboard";

export default function App() {
  const [view, setView] = useState<ViewKey>("home");
  const [user, setUser] = useState<AuthUser | null>(() => getStoredUser());
  const [settings, setSettings] = useState<CharitySettings>(DEFAULT_SETTINGS);
  const [firebaseEnabled, setFirebaseEnabled] = useState(false);

  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authMode, setAuthMode] = useState<"login" | "register">("login");
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState("");
  const [authSuccess, setAuthSuccess] = useState("");
  const [authForm, setAuthForm] = useState({
    name: "",
    email: "",
    password: "",
    phone: "",
    address: "",
  });

  useEffect(() => {
    fetchPublicSettings().then((loaded) => {
      setSettings(loaded);
      document.title = `${loaded.general.associationName} | ${loaded.general.slogan}`;
    });
    getAuthConfig().then((cfg) => {
      setFirebaseEnabled(cfg.firebaseConfigured);
    });
  }, []);

  const handleSettingsUpdated = (updated: CharitySettings) => {
    setSettings(updated);
    document.title = `${updated.general.associationName} | ${updated.general.slogan}`;
  };

  const handleOpenDashboardOrAuth = () => {
    if (user) {
      setView("dashboard");
    } else {
      setAuthError("");
      setAuthSuccess("");
      setAuthModalOpen(true);
    }
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError("");
    setAuthSuccess("");
    setAuthLoading(true);
    try {
      if (authMode === "login") {
        const loggedUser = await loginStaff(authForm.email, authForm.password);
        setUser(loggedUser);
        setAuthModalOpen(false);
        setView("dashboard");
      } else {
        const regRes = await registerStaff(authForm);
        if (regRes.role === "admin") {
          const loggedUser = await loginStaff(authForm.email, authForm.password);
          setUser(loggedUser);
          setAuthModalOpen(false);
          setView("dashboard");
        } else {
          setAuthSuccess("تم إنشاء الحساب وهو قيد المراجعة من الإدارة.");
          setAuthMode("login");
        }
      }
    } catch (err: any) {
      setAuthError(err.message || "حدث خطأ أثناء المصادقة");
    } finally {
      setAuthLoading(false);
    }
  };

  const handleGoogleLogin = async () => {
    setAuthError("");
    setAuthLoading(true);
    try {
      const loggedUser = await loginWithGoogle();
      setUser(loggedUser);
      setAuthModalOpen(false);
      setView("dashboard");
    } catch (err: any) {
      setAuthError(err.message || "تعذر تسجيل الدخول بحساب Google");
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogout = async () => {
    await logoutStaff();
    setUser(null);
    if (view === "dashboard") {
      setView("home");
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900" dir="rtl">
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-4">
          <button
            onClick={() => setView("home")}
            className="flex items-center gap-3 text-right cursor-pointer"
          >
            <img
              src={settings.general.logoUrl || "/icon.svg"}
              alt={`شعار ${settings.general.associationName}`}
              className="w-10 h-10 rounded-xl shadow-sm object-cover"
            />
            <div>
              <p className="font-extrabold text-base sm:text-lg text-[#0f766e] leading-tight">
                {settings.general.associationName}
              </p>
              <p className="text-xs text-slate-500">{settings.general.slogan}</p>
            </div>
          </button>

          <nav className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => setView("home")}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-sm font-semibold transition cursor-pointer ${
                view === "home"
                  ? "bg-teal-50 text-[#0f766e]"
                  : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              <Home className="w-4 h-4" />
              <span>الرئيسية</span>
            </button>

            <button
              onClick={() => setView("volunteer-register")}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-sm font-semibold transition cursor-pointer ${
                view === "volunteer-register"
                  ? "bg-teal-50 text-[#0f766e]"
                  : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              <HeartHandshake className="w-4 h-4" />
              <span>تسجيل متطوع</span>
            </button>

            <button
              onClick={() => setView("volunteer-portal")}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-sm font-semibold transition cursor-pointer ${
                view === "volunteer-portal"
                  ? "bg-teal-50 text-[#0f766e]"
                  : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              <UserCheck className="w-4 h-4" />
              <span>بوابة المتطوعين</span>
            </button>

            <button
              onClick={handleOpenDashboardOrAuth}
              className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-bold transition cursor-pointer ${
                view === "dashboard"
                  ? "bg-[#0f766e] text-white"
                  : "bg-slate-900 text-white hover:bg-slate-800"
              }`}
            >
              <ShieldCheck className="w-4 h-4 text-amber-300" />
              <span>{user ? "لوحة الإدارة" : "دخول الموظفين"}</span>
            </button>

            {user && (
              <button
                onClick={handleLogout}
                title="تسجيل الخروج"
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                <span>خروج</span>
              </button>
            )}
          </nav>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-8">
        {view === "dashboard" && user ? (
          <StaffDashboard
            user={user}
            settings={settings}
            onSettingsUpdated={handleSettingsUpdated}
          />
        ) : (
          <PublicPortal
            activeSection={view === "dashboard" ? "home" : view}
            settings={settings}
            onNavigate={(sec) => setView(sec)}
            onOpenStaffAuth={handleOpenDashboardOrAuth}
          />
        )}
      </main>

      <footer className="border-t border-slate-200 bg-white py-5 text-center text-xs text-slate-500">
        {settings.general.associationName} — {settings.general.governorate} ©{" "}
        {new Date().getFullYear()}
      </footer>

      {authModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white rounded-2xl shadow-xl border border-slate-200 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">
                {authMode === "login"
                  ? "تسجيل دخول الإدارة والباحثين"
                  : "إنشاء حساب موظف جديد"}
              </h3>
              <button
                onClick={() => setAuthModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {authError && (
              <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs text-rose-800">
                {authError}
              </div>
            )}
            {authSuccess && (
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-800">
                {authSuccess}
              </div>
            )}

            <form onSubmit={handleAuthSubmit} className="space-y-3">
              {authMode === "register" && (
                <>
                  <input
                    required
                    value={authForm.name}
                    onChange={(e) =>
                      setAuthForm({ ...authForm, name: e.target.value })
                    }
                    placeholder="الاسم الكامل"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
                  />
                  <input
                    value={authForm.phone}
                    onChange={(e) =>
                      setAuthForm({ ...authForm, phone: e.target.value })
                    }
                    placeholder="رقم الهاتف"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
                  />
                </>
              )}
              <input
                required
                type="email"
                value={authForm.email}
                onChange={(e) =>
                  setAuthForm({ ...authForm, email: e.target.value })
                }
                placeholder="البريد الإلكتروني"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
              />
              <input
                required
                type="password"
                value={authForm.password}
                onChange={(e) =>
                  setAuthForm({ ...authForm, password: e.target.value })
                }
                placeholder="كلمة المرور"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
              />

              <button
                type="submit"
                disabled={authLoading}
                className="w-full rounded-xl bg-[#0f766e] hover:bg-[#115e59] text-white font-bold py-2.5 text-sm cursor-pointer disabled:opacity-60"
              >
                {authLoading
                  ? "جاري المعالجة..."
                  : authMode === "login"
                  ? "دخول"
                  : "تسجيل الحساب"}
              </button>
            </form>

            {firebaseEnabled && authMode === "login" && (
              <button
                type="button"
                disabled={authLoading}
                onClick={handleGoogleLogin}
                className="w-full rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 font-semibold py-2.5 text-sm cursor-pointer"
              >
                تسجيل الدخول بحساب Google
              </button>
            )}

            <div className="text-center text-xs text-slate-600 pt-1">
              {authMode === "login" ? (
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode("register");
                    setAuthError("");
                  }}
                  className="font-bold text-[#0f766e] hover:underline cursor-pointer"
                >
                  ليس لديك حساب؟ إنشاء حساب موظف جديد
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode("login");
                    setAuthError("");
                  }}
                  className="font-bold text-[#0f766e] hover:underline cursor-pointer"
                >
                  لديك حساب بالفعل؟ تسجيل الدخول
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
