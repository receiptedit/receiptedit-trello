# ReceiptEdit for Trello

A Trello Power-Up that turns a card into an invoice or a receipt.

- **Make invoice** and **Make receipt** card buttons open a form filled in from the card: the card name, custom fields (Client, Email, ZIP, Qty, Price, Currency, Tax, Invoice number, Due date) and description lines such as `2 x Logo design @ 150`.
- Live totals from the free [ReceiptEdit totals endpoint](https://receiptedit.com/developers) and US sales tax by ZIP code.
- Without an account: opens the free [invoice generator](https://receiptedit.com/invoice-generator) or [receipt maker](https://receiptedit.com/receipt-maker) in a new tab and copies the lines.
- With a free ReceiptEdit account (Connect in the Power-Up settings, OAuth with PKCE): makes the PDF through the API and attaches it to the card.
- A card badge with the total, a **Sales tax lookup** board button, and board settings for business name, currency and layouts.

Live site: https://receiptedit.com/apps/trello/ (iframe connector: `connector.html`), served with a Content-Security-Policy that allows framing only by trello.com. Help: [support page](https://receiptedit.com/apps/trello/support.html). Privacy: [privacy page](https://receiptedit.com/apps/trello/privacy.html). The GitHub Pages copy at https://receiptedit.github.io/receiptedit-trello/ mirrors the same files.

## How it is built

Plain HTML, CSS and JavaScript modules in `docs/`, served by GitHub Pages. No build step and no dependencies. The Trello client library is loaded from `https://p.trellocdn.com/power-up.min.js`.

| File | What it does |
| --- | --- |
| `docs/connector.html`, `docs/js/connector.js` | Iframe connector: card-buttons, card-badges, card-detail-badges, board-buttons, show-settings, on-enable, remove-data |
| `docs/invoice.html`, `docs/js/invoice.js` | The invoice and receipt form (Trello modal) |
| `docs/sales-tax.html`, `docs/js/sales-tax.js` | Sales tax by ZIP popup (board button) |
| `docs/settings.html`, `docs/js/settings.js` | Settings popup: connect or disconnect the account, optional API key, board defaults |
| `docs/onboarding.html` | Welcome modal shown when the Power-Up is added |
| `docs/connect.html`, `docs/callback.html`, `docs/js/oauth-window.js` | Sign-in window for "Connect your ReceiptEdit account" (dynamic client registration, PKCE) |
| `docs/trello-auth.html` | Return page for Trello authorization, only used when `trelloAppKey` is set in `docs/js/config.js` |
| `docs/js/lib/parse.js` | Reads a card into line items, client, ZIP and dates; builds API request bodies |
| `docs/js/lib/api.js`, `docs/js/lib/auth.js` | ReceiptEdit API calls; tokens and keys kept with `t.storeSecret` |

## Tests

```
npm test                 # parser unit tests (node --test)
node test/ui.cjs out/    # headless Chromium, stubbed Trello client, real free endpoints, screenshots to out/
```

The UI test needs Playwright (`PLAYWRIGHT_PATH` can point to an installed copy). It never makes documents on receiptedit.com: document creation is mocked.

## Contact

hello@receiptedit.com. MIT license. ReceiptEdit for Trello is made by ReceiptEdit. It is not made or endorsed by Trello or Atlassian.
