import "dotenv/config";
import express from "express";
import { google } from "googleapis";
import multer from "multer";
const upload = multer({ storage: multer.memoryStorage() });

let drive: any = null;

function getDrive() {
  if (!drive) {
    if (!process.env.GOOGLE_OAUTH_CLIENT_ID || !process.env.GOOGLE_OAUTH_CLIENT_SECRET || !process.env.GOOGLE_OAUTH_REFRESH_TOKEN) {
      console.warn("⚠️ إعدادات Google OAuth للدرايف غير مكتملة - رفع مستندات المتطوعين لن يعمل حتى تُضاف.");
    }

    const oauth2Client = new google.auth.OAuth2(
      process.env.GOOGLE_OAUTH_CLIENT_ID,
      process.env.GOOGLE_OAUTH_CLIENT_SECRET
    );
    oauth2Client.setCredentials({ refresh_token: process.env.GOOGLE_OAUTH_REFRESH_TOKEN });

    drive = google.drive({ version: "v3", auth: oauth2Client });
  }
  return drive;
}

async function findOrCreateFolder(name: string, parentId?: string): Promise<string> {
  const d = getDrive();
  const q = "mimeType='application/vnd.google-apps.folder' and name='" + name + "' and trashed=false" +
    (parentId ? " and '" + parentId + "' in parents" : "");
  
  const res = await d.files.list({ q, fields: "files(id)", supportsAllDrives: true, includeItemsFromAllDrives: true });
  if (res.data.files && res.data.files.length > 0) return res.data.files[0].id;
  const folder = await d.files.create({
    requestBody: { name, mimeType: "application/vnd.google-apps.folder", parents: parentId ? [parentId] : undefined },
    fields: "id",
    supportsAllDrives: true
  });
  return folder.data.id;
}

import path from "path";
import crypto from "crypto";
import { createServer as createViteServer } from "vite";
import fs from "fs";
import { initializeApp, cert, getApps } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import CryptoJS from "crypto-js";
import {
  MemoryFirestore,
  memoryServerTimestamp,
  hashPassword,
  verifyPassword,
  signSessionToken,
  verifySessionToken,
} from "./server/fallbackDb";
import { ADMIN_EMAIL, CHARITY_CONFIG } from "./src/config/charityConfig";

let firebaseAppletConfig: {
  projectId?: string;
  apiKey?: string;
  authDomain?: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId?: string;
} = {};
const firebaseConfigPath = path.join(process.cwd(), "firebase-applet-config.json");
const hasFirebaseAppletConfig = fs.existsSync(firebaseConfigPath);
try {
  if (hasFirebaseAppletConfig) {
    firebaseAppletConfig = JSON.parse(fs.readFileSync(firebaseConfigPath, "utf-8"));
  }
} catch (cfgErr) {
  console.warn("Could not read firebase-applet-config.json:", cfgErr);
}

const FIREBASE_PROJECT_ID =
  firebaseAppletConfig.projectId ||
  process.env.VITE_FIREBASE_PROJECT_ID ||
  process.env.FIREBASE_PROJECT_ID ||
  "";
const FIREBASE_SA_KEY = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
const HAS_REAL_FIREBASE = Boolean((FIREBASE_SA_KEY || hasFirebaseAppletConfig) && FIREBASE_PROJECT_ID);

if (HAS_REAL_FIREBASE && !getApps().length) {
  if (FIREBASE_SA_KEY) {
    initializeApp({
      credential: cert(JSON.parse(FIREBASE_SA_KEY)),
      projectId: FIREBASE_PROJECT_ID,
    });
  } else {
    initializeApp({
      projectId: FIREBASE_PROJECT_ID,
    });
  }
}

const memoryDb = new MemoryFirestore();
if (!HAS_REAL_FIREBASE) {
  console.warn("⚠️ Firebase credentials/config not found — using in-memory Firestore & local session fallback.");
}

function getDb(): any {
  return HAS_REAL_FIREBASE ? getFirestore() : memoryDb;
}

function serverTimestamp(): any {
  return HAS_REAL_FIREBASE ? FieldValue.serverTimestamp() : memoryServerTimestamp();
}

async function startServer() {
  const app = express();
  const PORT = parseInt(process.env.PORT || "3000");

  app.use(express.json({ limit: "50mb" }));

  const authMiddleware = async (req: any, res: any, next: any) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return res.status(401).json({ error: "Unauthorized" });
    }
    const token = authHeader.split("Bearer ")[1];

    if (!HAS_REAL_FIREBASE) {
      const localUser = verifySessionToken(token);
      if (localUser) {
        req.user = localUser;
        return next();
      }
      return res.status(401).json({ error: "Unauthorized" });
    }

    try {
      const decodedToken = await getAuth().verifyIdToken(token);
      req.user = decodedToken;
      return next();
    } catch (adminErr) {
      // Fallback verification via Firebase Identity Toolkit REST API if Admin certs fail
      const webApiKey = firebaseAppletConfig.apiKey || process.env.FIREBASE_WEB_API_KEY;
      if (webApiKey) {
        try {
          const verifyRes = await fetch(
            `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(webApiKey)}`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ idToken: token }),
            }
          );
          if (verifyRes.ok) {
            const verifyData: any = await verifyRes.json();
            const userInfo = verifyData?.users?.[0];
            if (userInfo?.localId) {
              req.user = {
                uid: userInfo.localId,
                email: userInfo.email,
                name: userInfo.displayName,
              };
              return next();
            }
          }
        } catch (restErr) {
          console.error("Firebase Identity Toolkit fallback verification failed:", restErr);
        }
      }
      return res.status(401).json({ error: "Unauthorized" });
    }
  };

  const resolveOrGenerateEncryptionKey = (): string => {
    const envKey = (process.env.VITE_ENCRYPTION_KEY || process.env.ENCRYPTION_KEY || "").trim();
    if (envKey) {
      return envKey;
    }
    const secretDir = path.join(process.cwd(), ".local-secrets");
    const secretFile = path.join(secretDir, "encryption.key");
    try {
      if (fs.existsSync(secretFile)) {
        const stored = fs.readFileSync(secretFile, "utf-8").trim();
        if (stored.length >= 32) {
          return stored;
        }
      }
      fs.mkdirSync(secretDir, { recursive: true });
      const generated = crypto.randomBytes(32).toString("hex");
      fs.writeFileSync(secretFile, generated, { mode: 0o600 });
      console.warn(
        "⚠️ تم توليد مفتاح تشفير عشوائي فريد لهذه الجمعية وحفظه في .local-secrets/encryption.key. يُنصح بنسخه إلى VITE_ENCRYPTION_KEY في Secrets لضمان ثباته عند النقل."
      );
      return generated;
    } catch {
      console.warn(
        "⚠️ تم توليد مفتاح تشفير مؤقت للجلسة الحالية. يرجى تعيين VITE_ENCRYPTION_KEY في Secrets قبل التشغيل الفعلي."
      );
      return crypto.randomBytes(32).toString("hex");
    }
  };

  const ENCRYPTION_KEY = resolveOrGenerateEncryptionKey();

  const encryptValue = (value: any) => {
    if (!value) return "";
    return CryptoJS.AES.encrypt(value.toString(), ENCRYPTION_KEY).toString();
  };

  const decryptValue = (value: any) => {
    if (!value) return "";
    try {
      const bytes = CryptoJS.AES.decrypt(value, ENCRYPTION_KEY);
      const decrypted = bytes.toString(CryptoJS.enc.Utf8);
      return decrypted || value;
    } catch (e) {
      return value;
    }
  };

  const encryptBeneficiary = (data: any) => {
    if (!data) return data;
    return {
      ...data,
      name: encryptValue(data.name),
      nid: encryptValue(data.nid),
      phone: encryptValue(data.phone),
      secondaryPhone: encryptValue(data.secondaryPhone),
      addressDetails: encryptValue(data.addressDetails),
    };
  };

  const encryptVolunteerData = (data: any) => {
    if (!data) return data;
    return {
      ...data,
      name: encryptValue(data.name),
      nid: encryptValue(data.nid),
      phone: encryptValue(data.phone),
      phone2: encryptValue(data.phone2),
      address: encryptValue(data.address),
    };
  };

  const decryptVolunteer = (data: any) => {
    if (!data) return data;
    let createdStr = data.createdAt;
    if (createdStr && typeof createdStr.toDate === 'function') {
      createdStr = createdStr.toDate().toISOString();
    } else if (createdStr && createdStr._seconds) {
      createdStr = new Date(createdStr._seconds * 1000).toISOString();
    }
    return {
      ...data,
      createdAt: createdStr,
      name: decryptValue(data.name),
      nid: decryptValue(data.nid),
      phone: decryptValue(data.phone),
      phone2: decryptValue(data.phone2),
      address: decryptValue(data.address),
    };
  };

  const decryptBeneficiary = (data: any) => {
    if (!data) return data;
    return {
      ...data,
      name: decryptValue(data.name),
      nid: decryptValue(data.nid),
      phone: decryptValue(data.phone),
      secondaryPhone: decryptValue(data.secondaryPhone),
      addressDetails: decryptValue(data.addressDetails),
    };
  };

  const isMainAdminEmail = (email?: string) =>
    Boolean(email && ADMIN_EMAIL && String(email).trim().toLowerCase() === ADMIN_EMAIL);

  const checkRole = (roles: string[]) => {
    return async (req: any, res: any, next: any) => {
      try {
        const db = getDb();
        let role = "";
        if (req.user.uid) {
          const byUid = await db.collection("users").doc(req.user.uid).get();
          if (byUid.exists) {
            role = byUid.data()?.role || "";
          }
        }
        if (!role && req.user.email) {
          const userDoc = await db.collection("users").where("email", "==", req.user.email).get();
          if (!userDoc.empty) {
            role = userDoc.docs[0].data().role;
          }
        }
        if (!role) {
          if (isMainAdminEmail(req.user.email)) return next();
          return res.status(403).json({ error: "Forbidden" });
        }
        if (roles.includes(role) || role === "admin" || isMainAdminEmail(req.user.email)) {
          return next();
        }
        return res.status(403).json({ error: "Forbidden" });
      } catch (e) {
        return res.status(500).json({ error: "Server Error" });
      }
    };
  };

  app.get("/api/auth/config", (req, res) => {
    const clientFirebaseKey = firebaseAppletConfig.apiKey || process.env.VITE_FIREBASE_API_KEY || "";
    res.json({
      firebaseConfigured: HAS_REAL_FIREBASE && Boolean(clientFirebaseKey),
      firebaseConfig: HAS_REAL_FIREBASE && clientFirebaseKey
        ? {
            apiKey: clientFirebaseKey,
            authDomain: firebaseAppletConfig.authDomain || process.env.VITE_FIREBASE_AUTH_DOMAIN || `${FIREBASE_PROJECT_ID}.firebaseapp.com`,
            projectId: FIREBASE_PROJECT_ID,
            storageBucket: firebaseAppletConfig.storageBucket || process.env.VITE_FIREBASE_STORAGE_BUCKET || `${FIREBASE_PROJECT_ID}.appspot.com`,
            messagingSenderId: firebaseAppletConfig.messagingSenderId || process.env.VITE_FIREBASE_MESSAGING_SENDER_ID || "",
            appId: firebaseAppletConfig.appId || process.env.VITE_FIREBASE_APP_ID || "",
          }
        : null,
    });
  });

  app.get("/api/public/settings", async (req, res) => {
    try {
      const snap = await getDb().collection("settings").doc("global").get();
      const data = snap.exists ? snap.data() : {};
      res.json({
        general: {
          associationName: CHARITY_CONFIG.name,
          shortName: CHARITY_CONFIG.shortName,
          registrationNumber: CHARITY_CONFIG.registrationNumber,
          governorate: CHARITY_CONFIG.governorate,
          address: CHARITY_CONFIG.address,
          phone: CHARITY_CONFIG.phone,
          slogan: CHARITY_CONFIG.slogan,
          logoUrl: CHARITY_CONFIG.logoUrl,
          socialLinks: CHARITY_CONFIG.socialLinks,
          ...(data?.general || {}),
        },
        lookups: {
          centers: CHARITY_CONFIG.defaultCenters,
          caseTypes: CHARITY_CONFIG.defaultCaseTypes,
          ...(data?.lookups || {}),
        },
      });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  app.put("/api/settings", authMiddleware, checkRole(["admin", "manager"]), async (req: any, res: any) => {
    try {
      const { general, lookups } = req.body || {};
      await getDb().collection("settings").doc("global").set(
        {
          ...(general ? { general } : {}),
          ...(lookups ? { lookups } : {}),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      res.json({ success: true });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  app.post("/api/auth/login", async (req, res) => {
    try {
      if (HAS_REAL_FIREBASE) {
        return res.status(400).json({ error: "Use Firebase Auth client sign-in when Firebase is configured." });
      }
      const { email, password } = req.body || {};
      if (!email || !password) {
        return res.status(400).json({ error: "يرجى إدخال البريد الإلكتروني وكلمة المرور" });
      }
      const db = getDb();
      const snapshot = await db.collection("users").where("email", "==", String(email).trim().toLowerCase()).limit(1).get();
      if (snapshot.empty) {
        return res.status(401).json({ error: "البريد الإلكتروني أو كلمة المرور غير صحيحة" });
      }
      const userDoc = snapshot.docs[0];
      const userData = userDoc.data();
      if (!userData.passwordHash || !verifyPassword(String(password), userData.passwordHash)) {
        return res.status(401).json({ error: "البريد الإلكتروني أو كلمة المرور غير صحيحة" });
      }
      if (userData.role === "pending") {
        return res.status(403).json({ error: "الحساب قيد المراجعة من قبل الإدارة" });
      }
      const token = signSessionToken({
        uid: userDoc.id,
        email: userData.email,
        name: userData.name,
        role: userData.role,
      });
      res.json({
        token,
        user: {
          uid: userDoc.id,
          email: userData.email,
          name: userData.name,
          role: userData.role,
        },
      });
    } catch (e: any) {
      res.status(500).json({ error: e.message || "فشل تسجيل الدخول" });
    }
  });

  app.get("/api/auth/me", authMiddleware, async (req: any, res) => {
    try {
      const db = getDb();
      const snap = await db.collection("users").where("email", "==", req.user.email).limit(1).get();
      const profile = snap.empty ? null : snap.docs[0].data();
      res.json({
        uid: req.user.uid,
        email: req.user.email,
        name: profile?.name || req.user.name || req.user.email,
        role: profile?.role || (isMainAdminEmail(req.user.email) ? "admin" : "pending"),
      });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  app.get("/api/beneficiaries", authMiddleware, checkRole(["admin", "manager"]), async (req: any, res: any) => {
    try {
      const snapshot = await getDb().collection("beneficiaries").orderBy("createdAt", "desc").get();
      const beneficiaries = snapshot.docs.map((doc: any) => ({ id: doc.id, ...decryptBeneficiary(doc.data()) }));
      res.json(beneficiaries);
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  app.get("/api/beneficiaries/:id", authMiddleware, async (req: any, res: any) => {
    try {
      const doc = await getDb().collection("beneficiaries").doc(req.params.id).get();
      if (!doc.exists) return res.status(404).json({ error: "Not found" });
      res.json({ id: doc.id, ...decryptBeneficiary(doc.data()) });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  app.get("/api/volunteers", authMiddleware, checkRole(["admin", "manager", "team_leader"]), async (req: any, res: any) => {
    try {
      const snapshot = await getDb().collection("volunteers").get();
      const volunteers = snapshot.docs.map((doc: any) => ({ id: doc.id, ...decryptVolunteer(doc.data()) }));
      res.json(volunteers);
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  app.put("/api/volunteers/:id/rate", authMiddleware, checkRole(["admin", "manager", "team_leader"]), async (req: any, res: any) => {
    try {
      const db = getDb();
      const volDoc = await db.collection("volunteers").doc(req.params.id).get();
      if (!volDoc.exists) return res.status(404).json({ error: "المتطوع غير موجود" });
      const volData = decryptVolunteer(volDoc.data());

      await db.collection("volunteer_ratings").add({
        ref: volData.ref,
        name: volData.name,
        ratedBy: req.user.email,
        ...req.body,
        ratedAt: serverTimestamp(),
      });

      res.json({ success: true });
    } catch (e: any) {
      console.error("Volunteer rating error:", e);
      res.status(500).json({ error: e.message });
    }
  });

  app.get("/api/next-file-number", authMiddleware, async (req: any, res: any) => {
     const isTransient = req.query.isTransient === 'true';
     const db = getDb();
     const counterRef = db.collection("counters").doc("fileNumbers");
     const doc = await counterRef.get();
     const data = doc.exists ? doc.data() : { basic: 1, transient: 10001 };
     let currentBasic = data?.basic || 1;
     let currentTransient = data?.transient || 10001;
     res.json({ nextNumber: (isTransient ? currentTransient : currentBasic).toString() });
  });

  app.post("/api/beneficiaries", authMiddleware, checkRole(["admin", "manager"]), async (req: any, res: any) => {
    try {
      const data = req.body;
      const isTransient = data.isTransient === true;
      const db = getDb();
      
      const fileNumber = data.fileNumber || await db.runTransaction(async (t: any) => {
        const counterRef = db.collection("counters").doc("fileNumbers");
        const doc = await t.get(counterRef);
        let currentBasic = 1;
        let currentTransient = 10001;
        if (doc.exists) {
          const d = doc.data();
          if (d) {
             currentBasic = d.basic || 1;
             currentTransient = d.transient || 10001;
          }
        }
        
        let nextNumber = isTransient ? currentTransient : currentBasic;
        if (isTransient) {
          t.set(counterRef, { transient: nextNumber + 1 }, { merge: true });
        } else {
          t.set(counterRef, { basic: nextNumber + 1 }, { merge: true });
        }
        return nextNumber.toString();
      });

      const docData = encryptBeneficiary({
        ...data,
        fileNumber,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const ref = await db.collection("beneficiaries").add(docData);
      res.json({ id: ref.id, fileNumber });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  app.put("/api/beneficiaries/:id", authMiddleware, checkRole(["admin", "manager"]), async (req: any, res: any) => {
    try {
      const data = req.body;
      const db = getDb();
      await db.collection("beneficiaries").doc(req.params.id).update(encryptBeneficiary({
        ...data,
        updatedAt: serverTimestamp()
      }));
      res.json({ success: true });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  app.delete("/api/beneficiaries/:id", authMiddleware, checkRole(["admin"]), async (req: any, res: any) => {
    try {
      const db = getDb();
      await db.collection("beneficiaries").doc(req.params.id).delete();
      res.json({ success: true });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  app.post("/api/users/register", async (req: any, res: any) => {
    try {
      const { email, password, name, phone, address } = req.body;
      if (!email || !password || !name) {
        return res.status(400).json({ error: "يرجى استكمال الاسم والبريد الإلكتروني وكلمة المرور" });
      }
      const normalizedEmail = String(email).trim().toLowerCase();
      const db = getDb();
      const nameCheck = await db.collection("users").where("name", "==", name).get();
      if (!nameCheck.empty) {
        return res.status(400).json({ error: "اسم المستخدم مستخدم بالفعل، يرجى اختيار اسم آخر." });
      }
      const emailCheck = await db.collection("users").where("email", "==", normalizedEmail).get();
      if (!emailCheck.empty) {
        return res.status(400).json({ error: "البريد الإلكتروني مسجل بالفعل." });
      }

      let createdUid: string | null = null;
      if (HAS_REAL_FIREBASE) {
        const auth = getAuth();
        const userRecord = await auth.createUser({
          email: normalizedEmail,
          password,
          displayName: name
        });
        createdUid = userRecord.uid;
      }

      const existingUsers = await db.collection("users").limit(1).get();
      const isFirstUser = existingUsers.empty;
      const role = isMainAdminEmail(normalizedEmail) || isFirstUser ? "admin" : "pending";
      const userPayload = {
        email: normalizedEmail,
        name,
        phone: phone || "",
        address: address || "",
        role,
        ...(HAS_REAL_FIREBASE ? {} : { passwordHash: hashPassword(String(password)) }),
        createdAt: serverTimestamp()
      };

      if (createdUid) {
        await db.collection("users").doc(createdUid).set(userPayload);
      } else {
        await db.collection("users").add(userPayload);
      }
      res.json({ success: true, role });
    } catch(e: any) {
      res.status(400).json({ error: e.message });
    }
  });

  app.get("/api/users", authMiddleware, checkRole(["admin"]), async (req: any, res: any) => {
    try {
      const db = getDb();
      const snapshot = await db.collection("users").get();
      res.json(snapshot.docs.map((doc: any) => {
        const { passwordHash, ...rest } = doc.data();
        return { id: doc.id, ...rest };
      }));
    } catch (e: any) { res.status(500).json({ error: e.message }); }
  });

  app.put("/api/users/:id/role", authMiddleware, checkRole(["admin"]), async (req: any, res: any) => {
    try {
      const db = getDb();
      await db.collection("users").doc(req.params.id).update({ role: req.body.role });
      res.json({ success: true });
    } catch (e: any) { res.status(500).json({ error: e.message }); }
  });

  app.delete("/api/users/:id", authMiddleware, checkRole(["admin"]), async (req: any, res: any) => {
    try {
      const db = getDb();
      await db.collection("users").doc(req.params.id).delete();
      res.json({ success: true });
    } catch (e: any) { res.status(500).json({ error: e.message }); }
  });

  const ALLOWED_COLLECTIONS = new Set([
    "deliveries",
    "projects",
    "committees",
    "receipts",
    "general_assembly_members",
    "disbursement_vouchers",
    "board_minutes",
    "donors_registry",
    "inventory_stock_meta",
    "org_documents",
    "nomination_polls",
    "nomination_responses",
    "settings",
  ]);

  app.get("/api/collections/:collection", authMiddleware, async (req: any, res: any) => {
    try {
      if (!ALLOWED_COLLECTIONS.has(req.params.collection)) {
        return res.status(400).json({ error: "Unsupported collection" });
      }
      const snapshot = await getDb().collection(req.params.collection).get();
      res.json(snapshot.docs.map((doc: any) => ({ id: doc.id, ...doc.data() })));
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  app.post("/api/collections/:collection", authMiddleware, checkRole(["admin", "manager"]), async (req: any, res: any) => {
    try {
      if (!ALLOWED_COLLECTIONS.has(req.params.collection)) {
        return res.status(400).json({ error: "Unsupported collection" });
      }
      const ref = await getDb().collection(req.params.collection).add({
        ...req.body,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      res.json({ id: ref.id });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  app.put("/api/collections/:collection/:id", authMiddleware, checkRole(["admin", "manager"]), async (req: any, res: any) => {
    try {
      if (!ALLOWED_COLLECTIONS.has(req.params.collection)) {
        return res.status(400).json({ error: "Unsupported collection" });
      }
      await getDb().collection(req.params.collection).doc(req.params.id).set(
        { ...req.body, updatedAt: serverTimestamp() },
        { merge: true }
      );
      res.json({ success: true });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  app.delete("/api/collections/:collection/:id", authMiddleware, checkRole(["admin"]), async (req: any, res: any) => {
    try {
      if (!ALLOWED_COLLECTIONS.has(req.params.collection)) {
        return res.status(400).json({ error: "Unsupported collection" });
      }
      await getDb().collection(req.params.collection).doc(req.params.id).delete();
      res.json({ success: true });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  // API Routes


  app.get("/api/health", (req, res) => {
    res.json({ status: "ok", mode: HAS_REAL_FIREBASE ? "firebase" : "memory-fallback" });
  });

  app.post("/api/analyze-document", authMiddleware, async (req, res) => {
    try {
      const { inlineData, mimeType } = req.body;
      if (!inlineData || !mimeType) {
        return res.status(400).json({ error: "No document provided" });
      }
      if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({ error: "Gemini API key is missing on the server." });
      }

      const { GoogleGenAI } = await import("@google/genai");
      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
      
      const prompt = `أنت مساعد ذكي متخصص في تحليل المستندات والأبحاث الاجتماعية للجمعيات الخيرية.
المرفق هو صورة أو ملف لمستند يخص حالة أو بحث اجتماعي.
قم بتحليل المستند بعناية واستخرج أي بيانات هامة قد تكون ناقصة في ملف الحالة.

عليك إرجاع البيانات بتنسيق JSON حصراً يتوافق مع الهيكل التالي، مع ترك أي حقل لا تجده فارغاً (لا تضف أي بيانات غير موجودة في المستند):
{
  "descriptionUpdates": "أضف هنا أي معلومات إضافية لوصف السكن أو الأمراض أو الحالة الصحية وجدتها في المستند",
  "incomeJob": "القيمة المالية من العمل / وظيفة (استخرج الرقم، وإذا لم تجد ضع صفر)",
  "incomePension": "القيمة المالية من المعاش مثل تأمينات أو تكافل وكرامة (استخرج الرقم، وإذا لم تجد ضع صفر)",
  "incomeAid": "مساعدات أخرى (استخرج الرقم، وإذا لم تجد ضع صفر)",
  "familyMembersUpdates": [
    {
      "name": "الاسم",
      "relationship": "صلة القرابة",
      "nid": "الرقم القومي إن وجد",
      "stage": "المرحلة التعليمية إن وجدت"
    }
  ],
  "researcherOpinionUpdates": "أي آراء للباحث مكتوبة في المستند"
}
      `;

      const response = await ai.models.generateContent({
        model: "gemini-3.1-flash-lite",
        contents: [
          prompt,
          {
            inlineData: {
              data: inlineData,
              mimeType: mimeType
            }
          }
        ],
        config: {
          responseMimeType: "application/json",
        },
      });

      if (!response.text) {
         return res.status(500).json({ error: "No response from Gemini" });
      }

      const parsed = JSON.parse(response.text);
      res.json(parsed);
    } catch (e: any) {
      console.error("Analysis error:", e);
      if (e.message && (e.message.includes("429") || e.message.includes("Quota exceeded") || e.message.includes("RESOURCE_EXHAUSTED"))) {
        return res.status(429).json({ error: "عذراً، تم الوصول للحد الأقصى المجاني لاستخدام الذكاء الاصطناعي (Quota exceeded). يرجى الانتظار قليلاً ثم المحاولة مرة أخرى." });
      }
      res.status(500).json({ error: e.message || "An error occurred during analysis" });
    }
  });

  app.post("/api/extract-beneficiary", authMiddleware, async (req, res) => {
    try {
      const { text } = req.body;
      if (!text) {
        return res.status(400).json({ error: "No text provided" });
      }

      if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({ error: "Gemini API key is missing on the server." });
      }

      const { GoogleGenAI } = await import("@google/genai");
      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
      
      const prompt = `
أنت مساعد ذكي لاستخراج بيانات حالات جمعية خيرية من نصوص منسوخة من ملفات إكسل أو ملفات وورد الخاصة بالباحثين الاجتماعيين.
قم باستخراج البيانات التالية بناءً على النص المرفق. النص قد يكون غير مرتب أو يحتوي على فراغات.
ملاحظة هامة جداً: يجب عليك استخراج بيانات الزوجة (الاسم، الرقم القومي) وإضافتها في مصفوفة أفراد الأسرة (familyMembers) بصلة قرابة "زوجة"، أو العكس إذا كانت الزوجة هي الحالة والزوج هو المضاف.

عليك إرجاع البيانات بتنسيق JSON حصراً يتوافق مع الهيكل التالي، إذا لم تجد معلومة اتركها فارغة:
{
  "name": "اسم الحالة (عائل الأسرة)",
  "nid": "الرقم القومي (14 رقم)",
  "phone": "رقم الهاتف",
  "type": "الحالة الاجتماعية (أرملة، أرمل، مطلق/ة، متزوج/ة، أعزب / عزباء / آنسة، مهجور/ة، أسرة مسجون)",
  "description": "وصف السكن وشرح الحالة (مثل غرفتين ومنافع، السقف الخ، اجمعهم معاً. الرجاء تصحيح أي أخطاء لغوية أو إملائية مثل 'نت الطوب' إلى 'من الطوب' وتحسين صياغة الجمل لتكون سليمة واحترافية)",
  "center": "المركز أو المنطقة الكبرى",
  "village": "القرية",
  "neighborhood": "العزبة أو الحي",
  "addressDetails": "تفاصيل العنوان المتبقية",
  "familyMembers": [
    {
      "name": "الاسم",
      "relationship": "صلة القرابة (ابن، ابنة، الخ. وتأكد من استخراج اسم الزوجة كفرد من الأسرة وإضافتها هنا إذا كانت مذكورة)",
      "nid": "الرقم القومي",
      "stage": "مرحلة التعليم أو المهنة"
    }
  ],
  "incomeJob": "القيمة المالية من العمل / وظيفة (استخرج الرقم، وإذا لم تجد ضع صفر)",
  "incomePension": "القيمة المالية من المعاش مثل تأمينات أو تكافل وكرامة (استخرج الرقم، وإذا لم تجد ضع صفر)",
  "incomeAid": "مساعدات أخرى (استخرج الرقم، وإذا لم تجد ضع صفر)",
  "researcherOpinion": "رأي الباحث التفصيلي (لا تضع هنا وصف السكن بل ضعه في description)",
  "rating": "تقييم الباحث (من 1 إلى 5 حيث 1 محتاج جدا و5 غير محتاج) كرقم",
  "researcherName": "اسم الباحث"
}

النص المرفق:
${text}
      `;

      const response = await ai.models.generateContent({
        model: "gemini-3.1-flash-lite", // Use fast efficient model with high quota
        contents: prompt,
        config: {
          responseMimeType: "application/json",
        },
      });

      if (!response.text) {
         return res.status(500).json({ error: "No response from Gemini" });
      }

      const parsed = JSON.parse(response.text);
      res.json(parsed);
    } catch (e: any) {
      console.error("Extraction error:", e);
      if (e.message && (e.message.includes("429") || e.message.includes("Quota exceeded") || e.message.includes("RESOURCE_EXHAUSTED"))) {
        return res.status(429).json({ error: "عذراً، تم الوصول للحد الأقصى المجاني لاستخدام الذكاء الاصطناعي (Quota exceeded). يرجى الانتظار قليلاً ثم المحاولة مرة أخرى." });
      }
      res.status(500).json({ error: e.message || "An error occurred during extraction" });
    }
  });

  app.post("/api/format-meeting-minutes", authMiddleware, async (req, res) => {
    try {
      const { text } = req.body;
      if (!text) return res.status(400).json({ error: "No text provided" });

      const { GoogleGenAI } = await import("@google/genai");
      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
      
      const prompt = `أنت مساعد ذكي لجمعية خيرية. طلب منك تنسيق محضر اجتماع مجلس الإدارة التالي.
قم بإعادة صياغة النص بشكل مهني واحترافي، وتنسيقه باستخدام Markdown (عناوين، قوائم نقطية، نصوص غامقة).
احرص على أن يكون التنظيم كالتالي:
- جدول الأعمال
- القرارات

لا تقم بإضافة ديباجة الجمعية (مثل اسم المحافظة واسم الجمعية) ولا توقيعات النهاية، لأنها تضاف برمجياً في الواجهة.
فقط قم بتنسيق محتوى المحضر (جدول الأعمال والقرارات والمناقشات).

النص الأصلي:
${text}
`;

      const response = await ai.models.generateContent({
        model: "gemini-3.1-flash-lite",
        contents: prompt,
        config: {
          temperature: 0.2
        }
      });

      const formattedText = response.text;
      res.json({ formattedText });
    } catch (error) {
      console.error("Format Error:", error);
      res.status(500).json({ error: "Failed to format meeting minutes" });
    }
  });

  app.post("/api/smart-estimate-prices", authMiddleware, async (req, res) => {
    try {
      const { items } = req.body;
      if (!Array.isArray(items) || items.length === 0) {
        return res.status(400).json({ error: "لم يتم إرسال أي أصناف للتسعير." });
      }

      if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({
          error: "مفتاح GEMINI_API_KEY غير مهيأ على الخادم. يرجى مراجعة إعدادات الأسرار (Settings > Secrets).",
        });
      }

      const { GoogleGenAI, ThinkingLevel, Type } = await import("@google/genai");
      const ai = new GoogleGenAI({
        apiKey: process.env.GEMINI_API_KEY,
        httpOptions: {
          headers: {
            "User-Agent": "aistudio-build",
          },
        },
      });

      const compactItems = items.map((it: any) => ({
        id: it.id,
        name: it.name,
        unit: it.unit || "قطعة",
        condition: it.condition || "جديد",
      }));

      const buildPrompt = (withSearchTool: boolean) => `أنت مثمن مالي ومحاسبي معتمد في مصر لتقدير التبرعات العينية بسعر الجملة الحقيقي (Wholesale Market Price in Egypt).

${
  withSearchTool
    ? `استخدم أداة بحث جوجل (Google Search) للبحث عن أسعار الجملة الحالية في السوق المصرية لكل صنف من الأصناف التالية على حدة (سوق الفجالة للأدوات المكتبية والمدرسية، العتبة، الموسكي، سوق العبور، مواقع التوريدات والجملة المصرية).`
    : `قدّر سعر الجملة الواقعي الحالي في السوق المصرية (أسعار تجار الجملة في الفجالة والعتبة والموسكي وسوق العبور وموردي الجملة في مصر) لكل صنف من الأصناف التالية بدقة وواقعية.`
}

الأصناف المطلوب تسعيرها بالضبط:
${JSON.stringify(compactItems)}

قواعد التسعير الصارمة:
1. سعّر كل صنف بشكل مستقل ومنطقي حسب حجمه وخامته ولا تضع سعراً موحداً أو عشوائياً للأصناف!
2. انتبه جداً للوحدة المطلوبة ("قطعة" مقابل "دستة" أو "علبة" أو "كرتونة" أو "كيس" أو "مجموعة"):
   - عند تسعير "قطعة" من أدوات مكتبية أو مدرسية تُباع عادة بالدستة أو العلبة، اقسم سعر الدستة/العلبة بالجملة على عدد القطع للوصول إلى **سعر القطعة الواحدة بالجملة** بدقة!
   - مثال للأدوات المكتبية في مصر بالجملة (الفجالة): القلم الجاف العادي يكون غالباً في حدود بضعة جنيهات للقطعة، القلم الرصاص أقل منه قليلاً، الأستيكة بضعة جنيهات، البراية المعدن الصغيرة بضعة جنيهات، المسطرة البلاستيك بضعة جنيهات — ويختلف السعر حسب نوع وخامة كل صنف.
3. للسلع الغذائية والمفروشات والأجهزة والملابس: راعِ الوزن، المقاس، النوع، والحالة (جديد/مستعمل)، واحسب سعر الجملة التجاري للموردين وليس سعر القطاعي المرتفع.
4. العملة: الجنيه المصري (EGP) فقط.
5. في حقل explanation اكتب سبباً مختصراً يوضح أساس التسعير والوحدة (مثال: "سعر الجملة بسوق الفجالة: الدستة مقسومة على 12 قطعة").

أخرج النتيجة بصيغة JSON صالحة فقط بدون أي نص خارج كائن JSON، وبنفس الحقول التالية:
{
  "estimates": [
    {
      "id": "نفس id المرسل للصنف",
      "itemName": "اسم الصنف",
      "unit": "الوحدة",
      "estimatedUnitPrice": 3.5,
      "explanation": "توضيح مختصر لأساس سعر الجملة للوحدة"
    }
  ]
}`;

      const parseEstimateJson = (raw: string | undefined): any => {
        const cleaned = (raw || "")
          .trim()
          .replace(/^```json\s*/i, "")
          .replace(/^```\s*/i, "")
          .replace(/```\s*$/i, "")
          .trim();
        if (!cleaned) return null;
        try {
          return JSON.parse(cleaned);
        } catch {
          const match = cleaned.match(/\{[\s\S]*\}/);
          if (match) {
            return JSON.parse(match[0]);
          }
          return null;
        }
      };

      const estimateResponseSchema = {
        type: Type.OBJECT,
        properties: {
          estimates: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                id: { type: Type.STRING },
                itemName: { type: Type.STRING },
                unit: { type: Type.STRING },
                estimatedUnitPrice: { type: Type.NUMBER },
                explanation: { type: Type.STRING },
              },
              required: ["id", "itemName", "estimatedUnitPrice", "explanation"],
            },
          },
        },
        required: ["estimates"],
      };

      const attempts: Array<{
        model: string;
        useSearch: boolean;
        config: any;
      }> = [
        // 1. High-quota model + Google Search grounding
        {
          model: "gemini-3.1-flash-lite",
          useSearch: true,
          config: {
            tools: [{ googleSearch: {} }],
          },
        },
        // 2. Gemini 4 Flash (LOW thinking) + Google Search grounding
        {
          model: "gemini-4-hydrogen",
          useSearch: true,
          config: {
            tools: [{ googleSearch: {} }],
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          },
        },
        // 3. Direct Gemini estimation (high-quota, no search tool quota dependency)
        {
          model: "gemini-3.1-flash-lite",
          useSearch: false,
          config: {
            responseMimeType: "application/json",
            responseSchema: estimateResponseSchema,
          },
        },
        // 4. Direct Gemini 4 Flash estimation fallback (LOW thinking, no search tool)
        {
          model: "gemini-4-hydrogen",
          useSearch: false,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: "application/json",
            responseSchema: estimateResponseSchema,
          },
        },
      ];

      let finalResult: any = null;
      let finalResponse: any = null;
      let finalUsedSearch = false;
      let finalModelUsed = "";
      let lastError: any = null;

      for (const attempt of attempts) {
        try {
          const response = await ai.models.generateContent({
            model: attempt.model,
            contents: buildPrompt(attempt.useSearch),
            config: attempt.config,
          });

          const parsed = parseEstimateJson(response.text);
          const hasValidEstimates =
            parsed &&
            Array.isArray(parsed.estimates) &&
            parsed.estimates.some((e: any) => Number(e?.estimatedUnitPrice) > 0);

          if (hasValidEstimates) {
            finalResult = parsed;
            finalResponse = response;
            finalUsedSearch = attempt.useSearch;
            finalModelUsed = attempt.model;
            break;
          }
          console.warn(
            `Model ${attempt.model} (search=${attempt.useSearch}) returned empty/invalid estimates, trying next fallback.`
          );
        } catch (attemptErr: any) {
          const msg = String(attemptErr?.message || attemptErr);
          console.warn(
            `Smart estimate attempt failed (${attempt.model}, search=${attempt.useSearch}):`,
            msg
          );
          lastError = attemptErr;
          // If API key is outright invalid/denied (403/API_KEY_INVALID), no model will succeed
          if (msg.includes("API_KEY_INVALID") || msg.includes("PERMISSION_DENIED")) {
            break;
          }
        }
      }

      if (!finalResult || !Array.isArray(finalResult.estimates)) {
        const errMsg = String(lastError?.message || "");
        if (errMsg.includes("403") || errMsg.includes("PERMISSION_DENIED") || errMsg.includes("API_KEY_INVALID")) {
          return res.status(403).json({
            error: "تعذر الوصول لخدمة الذكاء الاصطناعي (يرجى التحقق من صلاحية مفتاح GEMINI_API_KEY في Settings > Secrets).",
          });
        }
        if (errMsg.includes("429") || errMsg.includes("RESOURCE_EXHAUSTED")) {
          return res.status(429).json({
            error: "تم تجاوز الحد المؤقت لطلبات نماذج Gemini حالياً، يرجى الانتظار دقيقة والمحاولة مجدداً.",
          });
        }
        if (errMsg.includes("503") || errMsg.includes("UNAVAILABLE")) {
          return res.status(503).json({
            error: "خوادم الذكاء الاصطناعي مزدحمة مؤقتاً، يرجى المحاولة بعد ثوانٍ.",
          });
        }
        return res.status(502).json({
          error: errMsg || "تعذر استخراج أسعار صالحة من نماذج Gemini حالياً، يرجى المحاولة مرة أخرى.",
        });
      }

      const groundingMeta: any = finalResponse?.candidates?.[0]?.groundingMetadata;
      const searchQueries: string[] =
        finalUsedSearch && Array.isArray(groundingMeta?.webSearchQueries)
          ? groundingMeta.webSearchQueries.filter((q: any) => typeof q === "string" && q.trim())
          : [];
      const rawChunks: any[] =
        finalUsedSearch && Array.isArray(groundingMeta?.groundingChunks)
          ? groundingMeta.groundingChunks
          : [];
      const sourcesMap = new Map<string, { title: string; uri: string }>();
      rawChunks.forEach((chunk: any) => {
        const uri = chunk?.web?.uri;
        const title = chunk?.web?.title;
        if (uri && typeof uri === "string" && !sourcesMap.has(uri)) {
          sourcesMap.set(uri, {
            title: (title || uri).toString(),
            uri,
          });
        }
      });

      res.json({
        estimates: finalResult.estimates,
        searchQueries,
        sources: Array.from(sourcesMap.values()).slice(0, 8),
        usedWebSearch: finalUsedSearch,
        modelUsed: finalModelUsed,
      });
    } catch (error: any) {
      console.error("Smart Estimate Price Error:", error);
      res.status(500).json({ error: String(error?.message || "فشل تقدير الأسعار عبر Gemini.") });
    }
  });

  // AI Rephrase for Beneficiary Case Descriptions and Researcher Opinions
  app.post("/api/ai-rephrase-text", authMiddleware, async (req, res) => {
    try {
      const { text, fieldType, caseContext } = req.body;
      if (!text || typeof text !== "string" || !text.trim()) {
        return res.status(400).json({ error: "النص المطلوب إعادة صياغته فارغ." });
      }

      if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({ error: "Gemini API key is missing on the server." });
      }

      const { GoogleGenAI } = await import("@google/genai");
      const ai = new GoogleGenAI({
        apiKey: process.env.GEMINI_API_KEY,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          }
        }
      });

      const isDescription = fieldType === "description";
      const prompt = `أنت خبير وباحث اجتماعي أول متخصص في توثيق وصياغة أبحاث الحالات الإنسانية والأسر المستحقة للجمعيات الخيرية ومؤسسات التكافل الاجتماعي في مصر.

المطلوب: إعادة صياغة وتحسين النص التالي المكتوب بواسطة باحث أو مستفيد بلغة عربية فصحى رصينة، إنسانية، دقيقة، وخالية تماماً من الأخطاء الإملائية أو العامية، مع الحفاظ الكامل على كافة الحقائق والمعلومات الأصلية دون اختلاق أي وقائع جديدة.

نوع الحقل: ${isDescription ? "وصف مبدئي ومبررات الالتماس للحالة" : "تقرير وبحث الباحث الميداني وتفاصيل الحالة المعيشية"}
${caseContext ? `سياق الحالة: ${JSON.stringify(caseContext)}` : ""}

النص الأصلي المراد إعادة صياغته:
"""
${text.trim()}
"""

قواعد الصياغة الاحترافية:
1. صغ النص في فقرة أو فقرتين مترابطتين بلغة بحث اجتماعي مهنية ومحترمة تليق بلجان المساعدات ومجلس الإدارة.
2. صحح جميع الأخطاء الإملائية والنحوية، وبدل الكلمات العامية بمصطلحات فصحى دقيقة (مثال: "عياله" -> "أبنائه/أفراد أسرته"، "مبيشتغلش" -> "متوقف عن العمل / بلا دخل ثابت"، "تعبان" -> "يعاني من ظروف صحية/مرض مزمن").
3. حافظ على أسلوب موضوعي ومؤثر يوضح جوهر الاستحقاق والمعاناة المعيشية.
4. أرجع النتيجة بتنسيق JSON حصراً كالتالي:
{
  "rephrasedText": "النص المصاغ هنا"
}`;

      const candidateModels = ["gemini-3.1-flash-lite", "gemini-flash-latest", "gemini-3.8-flash"];
      let response: any = null;
      let lastError: any = null;

      for (const modelName of candidateModels) {
        try {
          response = await ai.models.generateContent({
            model: modelName,
            contents: prompt,
            config: {
              responseMimeType: "application/json",
              temperature: 0.3,
            },
          });
          if (response && response.text) {
            break;
          }
        } catch (mErr: any) {
          console.warn(`Model ${modelName} returned error, attempting fallback:`, mErr?.message || mErr);
          lastError = mErr;
          continue;
        }
      }

      if (!response || !response.text) {
        const errMsg = String(lastError?.message || "");
        if (errMsg.includes("503") || errMsg.includes("high demand") || errMsg.includes("UNAVAILABLE")) {
          return res.status(503).json({ error: "تشهد خوادم الذكاء الاصطناعي ضغطاً مؤقتاً، يرجى المحاولة مرة أخرى بعد ثوانٍ." });
        }
        if (errMsg.includes("429") || errMsg.includes("RESOURCE_EXHAUSTED")) {
          return res.status(429).json({ error: "تم تجاوز حد الاستخدام المؤقت، يرجى الانتظار نصف دقيقة والمحاولة مجدداً." });
        }
        return res.status(500).json({ error: "تعذر إكمال إعادة الصياغة بالذكاء الاصطناعي حالياً، يرجى المحاولة لاحقاً." });
      }

      let parsed: any;
      try {
        parsed = JSON.parse(response.text);
      } catch (jsonErr) {
        // If not valid JSON, extract text cleanly
        const cleanText = response.text.replace(/```json/g, "").replace(/```/g, "").trim();
        parsed = { rephrasedText: cleanText };
      }
      res.json(parsed);
    } catch (error: any) {
      console.error("AI Rephrase Error:", error);
      const raw = String(error?.message || "");
      let clientMsg = "فشلت إعادة الصياغة بالذكاء الاصطناعي";
      if (raw.includes("503") || raw.includes("high demand") || raw.includes("UNAVAILABLE")) {
        clientMsg = "تشهد خوادم الذكاء الاصطناعي ضغطاً مؤقتاً، يرجى المحاولة مرة أخرى بعد لحظات.";
      }
      res.status(500).json({ error: clientMsg });
    }
  });


  
  app.post("/api/volunteers/register", express.json({ limit: "50mb" }), async (req, res) => {
    try {
      const toEnDigits = (v: any) =>
        String(v || "")
          .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
          .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)));

      const raw = req.body || {};
      const cleanNid = toEnDigits(raw.nid).replace(/\D/g, "");
      const cleanPhone = toEnDigits(raw.phone).replace(/\D/g, "");
      const cleanPhone2 = toEnDigits(raw.phone2).replace(/\D/g, "");
      const cleanWhatsapp = toEnDigits(raw.whatsapp || cleanPhone).replace(/\D/g, "");

      if (!cleanNid || !/^\d{14}$/.test(cleanNid)) {
        return res.status(400).json({ error: "الرقم القومي يجب أن يتكون من 14 رقماً صحيحاً" });
      }
      if (!raw.name || !String(raw.name).trim() || !cleanPhone) {
        return res.status(400).json({ error: "يرجى استكمال الاسم ورقم الهاتف" });
      }

      const data = {
        ...raw,
        name: String(raw.name).trim(),
        nid: cleanNid,
        phone: cleanPhone,
        phone2: cleanPhone2,
        whatsapp: cleanWhatsapp || cleanPhone,
      };

      const db = getDb();
      const counterRef = db.collection("counters").doc("volunteers");
      const ref = await db.runTransaction(async (t: any) => {
        const doc = await t.get(counterRef);
        const next = (doc.exists ? (doc.data() as any).value || 0 : 0) + 1;
        t.set(counterRef, { value: next }, { merge: true });
        return `VOL-${String(next).padStart(4, "0")}`;
      });

      const docRef = await db.collection("volunteers").add({
        ...encryptVolunteerData(data),
        ref,
        status: "pending",
        roles: ["متطوع"],
        createdAt: serverTimestamp(),
      });

      res.json({ success: true, ref, id: docRef.id });
    } catch (e: any) {
      console.error("Volunteer register error:", e);
      res.status(500).json({ error: e.message || "فشل التسجيل" });
    }
  });

  app.post("/api/volunteers/portal-login", express.json(), async (req, res) => {
    try {
      const { nid, phone } = req.body;
      if (!nid || !phone) return res.status(400).json({ error: "الرجاء إدخال الرقم القومي ورقم الهاتف" });
      const db = getDb();
      const cleanNidInput = nid.replace(/\D/g, "");
      const cleanPhoneInput = phone.replace(/\D/g, "");
      const snapshot = await db.collection("volunteers").get();
      let found: any = null;
      for (const doc of snapshot.docs) {
        const data = decryptVolunteer(doc.data());
        const storedNid = (data.nid || "").replace(/\D/g, "");
        const storedPhone = (data.phone || "").replace(/\D/g, "");
        if (storedNid === cleanNidInput && storedPhone === cleanPhoneInput) {
          found = { id: doc.id, ...data };
          break;
        }
      }
      if (!found) return res.status(401).json({ error: "الرقم القومي أو رقم الهاتف غير مطابق" });
      res.json(found);
    } catch (e: any) {
      console.error("Portal login error:", e);
      res.status(500).json({ error: "حدث خطأ أثناء تسجيل الدخول" });
    }
  });

  app.get("/api/volunteers/:ref/hours", async (req, res) => {
    try {
      const db = getDb();
      const snapshot = await db.collection("volunteer_hours")
        .where("ref", "==", req.params.ref.toUpperCase())
        .get();
      const docs = snapshot.docs.map((d: any) => ({ id: d.id, ...d.data() })) as any[];
      docs.sort((a, b) => {
        const d1 = a.date || "";
        const d2 = b.date || "";
        return d2.localeCompare(d1);
      });
      res.json(docs);
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  app.post("/api/volunteers/:ref/hours", express.json(), async (req, res) => {
    try {
      const { phone, campaign, hours, date, note } = req.body;
      if (!phone || !campaign || !hours || !date) {
        return res.status(400).json({ error: "بيانات ناقصة" });
      }
      const db = getDb();
      const refUpper = req.params.ref.toUpperCase();
      const snapshot = await db.collection("volunteers").where("ref", "==", refUpper).limit(1).get();
      if (snapshot.empty) return res.status(404).json({ error: "رقم مرجع غير صحيح" });

      const volData = decryptVolunteer(snapshot.docs[0].data());
      const cleanInput = phone ? phone.replace(/\D/g, "") : "";
      const cleanStored = (volData.phone || "").replace(/\D/g, "");
      const inputEmail = (req.body.email || "").toLowerCase().trim();
      const storedEmail = (volData.email || "").toLowerCase().trim();

      const isAuthorized = (cleanInput && cleanStored && cleanInput === cleanStored) ||
                           (inputEmail && storedEmail && inputEmail === storedEmail) ||
                           (!cleanStored && !storedEmail);
      if (!isAuthorized) return res.status(401).json({ error: "غير مصرح" });

      await db.collection("volunteer_hours").add({
        ref: refUpper,
        name: volData.name,
        campaign,
        hours: Number(hours),
        date,
        note: note || "",
        createdAt: serverTimestamp(),
      });
      res.json({ success: true });
    } catch (e: any) {
      console.error("Add hours error:", e);
      res.status(500).json({ error: e.message });
    }
  });

  app.get("/api/volunteers/:ref/ratings", async (req, res) => {
    try {
      const db = getDb();
      const snapshot = await db.collection("volunteer_ratings")
        .where("ref", "==", req.params.ref.toUpperCase())
        .get();
      const docs = snapshot.docs.map((d: any) => ({ id: d.id, ...d.data() }));
      docs.sort((a: any, b: any) => {
        const t1 = a.ratedAt && a.ratedAt.toDate ? a.ratedAt.toDate().getTime() : 0;
        const t2 = b.ratedAt && b.ratedAt.toDate ? b.ratedAt.toDate().getTime() : 0;
        return t2 - t1;
      });
      res.json(docs);
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  app.put("/api/volunteers/:ref/profile", express.json(), async (req, res) => {
    try {
      const { phone, volfields, volfieldsOther, avail, phone2, email } = req.body;
      const db = getDb();
      const refUpper = req.params.ref.toUpperCase();
      const snapshot = await db.collection("volunteers").where("ref", "==", refUpper).limit(1).get();
      if (snapshot.empty) return res.status(404).json({ error: "رقم مرجع غير صحيح" });

      const docSnap = snapshot.docs[0];
      const volData = decryptVolunteer(docSnap.data());

      const cleanInput = phone ? phone.replace(/\D/g, "") : "";
      const cleanStored = (volData.phone || "").replace(/\D/g, "");
      const inputEmail = (email || req.body.currentEmail || "").toLowerCase().trim();
      const storedEmail = (volData.email || "").toLowerCase().trim();

      const isAuthorized = (cleanInput && cleanStored && cleanInput === cleanStored) ||
                           (inputEmail && storedEmail && inputEmail === storedEmail) ||
                           (!cleanStored && !storedEmail);
      if (!isAuthorized) return res.status(401).json({ error: "غير مصرح" });

      const updates: any = { updatedAt: serverTimestamp() };
      if (Array.isArray(volfields)) updates.volfields = volfields;
      if (typeof volfieldsOther === "string") updates.volfieldsOther = volfieldsOther;
      if (Array.isArray(avail)) updates.avail = avail;
      if (typeof email === "string") updates.email = email;
      if (typeof phone2 === "string") updates.phone2 = encryptValue(phone2);

      await docSnap.ref.update(updates);

      await db.collection("volunteer_profile_updates").add({
        ref: refUpper,
        name: volData.name,
        changedFields: { volfields, volfieldsOther, avail, email, phone2 },
        updatedAt: serverTimestamp(),
      });

      res.json({ success: true });
    } catch (e: any) {
      console.error("Volunteer profile update error:", e);
      res.status(500).json({ error: e.message || "فشل تحديث البيانات" });
    }
  });
  const volunteerDocsUpload = upload.fields([
    { name: "pdf", maxCount: 1 },
    { name: "personalImage", maxCount: 1 },
    { name: "frontImage", maxCount: 1 },
    { name: "backImage", maxCount: 1 },
  ]);

  app.post("/api/volunteers/upload-documents", volunteerDocsUpload, async (req: any, res) => {
    try {
      const { volunteerName, volunteerRef } = req.body;
      const files = req.files as { [field: string]: Express.Multer.File[] };
      if (!volunteerRef) return res.status(400).json({ error: "رقم المرجع مفقود" });

      if (!process.env.GOOGLE_OAUTH_CLIENT_ID || !process.env.GOOGLE_OAUTH_CLIENT_SECRET || !process.env.GOOGLE_OAUTH_REFRESH_TOKEN) {
        const receivedFiles = Object.entries(files || {}).flatMap(([field, arr]) =>
          (arr || []).map((f) => ({ field, name: f.originalname, size: f.size, mimetype: f.mimetype }))
        );
        return res.json({
          success: true,
          mode: "local_metadata",
          receivedFiles,
          message: "تم استلام بيانات المرفقات بنجاح (Google Drive OAuth غير مهيأ حالياً).",
        });
      }

      let driveMainFolder = CHARITY_CONFIG.googleDriveFolderName;
      try {
        const settingsSnap = await getDb().collection("settings").doc("global").get();
        const assocName = settingsSnap.exists ? settingsSnap.data()?.general?.associationName : "";
        if (assocName && String(assocName).trim()) {
          driveMainFolder = `مستندات ${String(assocName).trim()}`;
        }
      } catch {
        // Fallback to CHARITY_CONFIG.googleDriveFolderName
      }

      const mainId = await findOrCreateFolder(driveMainFolder);
      const volFolderId = await findOrCreateFolder("المتطوعون", mainId);
      const personFolderId = await findOrCreateFolder(`${volunteerRef} - ${volunteerName || ""}`, volFolderId);

      const { Readable } = await import("stream");
      const uploadOne = async (file: any, name: string) => {
        if (!file) return;
        const d = getDrive();
        await d.files.create({
          requestBody: { name, parents: [personFolderId] },
          media: { mimeType: file.mimetype, body: Readable.from(file.buffer) },
        });
      };

      await uploadOne(files.pdf?.[0], `استمارة-${volunteerRef}.pdf`);
      await uploadOne(files.personalImage?.[0], `صورة-شخصية-${volunteerRef}.jpg`);
      await uploadOne(files.frontImage?.[0], `بطاقة-امام-${volunteerRef}.jpg`);
      await uploadOne(files.backImage?.[0], `بطاقة-خلف-${volunteerRef}.jpg`);

      res.json({ success: true });
    } catch (e: any) {
      console.error("Volunteer docs upload error:", e);
      res.status(500).json({ error: e.message || "فشل رفع المستندات" });
    }
  });

  app.get("/manifest.webmanifest", (req, res) => {
    const manifestPath = path.join(process.cwd(), "public", "manifest.webmanifest");
    res.setHeader("Content-Type", "application/manifest+json; charset=utf-8");
    if (fs.existsSync(manifestPath)) {
      try {
        const content = fs.readFileSync(manifestPath, "utf-8");
        return res.send(content);
      } catch (err) {
        console.error("Error reading manifest:", err);
      }
    }
    return res.json({
      name: CHARITY_CONFIG.name,
      short_name: CHARITY_CONFIG.shortName,
      start_url: "/",
      display: "standalone"
    });
  });

  app.get(["/dev-sw.js", "/sw.js"], (req, res) => {
    res.setHeader("Content-Type", "application/javascript; charset=utf-8");
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
    res.send("// PWA Service Worker\nself.addEventListener('install', () => self.skipWaiting());\nself.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));\n");
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { 
        middlewareMode: true,
        hmr: false 
      },
      appType: "spa",
    });
    app.use(vite.middlewares);
    
    app.use("*", async (req, res, next) => {
      const url = req.originalUrl.split("?")[0];
      if (/\.(js|mjs|css|json|png|jpg|jpeg|gif|svg|ico|woff|woff2|ttf|map)$/i.test(url)) {
        return res.status(404).end("Not found");
      }
      try {
        let template = fs.readFileSync(path.resolve(process.cwd(), "index.html"), "utf-8");
        template = await vite.transformIndexHtml(req.originalUrl, template);
        res.status(200).set({ "Content-Type": "text/html" }).end(template);
      } catch (e) {
        vite.ssrFixStacktrace(e as Error);
        next(e);
      }
    });
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
