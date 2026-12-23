/* Runs in the sign-in window that the Power-Up opens with t.authorize().
   connect.html: registers this app with ReceiptEdit (dynamic client registration), makes a PKCE
   pair and sends the person to ReceiptEdit to allow access.
   callback.html: checks the answer, swaps the code for tokens and gives them to the Power-Up. */
import { CONFIG, here } from "./config.js";

const STORE = "receiptedit-trello-oauth";
const $ = (id) => document.getElementById(id);

function show(message, isError = false) {
  const box = $("message");
  box.textContent = message;
  box.className = isError ? "notice error" : "notice";
}

function base64url(bytes) {
  return btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function randomText(size) {
  return base64url(crypto.getRandomValues(new Uint8Array(size)));
}

async function startConnect() {
  const redirectUri = here("./callback.html");
  show("Opening ReceiptEdit...");
  let client;
  try {
    const response = await fetch(CONFIG.oauth.register, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        client_name: CONFIG.oauth.clientName,
        redirect_uris: [redirectUri],
        token_endpoint_auth_method: "none",
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        client_uri: here("./"),
        logo_uri: here("./img/icon-256.png"),
      }),
    });
    client = await response.json();
    if (!response.ok || !client.client_id) throw new Error(client.error_description || "ReceiptEdit did not accept the request.");
  } catch (error) {
    show(`Could not start the connection: ${error.message} Close this window and try again in a minute.`, true);
    return;
  }
  const verifier = randomText(48);
  const challenge = base64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  const state = randomText(24);
  sessionStorage.setItem(STORE, JSON.stringify({ client_id: client.client_id, verifier, state, redirect_uri: redirectUri }));
  const url = new URL(CONFIG.oauth.authorize);
  url.search = new URLSearchParams({
    response_type: "code",
    client_id: client.client_id,
    redirect_uri: redirectUri,
    code_challenge: challenge,
    code_challenge_method: "S256",
    state,
    scope: CONFIG.oauth.scope,
    resource: CONFIG.oauth.resource,
  }).toString();
  window.location.replace(url.href);
}

function handBack(payload) {
  const text = JSON.stringify(payload);
  try {
    if (window.opener && typeof window.opener.authorize === "function") {
      window.opener.authorize(text);
      return true;
    }
  } catch {
    /* the opener is gone or on another site */
  }
  return false;
}

async function finishConnect() {
  const params = new URLSearchParams(window.location.search);
  let saved = null;
  try {
    saved = JSON.parse(sessionStorage.getItem(STORE) || "null");
  } catch {
    saved = null;
  }
  sessionStorage.removeItem(STORE);
  if (params.get("error")) {
    const text = params.get("error") === "access_denied" ? "You chose not to connect. Nothing was changed." : params.get("error_description") || "ReceiptEdit did not connect.";
    handBack({ error: text });
    show(`${text} You can close this window.`, params.get("error") !== "access_denied");
    return;
  }
  if (!saved || !params.get("code") || params.get("state") !== saved.state) {
    show("This sign-in window has expired. Close it and click Connect again in Trello.", true);
    return;
  }
  show("Finishing the connection...");
  let data;
  try {
    const response = await fetch(CONFIG.oauth.token, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code: params.get("code"),
        redirect_uri: saved.redirect_uri,
        code_verifier: saved.verifier,
        client_id: saved.client_id,
      }).toString(),
    });
    data = await response.json();
    if (!response.ok || !data.access_token) throw new Error(data.error_description || "ReceiptEdit did not finish the connection.");
  } catch (error) {
    handBack({ error: error.message });
    show(`${error.message} Close this window and try again.`, true);
    return;
  }
  const delivered = handBack({ client_id: saved.client_id, access_token: data.access_token, refresh_token: data.refresh_token, expires_in: data.expires_in });
  if (delivered) {
    show("Connected. This window closes now.");
    setTimeout(() => window.close(), 400);
  } else {
    // Without an opener (some sign-in pages cut the link back to Trello) the tokens cannot be
    // handed over. Revoke them so nothing is left behind, and ask for one more click.
    fetch(CONFIG.oauth.revoke, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token: data.refresh_token, client_id: saved.client_id }).toString(),
    }).catch(() => {});
    show("You are signed in to ReceiptEdit now. Close this window and click Connect once more in Trello to finish.", true);
  }
}

if (document.body.dataset.page === "connect") startConnect();
else finishConnect();
