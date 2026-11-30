import express from "express";
import { createServer as createViteServer } from "vite";
import session from "express-session";
import cookieParser from "cookie-parser";
import path from "path";
import fs from "fs";
import crypto from "crypto";
import { GoogleGenAI, ThinkingLevel } from "@google/genai";
import { createClient } from "@supabase/supabase-js";
import { whatsappService } from "./server/whatsappService";
import downloadDocumentHandler from "./api/agent/download-document";
import summarizeDocumentHandler from "./api/agent/summarize-document";
import fixTitleHandler from "./api/agent/fix-title";
import askDocumentsHandler from "./api/agent/ask-documents";
import checkSerialPagesHandler from "./api/agent/check-serial-pages";
import analyzeDocumentHandler from "./api/agent/analyze-document";
import collectOfficialHandler from "./api/agent/collect-official";
import fetchOfficialPdfHandler from "./api/agent/fetch-official-pdf";
import seoHandler from "./api/seo";
import { ADMIN_EMAIL, verifySupabaseUser, requireAdminAuth, requireAdminOrUploaderAuth, checkRateLimit, getBearerToken, getSupabaseServerConfig, readEnvFileKey } from "./api/agent/_security";

const withTimeout = <T>(promise: Promise<T>, ms: number, label: string): Promise<T> =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timeout (${ms}ms)`)), ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });

const savePendingToSupabaseServer = async (pendingDoc: any, bearerToken?: string): Promise<boolean> => {
  try {
    const { url: rawUrl, anonKey } = getSupabaseServerConfig();
    const serviceRoleKey = (
      process.env.SUPABASE_SERVICE_ROLE_KEY ||
      readEnvFileKey(["SUPABASE_SERVICE_ROLE_KEY"])
    ).trim();
    const keyToUse = serviceRoleKey || anonKey;
    if (!rawUrl || !rawUrl.startsWith("http") || !keyToUse) return false;
    const client =
      !serviceRoleKey && bearerToken
        ? createClient(rawUrl, keyToUse, {
            auth: { persistSession: false, autoRefreshToken: false },
            global: { headers: { Authorization: `Bearer ${bearerToken}` } }
          })
        : createClient(rawUrl, keyToUse, {
            auth: { persistSession: false, autoRefreshToken: false }
          });

    const serialized = JSON.stringify(pendingDoc);
    const withDate = { id: pendingDoc.id, content: serialized, created_at: pendingDoc.createdAt };
    const withoutDate = { id: pendingDoc.id, content: serialized };

    const { error: insertErr } = await client.from("settlement_entries").insert(withDate);
    if (!insertErr) return true;
    const { error: upsertErr } = await client.from("settlement_entries").upsert(withDate);
    if (!upsertErr) return true;
    const { error: noDateInsertErr } = await client.from("settlement_entries").insert(withoutDate);
    if (!noDateInsertErr) return true;
    const { error: noDateUpsertErr } = await client.from("settlement_entries").upsert(withoutDate);
    return !noDateUpsertErr;
  } catch {
    return false;
  }
};

const getConfigFile = () => {
  const cwdPath = path.join(process.cwd(), "whatsapp_config.json");
  return cwdPath;
};

let inMemoryWhatsappNumber: string | null = null;

const getStoredWhatsappNumber = (): string => {
  if (inMemoryWhatsappNumber) {
    return inMemoryWhatsappNumber;
  }
  try {
    const configPath = getConfigFile();
    if (fs.existsSync(configPath)) {
      const raw = fs.readFileSync(configPath, "utf-8");
      const parsed = JSON.parse(raw);
      if (parsed && parsed.whatsappNumber && typeof parsed.whatsappNumber === "string") {
        inMemoryWhatsappNumber = parsed.whatsappNumber.trim();
        return inMemoryWhatsappNumber;
      }
    }
  } catch (e) {
    console.error("Error reading whatsapp_config.json:", e);
  }
  return "01789-539494";
};

const saveStoredWhatsappNumber = (num: string) => {
  const trimmed = num.trim();
  inMemoryWhatsappNumber = trimmed;
  try {
    const configPath = getConfigFile();
    fs.writeFileSync(configPath, JSON.stringify({ whatsappNumber: trimmed }, null, 2), "utf-8");
  } catch (e) {
    console.error("Error writing whatsapp_config.json:", e);
  }
};

const getWhitelistFile = () => {
  return path.join(process.cwd(), "whitelisted_emails.json");
};

let inMemoryWhitelistedEmails: string[] | null = null;

const getStoredWhitelistedEmails = (): string[] => {
  if (inMemoryWhitelistedEmails) {
    return inMemoryWhitelistedEmails;
  }
  try {
    const file = getWhitelistFile();
    if (fs.existsSync(file)) {
      const raw = fs.readFileSync(file, "utf-8");
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        inMemoryWhitelistedEmails = Array.from(new Set(parsed.map(e => String(e).trim().toLowerCase()).filter(Boolean)));
        return inMemoryWhitelistedEmails;
      }
    }
  } catch (e) {
    console.error("Error reading whitelisted_emails.json:", e);
  }
  return ["jamaluddinkh3424@gmail.com", "websitetogather@gmail.com"];
};

const saveStoredWhitelistedEmails = (list: string[]) => {
  const cleanList = Array.from(new Set(list.map(e => String(e).trim().toLowerCase()).filter(Boolean)));
  inMemoryWhitelistedEmails = cleanList;
  try {
    const file = getWhitelistFile();
    fs.writeFileSync(file, JSON.stringify(cleanList, null, 2), "utf-8");
  } catch (e) {
    console.error("Error writing whitelisted_emails.json:", e);
  }
  return cleanList;
};

const getUploaderFile = () => {
  return path.join(process.cwd(), "uploader_emails.json");
};

let inMemoryUploaderEmails: string[] | null = null;

const getStoredUploaderEmails = (): string[] => {
  if (inMemoryUploaderEmails) {
    return inMemoryUploaderEmails;
  }
  try {
    const file = getUploaderFile();
    if (fs.existsSync(file)) {
      const raw = fs.readFileSync(file, "utf-8");
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        inMemoryUploaderEmails = Array.from(new Set(parsed.map(e => String(e).trim().toLowerCase()).filter(Boolean)));
        return inMemoryUploaderEmails;
      }
    }
  } catch (e) {
    console.error("Error reading uploader_emails.json:", e);
  }
  return [];
};

const saveStoredUploaderEmails = (list: string[]) => {
  const cleanList = Array.from(new Set(list.map(e => String(e).trim().toLowerCase()).filter(Boolean)));
  inMemoryUploaderEmails = cleanList;
  try {
    const file = getUploaderFile();
    fs.writeFileSync(file, JSON.stringify(cleanList, null, 2), "utf-8");
  } catch (e) {
    console.error("Error writing uploader_emails.json:", e);
  }
  return cleanList;
};

const getAuditRegisterFile = () => {
  return path.join(process.cwd(), "audit_register_emails.json");
};

let inMemoryAuditRegisterEmails: string[] | null = null;

const getStoredAuditRegisterEmails = (): string[] => {
  if (inMemoryAuditRegisterEmails) {
    return inMemoryAuditRegisterEmails;
  }
  try {
    const file = getAuditRegisterFile();
    if (fs.existsSync(file)) {
      const raw = fs.readFileSync(file, "utf-8");
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        inMemoryAuditRegisterEmails = Array.from(new Set(parsed.map(e => String(e).trim().toLowerCase()).filter(Boolean)));
        return inMemoryAuditRegisterEmails;
      }
    }
  } catch (e) {
    console.error("Error reading audit_register_emails.json:", e);
  }
  return [];
};

const saveStoredAuditRegisterEmails = (list: string[]) => {
  const cleanList = Array.from(new Set(list.map(e => String(e).trim().toLowerCase()).filter(Boolean)));
  inMemoryAuditRegisterEmails = cleanList;
  try {
    const file = getAuditRegisterFile();
    fs.writeFileSync(file, JSON.stringify(cleanList, null, 2), "utf-8");
  } catch (e) {
    console.error("Error writing audit_register_emails.json:", e);
  }
  return cleanList;
};

const getSessionsFile = () => {
  return path.join(process.cwd(), "active_sessions.json");
};

let inMemoryActiveSessions: Record<string, { token: string; timestamp: number }> | null = null;

const getStoredActiveSessions = (): Record<string, { token: string; timestamp: number }> => {
  if (inMemoryActiveSessions) {
    return inMemoryActiveSessions;
  }
  try {
    const file = getSessionsFile();
    if (fs.existsSync(file)) {
      const raw = fs.readFileSync(file, "utf-8");
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") {
        inMemoryActiveSessions = parsed;
        return inMemoryActiveSessions;
      }
    }
  } catch (e) {}
  inMemoryActiveSessions = {};
  return inMemoryActiveSessions;
};

const saveStoredActiveSessions = (sessions: Record<string, { token: string; timestamp: number }>) => {
  inMemoryActiveSessions = sessions;
  try {
    const file = getSessionsFile();
    fs.writeFileSync(file, JSON.stringify(sessions, null, 2), "utf-8");
  } catch (e) {}
  return sessions;
};

const getDocumentsFile = () => {
  return path.join(process.cwd(), "audit_documents.json");
};

let inMemoryDocuments: any[] | null = null;

const getStoredDocuments = (): any[] => {
  if (inMemoryDocuments) {
    return inMemoryDocuments;
  }
  try {
    const file = getDocumentsFile();
    if (fs.existsSync(file)) {
      const raw = fs.readFileSync(file, "utf-8");
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        inMemoryDocuments = parsed;
        return inMemoryDocuments;
      }
    }
  } catch (e) {
    console.error("Error reading audit_documents.json:", e);
  }
  return [];
};

const saveStoredDocuments = (docs: any[]) => {
  inMemoryDocuments = docs;
  try {
    const file = getDocumentsFile();
    fs.writeFileSync(file, JSON.stringify(docs, null, 2), "utf-8");
  } catch (e) {
    console.error("Error writing audit_documents.json:", e);
  }
  return docs;
};

const getPendingDocumentsFile = () => {
  return path.join(process.cwd(), "pending_audit_documents.json");
};

let inMemoryPendingDocuments: any[] | null = null;

const getStoredPendingDocuments = (): any[] => {
  if (inMemoryPendingDocuments) {
    return inMemoryPendingDocuments;
  }
  try {
    const file = getPendingDocumentsFile();
    if (fs.existsSync(file)) {
      const raw = fs.readFileSync(file, "utf-8");
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        inMemoryPendingDocuments = parsed;
        return inMemoryPendingDocuments;
      }
    }
  } catch (e) {
    console.error("Error reading pending_audit_documents.json:", e);
  }
  return [];
};

const saveStoredPendingDocuments = (docs: any[]) => {
  inMemoryPendingDocuments = docs;
  try {
    const file = getPendingDocumentsFile();
    fs.writeFileSync(file, JSON.stringify(docs, null, 2), "utf-8");
  } catch (e) {
    console.error("Error writing pending_audit_documents.json:", e);
  }
  return docs;
};

const getArchiveConfigFile = () => {
  return path.join(process.cwd(), "archive_config.json");
};

let inMemoryArchiveConfig: any = null;

const getStoredArchiveConfig = () => {
  if (inMemoryArchiveConfig) return inMemoryArchiveConfig;
  try {
    const file = getArchiveConfigFile();
    if (fs.existsSync(file)) {
      const raw = fs.readFileSync(file, "utf-8");
      inMemoryArchiveConfig = JSON.parse(raw);
      return inMemoryArchiveConfig;
    }
  } catch (e) {}
  return { accessKey: "", secretKey: "", collection: "opensource_media" };
};

const saveStoredArchiveConfig = (cfg: any) => {
  inMemoryArchiveConfig = cfg;
  try {
    const file = getArchiveConfigFile();
    fs.writeFileSync(file, JSON.stringify(cfg, null, 2), "utf-8");
  } catch (e) {}
  return cfg;
};

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  // The application runs behind a reverse proxy that routes external traffic exclusively to port 3000.
  // PORT 3000 must be hardcoded according to runtime container environment constraints.
  const isDev = process.env.NODE_ENV !== "production";
  const PORT = 3000;

  app.use(express.json({ limit: '50mb' }));
  app.use(cookieParser());
  app.use(session({
    secret: process.env.SESSION_SECRET || "ocr-secret-key",
    resave: false,
    saveUninitialized: true,
    cookie: { 
      secure: true,
      sameSite: 'none',
      httpOnly: true
    }
  }));

  // API routes go here
  app.get("/api/health", (req, res) => {
    res.json({ status: "ok" });
  });

  // Global Admin WhatsApp Number API
  app.get("/api/admin/whatsapp-number", (req, res) => {
    res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
    const whatsappNumber = getStoredWhatsappNumber();
    res.json({ whatsappNumber });
  });

  app.post("/api/admin/whatsapp-number", async (req, res) => {
    if (!(await requireAdminAuth(req, res))) return;
    const { whatsappNumber } = req.body;
    if (whatsappNumber && typeof whatsappNumber === "string") {
      const trimmed = whatsappNumber.trim();
      saveStoredWhatsappNumber(trimmed);
      return res.json({ success: true, whatsappNumber: trimmed });
    }
    return res.status(400).json({ error: "Invalid whatsappNumber" });
  });

  // Whitelisted Emails API
  app.get("/api/admin/whitelisted-emails", async (req, res) => {
    res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
    const auth = await verifySupabaseUser(req);
    if (!auth.ok) {
      return res.status(auth.status).json({ error: auth.error });
    }
    const emails = getStoredWhitelistedEmails();
    if (auth.isAdmin) {
      return res.json({ emails });
    }
    return res.json({ emails: emails.includes(auth.email) ? [auth.email] : [] });
  });

  app.post("/api/admin/whitelisted-emails", async (req, res) => {
    if (!(await requireAdminAuth(req, res))) return;
    const { emails, addEmail, removeEmail } = req.body;
    let current = getStoredWhitelistedEmails();

    if (removeEmail && typeof removeEmail === "string") {
      const trimmed = removeEmail.trim().toLowerCase();
      current = saveStoredWhitelistedEmails(current.filter(e => e !== trimmed));
      saveStoredUploaderEmails(getStoredUploaderEmails().filter(e => e !== trimmed));
      saveStoredAuditRegisterEmails(getStoredAuditRegisterEmails().filter(e => e !== trimmed));
    } else if (addEmail && typeof addEmail === "string") {
      const trimmed = addEmail.trim().toLowerCase();
      if (trimmed) {
        current = saveStoredWhitelistedEmails([...current, trimmed]);
      }
    } else if (Array.isArray(emails)) {
      const incoming = emails.map(e => String(e).trim().toLowerCase()).filter(Boolean);
      current = saveStoredWhitelistedEmails(incoming);
      const allowedSet = new Set(current);
      saveStoredUploaderEmails(getStoredUploaderEmails().filter(e => allowedSet.has(e)));
      saveStoredAuditRegisterEmails(getStoredAuditRegisterEmails().filter(e => allowedSet.has(e)));
    } else {
      current = saveStoredWhitelistedEmails(current);
    }

    res.json({ success: true, emails: current });
  });

  // Uploader Emails API
  app.get("/api/admin/uploader-emails", async (req, res) => {
    res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
    const auth = await verifySupabaseUser(req);
    if (!auth.ok) {
      return res.status(auth.status).json({ error: auth.error });
    }
    const whitelisted = getStoredWhitelistedEmails();
    const uploaders = getStoredUploaderEmails().filter(e => whitelisted.includes(e));
    if (auth.isAdmin) {
      return res.json({ emails: uploaders });
    }
    return res.json({ emails: uploaders.includes(auth.email || "") ? [auth.email] : [] });
  });

  app.post("/api/admin/uploader-emails", async (req, res) => {
    if (!(await requireAdminAuth(req, res))) return;
    const { emails } = req.body;
    const whitelisted = getStoredWhitelistedEmails();
    const allowedSet = new Set(whitelisted);
    const incoming = Array.isArray(emails)
      ? emails.map(e => String(e).trim().toLowerCase()).filter(e => Boolean(e) && allowedSet.has(e))
      : getStoredUploaderEmails().filter(e => allowedSet.has(e));
    const current = saveStoredUploaderEmails(incoming);
    res.json({ success: true, emails: current });
  });

  // Audit Register Permitted Emails API (Subset of Whitelisted Emails)
  app.get("/api/admin/audit-register-emails", async (req, res) => {
    res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
    const auth = await verifySupabaseUser(req);
    if (!auth.ok) {
      return res.status(auth.status).json({ error: auth.error });
    }
    const whitelisted = getStoredWhitelistedEmails();
    const allowed = getStoredAuditRegisterEmails().filter(e => whitelisted.includes(e));
    if (auth.isAdmin) {
      return res.json({ emails: allowed });
    }
    return res.json({ emails: allowed.includes(auth.email || "") ? [auth.email] : [] });
  });

  app.post("/api/admin/audit-register-emails", async (req, res) => {
    if (!(await requireAdminAuth(req, res))) return;
    const { emails } = req.body;
    const whitelisted = getStoredWhitelistedEmails();
    const allowedSet = new Set(whitelisted);
    const incoming = Array.isArray(emails)
      ? emails.map(e => String(e).trim().toLowerCase()).filter(e => Boolean(e) && allowedSet.has(e))
      : getStoredAuditRegisterEmails().filter(e => allowedSet.has(e));
    const current = saveStoredAuditRegisterEmails(incoming);
    res.json({ success: true, emails: current });
  });

  // Audit Documents API
  app.get("/api/admin/documents", (req, res) => {
    res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
    const docs = getStoredDocuments();
    res.json({ documents: docs });
  });

  app.post("/api/admin/documents", async (req, res) => {
    if (!(await requireAdminAuth(req, res))) return;
    const { documents, doc, deleteId } = req.body;
    let current = getStoredDocuments();

    if (deleteId) {
      current = saveStoredDocuments(current.filter(d => d.id !== deleteId));
      return res.json({ success: true, documents: current });
    }

    if (doc && doc.id) {
      const idx = current.findIndex(d => d.id === doc.id);
      if (idx >= 0) {
        current[idx] = doc;
      } else {
        current.unshift(doc);
      }
      current = saveStoredDocuments(current);
      return res.json({ success: true, documents: current });
    }

    if (Array.isArray(documents)) {
      current = saveStoredDocuments(documents);
      return res.json({ success: true, documents: current });
    }

    res.json({ success: true, documents: current });
  });

  // ==========================================
  // AI AGENT: CIRCULAR INGESTION & APPROVAL APIS
  // ==========================================

  // 1. Get Archive.org Config
  app.get("/api/agent/archive-config", async (req, res) => {
    if (!(await requireAdminAuth(req, res))) return;
    res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
    const cfg = getStoredArchiveConfig();
    res.json({
      accessKey: cfg.accessKey ? `${cfg.accessKey.substring(0, 4)}***` : "",
      hasAccessKey: Boolean(cfg.accessKey && cfg.secretKey),
      collection: cfg.collection || "opensource_media"
    });
  });

  // 2. Save Archive.org Config
  app.post("/api/agent/archive-config", async (req, res) => {
    if (!(await requireAdminAuth(req, res))) return;
    const { accessKey, secretKey, collection } = req.body;
    let current = getStoredArchiveConfig();
    if (accessKey !== undefined) current.accessKey = String(accessKey).trim();
    if (secretKey !== undefined) current.secretKey = String(secretKey).trim();
    if (collection !== undefined) current.collection = String(collection).trim() || "opensource_media";
    saveStoredArchiveConfig(current);
    res.json({
      success: true,
      hasAccessKey: Boolean(current.accessKey && current.secretKey),
      collection: current.collection
    });
  });

  // 3. Get Pending Documents
  app.get("/api/agent/pending-documents", async (req, res) => {
    if (!(await requireAdminAuth(req, res))) return;
    res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
    const pending = getStoredPendingDocuments();
    res.json({ pendingDocuments: pending });
  });

  // 4. Update or Delete Pending Document
  app.post("/api/agent/pending-documents", async (req, res) => {
    if (!(await requireAdminAuth(req, res))) return;
    const { doc, deleteId } = req.body;
    let pending = getStoredPendingDocuments();
    if (deleteId) {
      pending = saveStoredPendingDocuments(pending.filter(d => d.id !== deleteId));
      return res.json({ success: true, pendingDocuments: pending });
    }
    if (doc && doc.id) {
      const idx = pending.findIndex(d => d.id === doc.id);
      if (idx >= 0) {
        pending[idx] = { ...pending[idx], ...doc };
      } else {
        pending.unshift(doc);
      }
      pending = saveStoredPendingDocuments(pending);
      return res.json({ success: true, pendingDocuments: pending });
    }
    res.json({ success: true, pendingDocuments: pending });
  });

  // 5. Approve Pending Document (Admin Approval Flow)
  app.post("/api/agent/pending-documents/approve", async (req, res) => {
    if (!(await requireAdminAuth(req, res))) return;
    const { id, overrides } = req.body;
    if (!id) {
      return res.status(400).json({ error: "Document ID required" });
    }

    let pending = getStoredPendingDocuments();
    const targetIdx = pending.findIndex(d => d.id === id);
    if (targetIdx === -1) {
      return res.status(404).json({ error: "Pending document not found" });
    }

    const targetDoc = { ...pending[targetIdx], ...(overrides || {}), status: "approved" };

    // Remove from pending
    pending.splice(targetIdx, 1);
    saveStoredPendingDocuments(pending);

    // Save to published documents
    let docs = getStoredDocuments();
    const cleanDoc = {
      ...targetDoc,
      id: targetDoc.id.startsWith("pending_") ? `doc_${Date.now()}` : targetDoc.id,
      title: targetDoc.title || "সরকারি সার্কুলার / আদেশ",
      category: targetDoc.category || "সার্কুলার",
      archiveId: targetDoc.archiveId || "",
      docDate: targetDoc.docDate || new Date().toISOString().split("T")[0],
      description: targetDoc.description || "",
      memoNo: targetDoc.memoNo || "",
      authority: targetDoc.authority || "",
      tags: targetDoc.tags || targetDoc.category || "",
      status: "approved",
      uploadedBy: targetDoc.uploadedByEmail || targetDoc.uploadedBy || "AI Agent (Admin Approved)",
      ...(targetDoc.uploadedByEmail ? { uploadedByEmail: targetDoc.uploadedByEmail, uploadedByRole: targetDoc.uploadedByRole || "uploader", uploaderReviewedByAdmin: true } : {}),
      createdAt: new Date().toISOString(),
      fileData: targetDoc.fileData || ""
    };

    docs.unshift(cleanDoc);
    saveStoredDocuments(docs);

    return res.json({
      success: true,
      approvedDocument: cleanDoc,
      pendingDocuments: pending,
      documents: docs
    });
  });

  // 6. Reject / Delete Pending Document
  app.post("/api/agent/pending-documents/reject", async (req, res) => {
    if (!(await requireAdminAuth(req, res))) return;
    const { id } = req.body;
    if (!id) {
      return res.status(400).json({ error: "Document ID required" });
    }
    let pending = getStoredPendingDocuments();
    pending = saveStoredPendingDocuments(pending.filter(d => d.id !== id));
    res.json({ success: true, pendingDocuments: pending });
  });

  // Helper function: Upload to Archive.org via S3 API
  const uploadToArchiveOrg = async (
    fileBuffer: Buffer,
    fileName: string,
    metadata: { title: string; description: string; authority: string; archiveId?: string; docDate?: string; memoNo?: string; mimeType?: string }
  ): Promise<{ success: boolean; archiveId: string; archiveUrl: string; archiveDownloadUrl?: string; error?: string }> => {
    const cfg = getStoredArchiveConfig();
    const cleanFileName = (fileName || `circular_${Date.now()}.pdf`).trim().replace(/[^a-zA-Z0-9._-]/g, "_");
    const cleanSlug = cleanFileName.toLowerCase().replace(/[^a-z0-9]/g, "_").replace(/_+/g, "_").slice(0, 30) || "circular";
    const timestamp = Date.now();
    const rawRequested = (metadata.archiveId || "").trim().replace(/^https?:\/\/.*archive\.org\/(?:details|embed|download|stream)\//i, "").replace(/[^a-zA-Z0-9_\-\.]/g, "_");
    const uniqueId = rawRequested.length >= 5 ? rawRequested : `bd_audit_${cleanSlug}_${timestamp}`;

    const accessKey = process.env.ARCHIVE_ACCESS_KEY || cfg.accessKey;
    const secretKey = process.env.ARCHIVE_SECRET_KEY || cfg.secretKey;
    const collection = process.env.ARCHIVE_COLLECTION || cfg.collection || "opensource";

    if (!accessKey || !secretKey) {
      return {
        success: false,
        archiveId: uniqueId,
        archiveUrl: `https://archive.org/details/${uniqueId}`,
        error: "Archive.org S3 Access Key ও Secret Key কনফিগার করা নেই।"
      };
    }

    try {
      // Archive.org S3 API specification:
      // Multi-byte or UTF-8 metadata strings in headers must be URI-encoded like uri(...)
      const safeArchiveMeta = (text: string) => {
        if (!text) return '';
        const singleLine = text.replace(/[\r\n]+/g, ' ').trim();
        if (!singleLine) return '';
        return /^[\x20-\x7E]+$/.test(singleLine) ? singleLine : `uri(${encodeURIComponent(singleLine)})`;
      };

      const targetUrl = `https://s3.us.archive.org/${uniqueId}/${encodeURIComponent(cleanFileName)}`;
      const headers: Record<string, string> = {
        authorization: `LOW ${accessKey}:${secretKey}`,
        "User-Agent": "AuditLedgerArchiveClient/1.0",
        Accept: "application/xml, text/plain, */*",
        "content-type": metadata.mimeType || (cleanFileName.endsWith(".pdf") ? "application/pdf" : "image/jpeg"),
        "content-length": String(fileBuffer.length),
        "x-amz-auto-make-bucket": "1",
        "x-archive-auto-make-bucket": "1",
        "x-archive-meta-mediatype": "texts",
        "x-archive-meta-collection": collection,
        "x-archive-meta01-collection": collection,
        "x-archive-meta-title": safeArchiveMeta(metadata.title || "Government Circular"),
        "x-archive-meta-description": safeArchiveMeta(metadata.description || "Uploaded via Audit Ledger System"),
        "x-archive-meta-creator": safeArchiveMeta(metadata.authority || "Directorate of Commercial Audit, Govt of Bangladesh"),
        "x-archive-meta-subject": safeArchiveMeta("Audit Circular; Govt of Bangladesh; Commercial Audit; Public Finance")
      };

      if (metadata.docDate && /^\d{4}-\d{2}-\d{2}$/.test(metadata.docDate)) {
        headers["x-archive-meta-date"] = safeArchiveMeta(metadata.docDate);
      }
      if (metadata.memoNo && metadata.memoNo.trim()) {
        headers["x-archive-meta-notes"] = safeArchiveMeta(`Memo No: ${metadata.memoNo.trim()}`);
      }

      const s3Controller = new AbortController();
      const s3Timer = setTimeout(() => s3Controller.abort(), 24000);
      let resp: Response;
      try {
        resp = await fetch(targetUrl, {
          method: "PUT",
          headers,
          body: fileBuffer,
          signal: s3Controller.signal
        });
      } finally {
        clearTimeout(s3Timer);
      }

      const archiveDownloadUrl = `https://archive.org/download/${uniqueId}/${encodeURIComponent(cleanFileName)}`;
      if (resp.ok) {
        return {
          success: true,
          archiveId: uniqueId,
          archiveUrl: `https://archive.org/details/${uniqueId}`,
          archiveDownloadUrl
        };
      } else {
        const errText = await resp.text();
        console.warn("Archive.org upload HTTP warning:", resp.status, errText);
        const codeMatch = errText.match(/<Code>\s*([^<]+?)\s*<\/Code>/i);
        const xmlCode = (codeMatch ? codeMatch[1] : "").trim().toLowerCase();
        const lowerErr = errText.toLowerCase();
        let bnReason = `Archive.org সার্ভারে আপলোড সম্পন্ন করা যায়নি (HTTP ${resp.status})।`;
        if (xmlCode === "slowdown" || lowerErr.includes("reduce your request rate") || resp.status === 429) {
          bnReason = `একসাথে বেশি অনুরোধ যাওয়ায় Archive.org সার্ভার সাময়িকভাবে ব্যস্ত রয়েছে; কিছুক্ষণ বিরতি দিয়ে পুনরায় চেষ্টা করুন (HTTP ${resp.status})।`;
        } else if (xmlCode === "serviceunavailable" || xmlCode === "internalerror" || resp.status === 503 || resp.status === 502) {
          bnReason = `Archive.org সার্ভার সাময়িকভাবে ব্যস্ত বা অপ্রাপ্য রয়েছে; অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন (HTTP ${resp.status})।`;
        } else if (xmlCode === "requesttimeout" || resp.status === 504 || resp.status === 408) {
          bnReason = `Archive.org সার্ভার থেকে নির্ধারিত সময়ে সাড়া পাওয়া যায়নি; কিছুক্ষণ পর পুনরায় চেষ্টা করুন (HTTP ${resp.status})।`;
        } else if (xmlCode === "accessdenied" || xmlCode === "invalidaccesskeyid" || xmlCode === "signaturedoesnotmatch" || resp.status === 403 || resp.status === 401) {
          bnReason = `Archive.org অ্যাকাউন্টের অনুমোদন (Access/Secret Key) সঠিক নয় বা অনুমতি নেই — কীগুলো যাচাই করুন (HTTP ${resp.status})।`;
        } else if (xmlCode === "entitytoolarge" || xmlCode === "requestentitytoolarge" || resp.status === 413) {
          bnReason = `ফাইলের আকার নির্ধারিত সীমার চেয়ে বড় হওয়ায় আপলোড নেওয়া যায়নি — ৪ MB-এর নিচের ফাইল ব্যবহার করুন (HTTP 413)।`;
        } else if (xmlCode === "bucketalreadyexists" || resp.status === 409) {
          bnReason = `এই নামে Archive.org-এ একটি ফাইল ইতোমধ্যে প্রক্রিয়াধীন রয়েছে; অনুগ্রহ করে পুনরায় চেষ্টা করুন (HTTP ${resp.status})।`;
        } else if (xmlCode === "invaliddigest" || xmlCode === "baddigest" || xmlCode === "malformedxml" || resp.status === 400) {
          bnReason = `ফাইলের তথ্য বা অনুরোধের ফরম্যাট সার্ভার গ্রহণ করেনি; ফাইলটি যাচাই করে আবার চেষ্টা করুন (HTTP ${resp.status})।`;
        }
        return {
          success: false,
          archiveId: uniqueId,
          archiveUrl: `https://archive.org/details/${uniqueId}`,
          error: bnReason
        };
      }
    } catch (err: any) {
      console.error("Archive.org upload exception:", err);
      const isAbort = err?.name === "AbortError";
      return {
        success: false,
        archiveId: uniqueId,
        archiveUrl: `https://archive.org/details/${uniqueId}`,
        error: isAbort
          ? "Archive.org সার্ভার থেকে ২৪ সেকেন্ডে সাড়া পাওয়া যায়নি (HTTP 504 Timeout)।"
          : err.message
      };
    }
  };

  // 6.4. Gemini AI Connection Status & Ping Check
  app.get("/api/agent/gemini-status", (req, res) => {
    const apiKey = process.env.GEMINI_API_KEY || process.env.VITE_GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
    res.json({
      active: !!apiKey,
      model: "gemini-3.1-flash-lite"
    });
  });

  const handleTestGeminiPing = async (_req: any, res: any) => {
    if (!(await requireAdminAuth(_req, res))) return;
    const apiKey = process.env.GEMINI_API_KEY || process.env.VITE_GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
    if (!apiKey) {
      return res.json({
        success: false,
        active: false,
        message: "GEMINI_API_KEY কনফিগার করা নেই।"
      });
    }
    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { "User-Agent": "aistudio-build" } }
      });
      const ping: any = await withTimeout(
        ai.models.generateContent({
          model: "gemini-3.1-flash-lite",
          contents: "স্বাগতম! শুধুমাত্র 'OK' শব্দটি লিখুন।",
          config: { thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL } }
        }),
        8000,
        "gemini-ping"
      );
      return res.json({
        success: true,
        active: true,
        response: (ping.text || "").trim(),
        message: "জেমিনি এআই সফলভাবে সংযুক্ত এবং সক্রিয় রয়েছে।"
      });
    } catch (err: any) {
      return res.json({
        success: false,
        active: false,
        error: err.message || "জেমিনি এপিআই সংযোগে সমস্যা হয়েছে।"
      });
    }
  };

  app.post("/api/agent/gemini-status", handleTestGeminiPing);
  app.post("/api/agent/test-gemini", handleTestGeminiPing);

  const convertBnDigitsToEn = (s: string): string =>
    s.replace(/[০-৯]/g, (d) => String("০১২৩৪৫৬৭৮৯".indexOf(d)));

  const normalizeExtractedMemoNo = (raw: unknown): string => {
    if (typeof raw !== "string") return "";
    const cleaned = raw.trim();
    if (!cleaned) return "";
    const lower = cleaned.toLowerCase();
    if (
      lower === "n/a" ||
      lower === "na" ||
      lower === "none" ||
      lower === "null" ||
      lower === "undefined" ||
      cleaned === "-" ||
      cleaned === "—" ||
      cleaned === "নেই" ||
      cleaned === "প্রযোজ্য নয়" ||
      cleaned === "অপ্রাপ্ত"
    ) {
      return "";
    }
    return cleaned;
  };

  const normalizeExtractedDocDate = (raw: unknown): string => {
    if (typeof raw !== "string") return "";
    const s = convertBnDigitsToEn(raw).trim();
    if (!s) return "";

    const isValidYMD = (y: number, m: number, d: number) =>
      y >= 1971 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31;
    const formatYMD = (y: number, m: number, d: number) =>
      `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

    let match = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
    if (match) {
      const y = Number(match[1]);
      const m = Number(match[2]);
      const d = Number(match[3]);
      if (isValidYMD(y, m, d)) return formatYMD(y, m, d);
    }

    match = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
    if (match) {
      const d = Number(match[1]);
      const m = Number(match[2]);
      const y = Number(match[3]);
      if (isValidYMD(y, m, d)) return formatYMD(y, m, d);
    }

    const monthMap: Record<string, number> = {
      january: 1, jan: 1, "জানুয়ারি": 1, "জানুয়ারী": 1, "জানুয়ারি": 1, "জানু": 1,
      february: 2, feb: 2, "ফেব্রুয়ারি": 2, "ফেব্রুয়ারী": 2, "ফেব্রুয়ারি": 2, "ফেব": 2,
      march: 3, mar: 3, "মার্চ": 3,
      april: 4, apr: 4, "এপ্রিল": 4,
      may: 5, "মে": 5,
      june: 6, jun: 6, "জুন": 6,
      july: 7, jul: 7, "জুলাই": 7,
      august: 8, aug: 8, "আগস্ট": 8, "আগষ্ট": 8,
      september: 9, sep: 9, sept: 9, "সেপ্টেম্বর": 9,
      october: 10, oct: 10, "অক্টোবর": 10,
      november: 11, nov: 11, "নভেম্বর": 11,
      december: 12, dec: 12, "ডিসেম্বর": 12
    };

    const cleanedWords = s.replace(/[,।]+/g, " ").replace(/খ্রিঃ?|খ্রিস্টাব্দ|সাল/gi, " ").trim();
    const dmY = cleanedWords.match(/(\d{1,2})\s+([^\s\d]+)\s+(\d{4})/);
    if (dmY) {
      const d = Number(dmY[1]);
      const y = Number(dmY[3]);
      const m = monthMap[dmY[2].toLowerCase()];
      if (m && isValidYMD(y, m, d)) return formatYMD(y, m, d);
    }
    const mDY = cleanedWords.match(/([^\s\d]+)\s+(\d{1,2})\s+(\d{4})/);
    if (mDY) {
      const m = monthMap[mDY[1].toLowerCase()];
      const d = Number(mDY[2]);
      const y = Number(mDY[3]);
      if (m && isValidYMD(y, m, d)) return formatYMD(y, m, d);
    }

    return "";
  };

  const normalizeMemoKeyForDup = (raw: unknown): string =>
    convertBnDigitsToEn(String(raw || ""))
      .toLowerCase()
      .replace(/[^a-z0-9\u0980-\u09ff]/g, "")
      .trim();

  const extractPartTagForDup = (title: string): string => {
    const m = String(title || "").match(/\[অংশ\s*([০-৯0-9]+)\s*\/\s*([০-৯0-9]+)\]/i);
    if (!m) return "";
    return `${convertBnDigitsToEn(m[1])}/${convertBnDigitsToEn(m[2])}`;
  };

  const hasConflictingPartTagsForDup = (titleA: string, titleB: string): boolean => {
    const pA = extractPartTagForDup(titleA);
    const pB = extractPartTagForDup(titleB);
    return Boolean(pA && pB && pA !== pB);
  };

  const computeFuzzyTitleScoreForDup = (titleA: string, titleB: string): number => {
    const stopWords = new Set([
      "সংক্রান্ত", "বিষয়", "বিষয়ে", "প্রসঙ্গে", "এর", "ও", "এবং", "হতে", "থেকে", "আওতায়",
      "কিংবা", "বা", "মর্মে", "জন্য", "প্রজ্ঞাপন", "সার্কুলার", "পরিপত্র", "অফিস", "আদেশ",
      "গেজেট", "বিজ্ঞপ্তি", "সকল", "বিভিন্ন", "নম্বর", "তারিখ", "অনুযায়ী", "মোতাবেক", "পত্র"
    ]);
    const stemBnToken = (tk: string): string => {
      if (!/[\u0980-\u09ff]/.test(tk) || tk.length < 5) return tk;
      const stripped = tk.replace(/(?:গুলোর|গুলো|সমূহের|সমূহ|দের|য়ের|ের|তে|কে|য়ে|র)$/u, "");
      return stripped.length >= 3 ? stripped : tk;
    };
    const prep = (t: string) => {
      const cleaned = convertBnDigitsToEn(t || "")
        .replace(/\[অংশ\s*[0-9]+\s*\/\s*[0-9]+\]/gi, " ")
        .replace(/[^\u0980-\u09ffa-zA-Z0-9\s]/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .toLowerCase();
      const rawTokens = cleaned.split(/\s+/).filter(Boolean);
      const years = rawTokens.filter((w) => /^(?:19|20)\d{2}$/.test(w));
      const tokens = Array.from(
        new Set(rawTokens.filter((w) => w.length > 1 && !stopWords.has(w)).map(stemBnToken))
      );
      return { cleaned, tokens, years };
    };

    const a = prep(titleA);
    const b = prep(titleB);
    if (!a.cleaned || !b.cleaned) return 0;
    if (a.cleaned === b.cleaned) return 1;
    if (a.tokens.length === 0 || b.tokens.length === 0) return 0;

    const setB = new Set(b.tokens);
    let intersect = 0;
    for (const tk of a.tokens) {
      if (setB.has(tk)) intersect++;
    }
    if (intersect === 0) return 0;

    const minLen = Math.min(a.tokens.length, b.tokens.length);
    const unionLen = new Set([...a.tokens, ...b.tokens]).size;
    let score = (intersect / minLen) * 0.6 + (intersect / unionLen) * 0.4;

    if (a.years.length > 0 && b.years.length > 0) {
      const sameYear = a.years.some((y) => b.years.includes(y));
      if (!sameYear) score *= 0.65;
    }
    return score;
  };

  // 6.5. AI Multimodal Document Analysis Endpoint (delegated to shared serverless handler with full-vault & deep_compare support)
  app.post("/api/agent/analyze-document", (req, res) => analyzeDocumentHandler(req, res));

  // 7. Core AI Agent Processing Endpoint: Accepts file/base64 -> Gemini Vision/Analysis -> Archive.org Upload -> Pending Queue
  app.get("/api/agent/process-document", async (req, res) => {
    const auth = await requireAdminOrUploaderAuth(req, res);
    if (!auth) return;
    const start = Date.now();
    const probeCtrl = new AbortController();
    const probeTimer = setTimeout(() => probeCtrl.abort(), 5000);
    try {
      const cfg = getStoredArchiveConfig();
      const accessKey = process.env.ARCHIVE_ACCESS_KEY || cfg.accessKey;
      const secretKey = process.env.ARCHIVE_SECRET_KEY || cfg.secretKey;
      const probeHeaders: Record<string, string> = {
        "User-Agent": "AuditLedgerArchiveClient/1.0"
      };
      if (accessKey && secretKey) {
        probeHeaders.authorization = `LOW ${accessKey}:${secretKey}`;
      }
      const probeRes = await fetch("https://s3.us.archive.org/", {
        method: "GET",
        headers: probeHeaders,
        signal: probeCtrl.signal
      });
      clearTimeout(probeTimer);
      const reachable = probeRes.status < 500 && probeRes.status !== 429;
      return res.json({ ok: reachable, archiveReachable: reachable, status: probeRes.status, latencyMs: Date.now() - start });
    } catch (err: any) {
      clearTimeout(probeTimer);
      return res.json({
        ok: false,
        archiveReachable: false,
        status: err?.name === "AbortError" ? 504 : 502,
        latencyMs: Date.now() - start
      });
    }
  });

  app.post("/api/agent/process-document", async (req, res) => {
    const auth = await requireAdminOrUploaderAuth(req, res);
    if (!auth) return;
    if (!auth.isAdmin) {
      const rl = checkRateLimit(req, `uploader_upload:${auth.email}`, 40, 24 * 60 * 60 * 1000);
      if (!rl.allowed) {
        return res.status(429).json({
          success: false,
          uploadedToArchive: false,
          isDailyLimit: true,
          error: `আপলোডারের দৈনিক আপলোড সীমা (৪০টি) পূর্ণ হয়েছে। অনুগ্রহ করে ${Math.ceil(rl.retryAfterSec / 60)} মিনিট পর আবার চেষ্টা করুন।`
        });
      }
    }
    try {
      const { 
        fileBase64, 
        fileName, 
        mimeType, 
        archiveId: customArchiveId,
        source = "direct_upload", 
        senderName,
        title: customTitle,
        category: customCategory,
        docDate: customDocDate,
        memoNo: customMemoNo,
        authority: customAuthority,
        description: customDescription,
        visualHash: customVisualHash,
        canonicalMemoDigits: customCanonicalMemoDigits,
        contentSignature: customContentSignature,
        autoAnalyze = false,
        savePendingOnServer = false,
        existingDocs,
        ignoreDuplicate = false,
        publishDirectToVault = false,
        isDuplicateChallenge = false,
        duplicateChallengeReason = "",
        matchedExistingDocId = "",
        matchedExistingTitle = "",
        matchedExistingMemoNo = "",
        matchedExistingDocDate = "",
        matchedDuplicateReason = "",
        createdAt: customCreatedAt
      } = req.body;
      if (!fileBase64) {
        return res.status(400).json({ success: false, uploadedToArchive: false, error: "File base64 content is required" });
      }

      const rawBase64 = fileBase64.includes(",") ? fileBase64.split(",")[1] : fileBase64;
      const cleanFileName = (fileName || `circular_${Date.now()}.pdf`).trim().replace(/[^a-zA-Z0-9._-]/g, "_");
      const detectedMime = mimeType || (cleanFileName.endsWith(".pdf") ? "application/pdf" : "image/jpeg");
      const buffer = Buffer.from(rawBase64, "base64");
      const computedFileHash = crypto.createHash("sha256").update(buffer).digest("hex");
      const incomingVisualHash = String(customVisualHash || "").trim().toLowerCase().slice(0, 64);
      const extractCanonDigitsServer = (raw: unknown): string =>
        convertBnDigitsToEn(String(raw || "")).replace(/\D/g, "").trim();
      const nibblePopcountServer = [0, 1, 1, 2, 1, 2, 2, 3, 1, 2, 2, 3, 2, 3, 3, 4];
      const computeVisSimServer = (hashA: string, hashB: string): number => {
        const a = String(hashA || "").trim().toLowerCase();
        const b = String(hashB || "").trim().toLowerCase();
        if (!a || !b || a.length !== b.length || a.length < 16) return 0;
        if (!/^[0-9a-f]+$/.test(a) || !/^[0-9a-f]+$/.test(b)) return 0;
        let diff = 0;
        for (let i = 0; i < a.length; i++) {
          diff += nibblePopcountServer[parseInt(a[i], 16) ^ parseInt(b[i], 16)];
        }
        return Math.max(0, 1 - diff / (a.length * 4));
      };

      const normalizedExisting =
        !ignoreDuplicate && Array.isArray(existingDocs)
          ? existingDocs
              .filter((d: any) => d && (d.title || d.memoNo || d.fileHash || d.visualHash))
              .map((d: any, idx: number) => ({
                idx,
                id: String(d.id || ""),
                title: String(d.title || "").slice(0, 160),
                memoNo: String(d.memoNo || "").slice(0, 80),
                docDate: String(d.docDate || "").slice(0, 24),
                authority: String(d.authority || "").slice(0, 80),
                description: String(d.description || "").slice(0, 140),
                fileHash: String(d.fileHash || "").trim().toLowerCase().slice(0, 64),
                visualHash: String(d.visualHash || "").trim().toLowerCase().slice(0, 64),
                canonicalMemoDigits:
                  String(d.canonicalMemoDigits || "").replace(/\D/g, "").slice(0, 32) ||
                  extractCanonDigitsServer(d.memoNo).slice(0, 32),
                contentSignature: String(d.contentSignature || "").slice(0, 120),
                location: d.location === "pending" ? "pending" : "vault"
              }))
          : [];

      const promptExisting = normalizedExisting.slice(0, 50);

      // Step 1: Fast AI extraction if requested or title omitted or duplicate check requested
      let extractedData = {
        title: customTitle || cleanFileName.replace(/\.[^/.]+$/, "").replace(/[_-]/g, " "),
        category: customCategory || "সার্কুলার",
        docDate: customDocDate ? (normalizeExtractedDocDate(customDocDate) || String(customDocDate).trim()) : "",
        memoNo: normalizeExtractedMemoNo(customMemoNo),
        authority: customAuthority || "গণপ্রজাতন্ত্রী বাংলাদেশ সরকার",
        description: customDescription || "হোয়াটসঅ্যাপ/মেসেঞ্জার থেকে স্বয়ংক্রিয়ভাবে সংগৃহীত সার্কুলার।"
      };
      let aiAnalyzed = false;
      let aiDuplicateRaw: any = null;
      let aiExtractedTitle = "";

      if (autoAnalyze || !customTitle || (!ignoreDuplicate && promptExisting.length > 0)) {
        try {
          const apiKey = process.env.GEMINI_API_KEY || process.env.VITE_GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
          if (apiKey) {
            const ai = new GoogleGenAI({
              apiKey,
              httpOptions: { headers: { "User-Agent": "aistudio-build" } }
            });
            const existingListBlock =
              promptExisting.length > 0
                ? `\n\nপূর্ববর্তী আপলোডকৃত নথির তালিকা (মিল যাচাইয়ের জন্য):\n${promptExisting
                    .map(
                      (d) =>
                        `[${d.idx}] শিরোনাম: "${d.title}"${d.memoNo ? ` | স্মারক: "${d.memoNo}"` : ""}${d.docDate ? ` | তারিখ: ${d.docDate}` : ""}${d.authority ? ` | কর্তৃপক্ষ: "${d.authority}"` : ""}${d.description ? ` | সারসংক্ষেপ: "${d.description}"` : ""}`
                    )
                    .join("\n")}`
                : "";

            const prompt = `আপনি একজন সিনিয়র সরকারি কর্মকর্তা এবং অডিট স্পেশালিস্ট। এই সার্কুলার/গেজেট/আদেশটি ভালোভাবে পড়ে নিচের ফিল্ডগুলো উদ্ধার করে শুধুমাত্র একটি ভ্যালিড JSON অবজেক্ট আকারে আউটপুট দিন:
{
  "title": "ফাইলের যথার্থ ও সুনির্দিষ্ট শিরোনাম বা বিষয় (বাংলায়)",
  "category": "সার্কুলার" অথবা "গেজেট" অথবা "অফিস আদেশ" অথবা "নীতিমালা" অথবা "প্রজ্ঞাপন" অথবা "অন্যান্য",
  "docDate": "ডকুমেন্টের ভেতরে লিখিত জারির/স্বাক্ষরের তারিখ YYYY-MM-DD ইংরেজি ফরম্যাটে (যেমন: 2024-08-10; না পাওয়া গেলে খালি স্ট্রিং \"\" দিন, আজকের তারিখ বানিয়ে দেবেন না)",
  "memoNo": "ডকুমেন্টের ভেতরের প্রকৃত স্মারক নং / সার্কুলার নং / প্রজ্ঞাপন নং / আদেশ নং / পত্র নং / Circular No. (না থাকলে খালি স্ট্রিং \"\" দিন)",
  "authority": "মন্ত্রণালয়/বিভাগ/অধিদপ্তরের নাম (বাংলায়)",
  "description": "সার্কুলারের মূল নির্দেশনার সংক্ষিপ্ত সারসংক্ষেপ (১-২ বাক্য)"${
              normalizedExisting.length > 0
                ? `,
  "duplicateMatch": { "isDuplicate": false, "matchedIndex": null, "reason": "যদি ফাইল নাম বা শিরোনাম ভিন্ন হলেও ভেতরের বিষয়/স্মারক/তারিখ নিচের তালিকার কোনো নথির সাথে মিলে গিয়ে একই সার্কুলার হয় তবে true, matchedIndex ও সংক্ষিপ্ত বাংলা কারণ দিন" }`
                : ""
            }
}${existingListBlock}`;

            const result: any = await withTimeout(
              ai.models.generateContent({
                model: "gemini-3.1-flash-lite",
                contents: [
                  {
                    role: "user",
                    parts: [
                      { inlineData: { data: rawBase64, mimeType: detectedMime } },
                      { text: prompt }
                    ]
                  }
                ],
                config: {
                  responseMimeType: "application/json",
                  thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL }
                }
              }),
              9000,
              "process-doc-ai"
            );

            const rawText = result.text || "";
            const jsonMatch = rawText.match(/\{[\s\S]*\}/);
            if (jsonMatch) {
              const parsed = JSON.parse(jsonMatch[0]);
              if (parsed.title) {
                aiExtractedTitle = parsed.title;
                if (!customTitle) extractedData.title = parsed.title;
              }
              if (!customCategory && parsed.category) extractedData.category = parsed.category;
              if (!customDocDate && parsed.docDate) {
                const normDate = normalizeExtractedDocDate(parsed.docDate);
                if (normDate) extractedData.docDate = normDate;
              }
              if (!customMemoNo && parsed.memoNo) {
                const normMemo = normalizeExtractedMemoNo(parsed.memoNo);
                if (normMemo) extractedData.memoNo = normMemo;
              }
              if ((!customAuthority || customAuthority === "গণপ্রজাতন্ত্রী বাংলাদেশ সরকার") && parsed.authority) extractedData.authority = parsed.authority;
              if (!customDescription && parsed.description) extractedData.description = parsed.description;
              if (parsed.duplicateMatch) aiDuplicateRaw = parsed.duplicateMatch;
              aiAnalyzed = true;
            }
          }
        } catch (aiErr: any) {
          console.warn("Gemini agent analysis fallback:", aiErr.message);
        }
      }

      // Pre-upload Duplicate Check unless admin explicitly chose ignoreDuplicate
      if (!ignoreDuplicate && normalizedExisting.length > 0) {
        let duplicateInfo: any = null;
        if (aiDuplicateRaw && aiDuplicateRaw.isDuplicate && typeof aiDuplicateRaw.matchedIndex === "number") {
          const matched = promptExisting[aiDuplicateRaw.matchedIndex];
          if (matched && !hasConflictingPartTagsForDup(aiExtractedTitle || extractedData.title || "", matched.title)) {
            duplicateInfo = {
              isDuplicate: true,
              matchedId: matched.id,
              matchedTitle: matched.title,
              matchedMemoNo: matched.memoNo,
              matchedDocDate: matched.docDate,
              location: matched.location,
              reason: String(aiDuplicateRaw.reason || "এআই ডকুমেন্টের ভেতরের লেখা পড়ে পূর্ববর্তী নথির সাথে মিল পেয়েছে।").trim()
            };
          }
        }

        if (!duplicateInfo) {
          const memoCheck = normalizeMemoKeyForDup(extractedData.memoNo || "");
          const canonMemoCheck =
            extractCanonDigitsServer(extractedData.memoNo || "").slice(0, 32) ||
            String(customCanonicalMemoDigits || "").replace(/\D/g, "").slice(0, 32);
          const titleCheck = String(aiExtractedTitle || extractedData.title || "").trim();
          const dateCheck = normalizeExtractedDocDate(extractedData.docDate || "");
          const normShortCheck = convertBnDigitsToEn(titleCheck)
            .replace(/\[অংশ\s*[0-9]+\s*\/\s*[0-9]+\]/gi, " ")
            .replace(/\s+/g, " ")
            .trim()
            .toLowerCase();
          for (const item of normalizedExisting) {
            if (hasConflictingPartTagsForDup(titleCheck, item.title)) continue;
            if (computedFileHash && item.fileHash && item.fileHash === computedFileHash) {
              duplicateInfo = {
                isDuplicate: true,
                matchedId: item.id,
                matchedTitle: item.title,
                matchedMemoNo: item.memoNo,
                matchedDocDate: item.docDate,
                location: item.location,
                similarityPercent: 100,
                matchSource: "file_hash",
                reason: "মূল ফাইলের ডিজিটাল ফিঙ্গারপ্রিন্ট (SHA-256) পূর্ববর্তী নথির সাথে শতভাগ মিলে গেছে।"
              };
              break;
            }
            if (incomingVisualHash && item.visualHash) {
              const visSim = computeVisSimServer(incomingVisualHash, item.visualHash);
              if (visSim >= 0.92) {
                const pct = Math.round(visSim * 100);
                duplicateInfo = {
                  isDuplicate: true,
                  matchedId: item.id,
                  matchedTitle: item.title,
                  matchedMemoNo: item.memoNo,
                  matchedDocDate: item.docDate,
                  location: item.location,
                  similarityPercent: pct,
                  matchSource: "visual_hash",
                  reason: `ডকুমেন্টের পৃষ্ঠার ভিজ্যুয়াল ফিঙ্গারপ্রিন্ট পূর্ববর্তী নথির সাথে ${pct}% মিলে গেছে।`
                };
                break;
              }
            }
            const itemMemo = normalizeMemoKeyForDup(item.memoNo);
            const itemDate = normalizeExtractedDocDate(item.docDate);
            const conflictingDate = Boolean(dateCheck && itemDate && dateCheck !== itemDate);
            if (memoCheck && memoCheck.length >= 5 && itemMemo && itemMemo === memoCheck) {
              duplicateInfo = {
                isDuplicate: true,
                matchedId: item.id,
                matchedTitle: item.title,
                matchedMemoNo: item.memoNo,
                matchedDocDate: item.docDate,
                location: item.location,
                similarityPercent: 99,
                matchSource: "memo_no",
                reason: `স্মারক নম্বর (${item.memoNo}) পূর্ববর্তী নথির সাথে মিলে গেছে।`
              };
              break;
            }
            if (
              !conflictingDate &&
              canonMemoCheck &&
              canonMemoCheck.length >= 8 &&
              item.canonicalMemoDigits &&
              canonMemoCheck === item.canonicalMemoDigits
            ) {
              duplicateInfo = {
                isDuplicate: true,
                matchedId: item.id,
                matchedTitle: item.title,
                matchedMemoNo: item.memoNo,
                matchedDocDate: item.docDate,
                location: item.location,
                similarityPercent: 98,
                matchSource: "canonical_memo",
                reason: `স্মারক নম্বরের মূল সংখ্যা (${item.memoNo}) পূর্ববর্তী নথির সাথে মিলে গেছে।`
              };
              break;
            }
            const conflictingMemo = Boolean(memoCheck && itemMemo && memoCheck.length >= 6 && itemMemo.length >= 6 && memoCheck !== itemMemo);
            if (conflictingMemo || conflictingDate) continue;

            const normShortItem = convertBnDigitsToEn(item.title || "")
              .replace(/\[অংশ\s*[0-9]+\s*\/\s*[0-9]+\]/gi, " ")
              .replace(/\s+/g, " ")
              .trim()
              .toLowerCase();
            const exactShortTitleMatch = Boolean(normShortCheck && normShortItem && normShortCheck === normShortItem);

            if (exactShortTitleMatch || (titleCheck.length >= 8 && item.title && computeFuzzyTitleScoreForDup(titleCheck, item.title) >= 0.9)) {
              duplicateInfo = {
                isDuplicate: true,
                matchedId: item.id,
                matchedTitle: item.title,
                matchedMemoNo: item.memoNo,
                matchedDocDate: item.docDate,
                location: item.location,
                reason: "ডকুমেন্টের মূল শিরোনাম পূর্ববর্তী নথির সাথে প্রায় হুবহু মিলে গেছে।"
              };
              break;
            }
          }
        }

        if (duplicateInfo) {
          return res.json({
            success: false,
            duplicateDetected: true,
            uploadedToArchive: false,
            aiAnalyzed,
            duplicateInfo,
            extractedData,
            error: `এই ডকুমেন্টটি পূর্বেই আপলোড করা হয়েছে ("${duplicateInfo.matchedTitle}")।`
          });
        }
      }

      // Step 2: Upload to Archive.org
      const uploadRes = await uploadToArchiveOrg(buffer, cleanFileName, {
        title: extractedData.title,
        description: extractedData.description,
        authority: extractedData.authority,
        archiveId: customArchiveId,
        docDate: extractedData.docDate,
        memoNo: extractedData.memoNo,
        mimeType: detectedMime
      });

      if (!uploadRes.success) {
        return res.status(502).json({
          success: false,
          uploadedToArchive: false,
          archiveId: uploadRes.archiveId,
          error: uploadRes.error || "Archive.org আপলোড ব্যর্থ হয়েছে।"
        });
      }

      const resolvedCreatedAt =
        customCreatedAt && !isNaN(Date.parse(String(customCreatedAt)))
          ? new Date(String(customCreatedAt)).toISOString()
          : new Date().toISOString();

      const resolvedCanonDigitsForSave =
        extractCanonDigitsServer(extractedData.memoNo || "").slice(0, 32) ||
        String(customCanonicalMemoDigits || "").replace(/\D/g, "").slice(0, 32);
      const resolvedSigForSave = String(customContentSignature || "").trim().slice(0, 140);

      const isUploaderCaller = !auth.isAdmin;
      const isChallengeSubmission = Boolean(isUploaderCaller && (isDuplicateChallenge || ignoreDuplicate));
      const shouldPublishDirectToVault = Boolean(
        isUploaderCaller && publishDirectToVault && !isChallengeSubmission && !ignoreDuplicate
      );
      const safeChallengeReason = String(duplicateChallengeReason || "").trim().slice(0, 500);

      // Step 3: Store lightweight metadata in Pending Documents Queue OR Direct Vault
      const pendingDoc: Record<string, any> = {
        id: shouldPublishDirectToVault
          ? `doc_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`
          : `pending_doc_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
        title: extractedData.title,
        category: extractedData.category,
        archiveId: uploadRes.archiveId,
        archiveUrl: uploadRes.archiveUrl,
        archiveDownloadUrl: uploadRes.archiveDownloadUrl,
        docDate: extractedData.docDate,
        memoNo: extractedData.memoNo,
        authority: extractedData.authority,
        description: extractedData.description,
        tags: extractedData.category,
        originalFileName: cleanFileName,
        source: source,
        senderName: isUploaderCaller ? auth.email : senderName || "WhatsApp / Messenger Group",
        ...(isUploaderCaller
          ? {
              uploadedBy: auth.email,
              uploadedByEmail: auth.email,
              uploadedByRole: "uploader"
            }
          : {}),
        ...(shouldPublishDirectToVault ? { uploaderReviewedByAdmin: false } : {}),
        ...(isChallengeSubmission
          ? {
              isDuplicateChallenge: true,
              ...(safeChallengeReason ? { duplicateChallengeReason: safeChallengeReason } : {}),
              ...(matchedExistingDocId ? { matchedExistingDocId: String(matchedExistingDocId).slice(0, 120) } : {}),
              ...(matchedExistingTitle ? { matchedExistingTitle: String(matchedExistingTitle).slice(0, 220) } : {}),
              ...(matchedExistingMemoNo ? { matchedExistingMemoNo: String(matchedExistingMemoNo).slice(0, 120) } : {}),
              ...(matchedExistingDocDate ? { matchedExistingDocDate: String(matchedExistingDocDate).slice(0, 40) } : {}),
              ...(matchedDuplicateReason ? { matchedDuplicateReason: String(matchedDuplicateReason).slice(0, 300) } : {})
            }
          : {}),
        fileHash: computedFileHash,
        ...(incomingVisualHash ? { visualHash: incomingVisualHash } : {}),
        ...(resolvedCanonDigitsForSave ? { canonicalMemoDigits: resolvedCanonDigitsForSave } : {}),
        ...(resolvedSigForSave ? { contentSignature: resolvedSigForSave } : {}),
        status: shouldPublishDirectToVault ? "approved" : "pending",
        createdAt: resolvedCreatedAt
      };

      const currentPending = getStoredPendingDocuments();
      if (shouldPublishDirectToVault) {
        const docs = getStoredDocuments();
        docs.unshift(pendingDoc);
        saveStoredDocuments(docs);
      } else {
        currentPending.unshift(pendingDoc);
        saveStoredPendingDocuments(currentPending);
      }

      let savedToSupabaseOnServer = false;
      if (savePendingOnServer || shouldPublishDirectToVault) {
        savedToSupabaseOnServer = await savePendingToSupabaseServer(pendingDoc, getBearerToken(req));
      }

      return res.json({
        success: true,
        uploadedToArchive: true,
        publishedToVault: shouldPublishDirectToVault,
        aiAnalyzed,
        savedToSupabaseOnServer,
        archiveId: uploadRes.archiveId,
        archiveUrl: uploadRes.archiveUrl,
        archiveDownloadUrl: uploadRes.archiveDownloadUrl,
        originalFileName: cleanFileName,
        message: shouldPublishDirectToVault
          ? "ডকুমেন্টটি সফলভাবে মূল ভল্টে যুক্ত হয়েছে।"
          : isChallengeSubmission
          ? "ডকুমেন্টটি এডমিনের অনুমোদনের জন্য পাঠানো হয়েছে।"
          : "সার্কুলারটি সফলভাবে Archive.org-এ আপলোড সম্পন্ন হয়েছে।",
        pendingDocument: pendingDoc,
        ...(shouldPublishDirectToVault ? { vaultDocument: pendingDoc } : {}),
        pendingCount: currentPending.length
      });
    } catch (err: any) {
      console.error("Agent process-document error:", err);
      return res.status(500).json({ success: false, uploadedToArchive: false, error: err.message || "সার্কুলার প্রসেস করতে ব্যর্থ হয়েছে।" });
    }
  });

  app.get("/api/agent/download-document", (req, res) => downloadDocumentHandler(req, res));
  app.post("/api/agent/summarize-document", (req, res) => summarizeDocumentHandler(req, res));
  app.post("/api/agent/fix-title", (req, res) => fixTitleHandler(req, res));
  app.post("/api/agent/ask-documents", (req, res) => askDocumentsHandler(req, res));
  app.post("/api/agent/check-serial-pages", (req, res) => checkSerialPagesHandler(req, res));
  app.all("/api/agent/collect-official", (req, res) => collectOfficialHandler(req, res));
  app.get("/api/agent/fetch-official-pdf", (req, res) => fetchOfficialPdfHandler(req, res));

  // 8. WhatsApp / Messenger Webhook Ingestion Endpoint
  app.post("/api/agent/whatsapp-webhook", async (req, res) => {
    if (!(await requireAdminAuth(req, res))) return;
    try {
      // Log incoming webhook
      console.log("[WhatsApp Webhook] Incoming message:", JSON.stringify(req.body).slice(0, 300));
      const { fileBase64, fileName, mimeType, sender, messageText } = req.body;

      if (!fileBase64) {
        return res.json({ status: "received_text_only", message: "No document attached in message." });
      }

      // Reuse the process document pipeline
      const buffer = Buffer.from(fileBase64, "base64");
      const cleanFileName = (fileName || `whatsapp_doc_${Date.now()}.pdf`).trim();
      const detectedMime = mimeType || "application/pdf";

      let extractedData = {
        title: cleanFileName.replace(/\.[^/.]+$/, "").replace(/[_-]/g, " "),
        category: "সার্কুলার",
        docDate: new Date().toISOString().split("T")[0],
        memoNo: "",
        authority: "গণপ্রজাতন্ত্রী বাংলাদেশ সরকার",
        description: messageText || "হোয়াটসঅ্যাপ গ্রুপ থেকে ফরওয়ার্ডকৃত সরকারি সার্কুলার।"
      };

      try {
        const apiKey = process.env.GEMINI_API_KEY;
        if (apiKey) {
          const ai = new GoogleGenAI({ apiKey });
          const prompt = `আপনি একজন সিনিয়র সরকারি কর্মকর্তা এবং অডিট স্পেশালিস্ট। এই সার্কুলার/গেজেটটি পড়ে তথ্য উদ্ধার করুন:
{
  "title": "ফাইলের শিরোনাম বা বিষয় (বাংলায়)",
  "category": "সার্কুলার" অথবা "গেজেট" অথবা "আদেশ" অথবা "নীতিমালা" অথবা "অন্যান্য",
  "docDate": "জারির তারিখ YYYY-MM-DD ফরম্যাটে",
  "memoNo": "স্মারক নম্বর (যদি থাকে)",
  "authority": "মন্ত্রণালয়/বিভাগ/অধিদপ্তরের নাম (বাংলায়)",
  "description": "সার্কুলারের মূল নির্দেশনার সংক্ষিপ্ত সারসংক্ষেপ (১-২ বাক্য)"
}`;
          const result = await ai.models.generateContent({
            model: "gemini-3.1-flash-lite",
            contents: [
              {
                role: "user",
                parts: [
                  { inlineData: { data: fileBase64, mimeType: detectedMime } },
                  { text: prompt }
                ]
              }
            ],
            config: {
              thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL }
            }
          });
          const rawText = result.text || "";
          const jsonMatch = rawText.match(/\{[\s\S]*\}/);
          if (jsonMatch) {
            const parsed = JSON.parse(jsonMatch[0]);
            if (parsed.title) extractedData.title = parsed.title;
            if (parsed.category) extractedData.category = parsed.category;
            if (parsed.docDate && /^\d{4}-\d{2}-\d{2}$/.test(parsed.docDate)) extractedData.docDate = parsed.docDate;
            if (parsed.memoNo) extractedData.memoNo = parsed.memoNo;
            if (parsed.authority) extractedData.authority = parsed.authority;
            if (parsed.description) extractedData.description = parsed.description;
          }
        }
      } catch (e) {}

      const uploadRes = await uploadToArchiveOrg(buffer, cleanFileName, {
        title: extractedData.title,
        description: extractedData.description,
        authority: extractedData.authority
      });

      const pendingDoc = {
        id: `pending_doc_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
        title: extractedData.title,
        category: extractedData.category,
        archiveId: uploadRes.archiveId,
        archiveUrl: uploadRes.archiveUrl,
        docDate: extractedData.docDate,
        memoNo: extractedData.memoNo,
        authority: extractedData.authority,
        description: extractedData.description,
        tags: extractedData.category,
        originalFileName: cleanFileName,
        source: "whatsapp",
        senderName: sender || "WhatsApp Group",
        status: "pending",
        createdAt: new Date().toISOString()
      };

      const currentPending = getStoredPendingDocuments();
      currentPending.unshift(pendingDoc);
      saveStoredPendingDocuments(currentPending);

      return res.json({
        success: true,
        message: "সার্কুলারটি স্বয়ংক্রিয়ভাবে অডিট ক্রাইটেরিয়ার অপেক্ষমাণ তালিকায় সংরক্ষিত হয়েছে।",
        pendingDocumentId: pendingDoc.id
      });
    } catch (webhookErr: any) {
      console.error("WhatsApp webhook error:", webhookErr);
      return res.status(500).json({ error: webhookErr.message });
    }
  });

  // 9. WhatsApp Web QR Code Status API
  app.get("/api/agent/whatsapp-status", async (req, res) => {
    if (!(await requireAdminAuth(req, res))) return;
    res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
    res.json(whatsappService.getStatus());
  });

  // 10. WhatsApp Web Start/Connect API (Triggers QR Code Generation)
  app.post("/api/agent/whatsapp-connect", async (req, res) => {
    if (!(await requireAdminAuth(req, res))) return;
    try {
      whatsappService.connect();
      await new Promise(resolve => setTimeout(resolve, 800));
      res.json(whatsappService.getStatus());
    } catch (err: any) {
      res.status(500).json({ error: err.message || "Failed to initialize WhatsApp connection" });
    }
  });

  // 11. WhatsApp Web Disconnect/Logout API
  app.post("/api/agent/whatsapp-disconnect", async (req, res) => {
    if (!(await requireAdminAuth(req, res))) return;
    try {
      await whatsappService.disconnect();
      res.json(whatsappService.getStatus());
    } catch (err: any) {
      res.status(500).json({ error: err.message || "Failed to disconnect WhatsApp" });
    }
  });

  // Register real-time document listener on WhatsApp service
  whatsappService.setDocumentHandler(async ({ buffer, fileName, mimeType, sender, caption }) => {
    try {
      console.log(`[WhatsApp Agent Ingest] Auto-processing group document: ${fileName} from ${sender}`);
      let extractedData = {
        title: fileName.replace(/\.[^/.]+$/, "").replace(/[_-]/g, " "),
        category: "সার্কুলার",
        docDate: new Date().toISOString().split("T")[0],
        memoNo: "",
        authority: "গণপ্রজাতন্ত্রী বাংলাদেশ সরকার",
        description: caption || "হোয়াটসঅ্যাপ গ্রুপ থেকে স্বয়ংক্রিয়ভাবে সংগৃহীত সরকারি সার্কুলার।"
      };

      try {
        const apiKey = process.env.GEMINI_API_KEY;
        if (apiKey) {
          const ai = new GoogleGenAI({ apiKey });
          const base64 = buffer.toString("base64");
          const prompt = `আপনি একজন সিনিয়র সরকারি কর্মকর্তা এবং অডিট স্পেশালিস্ট। এই সার্কুলার/গেজেটটি পড়ে তথ্য উদ্ধার করুন:
{
  "title": "ফাইলের শিরোনাম বা বিষয় (বাংলায়)",
  "category": "সার্কুলার" অথবা "গেজেট" অথবা "আদেশ" অথবা "নীতিমালা" অথবা "অন্যান্য",
  "docDate": "জারির তারিখ YYYY-MM-DD ফরম্যাটে",
  "memoNo": "স্মারক নম্বর (যদি থাকে)",
  "authority": "মন্ত্রণালয়/বিভাগ/অধিদপ্তরের নাম (বাংলায়)",
  "description": "সার্কুলারের মূল নির্দেশনার সংক্ষিপ্ত সারসংক্ষেপ (১-২ বাক্য)"
}`;
          const result = await ai.models.generateContent({
            model: "gemini-3.1-flash-lite",
            contents: [
              {
                role: "user",
                parts: [
                  { inlineData: { data: base64, mimeType } },
                  { text: prompt }
                ]
              }
            ],
            config: {
              thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL }
            }
          });
          const rawText = result.text || "";
          const jsonMatch = rawText.match(/\{[\s\S]*\}/);
          if (jsonMatch) {
            const parsed = JSON.parse(jsonMatch[0]);
            if (parsed.title) extractedData.title = parsed.title;
            if (parsed.category) extractedData.category = parsed.category;
            if (parsed.docDate && /^\d{4}-\d{2}-\d{2}$/.test(parsed.docDate)) extractedData.docDate = parsed.docDate;
            if (parsed.memoNo) extractedData.memoNo = parsed.memoNo;
            if (parsed.authority) extractedData.authority = parsed.authority;
            if (parsed.description) extractedData.description = parsed.description;
          }
        }
      } catch (e) {}

      const uploadRes = await uploadToArchiveOrg(buffer, fileName, {
        title: extractedData.title,
        description: extractedData.description,
        authority: extractedData.authority
      });

      const pendingDoc = {
        id: `pending_doc_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
        title: extractedData.title,
        category: extractedData.category,
        archiveId: uploadRes.archiveId,
        archiveUrl: uploadRes.archiveUrl,
        docDate: extractedData.docDate,
        memoNo: extractedData.memoNo,
        authority: extractedData.authority,
        description: extractedData.description,
        tags: extractedData.category,
        originalFileName: fileName,
        source: "whatsapp_group",
        senderName: sender || "WhatsApp Group",
        status: "pending",
        createdAt: new Date().toISOString()
      };

      const currentPending = getStoredPendingDocuments();
      currentPending.unshift(pendingDoc);
      saveStoredPendingDocuments(currentPending);
      console.log(`[WhatsApp Agent Ingest] Successfully saved to pending queue: "${pendingDoc.title}"`);
    } catch (ingestErr) {
      console.error("[WhatsApp Agent Ingest] Error processing document:", ingestErr);
    }
  });

  // Active User Session Lock API
  app.get("/api/user/active-session", async (req, res) => {
    res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
    const auth = await verifySupabaseUser(req);
    if (!auth.ok) {
      return res.status(auth.status).json({ error: auth.error });
    }
    const email = (req.query.email as string || "").trim().toLowerCase();
    const token = (req.query.token as string || "").trim();

    if (!email) {
      return res.json({ isValid: true });
    }
    if (!auth.isAdmin && auth.email !== email) {
      return res.status(403).json({ error: "অন্য ব্যবহারকারীর সেশন যাচাই করার অনুমতি নেই।" });
    }

    const sessions = getStoredActiveSessions();
    const current = sessions[email];

    if (!current || !current.token || current.token === token) {
      return res.json({ isValid: true });
    }

    return res.json({
      isValid: false,
      currentToken: current.token,
      message: "অন্য ডিভাইস বা ব্রাউজার থেকে এই জিমেইল দিয়ে লগইন করায় সেশন স্থগিত করা হয়েছে।"
    });
  });

  app.post("/api/user/active-session", async (req, res) => {
    const auth = await verifySupabaseUser(req);
    if (!auth.ok) {
      return res.status(auth.status).json({ error: auth.error });
    }
    const { email, sessionToken, action } = req.body;
    if (!email || typeof email !== "string") {
      return res.status(400).json({ error: "Invalid email" });
    }
    const trimmed = email.trim().toLowerCase();
    if (!auth.isAdmin && auth.email !== trimmed) {
      return res.status(403).json({ error: "অন্য ব্যবহারকারীর সেশন পরিবর্তন করার অনুমতি নেই।" });
    }
    const token = String(sessionToken || "").trim();
    const sessions = getStoredActiveSessions();

    if (action === "register" || !sessions[trimmed]) {
      sessions[trimmed] = { token, timestamp: Date.now() };
      saveStoredActiveSessions(sessions);
      return res.json({ success: true, activeToken: token, isValid: true });
    }

    const current = sessions[trimmed];
    if (!current || !current.token || current.token === token) {
      sessions[trimmed] = { token, timestamp: Date.now() };
      saveStoredActiveSessions(sessions);
      return res.json({ isValid: true, activeToken: token });
    }

    return res.json({
      isValid: false,
      currentToken: current.token,
      message: "অন্য ডিভাইস বা ব্রাউজার থেকে এই জিমেইল দিয়ে লগইন করায় সেশন স্থগিত করা হয়েছে।"
    });
  });

  // Temporary in-memory store for OTPs
  const resetCodesStore = new Map<string, { code: string; expires: number }>();

  // Endpoint to send a 6-digit verification code to Gmail
  app.post("/api/admin/request-password-reset", async (req, res) => {
    if (!(await requireAdminAuth(req, res))) return;
    const resetRl = checkRateLimit(req, "admin_pw_reset", 5, 15 * 60 * 1000);
    if (!resetRl.allowed) {
      return res.status(429).json({ error: `অতিরিক্ত অনুরোধ। ${resetRl.retryAfterSec} সেকেন্ড পর চেষ্টা করুন।` });
    }
    try {
      const { email, origin } = req.body;
      if (!email) {
        return res.status(400).json({ error: "ইমেইল প্রদান করা আবশ্যক।" });
      }
      if (String(email).trim().toLowerCase() !== ADMIN_EMAIL) {
        return res.status(403).json({ error: "শুধুমাত্র অনুমোদিত এডমিন ইমেইলের জন্য প্রযোজ্য।" });
      }

      // Generate a 6-digit code
      const code = Math.floor(100000 + Math.random() * 900000).toString();
      const expires = Date.now() + 15 * 60 * 1000; // 15 minutes expiration

      resetCodesStore.set(email.toLowerCase().trim(), { code, expires });

      const smtpHost = process.env.SMTP_HOST;
      const smtpPort = process.env.SMTP_PORT;
      const smtpUser = process.env.SMTP_USER;
      const smtpPass = process.env.SMTP_PASS;
      const fromEmail = process.env.FROM_EMAIL || "no-reply@dapathshala.com";

      const isSMTPConfigured = !!(smtpHost && smtpUser && smtpPass);

      if (isSMTPConfigured) {
        const nodemailer = await import("nodemailer");
        const transporter = nodemailer.createTransport({
          host: smtpHost,
          port: parseInt(smtpPort || "587"),
          secure: smtpPort === "465",
          auth: {
            user: smtpUser,
            pass: smtpPass,
          },
        });

        const resetLink = `${origin || 'https://ledger.dapathshala.com'}/?reset-email=${encodeURIComponent(email)}&reset-code=${code}`;

        await transporter.sendMail({
          from: `"Audit Ledger Security" <${fromEmail}>`,
          to: email,
          subject: "পাসওয়ার্ড রিসেটের সিকিউরিটি কোড",
          html: `
            <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; padding: 25px; border: 1px solid #e2e8f0; border-radius: 20px; background-color: #ffffff; box-shadow: 0 4px 6px -1px rgba(0,0,0,0.1);">
              <div style="text-align: center; margin-bottom: 20px;">
                <h1 style="color: #2563eb; margin: 0; font-size: 24px; font-weight: 800;">অডিট লেজার সেটেলমেন্ট</h1>
                <p style="color: #64748b; font-size: 11px; text-transform: uppercase; letter-spacing: 0.15em; margin: 4px 0 0 0;">Security Recovery</p>
              </div>
              <p style="color: #334155; font-size: 15px; line-height: 1.6;">প্রিয় এডমিন,</p>
              <p style="color: #334155; font-size: 15px; line-height: 1.6;">আপনার অ্যাকাউন্ট পাসওয়ার্ড উদ্ধার করতে একটি অনুরোধ পাওয়া গেছে। নিচে প্রদত্ত ৬ ডিজিটের ওটিপিটি ব্যবহার করে পুনরায় পাসওয়ার্ড রিসেট করতে পারবেন:</p>
              <div style="text-align: center; margin: 30px auto;">
                <span style="font-size: 36px; font-weight: 850; letter-spacing: 6px; background-color: #f8fafc; padding: 12px 36px; border-radius: 12px; border: 1px solid #e2e8f0; color: #1e3a8a; display: inline-block;">${code}</span>
              </div>
              <p style="color: #334155; font-size: 15px; line-height: 1.6; text-align: center;">অথবা সরাসরি নিচের লিংকে ক্লিক করে নতুন পাসওয়ার্ড সেট করুন:</p>
              <div style="text-align: center; margin: 25px 0;">
                <a href="${resetLink}" style="background-color: #2563eb; color: #ffffff; padding: 14px 35px; text-decoration: none; border-radius: 12px; font-weight: bold; display: inline-block; font-size: 14px; box-shadow: 0 4px 12px rgba(37,99,235,0.2);">পাসওয়ার্ড রিসেট করুন</a>
              </div>
              <p style="font-size: 12px; color: #64748b; line-height: 1.5; margin-top: 30px; border-top: 1px solid #f1f5f9; padding-top: 20px;">
                * এই নিরাপত্তা কোড এবং রিসেট লিংকটি আগামী ১৫ মিনিটের জন্য বৈধ থাকবে।<br/>
                * আপনি যদি পাসওয়ার্ড পরিবর্তনের কোনো অনুরোধ না করে থাকেন, তবে এই ইমেইলটি উপেক্ষা করুন।
              </p>
              <p style="text-align: center; font-size: 11.5px; color: #94a3b8; margin: 25px 0 0 0; font-weight: 500;">© অডিট লেজার সেটেলমেন্ট সিস্টেম</p>
            </div>
          `,
        });

        return res.json({ success: true, message: "পাসওয়ার্ড রিসেট কোডটি আপনার জিমেইলে পাঠানো হয়েছে।" });
      } else {
        return res.status(503).json({
          success: false,
          error: "ইমেইল সার্ভার (SMTP) কনফিগার করা নেই, তাই নিরাপত্তা কোড পাঠানো সম্ভব হয়নি।"
        });
      }
    } catch (error: any) {
      console.error("Password reset error:", error);
      res.status(500).json({ error: error.message || "পাসওয়ার্ড রিসেট রিকোয়েস্টে সমস্যা হয়েছে।" });
    }
  });

  // Endpoint to verify OTP
  app.post("/api/admin/verify-reset-code", async (req, res) => {
    if (!(await requireAdminAuth(req, res))) return;
    const verifyRl = checkRateLimit(req, "admin_pw_verify", 10, 15 * 60 * 1000);
    if (!verifyRl.allowed) {
      return res.status(429).json({ error: `অতিরিক্ত চেষ্টা করা হয়েছে। ${verifyRl.retryAfterSec} সেকেন্ড পর চেষ্টা করুন।` });
    }
    const { email, code } = req.body;
    if (!email || !code) {
      return res.status(400).json({ error: "ইমেইল এবং কোড প্রদান করা আবশ্যক।" });
    }

    const record = resetCodesStore.get(email.toLowerCase().trim());
    if (!record) {
      return res.status(400).json({ error: "কোনো রিসেট অনুরোধ পাওয়া যায়নি বা মেয়াদ শেষ হয়েছে।" });
    }

    if (Date.now() > record.expires) {
      resetCodesStore.delete(email.toLowerCase().trim());
      return res.status(400).json({ error: "কোডটির মেয়াদ শেষ হয়ে গেছে। দয়া করে আবার চেষ্টা করুন।" });
    }

    if (record.code === code.trim()) {
      resetCodesStore.delete(email.toLowerCase().trim());
      return res.json({ success: true, message: "কোডটি সঠিকভাবে যাচাই করা হয়েছে।" });
    } else {
      return res.status(400).json({ error: "ভুল সিকিউরিটি কোড! আবার চেষ্টা করুন।" });
    }
  });

  // SEO & Google AdSense Endpoints (Public Vault Only)
  app.get("/api/seo", (req, res) => seoHandler(req, res));
  app.get("/api/seo/circular", (req, res) => {
    req.query.type = "circular";
    return seoHandler(req, res);
  });
  app.get("/api/seo/sitemap", (req, res) => {
    req.query.type = "sitemap";
    return seoHandler(req, res);
  });
  app.get("/sitemap.xml", (req, res) => {
    req.query.type = "sitemap";
    return seoHandler(req, res);
  });
  app.get("/api/seo/ads-txt", (req, res) => {
    req.query.type = "ads-txt";
    return seoHandler(req, res);
  });
  app.get("/ads.txt", (req, res) => {
    req.query.type = "ads-txt";
    return seoHandler(req, res);
  });
  app.get("/circular/:id", (req, res, next) => {
    const ua = String(req.headers["user-agent"] || "");
    const isCrawler = /(Googlebot|bingbot|Slurp|DuckDuckBot|Baiduspider|YandexBot|facebookexternalhit|Facebot|Twitterbot|WhatsApp|LinkedInBot|TelegramBot|Mediapartners-Google|AdsBot-Google)/i.test(ua);
    if (isCrawler) {
      req.query.type = "circular";
      return seoHandler(req, res);
    }
    return next();
  });

  // Vite middleware for development
  if (isDev) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      const indexPath = path.join(distPath, 'index.html');
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(404).send("Application index.html not found.");
      }
    });
  }

  const server = app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://0.0.0.0:${PORT} (mode: ${isDev ? 'development' : 'production'})`);
  });

  process.on('SIGTERM', () => {
    console.log('SIGTERM signal received: closing HTTP server');
    server.close(() => {
      console.log('HTTP server closed');
      process.exit(0);
    });
  });
}

startServer();
