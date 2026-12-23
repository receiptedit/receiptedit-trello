/* Calls to the ReceiptEdit API from the browser. The API answers with CORS headers for any origin. */
import { CONFIG } from "../config.js";

export class ApiError extends Error {
  constructor(message, status = 0, code = "ERROR") {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function uuid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

async function errorFrom(response) {
  let body = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  if (body && body.error && typeof body.error === "object") {
    return new ApiError(body.error.message || `ReceiptEdit answered ${response.status}.`, response.status, body.error.code || "ERROR");
  }
  if (body && typeof body.error === "string") {
    return new ApiError(body.message || body.error, response.status, body.error.toUpperCase());
  }
  if (response.status === 429) return new ApiError("ReceiptEdit is busy. Please wait a minute and try again.", 429, "RATE_LIMITED");
  return new ApiError(`ReceiptEdit answered ${response.status}. Please try again.`, response.status);
}

/**
 * One request with up to one retry on 429/503 (waits Retry-After, at most 10 seconds).
 * options: { method, body, bearer, idempotencyKey, accept, signal }
 */
export async function request(path, options = {}) {
  const headers = { Accept: options.accept || "application/json" };
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  if (options.bearer) headers.Authorization = `Bearer ${options.bearer}`;
  if (options.idempotencyKey) headers["Idempotency-Key"] = options.idempotencyKey;
  const init = { method: options.method || "GET", headers, body: options.body === undefined ? undefined : JSON.stringify(options.body), signal: options.signal };
  for (let attempt = 0; ; attempt += 1) {
    let response;
    try {
      response = await fetch(`${CONFIG.apiBase}${path}`, init);
    } catch (error) {
      if (error && error.name === "AbortError") throw error;
      throw new ApiError("Could not reach ReceiptEdit. Check your connection and try again.", 0, "NETWORK_ERROR");
    }
    if (response.ok) return response;
    const retryAfter = Number(response.headers.get("retry-after"));
    if (attempt === 0 && (response.status === 429 || response.status === 503) && Number.isFinite(retryAfter) && retryAfter <= 10) {
      await wait(Math.max(1, retryAfter) * 1000);
      continue;
    }
    throw await errorFrom(response);
  }
}

/** Free totals (no key, not counted). kind: "invoice" | "receipt". */
export async function totals(kind, body, signal) {
  const response = await request(`/${kind === "receipt" ? "receipts" : "invoices"}/totals`, { method: "POST", body, signal });
  return response.json();
}

const CACHE_MS = 24 * 3600 * 1000;

function cacheGet(key) {
  try {
    const hit = JSON.parse(localStorage.getItem(key) || "null");
    return hit && Date.now() - hit.at < CACHE_MS ? hit.value : null;
  } catch {
    return null;
  }
}

function cacheSet(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify({ at: Date.now(), value }));
  } catch {
    /* storage may be blocked; the lookup still works without the cache */
  }
}

/** Combined US sales tax for a ZIP code (free, no key). Cached for 24 hours as the API asks. */
export async function zipTax(zip) {
  const value = String(zip || "").trim();
  if (!/^\d{5}(-?\d{4})?$/.test(value)) throw new ApiError("Type a 5-digit US ZIP code, for example 98101.", 400, "INVALID_INPUT");
  const key = `re-zip:${value}`;
  const cached = cacheGet(key);
  if (cached) return cached;
  try {
    const response = await request(`/sales-tax/zip/${encodeURIComponent(value)}`);
    const data = await response.json();
    cacheSet(key, data);
    return data;
  } catch (error) {
    if (error.code === "ZIP_NOT_FOUND") throw new ApiError(`No sales tax data for ZIP ${value}. Check the ZIP code.`, 404, "ZIP_NOT_FOUND");
    throw error;
  }
}

/**
 * Makes a document with the user's credential.
 * output "link": JSON with download_url (24 hours). output "file": { blob, fileName, documentId, total }.
 */
export async function createDocument(kind, body, bearer, output = "link") {
  const response = await request(`/${kind === "receipt" ? "receipts" : "invoices"}`, {
    method: "POST",
    body: { ...body, output },
    bearer,
    idempotencyKey: uuid(),
    accept: output === "file" ? "application/pdf, application/json" : "application/json",
  });
  if (output === "link") return response.json();
  const disposition = response.headers.get("content-disposition") || "";
  const match = /filename="([^"]+)"/.exec(disposition);
  return {
    blob: await response.blob(),
    fileName: match ? match[1] : `${kind}.pdf`,
    documentId: response.headers.get("x-receiptedit-document-id") || "",
    number: response.headers.get("x-receiptedit-number") || "",
    total: response.headers.get("x-receiptedit-total") || "",
  };
}

/** The connected account (email, usage). */
export async function me(bearer) {
  const response = await request("/me", { bearer });
  return response.json();
}
