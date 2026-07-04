// Drive the studio end-to-end and screenshot every finish.
// Assumes the studio is running on :3000 (npm run dev) and logo.png exists
// (node gen-demo.js). No mock API needed — demo bottles are same-origin.
const { chromium } = require("playwright");

(async () => {
  const dir = __dirname;
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  page.on("pageerror", (e) => console.log("PAGE EXCEPTION:", e.message));

  await page.goto("http://localhost:3000", { waitUntil: "networkidle" });

  const shot = async (name) => {
    await page.waitForTimeout(500);
    await page.locator("canvas").first().screenshot({ path: `${dir}/shot-${name}.png` });
    console.log("shot", name);
  };

  // pick a demo bottle
  await page.getByRole("button", { name: /Green glass tall bottle/ }).click();
  await page.waitForSelector("text=surface mapped", { timeout: 15000 });
  await shot("0-empty");

  // upload logo
  await page.locator('input[accept*=".png"]').setInputFiles(dir + "/logo.png");
  await shot("1-silkscreen-original");

  await page.locator('button[title="White ink"]').click();
  await shot("2-silkscreen-white");

  await page.getByRole("button", { name: /Hot stamp/ }).click();
  await shot("3-foil-gold");

  await page.locator('button[title="Holographic"]').click();
  await shot("4-foil-holo");

  await page.getByRole("button", { name: /^Label/ }).click();
  await shot("5-sticker-white");

  await page.getByRole("button", { name: /Add text/ }).click();
  await shot("6-with-text");

  // drag the logo up the bottle
  const box = await page.locator("canvas").first().boundingBox();
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.55);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.4, { steps: 8 });
  await page.mouse.up();
  await shot("7-dragged");

  // switch bottle — the design must survive
  await page.getByRole("button", { name: /White cosmetic bottle/ }).click();
  await page.waitForTimeout(800);
  await shot("8-white-bottle");

  await page.screenshot({ path: `${dir}/shot-9-page.png` });
  await browser.close();
  console.log("done");
})();
