import React, { useEffect, useState } from "react";
import {
  Users,
  HeartHandshake,
  Receipt,
  BookOpen,
  UserCog,
  Settings,
  Plus,
  Trash2,
  Sparkles,
  RefreshCw,
  Star,
  Save,
} from "lucide-react";
import {
  AuthUser,
  CharitySettings,
  apiRequest,
  saveSystemSettings,
} from "../services/api";

interface StaffDashboardProps {
  user: AuthUser;
  settings: CharitySettings;
  onSettingsUpdated: (updated: CharitySettings) => void;
}

type AdminTab =
  | "beneficiaries"
  | "volunteers"
  | "finance"
  | "governance"
  | "users"
  | "settings";

export default function StaffDashboard({
  user,
  settings,
  onSettingsUpdated,
}: StaffDashboardProps) {
  const [tab, setTab] = useState<AdminTab>("beneficiaries");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const defaultCenter = settings.lookups.centers[0] || "";
  const defaultCaseType = settings.lookups.caseTypes[0] || "أرملة";

  const [beneficiaries, setBeneficiaries] = useState<any[]>([]);
  const [rawText, setRawText] = useState("");
  const [aiBusy, setAiBusy] = useState(false);
  const [benForm, setBenForm] = useState({
    fileNumber: "",
    isTransient: false,
    name: "",
    nid: "",
    phone: "",
    type: defaultCaseType,
    center: defaultCenter,
    village: "",
    description: "",
    researcherOpinion: "",
    rating: 2,
  });

  const [volunteers, setVolunteers] = useState<any[]>([]);
  const [rateTarget, setRateTarget] = useState<string | null>(null);
  const [rateForm, setRateForm] = useState({ score: 5, notes: "" });

  const [receipts, setReceipts] = useState<any[]>([]);
  const [receiptForm, setReceiptForm] = useState({
    receiptNumber: "",
    name: "",
    amount: "",
    date: new Date().toISOString().slice(0, 10),
    type: "تبرع نقدي",
    notes: "",
  });
  const [estimateItemName, setEstimateItemName] = useState("");
  const [estimateUnit, setEstimateUnit] = useState("قطعة");
  const [estimateResults, setEstimateResults] = useState<any[]>([]);

  const [boardMinutes, setBoardMinutes] = useState<any[]>([]);
  const [minuteForm, setMinuteForm] = useState({
    minuteNumber: "",
    fiscalYear: String(new Date().getFullYear()),
    date: new Date().toISOString().slice(0, 10),
    meetingType: "دوري",
    agenda: "",
  });

  const [usersList, setUsersList] = useState<any[]>([]);

  const [settingsForm, setSettingsForm] = useState<CharitySettings>(settings);
  const [centersInput, setCentersInput] = useState(
    settings.lookups.centers.join("\n")
  );

  useEffect(() => {
    setSettingsForm(settings);
    setCentersInput(settings.lookups.centers.join("\n"));
  }, [settings]);

  const loadTabData = async (currentTab: AdminTab) => {
    setLoading(true);
    setError("");
    try {
      if (currentTab === "beneficiaries") {
        const [list, nextNum] = await Promise.all([
          apiRequest<any[]>("/api/beneficiaries"),
          apiRequest<{ nextNumber: string }>(
            `/api/next-file-number?isTransient=${benForm.isTransient}`
          ),
        ]);
        setBeneficiaries(list);
        setBenForm((prev) => ({
          ...prev,
          fileNumber: prev.fileNumber || nextNum.nextNumber,
        }));
      } else if (currentTab === "volunteers") {
        const list = await apiRequest<any[]>("/api/volunteers");
        setVolunteers(list);
      } else if (currentTab === "finance") {
        const list = await apiRequest<any[]>("/api/collections/receipts");
        setReceipts(list);
      } else if (currentTab === "governance") {
        const list = await apiRequest<any[]>("/api/collections/board_minutes");
        setBoardMinutes(list);
      } else if (currentTab === "users") {
        const list = await apiRequest<any[]>("/api/users");
        setUsersList(list);
      }
    } catch (err: any) {
      setError(err.message || "تعذر تحميل البيانات");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTabData(tab);
  }, [tab]);

  const handleSaveBeneficiary = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setNotice("");
    try {
      const res = await apiRequest<{ id: string; fileNumber: string }>(
        "/api/beneficiaries",
        {
          method: "POST",
          body: JSON.stringify(benForm),
        }
      );
      setNotice(`تم حفظ ملف الحالة بنجاح برقم ملف ${res.fileNumber}`);
      setBenForm({
        fileNumber: "",
        isTransient: false,
        name: "",
        nid: "",
        phone: "",
        type: defaultCaseType,
        center: defaultCenter,
        village: "",
        description: "",
        researcherOpinion: "",
        rating: 2,
      });
      await loadTabData("beneficiaries");
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleDeleteBeneficiary = async (id: string) => {
    try {
      await apiRequest(`/api/beneficiaries/${id}`, { method: "DELETE" });
      setBeneficiaries((prev) => prev.filter((b) => b.id !== id));
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleAiExtract = async () => {
    if (!rawText.trim()) return;
    setAiBusy(true);
    setError("");
    try {
      const extracted = await apiRequest<any>("/api/extract-beneficiary", {
        method: "POST",
        body: JSON.stringify({ text: rawText }),
      });
      setBenForm((prev) => ({
        ...prev,
        name: extracted.name || prev.name,
        nid: extracted.nid || prev.nid,
        phone: extracted.phone || prev.phone,
        type: extracted.type || prev.type,
        center: extracted.center || prev.center,
        village: extracted.village || prev.village,
        description: extracted.description || prev.description,
        researcherOpinion: extracted.researcherOpinion || prev.researcherOpinion,
        rating: Number(extracted.rating) || prev.rating,
      }));
      setNotice("تم استخراج بيانات الحالة بالذكاء الاصطناعي");
    } catch (err: any) {
      setError(err.message);
    } finally {
      setAiBusy(false);
    }
  };

  const handleRephraseField = async (
    fieldType: "description" | "researcherOpinion"
  ) => {
    const text = benForm[fieldType];
    if (!text.trim()) return;
    setAiBusy(true);
    setError("");
    try {
      const res = await apiRequest<{ rephrasedText: string }>(
        "/api/ai-rephrase-text",
        {
          method: "POST",
          body: JSON.stringify({
            text,
            fieldType,
            caseContext: { name: benForm.name, type: benForm.type },
          }),
        }
      );
      if (res.rephrasedText) {
        setBenForm((prev) => ({ ...prev, [fieldType]: res.rephrasedText }));
        setNotice("تمت إعادة الصياغة الاحترافية بنجاح");
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setAiBusy(false);
    }
  };

  const handleRateVolunteer = async (id: string) => {
    try {
      await apiRequest(`/api/volunteers/${id}/rate`, {
        method: "PUT",
        body: JSON.stringify(rateForm),
      });
      setNotice("تم حفظ تقييم المتطوع");
      setRateTarget(null);
      setRateForm({ score: 5, notes: "" });
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleSaveReceipt = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest("/api/collections/receipts", {
        method: "POST",
        body: JSON.stringify({
          ...receiptForm,
          amount: Number(receiptForm.amount || 0),
        }),
      });
      setReceiptForm({
        receiptNumber: "",
        name: "",
        amount: "",
        date: new Date().toISOString().slice(0, 10),
        type: "تبرع نقدي",
        notes: "",
      });
      setNotice("تم قيد الإيصال بنجاح");
      await loadTabData("finance");
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleSmartEstimate = async () => {
    if (!estimateItemName.trim()) return;
    setAiBusy(true);
    setError("");
    try {
      const res = await apiRequest<{ estimates: any[] }>(
        "/api/smart-estimate-prices",
        {
          method: "POST",
          body: JSON.stringify({
            items: [
              {
                id: "1",
                name: estimateItemName.trim(),
                unit: estimateUnit,
                condition: "جديد",
              },
            ],
          }),
        }
      );
      setEstimateResults(res.estimates || []);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setAiBusy(false);
    }
  };

  const handleFormatAgenda = async () => {
    if (!minuteForm.agenda.trim()) return;
    setAiBusy(true);
    setError("");
    try {
      const res = await apiRequest<{ formattedText: string }>(
        "/api/format-meeting-minutes",
        {
          method: "POST",
          body: JSON.stringify({ text: minuteForm.agenda }),
        }
      );
      if (res.formattedText) {
        setMinuteForm((prev) => ({ ...prev, agenda: res.formattedText }));
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setAiBusy(false);
    }
  };

  const handleSaveBoardMinute = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest("/api/collections/board_minutes", {
        method: "POST",
        body: JSON.stringify({ ...minuteForm, status: "approved" }),
      });
      setMinuteForm({
        minuteNumber: "",
        fiscalYear: String(new Date().getFullYear()),
        date: new Date().toISOString().slice(0, 10),
        meetingType: "دوري",
        agenda: "",
      });
      setNotice("تم اعتماد وحفظ محضر مجلس الإدارة");
      await loadTabData("governance");
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleRoleChange = async (id: string, role: string) => {
    try {
      await apiRequest(`/api/users/${id}/role`, {
        method: "PUT",
        body: JSON.stringify({ role }),
      });
      await loadTabData("users");
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleDeleteUser = async (id: string) => {
    try {
      await apiRequest(`/api/users/${id}`, { method: "DELETE" });
      setUsersList((prev) => prev.filter((u) => u.id !== id));
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setNotice("");
    try {
      const centers = centersInput
        .split("\n")
        .map((c) => c.trim())
        .filter(Boolean);
      const updated: CharitySettings = {
        general: { ...settingsForm.general },
        lookups: {
          ...settingsForm.lookups,
          centers: centers.length > 0 ? centers : settingsForm.lookups.centers,
        },
      };
      await saveSystemSettings(updated);
      onSettingsUpdated(updated);
      setNotice("تم حفظ إعدادات الجمعية وتحديث الهوية والمناطق بنجاح");
    } catch (err: any) {
      setError(err.message || "تعذر حفظ الإعدادات");
    }
  };

  const tabs: Array<{ id: AdminTab; label: string; icon: React.ReactNode }> = [
    {
      id: "beneficiaries",
      label: "المستفيدون والأبحاث",
      icon: <Users className="w-4 h-4" />,
    },
    {
      id: "volunteers",
      label: "إدارة المتطوعين",
      icon: <HeartHandshake className="w-4 h-4" />,
    },
    {
      id: "finance",
      label: "المالية والتثمين",
      icon: <Receipt className="w-4 h-4" />,
    },
    {
      id: "governance",
      label: "محاضر الإدارة والحوكمة",
      icon: <BookOpen className="w-4 h-4" />,
    },
    {
      id: "users",
      label: "المستخدمون والصلاحيات",
      icon: <UserCog className="w-4 h-4" />,
    },
    {
      id: "settings",
      label: "إعدادات النظام",
      icon: <Settings className="w-4 h-4" />,
    },
  ];

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">
            لوحة الإدارة والعمليات — {settings.general.shortName}
          </h2>
          <p className="text-xs text-slate-500">
            مرحباً {user.name} ({user.role}) — {user.email}
          </p>
        </div>
        <button
          onClick={() => loadTabData(tab)}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          <span>تحديث البيانات</span>
        </button>
      </div>

      <div className="flex flex-wrap gap-2">
        {tabs.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition cursor-pointer ${
              tab === t.id
                ? "bg-[#0f766e] text-white shadow-sm"
                : "bg-white text-slate-700 border border-slate-200 hover:bg-slate-50"
            }`}
          >
            {t.icon}
            <span>{t.label}</span>
          </button>
        ))}
      </div>

      {error && (
        <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-sm text-rose-800">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-sm text-emerald-800">
          {notice}
        </div>
      )}

      {tab === "beneficiaries" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
            <h3 className="font-bold text-slate-900 flex items-center gap-2">
              <Plus className="w-4 h-4 text-[#0f766e]" />
              <span>إضافة ملف حالة جديد</span>
            </h3>

            <div className="rounded-xl bg-teal-50/70 border border-teal-200/70 p-3 space-y-2">
              <label className="text-xs font-bold text-[#0f766e] flex items-center gap-1">
                <Sparkles className="w-3.5 h-3.5" />
                <span>استخراج ذكي من نص البحث الاجتماعي</span>
              </label>
              <textarea
                rows={2}
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
                placeholder="الصق هنا نصاً عشوائياً من ملف وورد أو واتساب..."
                className="w-full rounded-lg border border-teal-200 bg-white p-2 text-xs"
              />
              <button
                type="button"
                disabled={aiBusy}
                onClick={handleAiExtract}
                className="rounded-lg bg-[#0f766e] text-white px-3 py-1.5 text-xs font-bold cursor-pointer disabled:opacity-60"
              >
                {aiBusy ? "جاري المعالجة..." : "استخراج الحقول تلقائياً"}
              </button>
            </div>

            <form onSubmit={handleSaveBeneficiary} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    رقم الملف
                  </label>
                  <input
                    value={benForm.fileNumber}
                    onChange={(e) =>
                      setBenForm({ ...benForm, fileNumber: e.target.value })
                    }
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    الحالة الاجتماعية
                  </label>
                  <select
                    value={benForm.type}
                    onChange={(e) =>
                      setBenForm({ ...benForm, type: e.target.value })
                    }
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
                  >
                    {settings.lookups.caseTypes.map((ct) => (
                      <option key={ct} value={ct}>
                        {ct}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <input
                required
                value={benForm.name}
                onChange={(e) => setBenForm({ ...benForm, name: e.target.value })}
                placeholder="اسم عائل الأسرة *"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />

              <div className="grid grid-cols-2 gap-3">
                <input
                  value={benForm.nid}
                  onChange={(e) => setBenForm({ ...benForm, nid: e.target.value })}
                  placeholder="الرقم القومي"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
                <input
                  value={benForm.phone}
                  onChange={(e) =>
                    setBenForm({ ...benForm, phone: e.target.value })
                  }
                  placeholder="رقم الهاتف"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <select
                  value={benForm.center}
                  onChange={(e) =>
                    setBenForm({ ...benForm, center: e.target.value })
                  }
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
                >
                  {settings.lookups.centers.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <input
                  value={benForm.village}
                  onChange={(e) =>
                    setBenForm({ ...benForm, village: e.target.value })
                  }
                  placeholder="القرية / الحي"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <div className="flex justify-between items-center mb-1">
                  <label className="text-xs font-semibold text-slate-600">
                    وصف السكن والحالة
                  </label>
                  <button
                    type="button"
                    disabled={aiBusy}
                    onClick={() => handleRephraseField("description")}
                    className="text-xs text-[#0f766e] font-bold hover:underline cursor-pointer"
                  >
                    صياغة ذكية
                  </button>
                </div>
                <textarea
                  rows={2}
                  value={benForm.description}
                  onChange={(e) =>
                    setBenForm({ ...benForm, description: e.target.value })
                  }
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <div className="flex justify-between items-center mb-1">
                  <label className="text-xs font-semibold text-slate-600">
                    رأي الباحث
                  </label>
                  <button
                    type="button"
                    disabled={aiBusy}
                    onClick={() => handleRephraseField("researcherOpinion")}
                    className="text-xs text-[#0f766e] font-bold hover:underline cursor-pointer"
                  >
                    صياغة ذكية
                  </button>
                </div>
                <textarea
                  rows={2}
                  value={benForm.researcherOpinion}
                  onChange={(e) =>
                    setBenForm({
                      ...benForm,
                      researcherOpinion: e.target.value,
                    })
                  }
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <button
                type="submit"
                className="w-full rounded-xl bg-[#0f766e] hover:bg-[#115e59] text-white font-bold py-2.5 text-sm cursor-pointer"
              >
                حفظ ملف المستفيد
              </button>
            </form>
          </div>

          <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
            <h3 className="font-bold text-slate-900">
              سجل المستفيدين ({beneficiaries.length})
            </h3>
            {beneficiaries.length === 0 ? (
              <p className="text-sm text-slate-500 py-8 text-center">
                لا توجد ملفات مستفيدين مسجلة حالياً. أضف أول حالة من النموذج الجانبي.
              </p>
            ) : (
              <div className="space-y-3 max-h-[540px] overflow-y-auto">
                {beneficiaries.map((b) => (
                  <div
                    key={b.id}
                    className="rounded-xl border border-slate-200 p-4 flex items-start justify-between gap-4"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="rounded bg-teal-50 text-[#0f766e] px-2 py-0.5 text-xs font-mono font-bold">
                          #{b.fileNumber}
                        </span>
                        <h4 className="font-bold text-slate-900">{b.name}</h4>
                        <span className="text-xs text-slate-500">({b.type})</span>
                      </div>
                      <p className="text-xs text-slate-600">
                        {b.center} {b.village ? `- ${b.village}` : ""} • هاتف:{" "}
                        {b.phone || "—"}
                      </p>
                      {b.description && (
                        <p className="text-xs text-slate-700">{b.description}</p>
                      )}
                    </div>
                    {user.role === "admin" && (
                      <button
                        onClick={() => handleDeleteBeneficiary(b.id)}
                        className="text-rose-600 hover:bg-rose-50 p-2 rounded-lg cursor-pointer"
                        title="حذف"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === "volunteers" && (
        <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
          <h3 className="font-bold text-slate-900">
            قائمة المتطوعين المسجلين ({volunteers.length})
          </h3>
          {volunteers.length === 0 ? (
            <p className="text-sm text-slate-500 py-6 text-center">
              لا يوجد متطوعون مسجلون حالياً.
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {volunteers.map((v) => (
                <div
                  key={v.id}
                  className="rounded-xl border border-slate-200 p-4 space-y-2"
                >
                  <div className="flex items-center justify-between">
                    <div>
                      <span className="text-xs font-mono font-bold text-[#0f766e]">
                        {v.ref}
                      </span>
                      <h4 className="font-bold text-slate-900">{v.name}</h4>
                    </div>
                    <button
                      onClick={() =>
                        setRateTarget(rateTarget === v.id ? null : v.id)
                      }
                      className="inline-flex items-center gap-1 rounded-lg bg-amber-50 text-amber-800 px-3 py-1.5 text-xs font-bold cursor-pointer"
                    >
                      <Star className="w-3.5 h-3.5" />
                      <span>تقييم</span>
                    </button>
                  </div>
                  <p className="text-xs text-slate-600">
                    هاتف: {v.phone} • العنوان: {v.address || "—"}
                  </p>

                  {rateTarget === v.id && (
                    <div className="pt-2 border-t border-slate-100 space-y-2">
                      <div className="flex gap-2">
                        <input
                          type="number"
                          min={1}
                          max={5}
                          value={rateForm.score}
                          onChange={(e) =>
                            setRateForm({
                              ...rateForm,
                              score: Number(e.target.value),
                            })
                          }
                          className="w-20 rounded-lg border border-slate-300 px-2 py-1 text-xs"
                        />
                        <input
                          value={rateForm.notes}
                          onChange={(e) =>
                            setRateForm({ ...rateForm, notes: e.target.value })
                          }
                          placeholder="ملاحظات التقييم"
                          className="flex-1 rounded-lg border border-slate-300 px-2 py-1 text-xs"
                        />
                        <button
                          onClick={() => handleRateVolunteer(v.id)}
                          className="rounded-lg bg-[#0f766e] text-white px-3 py-1 text-xs font-bold cursor-pointer"
                        >
                          حفظ
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === "finance" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
            <h3 className="font-bold text-slate-900">تسجيل إيصال / تبرع</h3>
            <form onSubmit={handleSaveReceipt} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <input
                  required
                  value={receiptForm.receiptNumber}
                  onChange={(e) =>
                    setReceiptForm({
                      ...receiptForm,
                      receiptNumber: e.target.value,
                    })
                  }
                  placeholder="رقم الإيصال"
                  className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
                <input
                  required
                  type="number"
                  value={receiptForm.amount}
                  onChange={(e) =>
                    setReceiptForm({ ...receiptForm, amount: e.target.value })
                  }
                  placeholder="المبلغ (ج.م)"
                  className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <input
                required
                value={receiptForm.name}
                onChange={(e) =>
                  setReceiptForm({ ...receiptForm, name: e.target.value })
                }
                placeholder="اسم المتبرع / العضو"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
              <button
                type="submit"
                className="w-full rounded-xl bg-[#0f766e] text-white font-bold py-2.5 text-sm cursor-pointer"
              >
                حفظ الإيصال
              </button>
            </form>

            <div className="space-y-2 pt-2 max-h-60 overflow-y-auto">
              {receipts.map((r) => (
                <div
                  key={r.id}
                  className="flex justify-between rounded-xl bg-slate-50 px-3 py-2 text-sm"
                >
                  <span>
                    #{r.receiptNumber} — {r.name}
                  </span>
                  <span className="font-bold text-[#0f766e]">
                    {r.amount} ج.م
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
            <h3 className="font-bold text-slate-900 flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-amber-600" />
              <span>التثمين الذكي للتبرعات العينية (سعر الجملة)</span>
            </h3>
            <div className="flex gap-2">
              <input
                value={estimateItemName}
                onChange={(e) => setEstimateItemName(e.target.value)}
                placeholder="اسم الصنف (مثال: كرتونة مواد غذائية / قلم جاف)"
                className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
              <input
                value={estimateUnit}
                onChange={(e) => setEstimateUnit(e.target.value)}
                placeholder="الوحدة"
                className="w-24 rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
              <button
                type="button"
                disabled={aiBusy}
                onClick={handleSmartEstimate}
                className="rounded-xl bg-[#0f766e] text-white px-4 py-2 text-sm font-bold cursor-pointer disabled:opacity-60"
              >
                تثمين
              </button>
            </div>
            {estimateResults.map((item, idx) => (
              <div
                key={idx}
                className="rounded-xl bg-amber-50 border border-amber-200 p-4 text-sm space-y-1"
              >
                <div className="flex justify-between font-bold text-amber-950">
                  <span>{item.itemName}</span>
                  <span>
                    {item.estimatedUnitPrice} ج.م / {item.unit}
                  </span>
                </div>
                <p className="text-xs text-slate-700">{item.explanation}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === "governance" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
            <h3 className="font-bold text-slate-900">تحرير محضر مجلس إدارة</h3>
            <form onSubmit={handleSaveBoardMinute} className="space-y-3">
              <div className="grid grid-cols-3 gap-2">
                <input
                  required
                  value={minuteForm.minuteNumber}
                  onChange={(e) =>
                    setMinuteForm({
                      ...minuteForm,
                      minuteNumber: e.target.value,
                    })
                  }
                  placeholder="رقم المحضر"
                  className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
                <input
                  required
                  type="date"
                  value={minuteForm.date}
                  onChange={(e) =>
                    setMinuteForm({ ...minuteForm, date: e.target.value })
                  }
                  className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
                <select
                  value={minuteForm.meetingType}
                  onChange={(e) =>
                    setMinuteForm({
                      ...minuteForm,
                      meetingType: e.target.value,
                    })
                  }
                  className="rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
                >
                  <option value="دوري">دوري</option>
                  <option value="طارئ">طارئ</option>
                </select>
              </div>
              <div className="flex justify-between items-center">
                <label className="text-xs font-semibold text-slate-600">
                  جدول الأعمال والقرارات
                </label>
                <button
                  type="button"
                  disabled={aiBusy}
                  onClick={handleFormatAgenda}
                  className="text-xs font-bold text-[#0f766e] hover:underline cursor-pointer"
                >
                  تنسيق احترافي بالذكاء الاصطناعي
                </button>
              </div>
              <textarea
                rows={5}
                required
                value={minuteForm.agenda}
                onChange={(e) =>
                  setMinuteForm({ ...minuteForm, agenda: e.target.value })
                }
                placeholder="اكتب مسودة جدول الأعمال والقرارات..."
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
              <button
                type="submit"
                className="w-full rounded-xl bg-[#0f766e] text-white font-bold py-2.5 text-sm cursor-pointer"
              >
                اعتماد وحفظ المحضر
              </button>
            </form>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-3">
            <h3 className="font-bold text-slate-900">
              سجل محاضر مجلس الإدارة ({boardMinutes.length})
            </h3>
            {boardMinutes.map((m) => (
              <div
                key={m.id}
                className="rounded-xl border border-slate-200 p-4 space-y-1"
              >
                <div className="flex justify-between font-bold text-sm text-slate-900">
                  <span>
                    محضر رقم {m.minuteNumber} ({m.meetingType})
                  </span>
                  <span className="text-xs text-slate-500">{m.date}</span>
                </div>
                <p className="text-xs text-slate-700 whitespace-pre-wrap">
                  {m.agenda}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === "users" && (
        <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
          <h3 className="font-bold text-slate-900">
            إدارة حسابات الموظفين والصلاحيات ({usersList.length})
          </h3>
          <div className="space-y-3">
            {usersList.map((u) => (
              <div
                key={u.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-4"
              >
                <div>
                  <p className="font-bold text-slate-900">{u.name}</p>
                  <p className="text-xs text-slate-500">{u.email}</p>
                </div>
                <div className="flex items-center gap-2">
                  <select
                    value={u.role}
                    onChange={(e) => handleRoleChange(u.id, e.target.value)}
                    className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs bg-white font-semibold"
                  >
                    <option value="admin">مدير نظام (admin)</option>
                    <option value="manager">مشرف (manager)</option>
                    <option value="team_leader">قائد فريق (team_leader)</option>
                    <option value="pending">قيد المراجعة (pending)</option>
                  </select>
                  <button
                    onClick={() => handleDeleteUser(u.id)}
                    className="text-rose-600 hover:bg-rose-50 p-1.5 rounded-lg cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === "settings" && (
        <form
          onSubmit={handleSaveSettings}
          className="bg-white rounded-2xl border border-slate-200 p-6 space-y-5 max-w-4xl"
        >
          <div>
            <h3 className="text-lg font-bold text-slate-900">
              إعدادات النظام وهوية الجمعية
            </h3>
            <p className="text-xs text-slate-500 mt-1">
              يتم تطبيق هذه الإعدادات فوراً في الواجهة الرئيسية، المطبوعات، والبحث الاجتماعي.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                اسم الجمعية الكامل
              </label>
              <input
                required
                value={settingsForm.general.associationName}
                onChange={(e) =>
                  setSettingsForm({
                    ...settingsForm,
                    general: {
                      ...settingsForm.general,
                      associationName: e.target.value,
                    },
                  })
                }
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                الاسم المختصر
              </label>
              <input
                required
                value={settingsForm.general.shortName}
                onChange={(e) =>
                  setSettingsForm({
                    ...settingsForm,
                    general: {
                      ...settingsForm.general,
                      shortName: e.target.value,
                    },
                  })
                }
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                رقم وسنة الإشهار
              </label>
              <input
                value={settingsForm.general.registrationNumber}
                onChange={(e) =>
                  setSettingsForm({
                    ...settingsForm,
                    general: {
                      ...settingsForm.general,
                      registrationNumber: e.target.value,
                    },
                  })
                }
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                المحافظة
              </label>
              <input
                value={settingsForm.general.governorate}
                onChange={(e) =>
                  setSettingsForm({
                    ...settingsForm,
                    general: {
                      ...settingsForm.general,
                      governorate: e.target.value,
                    },
                  })
                }
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                العنوان
              </label>
              <input
                value={settingsForm.general.address}
                onChange={(e) =>
                  setSettingsForm({
                    ...settingsForm,
                    general: {
                      ...settingsForm.general,
                      address: e.target.value,
                    },
                  })
                }
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                رقم الهاتف الرسمي
              </label>
              <input
                value={settingsForm.general.phone}
                onChange={(e) =>
                  setSettingsForm({
                    ...settingsForm,
                    general: {
                      ...settingsForm.general,
                      phone: e.target.value,
                    },
                  })
                }
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                الشعار النصي
              </label>
              <input
                value={settingsForm.general.slogan}
                onChange={(e) =>
                  setSettingsForm({
                    ...settingsForm,
                    general: {
                      ...settingsForm.general,
                      slogan: e.target.value,
                    },
                  })
                }
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                رابط أو مسار الشعار (Logo URL)
              </label>
              <input
                value={settingsForm.general.logoUrl}
                onChange={(e) =>
                  setSettingsForm({
                    ...settingsForm,
                    general: {
                      ...settingsForm.general,
                      logoUrl: e.target.value,
                    },
                  })
                }
                placeholder="/icon.svg"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                رابط صفحة فيسبوك
              </label>
              <input
                value={settingsForm.general.socialLinks?.facebook || ""}
                onChange={(e) =>
                  setSettingsForm({
                    ...settingsForm,
                    general: {
                      ...settingsForm.general,
                      socialLinks: {
                        ...settingsForm.general.socialLinks,
                        facebook: e.target.value,
                      },
                    },
                  })
                }
                placeholder="https://facebook.com/..."
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                رابط خرائط جوجل (Google Maps)
              </label>
              <input
                value={settingsForm.general.socialLinks?.mapsUrl || ""}
                onChange={(e) =>
                  setSettingsForm({
                    ...settingsForm,
                    general: {
                      ...settingsForm.general,
                      socialLinks: {
                        ...settingsForm.general.socialLinks,
                        mapsUrl: e.target.value,
                      },
                    },
                  })
                }
                placeholder="https://maps.google.com/..."
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              قائمة المراكز والقرى والأحياء (كل منطقة في سطر مستقل)
            </label>
            <textarea
              rows={4}
              value={centersInput}
              onChange={(e) => setCentersInput(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <button
            type="submit"
            className="inline-flex items-center gap-2 rounded-xl bg-[#0f766e] hover:bg-[#115e59] text-white font-bold px-6 py-2.5 text-sm cursor-pointer"
          >
            <Save className="w-4 h-4" />
            <span>حفظ إعدادات النظام</span>
          </button>
        </form>
      )}
    </div>
  );
}
