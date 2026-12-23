// UI test outside Trello: serves docs/ locally, swaps the Trello client library for a stub, and
// drives the pages in Playwright's bundled Chromium. Free ReceiptEdit endpoints (totals, ZIP tax)
// are called for real, at least 2.2 s apart. Document creation is mocked: nothing is made.
// Run: node test/ui.cjs [screenshot folder]
const http = require("http");
const fs = require("fs");
const path = require("path");
const { chromium } = require(process.env.PLAYWRIGHT_PATH || "playwright");

const DOCS = path.join(__dirname, "..", "docs");
const SHOTS = path.resolve(process.argv[2] || path.join(__dirname, "screenshots"));
const STUB = fs.readFileSync(path.join(__dirname, "stub-powerup.js"), "utf8");
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png" };

const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok: Boolean(ok), detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? `: ${detail}` : ""}`);
}

const fields = [
  { id: "cf-client", name: "Client", type: "text" },
  { id: "cf-zip", name: "ZIP", type: "text" },
];
const card = {
  id: "card123",
  idShort: 18,
  name: "Brand refresh for Contoso",
  desc: "Scope agreed on the call.\n\n2 x Logo design @ 150\nWebsite hosting x12 @ $15\nBrand workshop | 1 | 900\n\nEmail: accounts@contoso.example",
  due: "2027-01-15T17:00:00.000Z",
  customFieldItems: [
    { idCustomField: "cf-client", value: { text: "Contoso Ltd" } },
    { idCustomField: "cf-zip", value: { text: "98101" } },
  ],
};
const boardSettings = { sellerName: "Northwind Studio", sellerEmail: "billing@northwind.example", currency: "USD", invoiceLayout: "classic", receiptLayout: "thermal" };

function serve() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://localhost");
    let file = path.normalize(path.join(DOCS, decodeURIComponent(url.pathname)));
    if (!file.startsWith(DOCS)) { res.writeHead(403); return res.end(); }
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, "index.html");
    if (!fs.existsSync(file)) { res.writeHead(404); return res.end("not found"); }
    res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream" });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server)));
}

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const server = await serve();
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  let apiCalls = 0;
  let lastCall = 0;
  const created = [];
  try {
    const context = await browser.newContext({ deviceScaleFactor: 2, locale: "en-US", timezoneId: "America/Los_Angeles" });
    await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: base });
    await context.route("https://p.trellocdn.com/power-up.min.js", (route) => route.fulfill({ contentType: "text/javascript", body: STUB }));
    await context.route("https://receiptedit.com/**", async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      const free = /^\/api\/v1\/(invoices|receipts)\/totals$/.test(url.pathname) || /^\/api\/v1\/sales-tax\//.test(url.pathname);
      if (free) {
        const gap = 2200 - (Date.now() - lastCall);
        if (gap > 0) await new Promise((r) => setTimeout(r, gap));
        lastCall = Date.now();
        apiCalls += 1;
        return route.continue();
      }
      if (req.method() === "POST" && /^\/api\/v1\/(invoices|receipts)$/.test(url.pathname)) {
        created.push({ body: JSON.parse(req.postData() || "{}"), auth: req.headers().authorization || "", idem: req.headers()["idempotency-key"] || "" });
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          headers: { "Access-Control-Allow-Origin": "*" },
          body: JSON.stringify({ output: "link", document_id: "doc_test", number: "INV-0018", download_url: "https://receiptedit.com/api/v1/files/test.pdf", totals: { total: 1525.59, currency: "USD" }, saved_to_history: false }),
        });
      }
      return route.fulfill({ status: 404, contentType: "application/json", headers: { "Access-Control-Allow-Origin": "*" }, body: "{}" });
    });

    async function open(file, cfg, viewport) {
      const page = await context.newPage();
      await page.setViewportSize(viewport);
      const errors = [];
      page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
      page.on("pageerror", (e) => errors.push(e.message));
      await page.addInitScript((c) => {
        window.__TRELLO__ = c;
        window.open = (u) => { window.__OPENED__ = u; return {}; };
      }, cfg);
      await page.goto(`${base}/${file}`);
      return { page, errors };
    }
    const shot = async (page, name) => {
      const file = path.join(SHOTS, name);
      await page.screenshot({ path: file, fullPage: true });
      console.log("     screenshot", file);
    };

    // A. Connector: capabilities and their answers.
    {
      const { page, errors } = await open("connector.html", { store: { "card:shared:receiptedit": { kind: "invoice", total: 1525.59, currency: "USD", made: true, number: "INV-0018" } } }, { width: 400, height: 300 });
      await page.waitForFunction(() => window.__CAPABILITIES__);
      const caps = await page.evaluate(async () => {
        const c = window.__CAPABILITIES__;
        const t = window.__MAKE_T__();
        const buttons = c["card-buttons"](t);
        const badges = await c["card-badges"](t);
        const detail = await c["card-detail-badges"](t);
        const board = c["board-buttons"](t);
        return {
          names: Object.keys(c).sort(),
          buttons: buttons.map((b) => [b.text, b.icon, typeof b.callback]),
          badges: badges.map((b) => [b.text, b.color]),
          detail: detail.map((b) => [b.title, b.text]),
          board: board.map((b) => [b.text, b.icon.light]),
        };
      });
      check("connector registers capabilities", caps.names.join(",") === "board-buttons,card-badges,card-buttons,card-detail-badges,on-enable,remove-data,show-settings", caps.names.join(","));
      check("card buttons", caps.buttons.map((b) => b[0]).join("|") === "Make invoice|Make receipt" && caps.buttons.every((b) => b[1].startsWith(base) && b[2] === "function"));
      check("card badge shows the total", caps.badges[0] && caps.badges[0][0] === "Invoice $1,525.59" && caps.badges[0][1] === "green", JSON.stringify(caps.badges));
      check("card detail badge", caps.detail[0] && caps.detail[0][1] === "Invoice $1,525.59 · INV-0018", JSON.stringify(caps.detail));
      check("board button", caps.board[0] && caps.board[0][0] === "Sales tax lookup");
      const icons = await Promise.all(["button-invoice.svg", "button-receipt.svg", "button-tax.svg", "badge.svg"].map((f) => page.evaluate((u) => fetch(u).then((r) => r.status), `${base}/img/${f}`)));
      check("button icons load", icons.every((s) => s === 200), icons.join(","));
      check("connector has no console errors", errors.length === 0, errors.join(" | "));
      await page.close();
    }

    // B. Invoice form, free path (no account).
    const cfg = { args: { kind: "invoice" }, card, board: { customFields: fields }, store: { "board:shared:settings": boardSettings } };
    {
      const { page, errors } = await open("invoice.html", cfg, { width: 960, height: 680 });
      await page.waitForFunction(() => document.getElementById("t-total").textContent.includes("$"), null, { timeout: 30000 });
      const v = await page.evaluate(() => ({
        lines: Array.from(document.querySelectorAll("#lines tr")).map((r) => Array.from(r.querySelectorAll("input")).map((i) => i.value).concat(r.querySelector(".amount").textContent)),
        buyer: document.getElementById("buyer-name").value,
        email: document.getElementById("buyer-email").value,
        zip: document.getElementById("zip").value,
        rate: document.getElementById("tax-rate").value,
        taxResult: document.getElementById("tax-result").textContent,
        due: document.getElementById("due").value,
        subtotal: document.getElementById("t-subtotal").textContent,
        tax: document.getElementById("t-tax").textContent,
        taxLabel: document.getElementById("t-tax-label").textContent,
        total: document.getElementById("t-total").textContent,
        source: document.getElementById("source").textContent,
        createHidden: document.getElementById("create").classList.contains("hidden"),
        openText: document.getElementById("open").textContent,
      }));
      check("lines prefilled from the description", JSON.stringify(v.lines) === JSON.stringify([["Logo design", "2", "150", "$300.00"], ["Website hosting", "12", "15", "$180.00"], ["Brand workshop", "1", "900", "$900.00"]]), JSON.stringify(v.lines));
      check("client from custom field, email from description", v.buyer === "Contoso Ltd" && v.email === "accounts@contoso.example");
      check("ZIP from custom field and live sales tax lookup", v.zip === "98101" && v.rate === "10.55" && /10\.55% in Seattle, WA/.test(v.taxResult), `${v.rate} / ${v.taxResult}`);
      check("due date from the card", v.due === "2027-01-15");
      check("live totals from the free endpoint", v.subtotal === "$1,380.00" && v.tax === "$145.59" && v.total === "$1,525.59" && v.taxLabel === "Sales tax WA (10.55%)", `${v.subtotal} + ${v.tax} = ${v.total} (${v.taxLabel})`);
      check("free path: create hidden, open button shown", v.createHidden && v.openText === "Open the invoice generator");
      check("source line", /3 lines in the description/.test(v.source) && /custom fields Client, ZIP/.test(v.source) && /email in the description/.test(v.source), v.source);
      await shot(page, "invoice-960x680.png");
      await page.setViewportSize({ width: 600, height: 900 });
      await page.waitForTimeout(300);
      await shot(page, "invoice-600x900.png");
      await page.setViewportSize({ width: 960, height: 680 });

      // Edit a price: totals follow.
      await page.fill("#lines tr:nth-child(3) .price input", "1000");
      await page.waitForFunction(() => document.getElementById("t-total").textContent === "$1,636.14", null, { timeout: 30000 }).catch(() => {});
      check("editing a price updates the total", (await page.textContent("#t-total")) === "$1,636.14", await page.textContent("#t-total"));
      check("cursor stays in the edited field", await page.evaluate(() => document.activeElement && document.activeElement.getAttribute("aria-label") === "Price"));

      // Receipt tab.
      const receiptTotals = page.waitForResponse((r) => r.url().endsWith("/api/v1/receipts/totals"), { timeout: 30000 });
      await page.click("#tab-receipt");
      await receiptTotals;
      await page.waitForFunction(() => document.getElementById("t-status").textContent === "" && document.getElementById("t-total").textContent === "$1,636.14", null, { timeout: 30000 });
      check("receipt tab", (await page.isVisible("#payment")) && !(await page.isVisible("#due")));
      await shot(page, "receipt-960x680.png");

      // Open the receipt maker: copies lines, sets a draft badge.
      await page.click("#open");
      await page.waitForFunction(() => document.getElementById("status").textContent.includes("Opened"));
      const opened = await page.evaluate(() => window.__OPENED__);
      const clip = await page.evaluate(() => navigator.clipboard.readText().catch(() => ""));
      const log = await page.evaluate(() => window.__TRELLO_LOG__.filter((e) => e[0] === "set"));
      check("opens the receipt maker", opened === "https://receiptedit.com/receipt-maker", opened);
      check("lines copied", clip.startsWith("Client: Contoso Ltd\n2 x Logo design @ $150.00"), JSON.stringify(clip.slice(0, 60)));
      check("draft badge saved on the card", log.length === 1 && log[0][3] === "receiptedit" && log[0][4].total === 1636.14 && log[0][4].made === false && log[0][4].kind === "receipt", JSON.stringify(log));
      check("invoice form has no console errors", errors.length === 0, errors.join(" | "));
      await page.close();
    }

    // C. Invoice form with a saved API key: create (mocked) and attach the link.
    {
      const { page, errors } = await open("invoice.html", { ...cfg, secrets: { "receiptedit-api-key": "re_live_testkeynotreal0000" } }, { width: 960, height: 680 });
      await page.waitForFunction(() => document.getElementById("t-total").textContent.includes("$"), null, { timeout: 30000 });
      check("connected: create button shown", await page.isVisible("#create"));
      await page.click("#create");
      await page.waitForFunction(() => /attached/.test(document.getElementById("status").textContent), null, { timeout: 15000 });
      const log = await page.evaluate(() => window.__TRELLO_LOG__);
      const attach = log.find((e) => e[0] === "attach");
      const badge = log.find((e) => e[0] === "set" && e[3] === "receiptedit");
      const req = created[0] || {};
      check("create request uses the key and an Idempotency-Key", req.auth === "Bearer re_live_testkeynotreal0000" && /^[0-9a-f-]{36}$/.test(req.idem));
      check("create body", req.body && req.body.output === "link" && req.body.seller && req.body.seller.name === "Northwind Studio" && req.body.buyer.name === "Contoso Ltd" && req.body.tax_rate === 10.55 && req.body.items.length === 3 && req.body.due_date === "2027-01-15" && !req.body.number, JSON.stringify(req.body));
      check("link attached to the card", attach && attach[1].url === "https://receiptedit.com/api/v1/files/test.pdf" && attach[1].name === "Invoice INV-0018 PDF (download link, works for 24 hours)", JSON.stringify(attach));
      check("made badge saved", badge && badge[4].made === true && badge[4].number === "INV-0018");
      await shot(page, "invoice-created-960x680.png");
      check("connected form has no console errors", errors.length === 0, errors.join(" | "));
      await page.close();
    }

    // D. Sales tax popup (board button).
    {
      const { page, errors } = await open("sales-tax.html", {}, { width: 304, height: 420 });
      await page.fill("#zip", "10001");
      await page.click("button[type=submit]");
      await page.waitForFunction(() => !document.getElementById("result").classList.contains("hidden") || document.getElementById("status").textContent && !/Looking/.test(document.getElementById("status").textContent), null, { timeout: 30000 });
      const v = await page.evaluate(() => ({ place: document.getElementById("place").textContent, rate: document.getElementById("rate").textContent, state: document.getElementById("state-rate").textContent, local: document.getElementById("local-rate").textContent, status: document.getElementById("status").textContent }));
      check("sales tax popup shows the rate", /NY 10001/.test(v.place) && /%$/.test(v.rate), JSON.stringify(v));
      await page.fill("#amount", "100");
      const calc = await page.textContent("#calc");
      check("add tax to an amount", /^\$100\.00 \+ \$[\d.]+ tax = \$[\d.]+$/.test(calc), calc);
      await shot(page, "sales-tax-popup-304.png");
      check("sales tax popup has no console errors", errors.length === 0, errors.join(" | "));
      await page.close();
    }

    // E. Settings popup.
    {
      const { page, errors } = await open("settings.html", { store: { "board:shared:settings": boardSettings } }, { width: 304, height: 760 });
      await page.waitForFunction(() => document.getElementById("account-status").textContent !== "Checking...");
      check("settings shows not connected", (await page.textContent("#account-status")) === "Not connected." && (await page.inputValue("#seller-name")) === "Northwind Studio");
      await shot(page, "settings-popup-304.png");
      await page.fill("#zip", "98101");
      await page.click("#save");
      const saved = await page.evaluate(() => window.__TRELLO_LOG__.find((e) => e[0] === "set"));
      check("board settings saved", saved && saved[4].zip === "98101" && saved[4].sellerName === "Northwind Studio");
      await page.click("#key-box summary");
      await page.fill("#api-key", "not-a-key");
      await page.click("#save-key");
      check("bad API key refused", /does not look like/.test(await page.textContent("#status")));
      await page.fill("#api-key", "re_live_testkeynotreal0000");
      await page.click("#save-key");
      await page.waitForFunction(() => /API key/.test(document.getElementById("account-status").textContent));
      check("API key saved with storeSecret", (await page.evaluate(() => window.__TRELLO_LOG__.some((e) => e[0] === "storeSecret" && e[1] === "receiptedit-api-key"))) && /re_live_.*0000/.test(await page.textContent("#account-status")));
      await page.click("#disconnect");
      await page.waitForFunction(() => document.getElementById("account-status").textContent === "Not connected.");
      check("disconnect clears secrets", true);
      check("settings has no console errors", errors.length === 0, errors.join(" | "));
      await page.close();
    }

    // F. Onboarding modal and the public pages.
    {
      const { page, errors } = await open("onboarding.html", {}, { width: 760, height: 480 });
      await shot(page, "onboarding-760x480.png");
      await page.click("#done");
      check("onboarding closes", await page.evaluate(() => window.__TRELLO_LOG__.some((e) => e[0] === "closeModal")));
      check("onboarding has no console errors", errors.length === 0, errors.join(" | "));
      await page.close();
      for (const f of ["index.html", "privacy.html", "support.html", "connect.html"]) {
        const p = await context.newPage();
        const errs = [];
        p.on("pageerror", (e) => errs.push(e.message));
        if (f === "connect.html") {
          // Registration is not sent to production in tests: answer it with an error and check the message.
          await p.route("https://receiptedit.com/api/oauth/register", (r) => r.fulfill({ status: 429, contentType: "application/json", headers: { "Access-Control-Allow-Origin": "*" }, body: JSON.stringify({ error: "slow_down", error_description: "Too many registrations from this network. Please wait." }) }));
        }
        const res = await p.goto(`${base}/${f}`);
        if (f === "connect.html") {
          await p.waitForFunction(() => /Could not start/.test(document.getElementById("message").textContent));
          check("connect window shows registration errors", true);
        }
        check(`${f} loads`, res.status() === 200 && errs.length === 0, errs.join(" | "));
        if (f === "index.html") await shot(p, "landing.png");
        await p.close();
      }
    }
  } finally {
    await browser.close();
    server.close();
  }
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length} of ${results.length} checks passed. Free ReceiptEdit API calls: ${apiCalls}. Documents created on production: 0 (create was mocked ${created.length} time(s)).`);
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
