import crypto from "crypto";
import { CHARITY_CONFIG } from "../src/config/charityConfig";

export interface TimestampLike {
  toDate: () => Date;
  _seconds: number;
  toISOString?: () => string;
}

const SERVER_TS_SENTINEL = Symbol("SERVER_TIMESTAMP");

export function memoryServerTimestamp() {
  return SERVER_TS_SENTINEL;
}

function resolveTimestamps(obj: any): any {
  if (obj === SERVER_TS_SENTINEL) {
    const now = new Date();
    return {
      _seconds: Math.floor(now.getTime() / 1000),
      toDate: () => now,
      toISOString: () => now.toISOString(),
      toJSON: () => now.toISOString(),
    };
  }
  if (Array.isArray(obj)) {
    return obj.map(resolveTimestamps);
  }
  if (obj && typeof obj === "object" && !(obj instanceof Date)) {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(obj)) {
      if (v !== undefined) {
        out[k] = resolveTimestamps(v);
      }
    }
    return out;
  }
  return obj;
}

function serializeForRead(obj: any): any {
  if (obj && typeof obj === "object" && typeof obj.toDate === "function") {
    return obj;
  }
  if (Array.isArray(obj)) {
    return obj.map(serializeForRead);
  }
  if (obj && typeof obj === "object") {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(obj)) {
      out[k] = serializeForRead(v);
    }
    return out;
  }
  return obj;
}

class MemoryDocRef {
  constructor(
    private store: Map<string, Map<string, any>>,
    private collectionName: string,
    public readonly id: string
  ) {}

  private getCol(): Map<string, any> {
    let col = this.store.get(this.collectionName);
    if (!col) {
      col = new Map();
      this.store.set(this.collectionName, col);
    }
    return col;
  }

  async get() {
    const data = this.getCol().get(this.id);
    return {
      id: this.id,
      exists: data !== undefined,
      ref: this,
      data: () => (data !== undefined ? serializeForRead(data) : undefined),
    };
  }

  async set(data: any, options?: { merge?: boolean }) {
    const resolved = resolveTimestamps(data);
    const col = this.getCol();
    if (options?.merge && col.has(this.id)) {
      col.set(this.id, { ...col.get(this.id), ...resolved });
    } else {
      col.set(this.id, resolved);
    }
  }

  async update(data: any) {
    const col = this.getCol();
    const existing = col.get(this.id);
    if (!existing) {
      throw new Error(`Document ${this.collectionName}/${this.id} not found`);
    }
    col.set(this.id, { ...existing, ...resolveTimestamps(data) });
  }

  async delete() {
    this.getCol().delete(this.id);
  }
}

class MemoryQuery {
  private filters: Array<{ field: string; op: string; value: any }> = [];
  private orderByField?: string;
  private orderDir: "asc" | "desc" = "asc";
  private limitCount?: number;

  constructor(
    protected store: Map<string, Map<string, any>>,
    protected collectionName: string
  ) {}

  where(field: string, op: string, value: any): MemoryQuery {
    const q = this.clone();
    q.filters.push({ field, op, value });
    return q;
  }

  orderBy(field: string, dir: "asc" | "desc" = "asc"): MemoryQuery {
    const q = this.clone();
    q.orderByField = field;
    q.orderDir = dir;
    return q;
  }

  limit(n: number): MemoryQuery {
    const q = this.clone();
    q.limitCount = n;
    return q;
  }

  protected clone(): MemoryQuery {
    const q = new MemoryQuery(this.store, this.collectionName);
    q.filters = [...this.filters];
    q.orderByField = this.orderByField;
    q.orderDir = this.orderDir;
    q.limitCount = this.limitCount;
    return q;
  }

  async get() {
    const col = this.store.get(this.collectionName) || new Map<string, any>();
    let entries = Array.from(col.entries()).map(([id, data]) => ({
      id,
      data: serializeForRead(data),
      ref: new MemoryDocRef(this.store, this.collectionName, id),
    }));

    for (const f of this.filters) {
      entries = entries.filter(({ data }) => {
        const val = data?.[f.field];
        if (f.op === "==") return val === f.value;
        if (f.op === "!=") return val !== f.value;
        if (f.op === ">") return val > f.value;
        if (f.op === ">=") return val >= f.value;
        if (f.op === "<") return val < f.value;
        if (f.op === "<=") return val <= f.value;
        return true;
      });
    }

    if (this.orderByField) {
      const field = this.orderByField;
      const mult = this.orderDir === "desc" ? -1 : 1;
      entries.sort((a, b) => {
        const av = a.data?.[field];
        const bv = b.data?.[field];
        const aTime = av && typeof av.toDate === "function" ? av.toDate().getTime() : av;
        const bTime = bv && typeof bv.toDate === "function" ? bv.toDate().getTime() : bv;
        if (aTime === bTime) return 0;
        if (aTime == null) return 1;
        if (bTime == null) return -1;
        return aTime > bTime ? mult : -mult;
      });
    }

    if (typeof this.limitCount === "number") {
      entries = entries.slice(0, this.limitCount);
    }

    const docs = entries.map((e) => ({
      id: e.id,
      exists: true,
      ref: e.ref,
      data: () => e.data,
    }));

    return {
      empty: docs.length === 0,
      size: docs.length,
      docs,
    };
  }
}

class MemoryCollectionRef extends MemoryQuery {
  doc(id?: string): MemoryDocRef {
    const docId = id || crypto.randomUUID().replace(/-/g, "").slice(0, 20);
    return new MemoryDocRef(this.store, this.collectionName, docId);
  }

  async add(data: any): Promise<MemoryDocRef> {
    const ref = this.doc();
    await ref.set(data);
    return ref;
  }
}

export class MemoryFirestore {
  private store = new Map<string, Map<string, any>>();

  constructor() {
    this.seedDefaults();
  }

  private seedDefaults() {
    const counters = new Map<string, any>();
    counters.set("fileNumbers", { basic: 1, transient: 10001 });
    counters.set("volunteers", { value: 0 });
    this.store.set("counters", counters);

    const settings = new Map<string, any>();
    settings.set("global", {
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
      },
      lookups: {
        centers: CHARITY_CONFIG.defaultCenters,
        caseTypes: CHARITY_CONFIG.defaultCaseTypes,
      },
    });
    this.store.set("settings", settings);
  }

  collection(name: string): MemoryCollectionRef {
    return new MemoryCollectionRef(this.store, name);
  }

  async runTransaction<T>(fn: (tx: any) => Promise<T>): Promise<T> {
    const tx = {
      get: (ref: MemoryDocRef) => ref.get(),
      set: (ref: MemoryDocRef, data: any, opts?: { merge?: boolean }) => ref.set(data, opts),
      update: (ref: MemoryDocRef, data: any) => ref.update(data),
      delete: (ref: MemoryDocRef) => ref.delete(),
    };
    return fn(tx);
  }
}

const TOKEN_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString("hex");

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, key] = stored.split(":");
  if (!salt || !key) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  return crypto.timingSafeEqual(Buffer.from(key, "hex"), derived);
}

export function signSessionToken(payload: { uid: string; email: string; name?: string; role?: string }): string {
  const exp = Date.now() + 1000 * 60 * 60 * 24 * 7; // 7 days
  const body = Buffer.from(JSON.stringify({ ...payload, exp })).toString("base64url");
  const sig = crypto.createHmac("sha256", TOKEN_SECRET).update(body).digest("base64url");
  return `local.${body}.${sig}`;
}

export function verifySessionToken(token: string): { uid: string; email: string; name?: string; role?: string } | null {
  if (!token.startsWith("local.")) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [, body, sig] = parts;
  const expectedSig = crypto.createHmac("sha256", TOKEN_SECRET).update(body).digest("base64url");
  if (sig.length !== expectedSig.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expectedSig))) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    if (!parsed.exp || parsed.exp < Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}
