import { chromium } from "@playwright/test";
const dir = process.argv[2];
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 720, height: 900 }, deviceScaleFactor: 2 });
for (const name of ["critical", "warning", "info"]) {
  await page.goto(`file://${dir}/${name}.html`);
  await page.screenshot({ path: `${dir}/email-${name}.png`, fullPage: true });
}
await browser.close();
console.log("done");
