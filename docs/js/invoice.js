/* The "Make invoice" / "Make receipt" form, shown in a Trello modal. */
import { CONFIG, here } from "./config.js";
import { CURRENCIES, buildRequest, cardToDraft, formatMoney, itemsAsText, parsePercent } from "./lib/parse.js";
import { createDocument, totals, zipTax } from "./lib/api.js";
import { connect, describeCredential, getCredential } from "./lib/auth.js";

const options = { appName: CONFIG.appName, appAuthor: CONFIG.appAuthor };
if (CONFIG.trelloAppKey) options.appKey = CONFIG.trelloAppKey;
const t = window.TrelloPowerUp.iframe(options);

const $ = (id) => document.getElementById(id);
const state = {
  kind: t.arg("kind") === "receipt" ? "receipt" : "invoice",
  card: null,
  settings: {},
  items: [],
  credential: null,
  canWrite: true,
  lastBody: "",
  totals: null,
  controller: null,
  trelloAuthorized: false,
  busy: false,
};

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (key === "class") node.className = value;
    else if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, value);
  }
  for (const child of children) node.append(child);
  return node;
}

function setStatus(message, kind = "") {
  const box = $("status");
  box.textContent = message || "";
  box.className = `notice ${kind}`.trim();
}

/* ---------- form state ---------- */

function form() {
  return {
    kind: state.kind,
    currency: $("currency").value,
    items: state.items,
    taxRate: $("tax-rate").value,
    taxLabel: state.taxLabel || "Sales tax",
    tip: $("tip").value,
    number: $("number").value.trim(),
    date: $("date").value,
    dueDate: $("due").value,
    paymentMethod: $("payment").value.trim(),
    buyer: { name: $("buyer-name").value.trim(), email: $("buyer-email").value.trim(), address: state.buyerAddress || "" },
  };
}

function renderKind() {
  const invoice = state.kind === "invoice";
  $("tab-invoice").setAttribute("aria-pressed", String(invoice));
  $("tab-receipt").setAttribute("aria-pressed", String(!invoice));
  document.querySelectorAll(".invoice-only").forEach((n) => n.classList.toggle("hidden", !invoice));
  document.querySelectorAll(".receipt-only").forEach((n) => n.classList.toggle("hidden", invoice));
  $("buyer-label").textContent = invoice ? "Bill to" : "Customer (optional)";
  $("number").placeholder = state.credential && state.credential.type === "account" ? "Next number in your account" : "Optional";
  $("open").textContent = invoice ? "Open the invoice generator" : "Open the receipt maker";
  document.title = invoice ? "Make an invoice" : "Make a receipt";
  if (state.credential) $("open").textContent = "Open in ReceiptEdit instead";
  $("free-hint").textContent = invoice
    ? "The invoice generator opens in a new tab, and your lines are copied so you can paste them. It is free with no sign-in."
    : "The receipt maker opens in a new tab, and your lines are copied so you can paste them. It is free with no sign-in.";
}

function renderLines() {
  const currency = $("currency").value;
  const body = $("lines");
  body.replaceChildren(...state.items.map((item, index) => {
    const amount = state.totals && state.totals.lines && state.totals.lines[index] ? state.totals.lines[index].amount : (Number(item.quantity) || 0) * (Number(item.unit_price) || 0);
    const update = (key) => (event) => {
      state.items[index][key] = event.target.value;
      scheduleTotals();
    };
    return el("tr", {}, [
      el("td", {}, [el("input", { "aria-label": "Description", value: item.description, oninput: update("description") })]),
      el("td", { class: "qty" }, [el("input", { "aria-label": "Quantity", inputmode: "decimal", value: String(item.quantity), oninput: update("quantity") })]),
      el("td", { class: "price" }, [el("input", { "aria-label": "Price", inputmode: "decimal", value: String(item.unit_price), oninput: update("unit_price") })]),
      el("td", { class: "amount num" }, [formatMoney(amount, currency)]),
      el("td", { class: "remove" }, [el("button", {
        type: "button", class: "x", "aria-label": "Remove line", title: "Remove line",
        onclick: () => {
          state.items.splice(index, 1);
          if (!state.items.length) state.items.push({ description: "", quantity: 1, unit_price: 0 });
          renderLines();
          scheduleTotals();
        },
      }, ["×"])]),
    ]);
  }));
}

/** Updates the amount column without rebuilding the inputs (keeps the cursor where it is). */
function renderAmounts() {
  const currency = $("currency").value;
  $("lines").querySelectorAll("tr").forEach((row, index) => {
    const line = state.totals && state.totals.lines ? state.totals.lines[index] : null;
    const item = state.items[index] || {};
    const amount = line ? line.amount : (Number(item.quantity) || 0) * (Number(item.unit_price) || 0);
    row.querySelector(".amount").textContent = formatMoney(amount, currency);
  });
}

/* ---------- totals (free endpoint, debounced, only when something changed) ---------- */

let timer = null;
function scheduleTotals(delay = 700) {
  clearTimeout(timer);
  timer = setTimeout(checkTotals, delay);
}

async function checkTotals() {
  const f = form();
  const body = buildRequest(f, state.settings, "totals");
  if (!body.items.length) {
    showTotals(null, "Add a line to see the total.");
    return;
  }
  const key = JSON.stringify(body);
  if (key === state.lastBody) return;
  state.lastBody = key;
  if (state.controller) state.controller.abort();
  state.controller = new AbortController();
  $("t-status").textContent = "Updating...";
  try {
    const data = await totals(state.kind, body, state.controller.signal);
    state.totals = data;
    showTotals(data.totals, "");
    renderAmounts();
  } catch (error) {
    if (error && error.name === "AbortError") return;
    state.lastBody = "";
    showTotals(null, error.message);
  }
}

function showTotals(sum, message) {
  const currency = $("currency").value;
  $("t-status").textContent = message || "";
  if (!sum) {
    ["t-subtotal", "t-tax", "t-tip", "t-total"].forEach((id) => { $(id).textContent = "-"; });
    return;
  }
  $("t-subtotal").textContent = formatMoney(sum.subtotal, currency);
  const tax = (sum.taxes || [])[0];
  $("t-tax-label").textContent = tax ? `${tax.label} (${tax.rate}%)` : "Tax";
  $("t-tax").textContent = formatMoney(sum.tax, currency);
  $("t-tip-row").classList.toggle("hidden", !(sum.tip > 0));
  $("t-tip").textContent = formatMoney(sum.tip, currency);
  $("t-total").textContent = formatMoney(sum.total, currency);
}

/* ---------- sales tax by ZIP ---------- */

async function lookUpZip() {
  const zip = $("zip").value.trim();
  const out = $("tax-result");
  if (!zip) {
    out.textContent = "Type a ZIP code first.";
    return;
  }
  out.textContent = "Looking up...";
  try {
    const data = await zipTax(zip);
    $("tax-rate").value = String(data.rate_pct);
    state.taxLabel = `Sales tax ${data.state_code}`;
    const place = (data.rates && data.rates[0] && data.rates[0].jurisdiction) ? data.rates[0].jurisdiction.split(";").pop().replace(/\(.*\)/, "").trim() : "";
    out.textContent = `${data.rate_pct}% in ${place ? `${titleCase(place)}, ` : ""}${data.state_code}${data.mixed ? " (most of this ZIP; rates differ by address)" : ""}. Rates as of ${niceDate(data.rates_as_of)}.`;
    scheduleTotals(0);
  } catch (error) {
    out.textContent = error.message;
  }
}

function niceDate(iso) {
  const d = new Date(`${iso}T12:00:00`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function titleCase(text) {
  return text.toLowerCase().replace(/\b\p{L}/gu, (c) => c.toUpperCase());
}

/* ---------- actions ---------- */

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = el("textarea", { style: "position:fixed;left:-9999px;top:0" });
    area.value = text;
    document.body.append(area);
    area.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch {
      ok = false;
    }
    area.remove();
    return ok;
  }
}

async function saveBadge(made, number) {
  if (!$("show-badge").checked || !state.canWrite || !state.totals) return;
  const sum = state.totals.totals;
  try {
    await t.set("card", "shared", "receiptedit", {
      kind: state.kind,
      total: sum.total,
      currency: sum.currency,
      number: number || "",
      made,
      date: new Date().toISOString().slice(0, 10),
    });
  } catch {
    /* the badge is optional */
  }
}

async function openSite() {
  const url = new URL(state.kind === "invoice" ? CONFIG.invoiceGenerator : CONFIG.receiptMaker);
  const copied = await copyText(itemsAsText(form()));
  const link = el("a", { href: url.href, target: "_blank", rel: "noopener" }, [state.kind === "invoice" ? "the invoice generator" : "the receipt maker"]);
  window.open(url.href, "_blank", "noopener");
  await saveBadge(false, $("number").value.trim());
  const box = $("status");
  box.className = "notice ok";
  box.replaceChildren("Opened ", link, ` in a new tab.${copied ? " Your lines are copied, so you can paste them there." : ""}`);
}

function trelloApi() {
  try {
    return CONFIG.trelloAppKey ? t.getRestApi() : null;
  } catch {
    return null;
  }
}

async function uploadPdf(file) {
  const api = trelloApi();
  const token = api ? await api.getToken() : null;
  if (!token) throw new Error("Trello did not give permission to save files.");
  const data = new FormData();
  data.append("key", CONFIG.trelloAppKey);
  data.append("token", token);
  data.append("name", file.fileName);
  data.append("mimeType", "application/pdf");
  data.append("file", file.blob, file.fileName);
  const response = await fetch(`https://api.trello.com/1/cards/${encodeURIComponent(state.card.id)}/attachments`, { method: "POST", body: data });
  if (!response.ok) throw new Error(`Trello did not save the file (${response.status}).`);
}

async function createAndAttach() {
  if (state.busy) return;
  const wantFile = Boolean(CONFIG.trelloAppKey) && $("save-file").checked;
  const api = wantFile ? trelloApi() : null;
  // Trello's permission window has to open inside the click, before anything async.
  const trelloAuth = api && !state.trelloAuthorized ? api.authorize({ scope: "read,write", expiration: "never", returnUrl: here("./trello-auth.html") }) : null;

  state.busy = true;
  $("create").disabled = true;
  setStatus("Making the PDF...");
  try {
    if (trelloAuth) {
      await trelloAuth;
      state.trelloAuthorized = true;
    }
    const credential = await getCredential(t);
    if (!credential) throw new Error("Connect your ReceiptEdit account first.");
    const body = buildRequest(form(), state.settings, "create", credential.type === "account");
    if (!body.items.length) throw new Error("Add at least one line.");
    const label = state.kind === "invoice" ? "Invoice" : "Receipt";
    if (wantFile) {
      const file = await createDocument(state.kind, body, credential.bearer, "file");
      await uploadPdf(file);
      await saveBadge(true, file.number);
      setStatus(`${label}${file.number ? ` ${file.number}` : ""} is saved on this card as a PDF.`, "ok");
    } else {
      const doc = await createDocument(state.kind, body, credential.bearer, "link");
      const name = `${label}${doc.number ? ` ${doc.number}` : ""} PDF (download link, works for 24 hours)`;
      await t.attach({ url: doc.download_url, name });
      await saveBadge(true, doc.number);
      const saved = doc.saved_to_history ? " The PDF is also saved in your ReceiptEdit account." : "";
      setStatus(`${label}${doc.number ? ` ${doc.number}` : ""} is attached to this card. Total ${formatMoney(doc.totals.total, doc.totals.currency)}.${saved}`, "ok");
    }
  } catch (error) {
    setStatus(error.message || "Something went wrong. Please try again.", "error");
  } finally {
    state.busy = false;
    $("create").disabled = false;
  }
}

async function startConnect() {
  setStatus("Waiting for ReceiptEdit in the sign-in window...");
  try {
    const connection = await connect(t);
    state.credential = { type: "account", email: connection.email };
    renderCredential();
    renderKind();
    setStatus("Connected. You can make the PDF now.", "ok");
  } catch (error) {
    setStatus(error.message, "error");
  }
}

function renderCredential() {
  const connected = Boolean(state.credential);
  $("create").classList.toggle("hidden", !connected || !state.canWrite);
  $("open").classList.toggle("primary", !connected);
  $("free-hint").classList.toggle("hidden", connected);
  $("connect-hint").classList.toggle("hidden", connected || !state.canWrite);
  $("file-option").classList.toggle("hidden", !connected || !CONFIG.trelloAppKey);
  const hint = $("connected-hint");
  hint.classList.toggle("hidden", !connected);
  if (connected) {
    hint.textContent = state.credential.type === "account"
      ? `Connected${state.credential.email ? ` as ${state.credential.email}` : ""}. Your saved business details are used when no business name is set in the Power-Up settings.`
      : "Using your ReceiptEdit API key.";
  }
}

/* ---------- start ---------- */

async function start() {
  $("currency").replaceChildren(...CURRENCIES.map((c) => el("option", { value: c }, [c])));
  const [card, fields, settings, credential] = await Promise.all([
    t.card("id", "idShort", "name", "desc", "due", "customFieldItems"),
    t.board("customFields").then((b) => b.customFields || []).catch(() => []),
    t.get("board", "shared", "settings").catch(() => null),
    describeCredential(t),
  ]);
  state.card = card;
  state.settings = settings || {};
  state.credential = credential;
  try {
    state.canWrite = t.memberCanWriteToModel("card");
  } catch {
    state.canWrite = true;
  }
  if (CONFIG.trelloAppKey) {
    const api = trelloApi();
    if (api) api.isAuthorized().then((ok) => { state.trelloAuthorized = ok; }).catch(() => {});
  }

  const draft = cardToDraft(card, fields, { kind: state.kind, settings: state.settings, today: localToday() });
  state.items = draft.items.map((i) => ({ ...i }));
  state.buyerAddress = draft.buyer.address;
  $("buyer-name").value = draft.buyer.name;
  $("buyer-email").value = draft.buyer.email;
  if (!CURRENCIES.includes(draft.currency)) $("currency").append(el("option", { value: draft.currency }, [draft.currency]));
  $("currency").value = draft.currency;
  $("number").value = draft.number;
  $("date").value = draft.date;
  $("due").value = draft.dueDate || "";
  $("payment").value = draft.paymentMethod;
  if (draft.taxRate !== null) $("tax-rate").value = String(draft.taxRate);
  if (draft.zip) $("zip").value = draft.zip;
  $("source").textContent = `From this card: ${draft.sources.join("; ")}. Check everything before you send it.`;
  $("warning").textContent = draft.warnings.join(" ");

  renderKind();
  renderCredential();
  renderLines();
  if (draft.zip && draft.taxRate === null) await lookUpZip();
  scheduleTotals(0);
}

function localToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

$("tab-invoice").addEventListener("click", () => { state.kind = "invoice"; state.lastBody = ""; renderKind(); scheduleTotals(0); });
$("tab-receipt").addEventListener("click", () => { state.kind = "receipt"; state.lastBody = ""; renderKind(); scheduleTotals(0); });
$("add-line").addEventListener("click", () => { state.items.push({ description: "", quantity: 1, unit_price: 0 }); renderLines(); });
$("zip-go").addEventListener("click", lookUpZip);
$("zip").addEventListener("keydown", (e) => { if (e.key === "Enter") lookUpZip(); });
$("tax-rate").addEventListener("input", () => {
  if (parsePercent($("tax-rate").value) === null && $("tax-rate").value.trim() !== "") return;
  scheduleTotals();
});
$("tip").addEventListener("input", () => scheduleTotals());
$("currency").addEventListener("change", () => { state.lastBody = ""; scheduleTotals(0); });
$("open").addEventListener("click", openSite);
$("create").addEventListener("click", createAndAttach);
$("connect").addEventListener("click", startConnect);

start().catch((error) => setStatus(`Could not read this card: ${error.message}`, "error"));
