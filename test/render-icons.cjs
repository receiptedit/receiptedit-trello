// Renders the SVG icons to PNG with Playwright's bundled Chromium. Set PLAYWRIGHT_PATH to use an installed copy.
const path = require("path");
const fs = require("fs");
const { chromium } = require(process.env.PLAYWRIGHT_PATH || "playwright");

const img = path.join(__dirname, "..", "docs", "img");
const jobs = [
  ["icon.svg", [512, 256, 192, 128, 96, 64, 48, 32]],
  ["icon-rounded.svg", [512]],
];

(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    for (const [file, sizes] of jobs) {
      const svg = fs.readFileSync(path.join(img, file), "utf8");
      for (const size of sizes) {
        await page.setViewportSize({ width: size, height: size });
        await page.setContent(`<html><body style="margin:0;background:transparent">${svg.replace(/width="512" height="512"/, `width="${size}" height="${size}"`)}</body></html>`);
        const out = path.join(img, file === "icon.svg" ? `icon-${size}.png` : `icon-rounded-${size}.png`);
        await page.screenshot({ path: out, omitBackground: file !== "icon.svg", clip: { x: 0, y: 0, width: size, height: size } });
        console.log("wrote", path.relative(process.cwd(), out));
      }
    }
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
