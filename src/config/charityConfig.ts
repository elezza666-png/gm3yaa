export interface CharityConfig {
  name: string;
  shortName: string;
  slogan: string;
  description: string;
  registrationNumber: string;
  governorate: string;
  address: string;
  phone: string;
  logoUrl: string;
  adminEmail: string;
  googleDriveFolderName: string;
  socialLinks: {
    facebook: string;
    whatsapp: string;
    website: string;
    mapsUrl: string;
  };
  defaultCenters: string[];
  defaultCaseTypes: string[];
}

const getEnv = (key: string): string => {
  try {
    if (typeof import.meta !== "undefined" && (import.meta as any).env?.[key]) {
      return String((import.meta as any).env[key]);
    }
  } catch {
    // ignore
  }
  try {
    if (typeof process !== "undefined" && process.env?.[key]) {
      return String(process.env[key]);
    }
  } catch {
    // ignore
  }
  return "";
};

const DEFAULT_CHARITY_NAME = getEnv("VITE_CHARITY_NAME") || "اسم الجمعية الخيرية";

export const CHARITY_CONFIG: CharityConfig = {
  // الهوية الأساسية للجمعية — عدّل هذه القيم أو حدّثها من شاشة "إعدادات النظام"
  name: DEFAULT_CHARITY_NAME,
  shortName: getEnv("VITE_CHARITY_SHORT_NAME") || "الجمعية الخيرية",
  slogan: "نحفظ الكرامة... ونصنع الأثر",
  description:
    "منصة رقمية متكاملة لإدارة أعمال الجمعية الخيرية، رعاية المستفيدين، التبرعات، المتطوعين، والحوكمة المؤسسية",
  registrationNumber: "رقم ... لسنة ...",
  governorate: "المحافظة",
  address: "العنوان التفصيلي لمقر الجمعية",
  phone: "",
  logoUrl: "/icon.svg",

  // البريد الإلكتروني للمدير الرئيسي (يُحدد عبر متغير البيئة ADMIN_EMAIL، أو يُمنح أول مسجل صلاحية admin)
  adminEmail: (getEnv("ADMIN_EMAIL") || getEnv("VITE_ADMIN_EMAIL") || "")
    .trim()
    .toLowerCase(),

  // اسم المجلد الرئيسي على Google Drive لحفظ مستندات المتطوعين
  googleDriveFolderName: `مستندات ${DEFAULT_CHARITY_NAME}`,

  socialLinks: {
    facebook: "",
    whatsapp: "",
    website: "",
    mapsUrl: "",
  },

  // قائمة المراكز والقرى والأحياء الافتراضية القابلة للتعديل من إعدادات النظام
  defaultCenters: [
    "المركز الرئيسي",
    "الحي الأول",
    "الحي الثاني",
    "القرى المجاورة",
  ],

  defaultCaseTypes: [
    "أرملة",
    "أرمل",
    "مطلق/ة",
    "متزوج/ة",
    "أعزب / عزباء / آنسة",
    "مهجور/ة",
    "أسرة مسجون",
  ],
};

export const ADMIN_EMAIL = CHARITY_CONFIG.adminEmail;
