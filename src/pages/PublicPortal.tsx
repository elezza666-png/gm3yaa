import React, { useState } from "react";
import {
  HeartHandshake,
  Users,
  UserCheck,
  Clock,
  Award,
  FileUp,
  CheckCircle2,
  MapPin,
  ShieldCheck,
  Sparkles,
  Phone,
} from "lucide-react";
import { apiRequest, CharitySettings } from "../services/api";
import { uploadVolunteerDocumentsToDrive } from "../lib/firebase";

interface PublicPortalProps {
  activeSection: "home" | "volunteer-register" | "volunteer-portal";
  settings: CharitySettings;
  onNavigate: (section: "home" | "volunteer-register" | "volunteer-portal") => void;
  onOpenStaffAuth: () => void;
}

const VOLUNTEER_FIELDS = [
  "توزيع المساعدات الغذائية والعينية",
  "البحث الاجتماعي الميداني",
  "التنظيم اللوجستي والفعاليات",
  "الدعم التعليمي والأنشطة",
  "الإعلام والتوثيق والتصميم",
  "القوافل الطبية والصحية",
];

const AVAILABILITY_OPTIONS = [
  "الفترة الصباحية",
  "الفترة المسائية",
  "نهاية الأسبوع (الجمعة والسبت)",
  "الطوارئ والحملات الموسمية",
];

export default function PublicPortal({
  activeSection,
  settings,
  onNavigate,
  onOpenStaffAuth,
}: PublicPortalProps) {
  const { general } = settings;

  const [regForm, setRegForm] = useState({
    name: "",
    nid: "",
    phone: "",
    phone2: "",
    whatsapp: "",
    email: "",
    address: "",
    qualification: "",
    volfields: [] as string[],
    volfieldsOther: "",
    avail: [] as string[],
  });
  const [files, setFiles] = useState<{
    personalImage?: File;
    frontImage?: File;
    backImage?: File;
  }>({});
  const [regLoading, setRegLoading] = useState(false);
  const [regError, setRegError] = useState("");
  const [regSuccess, setRegSuccess] = useState<{ ref: string; message?: string } | null>(null);

  const [loginForm, setLoginForm] = useState({ nid: "", phone: "" });
  const [volunteer, setVolunteer] = useState<any>(null);
  const [hoursList, setHoursList] = useState<any[]>([]);
  const [ratingsList, setRatingsList] = useState<any[]>([]);
  const [portalLoading, setPortalLoading] = useState(false);
  const [portalError, setPortalError] = useState("");
  const [hourForm, setHourForm] = useState({
    campaign: "",
    hours: "",
    date: new Date().toISOString().slice(0, 10),
    note: "",
  });
  const [hourMsg, setHourMsg] = useState("");
  const [profileSaving, setProfileSaving] = useState(false);

  const toggleSelection = (list: string[], value: string) =>
    list.includes(value) ? list.filter((i) => i !== value) : [...list, value];

  const handleVolunteerRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setRegError("");
    setRegSuccess(null);
    setRegLoading(true);
    try {
      const res = await apiRequest<{ success: boolean; ref: string; id: string }>(
        "/api/volunteers/register",
        {
          method: "POST",
          body: JSON.stringify(regForm),
        }
      );

      let uploadMessage: string | undefined;
      if (files.personalImage || files.frontImage || files.backImage) {
        const fd = new FormData();
        fd.append("volunteerName", regForm.name);
        fd.append("volunteerRef", res.ref);
        if (files.personalImage) fd.append("personalImage", files.personalImage);
        if (files.frontImage) fd.append("frontImage", files.frontImage);
        if (files.backImage) fd.append("backImage", files.backImage);
        const uploadRes = await uploadVolunteerDocumentsToDrive(fd);
        uploadMessage = uploadRes.message;
      }

      setRegSuccess({ ref: res.ref, message: uploadMessage });
      setRegForm({
        name: "",
        nid: "",
        phone: "",
        phone2: "",
        whatsapp: "",
        email: "",
        address: "",
        qualification: "",
        volfields: [],
        volfieldsOther: "",
        avail: [],
      });
      setFiles({});
    } catch (err: any) {
      setRegError(err.message || "تعذر إتمام التسجيل");
    } finally {
      setRegLoading(false);
    }
  };

  const loadVolunteerActivity = async (ref: string) => {
    const [hrs, rts] = await Promise.all([
      apiRequest<any[]>(`/api/volunteers/${encodeURIComponent(ref)}/hours`),
      apiRequest<any[]>(`/api/volunteers/${encodeURIComponent(ref)}/ratings`),
    ]);
    setHoursList(hrs);
    setRatingsList(rts);
  };

  const handlePortalLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setPortalError("");
    setPortalLoading(true);
    try {
      const vol = await apiRequest<any>("/api/volunteers/portal-login", {
        method: "POST",
        body: JSON.stringify(loginForm),
      });
      setVolunteer(vol);
      await loadVolunteerActivity(vol.ref);
    } catch (err: any) {
      setPortalError(err.message || "تعذر تسجيل الدخول");
    } finally {
      setPortalLoading(false);
    }
  };

  const handleAddHours = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!volunteer) return;
    setHourMsg("");
    try {
      await apiRequest(`/api/volunteers/${encodeURIComponent(volunteer.ref)}/hours`, {
        method: "POST",
        body: JSON.stringify({
          phone: volunteer.phone || loginForm.phone,
          email: volunteer.email,
          ...hourForm,
          hours: Number(hourForm.hours),
        }),
      });
      setHourForm({
        campaign: "",
        hours: "",
        date: new Date().toISOString().slice(0, 10),
        note: "",
      });
      setHourMsg("تم تسجيل ساعات التطوع بنجاح");
      await loadVolunteerActivity(volunteer.ref);
    } catch (err: any) {
      setHourMsg(err.message || "تعذر تسجيل الساعات");
    }
  };

  const handleUpdateVolunteerProfile = async () => {
    if (!volunteer) return;
    setProfileSaving(true);
    try {
      await apiRequest(`/api/volunteers/${encodeURIComponent(volunteer.ref)}/profile`, {
        method: "PUT",
        body: JSON.stringify({
          phone: volunteer.phone || loginForm.phone,
          phone2: volunteer.phone2 || "",
          email: volunteer.email || "",
          volfields: volunteer.volfields || [],
          volfieldsOther: volunteer.volfieldsOther || "",
          avail: volunteer.avail || [],
        }),
      });
      setHourMsg("تم تحديث بيانات المتطوع بنجاح");
    } catch (err: any) {
      setHourMsg(err.message || "تعذر تحديث البيانات");
    } finally {
      setProfileSaving(false);
    }
  };

  if (activeSection === "home") {
    return (
      <div className="space-y-10">
        <section className="relative overflow-hidden rounded-3xl bg-gradient-to-bl from-[#0f766e] via-[#115e59] to-[#0d4f4b] text-white p-8 md:p-12 shadow-xl">
          <div className="relative z-10 max-w-3xl space-y-5">
            <div className="inline-flex flex-wrap items-center gap-2 rounded-full bg-white/15 px-4 py-1.5 text-sm font-medium backdrop-blur-sm">
              <MapPin className="w-4 h-4 text-amber-300" />
              <span>
                مؤسسة أهلية مشهرة ({general.registrationNumber}) — {general.governorate}
              </span>
            </div>
            <h1 className="text-3xl md:text-5xl font-extrabold leading-tight">
              {general.associationName}
            </h1>
            <p className="text-lg md:text-xl text-teal-50/95 leading-relaxed">
              {general.slogan}. منصة رقمية متكاملة لإدارة ملفات المستفيدين، الأبحاث الاجتماعية، التبرعات، المتطوعين، والحوكمة المؤسسية.
            </p>
            {(general.address || general.phone) && (
              <div className="flex flex-wrap items-center gap-4 text-xs sm:text-sm text-teal-100">
                {general.address && (
                  <span className="inline-flex items-center gap-1.5">
                    <MapPin className="w-4 h-4 text-amber-300" />
                    <span>{general.address}</span>
                  </span>
                )}
                {general.phone && (
                  <span className="inline-flex items-center gap-1.5">
                    <Phone className="w-4 h-4 text-amber-300" />
                    <span>{general.phone}</span>
                  </span>
                )}
              </div>
            )}
            <div className="flex flex-wrap gap-3 pt-2">
              <button
                onClick={() => onNavigate("volunteer-register")}
                className="inline-flex items-center gap-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-900 font-bold px-6 py-3 transition shadow-md cursor-pointer"
              >
                <HeartHandshake className="w-5 h-5" />
                <span>انضم كمتطوع جديد</span>
              </button>
              <button
                onClick={() => onNavigate("volunteer-portal")}
                className="inline-flex items-center gap-2 rounded-xl bg-white/15 hover:bg-white/25 text-white font-semibold px-6 py-3 transition border border-white/25 cursor-pointer"
              >
                <UserCheck className="w-5 h-5" />
                <span>بوابة المتطوعين</span>
              </button>
              <button
                onClick={onOpenStaffAuth}
                className="inline-flex items-center gap-2 rounded-xl bg-slate-900/40 hover:bg-slate-900/60 text-white font-semibold px-6 py-3 transition border border-white/20 cursor-pointer"
              >
                <ShieldCheck className="w-5 h-5 text-amber-300" />
                <span>دخول الإدارة والباحثين</span>
              </button>
            </div>
          </div>
        </section>

        <section className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="rounded-2xl bg-white p-6 shadow-sm border border-slate-200/80 space-y-3">
            <div className="w-12 h-12 rounded-xl bg-teal-50 text-[#0f766e] flex items-center justify-center">
              <Users className="w-6 h-6" />
            </div>
            <h2 className="text-lg font-bold text-slate-900">إدارة الحالات والأبحاث</h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              توثيق ملفات الأسر المستحقة مع تشفير البيانات الحساسة، ترقيم تلقائي للملفات الأساسية والعابرة، ودعم الذكاء الاصطناعي لصياغة التقارير.
            </p>
          </div>

          <div className="rounded-2xl bg-white p-6 shadow-sm border border-slate-200/80 space-y-3">
            <div className="w-12 h-12 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
              <Sparkles className="w-6 h-6" />
            </div>
            <h2 className="text-lg font-bold text-slate-900">المالية والتثمين الذكي</h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              سجل الإيصالات وسندات الصرف والعهد، متابعة اشتراكات الجمعية العمومية، وتقدير أسعار التبرعات العينية بسعر الجملة.
            </p>
          </div>

          <div className="rounded-2xl bg-white p-6 shadow-sm border border-slate-200/80 space-y-3">
            <div className="w-12 h-12 rounded-xl bg-teal-50 text-[#0f766e] flex items-center justify-center">
              <Award className="w-6 h-6" />
            </div>
            <h2 className="text-lg font-bold text-slate-900">بوابة التطوع والأثر</h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              تسجيل إلكتروني فوري برقم مرجعي موحد، توثيق ساعات العمل التطوعي، متابعة التقييمات الدورية، وأرشفة مستندات المتطوعين.
            </p>
          </div>
        </section>
      </div>
    );
  }

  if (activeSection === "volunteer-register") {
    return (
      <div className="max-w-3xl mx-auto bg-white rounded-2xl shadow-sm border border-slate-200 p-6 md:p-8 space-y-6">
        <div className="border-b border-slate-100 pb-4">
          <h2 className="text-2xl font-bold text-slate-900">
            استمارة تسجيل متطوع جديد — {general.shortName}
          </h2>
          <p className="text-sm text-slate-600 mt-1">
            يتم إصدار رقم مرجعي (VOL-XXXX) تلقائياً فور إرسال الاستمارة لتتمكن من الدخول إلى بوابة المتطوعين.
          </p>
        </div>

        {regSuccess && (
          <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-5 text-emerald-900 space-y-2">
            <div className="flex items-center gap-2 font-bold text-lg">
              <CheckCircle2 className="w-6 h-6 text-emerald-600" />
              <span>تم تسجيلك كمتطوع بنجاح!</span>
            </div>
            <p className="text-sm">
              الرقم المرجعي الخاص بك:{" "}
              <span className="font-mono font-bold bg-white px-2.5 py-0.5 rounded border border-emerald-300">
                {regSuccess.ref}
              </span>
            </p>
            {regSuccess.message && <p className="text-xs text-emerald-800">{regSuccess.message}</p>}
            <button
              type="button"
              onClick={() => onNavigate("volunteer-portal")}
              className="mt-2 inline-flex items-center gap-1.5 text-sm font-bold text-[#0f766e] underline cursor-pointer"
            >
              <span>الانتقال إلى بوابة المتطوعين</span>
            </button>
          </div>
        )}

        {regError && (
          <div className="rounded-xl bg-rose-50 border border-rose-200 p-4 text-sm text-rose-800 font-medium">
            {regError}
          </div>
        )}

        <form onSubmit={handleVolunteerRegister} className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1">الاسم رباعي *</label>
              <input
                required
                value={regForm.name}
                onChange={(e) => setRegForm({ ...regForm, name: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#0f766e]"
                placeholder="الاسم الكامل"
              />
            </div>
            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1">الرقم القومي (14 رقم) *</label>
              <input
                required
                maxLength={14}
                value={regForm.nid}
                onChange={(e) => setRegForm({ ...regForm, nid: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#0f766e]"
                placeholder="أدخل 14 رقماً"
              />
            </div>
            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1">رقم الهاتف الأساسي *</label>
              <input
                required
                value={regForm.phone}
                onChange={(e) => setRegForm({ ...regForm, phone: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#0f766e]"
                placeholder="01xxxxxxxxx"
              />
            </div>
            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1">رقم الواتساب</label>
              <input
                value={regForm.whatsapp}
                onChange={(e) => setRegForm({ ...regForm, whatsapp: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#0f766e]"
                placeholder="اختياري"
              />
            </div>
            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1">البريد الإلكتروني</label>
              <input
                type="email"
                value={regForm.email}
                onChange={(e) => setRegForm({ ...regForm, email: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#0f766e]"
                placeholder="name@example.com"
              />
            </div>
            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1">المؤهل الدراسي</label>
              <input
                value={regForm.qualification}
                onChange={(e) => setRegForm({ ...regForm, qualification: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#0f766e]"
                placeholder="بكالوريوس / طالب / ..."
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-semibold text-slate-700 mb-1">العنوان التفصيلي</label>
            <input
              value={regForm.address}
              onChange={(e) => setRegForm({ ...regForm, address: e.target.value })}
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#0f766e]"
              placeholder="المركز / القرية / الحي"
            />
          </div>

          <div>
            <label className="block text-sm font-semibold text-slate-700 mb-2">مجالات التطوع المفضلة</label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {VOLUNTEER_FIELDS.map((field) => (
                <label
                  key={field}
                  className="flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm cursor-pointer hover:bg-slate-50"
                >
                  <input
                    type="checkbox"
                    checked={regForm.volfields.includes(field)}
                    onChange={() =>
                      setRegForm({
                        ...regForm,
                        volfields: toggleSelection(regForm.volfields, field),
                      })
                    }
                    className="accent-[#0f766e]"
                  />
                  <span>{field}</span>
                </label>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-sm font-semibold text-slate-700 mb-2">أوقات التفرغ المتاحة</label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {AVAILABILITY_OPTIONS.map((slot) => (
                <label
                  key={slot}
                  className="flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm cursor-pointer hover:bg-slate-50"
                >
                  <input
                    type="checkbox"
                    checked={regForm.avail.includes(slot)}
                    onChange={() =>
                      setRegForm({
                        ...regForm,
                        avail: toggleSelection(regForm.avail, slot),
                      })
                    }
                    className="accent-[#0f766e]"
                  />
                  <span>{slot}</span>
                </label>
              ))}
            </div>
          </div>

          <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-3">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-800">
              <FileUp className="w-4 h-4 text-[#0f766e]" />
              <span>المستندات المرفقة (اختياري)</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <label className="block">
                <span className="block text-slate-600 mb-1">صورة شخصية</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => setFiles({ ...files, personalImage: e.target.files?.[0] })}
                  className="w-full text-slate-700"
                />
              </label>
              <label className="block">
                <span className="block text-slate-600 mb-1">بطاقة الرقم القومي (وجه)</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => setFiles({ ...files, frontImage: e.target.files?.[0] })}
                  className="w-full text-slate-700"
                />
              </label>
              <label className="block">
                <span className="block text-slate-600 mb-1">بطاقة الرقم القومي (ظهر)</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => setFiles({ ...files, backImage: e.target.files?.[0] })}
                  className="w-full text-slate-700"
                />
              </label>
            </div>
          </div>

          <button
            type="submit"
            disabled={regLoading}
            className="w-full rounded-xl bg-[#0f766e] hover:bg-[#115e59] disabled:opacity-60 text-white font-bold py-3 transition cursor-pointer"
          >
            {regLoading ? "جاري التسجيل..." : "إرسال استمارة التطوع"}
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      {!volunteer ? (
        <div className="max-w-md mx-auto bg-white rounded-2xl shadow-sm border border-slate-200 p-6 md:p-8 space-y-5">
          <div>
            <h2 className="text-2xl font-bold text-slate-900">بوابة المتطوعين</h2>
            <p className="text-sm text-slate-600 mt-1">
              سجل الدخول بالرقم القومي ورقم الهاتف المسجل لمتابعة ساعاتك وتقييماتك.
            </p>
          </div>
          {portalError && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-sm text-rose-800">
              {portalError}
            </div>
          )}
          <form onSubmit={handlePortalLogin} className="space-y-4">
            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1">الرقم القومي</label>
              <input
                required
                value={loginForm.nid}
                onChange={(e) => setLoginForm({ ...loginForm, nid: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
                placeholder="14 رقماً"
              />
            </div>
            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1">رقم الهاتف</label>
              <input
                required
                value={loginForm.phone}
                onChange={(e) => setLoginForm({ ...loginForm, phone: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
                placeholder="01xxxxxxxxx"
              />
            </div>
            <button
              type="submit"
              disabled={portalLoading}
              className="w-full rounded-xl bg-[#0f766e] hover:bg-[#115e59] text-white font-bold py-2.5 transition cursor-pointer"
            >
              {portalLoading ? "جاري التحقق..." : "دخول البوابة"}
            </button>
          </form>
        </div>
      ) : (
        <div className="space-y-6">
          <div className="bg-white rounded-2xl border border-slate-200 p-6 flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-xl font-bold text-slate-900">{volunteer.name}</h2>
                <span className="rounded-lg bg-teal-50 text-[#0f766e] border border-teal-200 px-2.5 py-0.5 text-xs font-mono font-bold">
                  {volunteer.ref}
                </span>
              </div>
              <p className="text-sm text-slate-600 mt-1">
                الحالة: {volunteer.status === "approved" ? "معتمد" : "قيد المراجعة"} • إجمالي الساعات:{" "}
                {hoursList.reduce((sum, h) => sum + Number(h.hours || 0), 0)} ساعة
              </p>
            </div>
            <button
              onClick={() => setVolunteer(null)}
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              تسجيل الخروج
            </button>
          </div>

          {hourMsg && (
            <div className="rounded-xl bg-teal-50 border border-teal-200 p-3 text-sm text-teal-900 font-medium">
              {hourMsg}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
              <div className="flex items-center gap-2 font-bold text-slate-900">
                <Clock className="w-5 h-5 text-[#0f766e]" />
                <h3>تسجيل ساعات تطوع جديدة</h3>
              </div>
              <form onSubmit={handleAddHours} className="space-y-3">
                <input
                  required
                  value={hourForm.campaign}
                  onChange={(e) => setHourForm({ ...hourForm, campaign: e.target.value })}
                  placeholder="اسم الحملة أو النشاط"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
                <div className="grid grid-cols-2 gap-3">
                  <input
                    required
                    type="number"
                    min="0.5"
                    step="0.5"
                    value={hourForm.hours}
                    onChange={(e) => setHourForm({ ...hourForm, hours: e.target.value })}
                    placeholder="عدد الساعات"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                  <input
                    required
                    type="date"
                    value={hourForm.date}
                    onChange={(e) => setHourForm({ ...hourForm, date: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <input
                  value={hourForm.note}
                  onChange={(e) => setHourForm({ ...hourForm, note: e.target.value })}
                  placeholder="ملاحظات (اختياري)"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
                <button
                  type="submit"
                  className="w-full rounded-xl bg-[#0f766e] hover:bg-[#115e59] text-white font-bold py-2.5 text-sm cursor-pointer"
                >
                  حفظ الساعات
                </button>
              </form>

              <div className="pt-2 space-y-2 max-h-60 overflow-y-auto">
                {hoursList.length === 0 ? (
                  <p className="text-xs text-slate-500">لا توجد ساعات مسجلة حتى الآن.</p>
                ) : (
                  hoursList.map((h) => (
                    <div
                      key={h.id}
                      className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-sm"
                    >
                      <div>
                        <p className="font-semibold text-slate-800">{h.campaign}</p>
                        <p className="text-xs text-slate-500">{h.date}</p>
                      </div>
                      <span className="font-bold text-[#0f766e]">{h.hours} س</span>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
              <div className="flex items-center gap-2 font-bold text-slate-900">
                <Award className="w-5 h-5 text-amber-600" />
                <h3>التقييمات وتحديث البيانات</h3>
              </div>
              <div className="space-y-2 max-h-40 overflow-y-auto">
                {ratingsList.length === 0 ? (
                  <p className="text-xs text-slate-500">لا توجد تقييمات مسجلة بعد.</p>
                ) : (
                  ratingsList.map((r) => (
                    <div key={r.id} className="rounded-xl bg-amber-50/70 border border-amber-200/70 p-3 text-sm">
                      <div className="flex justify-between font-bold text-amber-900">
                        <span>التقييم: {r.score || r.rating || "—"} / 5</span>
                        <span className="text-xs font-normal">{r.ratedBy}</span>
                      </div>
                      {r.notes && <p className="text-xs text-slate-700 mt-1">{r.notes}</p>}
                    </div>
                  ))
                )}
              </div>

              <div className="border-t border-slate-100 pt-4 space-y-3">
                <label className="block text-xs font-semibold text-slate-600">البريد الإلكتروني</label>
                <input
                  value={volunteer.email || ""}
                  onChange={(e) => setVolunteer({ ...volunteer, email: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
                <label className="block text-xs font-semibold text-slate-600">هاتف بديل</label>
                <input
                  value={volunteer.phone2 || ""}
                  onChange={(e) => setVolunteer({ ...volunteer, phone2: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
                <button
                  type="button"
                  disabled={profileSaving}
                  onClick={handleUpdateVolunteerProfile}
                  className="w-full rounded-xl border border-[#0f766e] text-[#0f766e] hover:bg-teal-50 font-bold py-2 text-sm cursor-pointer"
                >
                  {profileSaving ? "جاري الحفظ..." : "تحديث البيانات الشخصية"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
