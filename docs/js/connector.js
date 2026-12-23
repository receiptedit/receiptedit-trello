/* Iframe connector: tells Trello which capabilities the ReceiptEdit Power-Up has. */
import { CONFIG, here } from "./config.js";
import { badgeText } from "./lib/parse.js";
import { clearAll } from "./lib/auth.js";

const ICON = {
  invoice: here("./img/button-invoice.svg"),
  receipt: here("./img/button-receipt.svg"),
  tax: here("./img/button-tax.svg"),
  badge: here("./img/badge.svg"),
};

function openForm(t, kind) {
  return t.modal({
    url: here("./invoice.html"),
    args: { kind },
    height: 640,
    fullscreen: false,
    title: kind === "receipt" ? "Make a receipt with ReceiptEdit" : "Make an invoice with ReceiptEdit",
  });
}

async function cardDoc(t) {
  try {
    return await t.get("card", "shared", "receiptedit");
  } catch {
    return null;
  }
}

const options = { appName: CONFIG.appName, appAuthor: CONFIG.appAuthor };
if (CONFIG.trelloAppKey) options.appKey = CONFIG.trelloAppKey;

window.TrelloPowerUp.initialize(
  {
    "card-buttons": () => [
      { icon: ICON.invoice, text: "Make invoice", condition: "edit", callback: (t) => openForm(t, "invoice") },
      { icon: ICON.receipt, text: "Make receipt", condition: "edit", callback: (t) => openForm(t, "receipt") },
    ],

    "card-badges": async (t) => {
      const doc = await cardDoc(t);
      const text = badgeText(doc);
      return text ? [{ icon: ICON.badge, text, color: doc.made ? "green" : null }] : [];
    },

    "card-detail-badges": async (t) => {
      const doc = await cardDoc(t);
      const text = badgeText(doc);
      if (!text) return [];
      return [{
        title: doc.kind === "receipt" ? "Receipt" : "Invoice",
        text: doc.number ? `${text} · ${doc.number}` : text,
        color: doc.made ? "green" : null,
        callback: (t2) => openForm(t2, doc.kind === "receipt" ? "receipt" : "invoice"),
      }];
    },

    "board-buttons": () => [{
      icon: { dark: ICON.tax, light: ICON.tax },
      text: "Sales tax lookup",
      condition: "always",
      callback: (t) => t.popup({ title: "US sales tax by ZIP code", url: here("./sales-tax.html"), height: 300 }),
    }],

    "show-settings": (t) => t.popup({ title: "ReceiptEdit settings", url: here("./settings.html"), height: 560 }),

    "on-enable": (t) => t.modal({ title: "ReceiptEdit for Trello", url: here("./onboarding.html"), height: 480, fullscreen: false }),

    "remove-data": (t) => clearAll(t),
  },
  options,
);
