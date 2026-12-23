/* Settings for the ReceiptEdit Power-Up. Every page reads this file. */
const SITE = "https://receiptedit.com";

export const CONFIG = {
  appName: "ReceiptEdit",
  appAuthor: "ReceiptEdit",
  site: SITE,
  apiBase: `${SITE}/api/v1`,
  invoiceGenerator: `${SITE}/invoice-generator`,
  receiptMaker: `${SITE}/receipt-maker`,
  privacyPolicy: `${SITE}/privacy-policy`,
  connectedApps: `${SITE}/account/apps`,
  developerKeys: `${SITE}/account/developer`,
  oauth: {
    register: `${SITE}/api/oauth/register`,
    authorize: `${SITE}/api/oauth/authorize`,
    token: `${SITE}/api/oauth/token`,
    revoke: `${SITE}/api/oauth/revoke`,
    resource: `${SITE}/api/v1`,
    scope: "documents",
    clientName: "ReceiptEdit for Trello",
  },
  // Optional. A Trello API key from the Power-Up admin portal (Trello Auth tab). When it is set,
  // members can save the PDF file itself to the card instead of a download link. Leave empty to
  // attach links only.
  trelloAppKey: "",
};

/** Absolute URL of a file in this site, for icons and pages Trello loads. */
export function here(path) {
  return new URL(path, document.baseURI).href;
}
