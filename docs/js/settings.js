/* Settings popup: account connection and board defaults. */
import { CONFIG } from "./config.js";
import { CURRENCIES, findZip } from "./lib/parse.js";
import { connect, describeCredential, disconnect, saveApiKey } from "./lib/auth.js";

const t = window.TrelloPowerUp.iframe({ appName: CONFIG.appName, appAuthor: CONFIG.appAuthor });
const $ = (id) => document.getElementById(id);

function status(message, kind = "") {
  $("status").textContent = message || "";
  $("status").className = `notice ${kind}`.trim();
  resize();
}

function resize() {
  t.sizeTo("#content").catch(() => {});
}

async function showAccount() {
  const credential = await describeCredential(t);
  const connected = Boolean(credential);
  $("connect").classList.toggle("hidden", connected);
  $("disconnect").classList.toggle("hidden", !connected);
  $("key-box").classList.toggle("hidden", connected);
  if (!credential) $("account-status").textContent = "Not connected.";
  else if (credential.type === "account") $("account-status").textContent = `Connected${credential.email ? ` as ${credential.email}` : ""}.`;
  else $("account-status").textContent = `Using API key ${credential.hint}.`;
  resize();
}

$("connect").addEventListener("click", async () => {
  status("Waiting for ReceiptEdit in the sign-in window...");
  try {
    await connect(t);
    status("Connected.", "ok");
  } catch (error) {
    status(error.message, "error");
  }
  showAccount();
});

$("disconnect").addEventListener("click", async () => {
  await disconnect(t);
  status("Disconnected. You can also remove the app in ReceiptEdit, Account, Connected apps.", "ok");
  showAccount();
});

$("save-key").addEventListener("click", async () => {
  try {
    await saveApiKey(t, $("api-key").value);
    $("api-key").value = "";
    status("Key saved in this browser.", "ok");
  } catch (error) {
    status(error.message, "error");
  }
  showAccount();
});

$("save").addEventListener("click", async () => {
  const zip = $("zip").value.trim();
  if (zip && !findZip(zip)) {
    status("The ZIP code should have 5 digits.", "error");
    return;
  }
  const settings = {
    sellerName: $("seller-name").value.trim().slice(0, 100),
    sellerAddress: $("seller-address").value.trim().slice(0, 300),
    sellerEmail: $("seller-email").value.trim().slice(0, 254),
    currency: $("currency").value,
    zip,
    invoiceLayout: $("invoice-layout").value,
    receiptLayout: $("receipt-layout").value,
  };
  try {
    await t.set("board", "shared", "settings", settings);
    status("Saved for this board.", "ok");
  } catch (error) {
    status(`Could not save: ${error.message}`, "error");
  }
});

async function start() {
  $("currency").replaceChildren(...CURRENCIES.map((c) => Object.assign(document.createElement("option"), { value: c, textContent: c })));
  const s = (await t.get("board", "shared", "settings").catch(() => null)) || {};
  $("seller-name").value = s.sellerName || "";
  $("seller-address").value = s.sellerAddress || "";
  $("seller-email").value = s.sellerEmail || "";
  $("currency").value = CURRENCIES.includes(s.currency) ? s.currency : "USD";
  $("zip").value = s.zip || "";
  $("invoice-layout").value = s.invoiceLayout === "modern" ? "modern" : "classic";
  $("receipt-layout").value = s.receiptLayout === "simple" ? "simple" : "thermal";
  let canWrite = true;
  try {
    canWrite = t.memberCanWriteToModel("board");
  } catch {
    canWrite = true;
  }
  if (!canWrite) {
    document.querySelectorAll("#seller-name, #seller-address, #seller-email, #currency, #zip, #invoice-layout, #receipt-layout, #save").forEach((n) => { n.disabled = true; });
    status("Only board members who can edit the board can change these.");
  }
  await showAccount();
  document.getElementById("key-box").addEventListener("toggle", resize);
}

start().catch((error) => status(error.message, "error"));
