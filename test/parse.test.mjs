// Unit tests for the card parser. Run: node --test test/
import test from "node:test";
import assert from "node:assert/strict";
import { badgeText, buildRequest, cardToDraft, findZip, itemsAsText, parseLineItems, parseMetaLines, parseMoney } from "../docs/js/lib/parse.js";

test("parseMoney reads common formats", () => {
  assert.deepEqual(parseMoney("$1,200.50"), { amount: 1200.5, currency: "USD", marked: true });
  assert.deepEqual(parseMoney("1.200,50 €"), { amount: 1200.5, currency: "EUR", marked: true });
  assert.deepEqual(parseMoney("150"), { amount: 150, currency: null, marked: false });
  assert.deepEqual(parseMoney("99 GBP"), { amount: 99, currency: "GBP", marked: true });
  assert.equal(parseMoney("5pm"), null);
  assert.equal(parseMoney("contoso.com"), null);
});

test("parseLineItems reads the documented line formats", () => {
  const text = [
    "2 x Logo design @ 150",
    "Website hosting x12 @ $15",
    "Brand workshop | 1 | 900",
    "Rush fee: $75",
    "- Copywriting @ 200",
    "Hosting - 15 USD",
  ].join("\n");
  const { items, currency, lines } = parseLineItems(text);
  assert.equal(lines, 6);
  assert.equal(currency, "USD");
  assert.deepEqual(items, [
    { description: "Logo design", quantity: 2, unit_price: 150 },
    { description: "Website hosting", quantity: 12, unit_price: 15 },
    { description: "Brand workshop", quantity: 1, unit_price: 900 },
    { description: "Rush fee", quantity: 1, unit_price: 75 },
    { description: "Copywriting", quantity: 1, unit_price: 200 },
    { description: "Hosting", quantity: 1, unit_price: 15 },
  ]);
});

test("parseLineItems leaves ordinary notes alone", () => {
  const text = [
    "Call with the client at 3pm",
    "Phase 2",
    "Deadline: Dec 12",
    "Client: Contoso Ltd",
    "Email: accounts@contoso.example",
    "ZIP: 98101",
    "Tax: 8.25%",
    "Meeting notes from 12/03",
  ].join("\n");
  assert.deepEqual(parseLineItems(text).items, []);
});

test("parseMetaLines finds client, email, ZIP and due date", () => {
  const meta = parseMetaLines("**Client:** Contoso Ltd\nEmail: accounts@contoso.example\nZIP code: 98101\nDue date: 2027-01-15\nInvoice #: INV-7");
  assert.equal(meta.client, "Contoso Ltd");
  assert.equal(meta.email, "accounts@contoso.example");
  assert.equal(meta.zip, "98101");
  assert.equal(meta.due, "2027-01-15");
  assert.equal(meta.number, "INV-7");
  assert.equal(findZip(meta.zip), "98101");
});

const fields = [
  { id: "f1", name: "Client", type: "text" },
  { id: "f2", name: "Price", type: "number" },
  { id: "f3", name: "Hours", type: "number" },
  { id: "f4", name: "ZIP", type: "text" },
  { id: "f5", name: "Currency", type: "list", options: [{ id: "o1", value: { text: "EUR" } }] },
];

test("cardToDraft uses custom fields when the description has no priced lines", () => {
  const card = {
    id: "c1", idShort: 42, name: "Website redesign", desc: "Kickoff notes only.", due: "2027-01-15T17:00:00.000Z",
    customFieldItems: [
      { idCustomField: "f1", value: { text: "Contoso Ltd" } },
      { idCustomField: "f2", value: { number: "85" } },
      { idCustomField: "f3", value: { number: "12" } },
      { idCustomField: "f4", value: { text: "98101" } },
    ],
  };
  const draft = cardToDraft(card, fields, { kind: "invoice", today: "2026-12-23" });
  assert.deepEqual(draft.items, [{ description: "Website redesign", quantity: 12, unit_price: 85 }]);
  assert.equal(draft.buyer.name, "Contoso Ltd");
  assert.equal(draft.zip, "98101");
  assert.equal(draft.dueDate, "2027-01-15");
  assert.equal(draft.currency, "USD");
  assert.deepEqual(draft.warnings, []);
  assert.deepEqual(draft.sources, ["the card name", "custom fields Client, Price, Hours, ZIP"]);
});

test("cardToDraft prefers description lines and reads list custom fields", () => {
  const card = {
    id: "c2", idShort: 7, name: "Brand pack", desc: "2 x Logo design @ 150\nBrand guide @ 400\nClient: Northwind Studio",
    customFieldItems: [{ idCustomField: "f5", idValue: "o1" }],
  };
  const draft = cardToDraft(card, fields, { kind: "receipt" });
  assert.equal(draft.items.length, 2);
  assert.equal(draft.currency, "EUR");
  assert.equal(draft.buyer.name, "Northwind Studio");
  assert.equal(draft.dueDate, null);
});

test("cardToDraft warns when there is no price", () => {
  const draft = cardToDraft({ name: "Fix the sign", desc: "" }, [], {});
  assert.deepEqual(draft.items, [{ description: "Fix the sign", quantity: 1, unit_price: 0 }]);
  assert.equal(draft.warnings.length, 1);
});

test("buildRequest makes totals and create bodies", () => {
  const form = {
    kind: "invoice", currency: "USD", taxRate: "10.55", taxLabel: "Sales tax WA",
    items: [{ description: "Logo design", quantity: "2", unit_price: "150" }, { description: "", quantity: 1, unit_price: 0 }],
    number: "", date: "2026-12-23", dueDate: "2027-01-15",
    buyer: { name: "Contoso Ltd", email: "not-an-email", address: "" },
  };
  const totals = buildRequest(form, {}, "totals");
  assert.deepEqual(totals, {
    document_type: "invoice", currency: "USD",
    items: [{ description: "Logo design", quantity: 2, unit_price: 150 }],
    tax_rate: 10.55, tax_label: "Sales tax WA",
  });
  const create = buildRequest(form, { sellerName: "Northwind Studio", invoiceLayout: "modern" }, "create", true);
  assert.equal(create.number, "auto");
  assert.equal(create.layout, "modern");
  assert.equal(create.due_date, "2027-01-15");
  assert.deepEqual(create.seller, { name: "Northwind Studio" });
  assert.deepEqual(create.buyer, { name: "Contoso Ltd" });
  const withKey = buildRequest({ ...form, number: "INV-9" }, {}, "create", false);
  assert.equal(withKey.number, "INV-9");
  assert.equal(withKey.seller, undefined);
  const receipt = buildRequest({ ...form, kind: "receipt", taxRate: "", tip: "2" }, {}, "totals");
  assert.deepEqual(receipt.taxes, []);
  assert.equal(receipt.tip, 2);
});

test("itemsAsText and badgeText", () => {
  const text = itemsAsText({ currency: "USD", items: [{ description: "Logo design", quantity: 2, unit_price: 150 }], buyer: { name: "Contoso Ltd" } });
  assert.equal(text, "Client: Contoso Ltd\n2 x Logo design @ $150.00");
  assert.equal(badgeText({ kind: "invoice", total: 331.65, currency: "USD", made: true }), "Invoice $331.65");
  assert.equal(badgeText({ kind: "receipt", total: 8, currency: "EUR", made: false }), "Receipt €8.00 (draft)");
  assert.equal(badgeText(null), "");
});
