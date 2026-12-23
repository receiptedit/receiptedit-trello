/* Board button popup: combined US sales tax rate for a ZIP code (free ReceiptEdit endpoint). */
import { CONFIG } from "./config.js";
import { formatMoney, parseMoney } from "./lib/parse.js";
import { zipTax } from "./lib/api.js";

const t = window.TrelloPowerUp.iframe({ appName: CONFIG.appName, appAuthor: CONFIG.appAuthor });
const $ = (id) => document.getElementById(id);
let current = null;

const resize = () => t.sizeTo("#content").catch(() => {});
const pct = (n) => (n === null || n === undefined || !Number.isFinite(Number(n)) ? "-" : `${Number(Number(n).toFixed(3))}%`);

function niceDate(iso) {
  const d = new Date(`${iso}T12:00:00`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function titleCase(text) {
  return text.toLowerCase().replace(/\b\p{L}/gu, (c) => c.toUpperCase());
}

function showCalc() {
  const money = parseMoney($("amount").value);
  if (!current || !money) {
    $("calc").textContent = "";
    return resize();
  }
  const tax = Math.round(money.amount * current.rate_pct) / 100;
  $("calc").textContent = `${formatMoney(money.amount)} + ${formatMoney(tax)} tax = ${formatMoney(money.amount + tax)}`;
  resize();
}

$("form").addEventListener("submit", async (event) => {
  event.preventDefault();
  $("status").textContent = "Looking up...";
  $("status").className = "notice";
  try {
    const data = await zipTax($("zip").value);
    current = data;
    const first = (data.rates || [])[0] || {};
    const place = first.jurisdiction ? first.jurisdiction.split(";").pop().replace(/\(.*\)/, "").trim() : "";
    $("place").textContent = `${place ? `${titleCase(place)}, ` : ""}${data.state_code} ${data.zip}`;
    $("rate").textContent = pct(data.rate_pct);
    $("state-rate").textContent = pct(first.state_rate_pct);
    const local = first.combined_rate_pct !== undefined && first.state_rate_pct !== undefined ? Math.round((first.combined_rate_pct - first.state_rate_pct) * 1000) / 1000 : null;
    $("local-rate").textContent = pct(local);
    $("note").textContent = `${data.mixed ? "This ZIP code has more than one rate; this is the most common one. " : ""}Rates as of ${niceDate(data.rates_as_of)}.`;
    $("result").classList.remove("hidden");
    $("status").textContent = "";
    showCalc();
  } catch (error) {
    current = null;
    $("result").classList.add("hidden");
    $("status").textContent = error.message;
    $("status").className = "notice error";
    resize();
  }
});
$("amount").addEventListener("input", showCalc);
resize();
