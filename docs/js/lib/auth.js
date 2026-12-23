/* "Connect your ReceiptEdit account" (OAuth 2.1 with PKCE) and the optional API key.
   Both are kept with t.storeSecret: encrypted, in this browser only, never sent to Trello. */
import { CONFIG, here } from "../config.js";

const OAUTH_KEY = "receiptedit-connection";
const API_KEY = "receiptedit-api-key";

async function load(t, key) {
  try {
    return await t.loadSecret(key);
  } catch {
    return null; // "Decryption failed" after Remove personal settings, or storage blocked
  }
}

async function readConnection(t) {
  const raw = await load(t, OAUTH_KEY);
  if (!raw) return null;
  try {
    const value = JSON.parse(raw);
    return value && value.refresh_token && value.client_id ? value : null;
  } catch {
    return null;
  }
}

function form(data) {
  return new URLSearchParams(Object.entries(data).filter(([, v]) => v !== undefined && v !== null)).toString();
}

async function refresh(t, connection) {
  const response = await fetch(CONFIG.oauth.token, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: form({ grant_type: "refresh_token", refresh_token: connection.refresh_token, client_id: connection.client_id }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.access_token) {
    // Another Trello tab may have just refreshed. Use its tokens if they are newer.
    const latest = await readConnection(t);
    if (latest && latest.refresh_token !== connection.refresh_token && latest.expires_at > Date.now() + 60000) return latest;
    if (data.error === "invalid_grant") {
      await t.clearSecret(OAUTH_KEY);
      return null;
    }
    throw new Error(data.error_description || "Could not refresh the connection to ReceiptEdit. Please try again.");
  }
  const next = { ...connection, access_token: data.access_token, refresh_token: data.refresh_token || connection.refresh_token, expires_at: Date.now() + (Number(data.expires_in) || 3600) * 1000 };
  await t.storeSecret(OAUTH_KEY, JSON.stringify(next));
  return next;
}

/**
 * The credential to make documents with: { type: "account", bearer, email } or { type: "key", bearer }, or null.
 */
export async function getCredential(t) {
  let connection = await readConnection(t);
  if (connection) {
    if (!connection.access_token || connection.expires_at < Date.now() + 60000) connection = await refresh(t, connection);
    if (connection) return { type: "account", bearer: connection.access_token, email: connection.email || "" };
  }
  const key = await load(t, API_KEY);
  return key ? { type: "key", bearer: key } : null;
}

/** What settings show, without refreshing tokens. */
export async function describeCredential(t) {
  const connection = await readConnection(t);
  if (connection) return { type: "account", email: connection.email || "" };
  const key = await load(t, API_KEY);
  return key ? { type: "key", hint: `${key.slice(0, 8)}...${key.slice(-4)}` } : null;
}

/**
 * Opens the ReceiptEdit sign-in window. Must run inside a click handler (pop-up blockers).
 * connect.html registers this app, sends the person to ReceiptEdit to allow access, and
 * callback.html swaps the code for tokens and hands them back through window.opener.
 */
export async function connect(t) {
  const result = await t.authorize(here("./connect.html"), {
    width: 560,
    height: 720,
    validToken: (value) => typeof value === "string" && value.startsWith("{"),
  });
  let data;
  try {
    data = JSON.parse(result);
  } catch {
    throw new Error("The connection did not finish. Please try again.");
  }
  if (data.error) throw new Error(data.error);
  const connection = {
    client_id: data.client_id,
    access_token: data.access_token,
    refresh_token: data.refresh_token,
    expires_at: Date.now() + (Number(data.expires_in) || 3600) * 1000,
    email: "",
  };
  try {
    const response = await fetch(`${CONFIG.apiBase}/me`, { headers: { Authorization: `Bearer ${connection.access_token}`, Accept: "application/json" } });
    if (response.ok) connection.email = ((await response.json()).account || {}).email || "";
  } catch {
    /* the email is only shown in settings */
  }
  await t.storeSecret(OAUTH_KEY, JSON.stringify(connection));
  await t.clearSecret(API_KEY);
  return connection;
}

/** Ends the connection: revokes the tokens at ReceiptEdit and removes them from this browser. */
export async function disconnect(t) {
  const connection = await readConnection(t);
  if (connection) {
    try {
      await fetch(CONFIG.oauth.revoke, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: form({ token: connection.refresh_token, token_type_hint: "refresh_token", client_id: connection.client_id }),
      });
    } catch {
      /* removed locally anyway; the person can also remove the app in ReceiptEdit, Account, Connected apps */
    }
  }
  await t.clearSecret(OAUTH_KEY);
  await t.clearSecret(API_KEY);
}

/** Saves an API key (advanced option for people who already use the ReceiptEdit API). */
export async function saveApiKey(t, key) {
  const value = String(key || "").trim();
  if (!/^re_[A-Za-z0-9_-]{10,200}$/.test(value)) throw new Error("That does not look like a ReceiptEdit API key. Keys start with re_.");
  await t.storeSecret(API_KEY, value);
}

/** For the remove-data capability. */
export async function clearAll(t) {
  await t.clearSecret(OAUTH_KEY);
  await t.clearSecret(API_KEY);
}
