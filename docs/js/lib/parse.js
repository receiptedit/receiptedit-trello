/* Turns a Trello card into an invoice or receipt draft. Pure functions: no network, no DOM.
   The browser pages and the Node tests both import this file. */

export const CURRENCIES = ["USD", "EUR", "GBP", "CAD", "AUD", "NZD", "INR", "JPY", "CHF", "SEK", "NOK", "DKK", "PLN", "MXN", "BRL", "ZAR", "SGD", "HKD", "AED", "PHP"];

const SYMBOLS = [
  ["US$", "USD"], ["C$", "CAD"], ["CA$", "CAD"], ["A$", "AUD"], ["AU$", "AUD"], ["NZ$", "NZD"], ["HK$", "HKD"], ["S$", "SGD"], ["R$", "BRL"], ["MX$", "MXN"],
  ["$", "USD"], ["€", "EUR"], ["£", "GBP"], ["¥", "JPY"], ["₹", "INR"], ["₱", "PHP"], ["zł", "PLN"],
];

/** Decimal places for a currency code (JPY 0, most 2). */
export function currencyDigits(code) {
  try {
    return new Intl.NumberFormat("en", { style: "currency", currency: String(code || "USD").toUpperCase() }).resolvedOptions().maximumFractionDigits;
  } catch {
    return 2;
  }
}

/** Rounds to the currency's minor unit, half away from zero. */
export function roundMoney(amount, code = "USD") {
  const n = Number(amount);
  if (!Number.isFinite(n)) return 0;
  const factor = 10 ** currencyDigits(code);
  const rounded = Math.round(Number((Math.abs(n) * factor).toPrecision(12))) / factor;
  return n < 0 ? -rounded : rounded;
}

/** A known 3-letter currency code in upper case, or the fallback. */
export function currencyCode(value, fallback = "USD") {
  const code = String(value || "").trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(code)) return fallback;
  if (typeof Intl.supportedValuesOf === "function" && !Intl.supportedValuesOf("currency").includes(code)) return fallback;
  return code;
}

/** Plain text on one line, cut to max characters. */
export function clip(value, max) {
  const text = String(value ?? "").replace(/\s+/g, " ").trim();
  return text.length > max ? text.slice(0, max).trimEnd() : text;
}

/** Formats an amount for people: "$1,234.50". */
export function formatMoney(amount, currency = "USD") {
  const n = Number(amount);
  if (!Number.isFinite(n)) return "";
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency: currencyCode(currency) }).format(n);
  } catch {
    return `${n.toFixed(2)} ${currency}`;
  }
}

/**
 * Reads an amount written by a person: "$1,200.50", "1.200,50 €", "EUR 99", "150".
 * Returns { amount, currency, marked } or null. marked is true when a currency symbol or code was written.
 */
export function parseMoney(text) {
  if (typeof text === "number") return Number.isFinite(text) ? { amount: text, currency: null, marked: false } : null;
  let s = String(text ?? "").trim();
  if (!s) return null;
  let currency = null;
  const code = /^([A-Za-z]{3})\s*|\s*([A-Za-z]{3})$/.exec(s);
  if (code) {
    const c = currencyCode(code[1] || code[2], "");
    if (c) {
      currency = c;
      s = s.replace(code[0], "").trim();
    }
  }
  for (const [sym, c] of SYMBOLS) {
    if (s.startsWith(sym) || s.endsWith(sym) || s.startsWith("-" + sym)) {
      currency = currency || c;
      s = s.replace(sym, "").trim();
      break;
    }
  }
  s = s.replace(/\s+/g, "").replace(/[’']/g, "");
  if (!/^-?\d[\d.,]*$/.test(s)) return null;
  const lastDot = s.lastIndexOf(".");
  const lastComma = s.lastIndexOf(",");
  let normal;
  if (lastDot >= 0 && lastComma >= 0) {
    normal = lastComma > lastDot ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  } else if (lastComma >= 0) {
    const after = s.length - lastComma - 1;
    const commas = (s.match(/,/g) || []).length;
    normal = commas === 1 && after !== 3 ? s.replace(",", ".") : s.replace(/,/g, "");
  } else if (lastDot >= 0) {
    normal = (s.match(/\./g) || []).length > 1 ? s.replace(/\./g, "") : s;
  } else {
    normal = s;
  }
  const amount = Number(normal);
  return Number.isFinite(amount) ? { amount, currency, marked: Boolean(currency) } : null;
}

function quantityOf(text) {
  const s = String(text || "").trim().replace(",", ".");
  return /^\d+(\.\d+)?$/.test(s) && Number(s) > 0 ? Number(s) : null;
}

function cleanDescription(text) {
  return clip(String(text).replace(/^(?:[-*+•]\s+|\d+[.)]\s+|\[[ xX]\]\s+)/, "").replace(/\*\*|__|`/g, "").trim(), 200);
}

/**
 * Reads priced line items from a card description, one per line. Lines that are not clearly an
 * item with a price are skipped, so normal notes in the description are left alone.
 *   "2 x Logo design @ 150"     "Logo design x2 @ $150"    "Logo design @ 150"
 *   "Logo design | 2 | 150"     "Logo design; 2; 150"      "Logo design: $150"   "Hosting - 15 USD"
 * Returns { items: [{ description, quantity, unit_price }], currency, lines }.
 */
export function parseLineItems(text) {
  const items = [];
  let currency = null;
  let lines = 0;
  const take = (description, quantity, priceText, needMark) => {
    const money = parseMoney(priceText);
    if (!money || money.amount < 0) return false;
    if (needMark && !money.marked) return false;
    const desc = cleanDescription(description);
    if (!desc || !/\p{L}/u.test(desc)) return false;
    if (money.currency) currency = currency || money.currency;
    items.push({ description: desc, quantity: quantity || 1, unit_price: money.amount });
    lines += 1;
    return true;
  };
  for (const raw of String(text || "").split(/\r?\n/)) {
    const line = raw.trim().replace(/^(?:[-*+•]\s+|\d+[.)]\s+)/, "");
    if (!line) continue;
    let m = /^(\d+(?:[.,]\d+)?)\s*[x×*]\s+(.+?)\s*(?:@|\bat\b)\s*(.+)$/i.exec(line);
    if (m && take(m[2], quantityOf(m[1]), m[3])) continue;
    m = /^(.+?)\s+[x×*]\s*(\d+(?:[.,]\d+)?)\s*(?:@|\bat\b)\s*(.+)$/i.exec(line);
    if (m && take(m[1], quantityOf(m[2]), m[3])) continue;
    m = /^(.+?)\s*@\s*(.+)$/.exec(line);
    if (m && take(m[1], 1, m[2])) continue;
    const parts = line.split(/\s*(?:\t|\||;)\s*/).filter((p) => p !== "");
    if (parts.length >= 3 && quantityOf(parts[parts.length - 2]) !== null && take(parts.slice(0, -2).join(" "), quantityOf(parts[parts.length - 2]), parts[parts.length - 1])) continue;
    if (parts.length === 2 && take(parts[0], 1, parts[1])) continue;
    m = /^(.+?)\s*[:=]\s*(.+)$/.exec(line) || /^(.+?)\s+[-\u2013]\s+(.+)$/.exec(line);
    if (m && take(m[1], 1, m[2], true)) continue;
  }
  return { items, currency, lines };
}

/* ---------- details written in the description ("Client: Contoso Ltd") ---------- */

const META = [
  ["client", /^(?:client|customer|bill(?:ed)?\s*to|buyer|sold\s*to)$/i],
  ["email", /^(?:e-?mail|client\s*e-?mail|customer\s*e-?mail)$/i],
  ["address", /^(?:address|billing\s*address|client\s*address)$/i],
  ["zip", /^(?:zip|zip\s*code|postal\s*code|postcode)$/i],
  ["currency", /^currency$/i],
  ["tax", /^(?:tax|tax\s*rate|sales\s*tax|vat|gst)$/i],
  ["number", /^(?:invoice\s*(?:no\.?|number|#)|receipt\s*(?:no\.?|number|#)|number|ref(?:erence)?)$/i],
  ["due", /^(?:due|due\s*date|payment\s*due)$/i],
  ["payment", /^(?:paid\s*(?:by|with)|payment(?:\s*method)?)$/i],
];

/** Reads "Key: value" lines that name a client, email, ZIP, tax and so on. */
export function parseMetaLines(text) {
  const meta = {};
  for (const raw of String(text || "").split(/\r?\n/)) {
    const m = /^\s*(?:[-*+•]\s+)?\**([A-Za-z][A-Za-z .#-]{1,30}?)\**\s*[:=]\s*(.+?)\s*$/.exec(raw);
    if (!m) continue;
    const hit = META.find(([, re]) => re.test(m[1].trim()));
    if (hit && meta[hit[0]] === undefined) meta[hit[0]] = m[2].replace(/\*\*/g, "").trim();
  }
  return meta;
}

/** First US ZIP code in a text, as "12345" or "12345-6789". */
export function findZip(text) {
  const m = /\b(\d{5})(?:-(\d{4}))?\b/.exec(String(text || ""));
  return m ? (m[2] ? `${m[1]}-${m[2]}` : m[1]) : null;
}

/** "2026-12-31" from a date, an ISO string or "12/31/2026". */
export function toDateOnly(value) {
  if (!value) return null;
  const s = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
    const d = new Date(s);
    if (s.length > 10 && !Number.isNaN(d.getTime())) return d.toISOString().slice(0, 10);
    return s.slice(0, 10);
  }
  const us = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
  if (us) return `${us[3]}-${us[1].padStart(2, "0")}-${us[2].padStart(2, "0")}`;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}

/** Tax rate in percent from "8.25", "8.25%" or a number. */
export function parsePercent(value) {
  const n = Number(String(value ?? "").replace("%", "").replace(",", ".").trim());
  return Number.isFinite(n) && n >= 0 && n <= 100 && String(value ?? "").trim() !== "" ? n : null;
}

/* ---------- Trello custom fields ---------- */

const FIELD_ROLES = [
  ["client", /\b(client|customer|bill(?:ed)?\s*to|buyer|company)\b/i],
  ["email", /e-?mail/i],
  ["address", /address/i],
  ["zip", /\b(zip|postal|postcode)\b/i],
  ["quantity", /\b(qty|quantity|hours|units?|count)\b/i],
  ["currency", /\bcurrency\b/i],
  ["tax", /\b(tax|vat|gst)\b/i],
  ["number", /\b(invoice|receipt)\s*(no|number|#)|\bnumber\b|\bref/i],
  ["due", /\bdue\b/i],
  ["payment", /\bpayment|paid\s*(by|with)\b/i],
  ["price", /\b(price|rate|amount|cost|fee|total|budget|value|charge)\b/i],
];

/** Text of one custom field item, using the board's field definitions for list options. */
export function customFieldText(item, field) {
  if (!item) return "";
  const v = item.value || {};
  if (v.text !== undefined) return String(v.text);
  if (v.number !== undefined) return String(v.number);
  if (v.date !== undefined) return String(v.date);
  if (v.checked !== undefined) return v.checked === "true" ? "yes" : "";
  if (item.idValue && field && Array.isArray(field.options)) {
    const option = field.options.find((o) => o.id === item.idValue);
    return option && option.value ? String(option.value.text || "") : "";
  }
  return "";
}

/** Maps card custom fields to roles by field name: { client: "Contoso Ltd", price: "150", ... }. */
export function mapCustomFields(items = [], fields = []) {
  const byId = new Map((fields || []).map((f) => [f.id, f]));
  const out = {};
  const used = [];
  for (const item of items || []) {
    const field = byId.get(item.idCustomField);
    if (!field || !field.name) continue;
    const text = customFieldText(item, field).trim();
    if (!text) continue;
    const role = FIELD_ROLES.find(([, re]) => re.test(field.name));
    if (!role || out[role[0]] !== undefined) continue;
    if (role[0] === "price" && !parseMoney(text)) continue;
    out[role[0]] = text;
    used.push(field.name);
  }
  return { values: out, used };
}

/* ---------- the draft ---------- */

/**
 * Builds the form draft from a card.
 * @param {object} card     { id, idShort, name, desc, due, customFieldItems }
 * @param {Array}  fields   board custom field definitions (t.board("customFields"))
 * @param {object} options  { kind: "invoice"|"receipt", settings: board settings, today: "YYYY-MM-DD" }
 */
export function cardToDraft(card = {}, fields = [], options = {}) {
  const kind = options.kind === "receipt" ? "receipt" : "invoice";
  const settings = options.settings || {};
  const custom = mapCustomFields(card.customFieldItems, fields);
  const cf = custom.values;
  const meta = parseMetaLines(card.desc);
  const parsed = parseLineItems(card.desc);
  const sources = [];
  const warnings = [];

  let currency = currencyCode(cf.currency || meta.currency || parsed.currency || settings.currency || "USD");

  let items;
  if (parsed.items.length) {
    items = parsed.items;
    sources.push(`${parsed.lines} line${parsed.lines === 1 ? "" : "s"} in the description`);
  } else {
    const price = cf.price ? parseMoney(cf.price) : null;
    if (price && price.currency && !cf.currency && !meta.currency) currency = price.currency;
    const quantity = quantityOf(cf.quantity) || 1;
    items = [{ description: clip(card.name || "Item", 200) || "Item", quantity, unit_price: price ? price.amount : 0 }];
    sources.push("the card name");
    if (!price) warnings.push("No price found on the card. Type the price below, or write lines like \"2 x Logo design @ 150\" in the card description.");
  }
  if (custom.used.length) sources.push(`custom field${custom.used.length === 1 ? "" : "s"} ${custom.used.join(", ")}`);
  if (Object.keys(meta).length) sources.push(`${Object.keys(meta).join(", ")} in the description`);
  if (items.length > 100) {
    warnings.push(`The card has ${items.length} lines; ReceiptEdit prints up to 100.`);
    items = items.slice(0, 100);
  }
  items = items.map((i) => ({ ...i, unit_price: roundMoney(i.unit_price, currency) }));

  const zipText = cf.zip || meta.zip || "";
  const zip = findZip(zipText) || findZip(cf.address || meta.address || "") || (settings.zip ? findZip(settings.zip) : null);
  const taxRate = parsePercent(cf.tax ?? meta.tax);
  const email = clip(cf.email || meta.email || "", 254);

  return {
    kind,
    currency,
    items,
    buyer: {
      name: clip(cf.client || meta.client || "", 100),
      email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : "",
      address: String(cf.address || meta.address || "").trim().slice(0, 300),
    },
    zip,
    taxRate,
    number: clip(cf.number || meta.number || "", 40),
    date: options.today || new Date().toISOString().slice(0, 10),
    dueDate: kind === "invoice" ? toDateOnly(cf.due || meta.due || card.due) : null,
    paymentMethod: clip(cf.payment || meta.payment || "", 60),
    sources,
    warnings,
  };
}

/**
 * Request body for ReceiptEdit from the form state.
 * mode: "totals" (free endpoint), "create" (document). connected: an account is connected, so the
 * saved business details and "number": "auto" can be used.
 */
export function buildRequest(form, settings = {}, mode = "totals", connected = false) {
  const kind = form.kind === "receipt" ? "receipt" : "invoice";
  const currency = currencyCode(form.currency);
  const body = {
    document_type: kind,
    currency,
    items: (form.items || [])
      .filter((i) => String(i.description || "").trim() || Number(i.unit_price))
      .map((i) => ({
        description: clip(i.description || "Item", 200) || "Item",
        quantity: Number(i.quantity) > 0 ? Number(i.quantity) : 1,
        unit_price: roundMoney(Number(i.unit_price) || 0, currency),
      })),
  };
  const rate = parsePercent(form.taxRate);
  if (rate !== null && rate > 0) {
    body.tax_rate = Number(rate.toFixed(4));
    body.tax_label = clip(form.taxLabel || "Sales tax", 30);
  } else {
    body.taxes = [];
  }
  if (kind === "receipt") {
    const tip = Number(form.tip);
    if (Number.isFinite(tip) && tip > 0) body.tip = roundMoney(tip, currency);
  }
  if (mode === "totals") return body;

  body.layout = kind === "invoice" ? (settings.invoiceLayout === "modern" ? "modern" : "classic") : settings.receiptLayout === "simple" ? "simple" : "thermal";
  body.format = "pdf";
  body.language = "en";
  if (form.date) body.date = form.date;
  if (kind === "invoice" && form.dueDate) body.due_date = form.dueDate;
  const number = clip(form.number || "", 40);
  if (number) body.number = number;
  else if (connected) body.number = "auto";
  if (settings.sellerName) {
    const seller = { name: clip(settings.sellerName, 100) };
    const address = String(settings.sellerAddress || "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(0, 6).join("\n").slice(0, 300);
    if (address) seller.address = address;
    if (settings.sellerEmail) seller.email = clip(settings.sellerEmail, 254);
    body.seller = seller;
  }
  const buyer = {};
  if (form.buyer && form.buyer.name) buyer.name = clip(form.buyer.name, 100);
  if (form.buyer && form.buyer.email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.buyer.email)) buyer.email = clip(form.buyer.email, 254);
  if (form.buyer && form.buyer.address) buyer.address = String(form.buyer.address).trim().slice(0, 300);
  if (Object.keys(buyer).length) body.buyer = buyer;
  if (kind === "receipt" && form.paymentMethod) body.payment_method = clip(form.paymentMethod, 60);
  if (form.notes) body.notes = clip(form.notes, 1000);
  return body;
}

/** Lines as plain text, one per line, ready to paste into the ReceiptEdit editor. */
export function itemsAsText(form) {
  const currency = currencyCode(form.currency);
  const lines = (form.items || []).map((i) => `${Number(i.quantity) || 1} x ${String(i.description || "Item").trim()} @ ${formatMoney(Number(i.unit_price) || 0, currency)}`);
  if (form.buyer && form.buyer.name) lines.unshift(`Client: ${form.buyer.name}`);
  return lines.join("\n");
}

/** Short badge text, for example "Invoice $331.65". */
export function badgeText(doc) {
  if (!doc || !Number.isFinite(Number(doc.total))) return "";
  const label = doc.kind === "receipt" ? "Receipt" : "Invoice";
  return `${label} ${formatMoney(doc.total, doc.currency)}${doc.made ? "" : " (draft)"}`;
}
