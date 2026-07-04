// Synthesise the bundled demo bottle photos + a QA logo with chromium canvas.
// Writes bottles into apps/studio/public/demo/ and logo.png next to this file.
//
//   node gen-demo.js
//
// Playwright must be resolvable (in the BDP remote env:
//   NODE_PATH=/opt/node22/lib/node_modules node gen-demo.js).
const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");

const BOTTLES = {
  "bottle-amber": {
    bg: ["#F6F4F0", "#E9E6E0"],
    glass: ["#3a2008", "#5a3410", "#8a5418", "#a76a20", "#96601c", "#5f3812", "#361e07"],
    cap: "dark", bodyHalf: 182, neckHalf: 52, bodyTop: 400, bodyBottom: 1230, capTop: 168,
  },
  "bottle-green": {
    bg: ["#F3F2EE", "#E4E2DC"],
    glass: ["#0c2414", "#1d4526", "#2f6138", "#3f7a46", "#356b3d", "#1c4224", "#0a1f10"],
    cap: "gold", bodyHalf: 150, neckHalf: 44, bodyTop: 330, bodyBottom: 1235, capTop: 130,
  },
  "bottle-white": {
    bg: ["#EFEDEA", "#DEDBD5"],
    glass: ["#b9b4ac", "#d8d4cd", "#efece7", "#faf8f4", "#f2efe9", "#d5d1c9", "#b3aea5"],
    cap: "dark", bodyHalf: 168, neckHalf: 58, bodyTop: 360, bodyBottom: 1225, capTop: 200,
  },
};

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const outDir = path.join(__dirname, "..", "apps", "studio", "public", "demo");
  fs.mkdirSync(outDir, { recursive: true });

  for (const [name, spec] of Object.entries(BOTTLES)) {
    const dataUrl = await page.evaluate((s) => {
      const W = 900, H = 1350, CX = W / 2;
      const c = document.createElement("canvas");
      c.width = W; c.height = H;
      const x = c.getContext("2d");

      const bg = x.createLinearGradient(0, 0, 0, H);
      bg.addColorStop(0, s.bg[0]); bg.addColorStop(1, s.bg[1]);
      x.fillStyle = bg; x.fillRect(0, 0, W, H);

      // floor shadow
      x.save();
      x.translate(CX, s.bodyBottom + 6);
      x.scale(1, 0.16);
      const sh = x.createRadialGradient(0, 0, 0, 0, 0, s.bodyHalf * 1.3);
      sh.addColorStop(0, "rgba(40,32,24,0.35)"); sh.addColorStop(1, "rgba(40,32,24,0)");
      x.fillStyle = sh; x.beginPath(); x.arc(0, 0, s.bodyHalf * 1.3, 0, 7); x.fill();
      x.restore();

      const bodyL = CX - s.bodyHalf, bodyR = CX + s.bodyHalf;
      const neckL = CX - s.neckHalf, neckR = CX + s.neckHalf;
      const shoulderY = s.bodyTop + 40;
      const body = new Path2D();
      body.moveTo(neckL, s.capTop + 90);
      body.lineTo(neckL, s.bodyTop - 70);
      body.bezierCurveTo(neckL, s.bodyTop - 28, bodyL, s.bodyTop - 28, bodyL, shoulderY);
      body.lineTo(bodyL, s.bodyBottom - 26);
      body.quadraticCurveTo(bodyL, s.bodyBottom, bodyL + 26, s.bodyBottom);
      body.lineTo(bodyR - 26, s.bodyBottom);
      body.quadraticCurveTo(bodyR, s.bodyBottom, bodyR, s.bodyBottom - 26);
      body.lineTo(bodyR, shoulderY);
      body.bezierCurveTo(bodyR, s.bodyTop - 28, neckR, s.bodyTop - 28, neckR, s.bodyTop - 70);
      body.lineTo(neckR, s.capTop + 90);
      body.closePath();

      const glass = x.createLinearGradient(bodyL, 0, bodyR, 0);
      const stops = [0, 0.1, 0.3, 0.48, 0.62, 0.85, 1];
      s.glass.forEach((col, i) => glass.addColorStop(stops[i], col));
      x.fillStyle = glass; x.fill(body);

      x.save();
      x.clip(body);
      const vert = x.createLinearGradient(0, s.bodyTop, 0, s.bodyBottom);
      vert.addColorStop(0, "rgba(255,235,200,0.10)");
      vert.addColorStop(0.45, "rgba(255,240,210,0.14)");
      vert.addColorStop(1, "rgba(20,14,4,0.20)");
      x.fillStyle = vert; x.fillRect(0, 0, W, H);
      // key light streak (left of centre) + rim light (right)
      const hiX = CX - s.bodyHalf * 0.42;
      const hi = x.createLinearGradient(hiX - 42, 0, hiX + 42, 0);
      hi.addColorStop(0, "rgba(255,248,232,0)");
      hi.addColorStop(0.5, "rgba(255,249,235,0.8)");
      hi.addColorStop(1, "rgba(255,248,232,0)");
      x.fillStyle = hi; x.fillRect(hiX - 50, shoulderY, 100, s.bodyBottom - shoulderY - 20);
      const rim = x.createLinearGradient(bodyR - 40, 0, bodyR, 0);
      rim.addColorStop(0, "rgba(255,244,220,0)"); rim.addColorStop(1, "rgba(255,244,220,0.5)");
      x.fillStyle = rim; x.fillRect(bodyR - 44, shoulderY, 44, s.bodyBottom - shoulderY - 20);
      x.restore();

      // cap
      const capL = neckL - 12, capR = neckR + 12, capB = s.capTop + 120;
      const capG = x.createLinearGradient(capL, 0, capR, 0);
      if (s.cap === "gold") {
        capG.addColorStop(0, "#6b5313"); capG.addColorStop(0.35, "#c9a740");
        capG.addColorStop(0.5, "#a5852c"); capG.addColorStop(0.8, "#7d6318"); capG.addColorStop(1, "#4d3c0d");
      } else {
        capG.addColorStop(0, "#0d0c0a"); capG.addColorStop(0.35, "#4a4642");
        capG.addColorStop(0.5, "#2c2a27"); capG.addColorStop(0.8, "#171512"); capG.addColorStop(1, "#050505");
      }
      x.fillStyle = capG;
      x.beginPath();
      x.roundRect(capL, s.capTop, capR - capL, capB - s.capTop, 8);
      x.fill();

      return c.toDataURL("image/png");
    }, spec);
    fs.writeFileSync(path.join(outDir, `${name}.png`), Buffer.from(dataUrl.split(",")[1], "base64"));
    console.log("wrote", name);
  }

  // QA logo (cream emblem + wordmark, transparent background)
  const logo = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 900; c.height = 900;
    const x = c.getContext("2d");
    x.strokeStyle = "#F3EEE4"; x.fillStyle = "#F3EEE4";
    x.lineWidth = 14; x.beginPath(); x.arc(450, 320, 195, 0, 7); x.stroke();
    x.lineWidth = 5; x.beginPath(); x.arc(450, 320, 165, 0, 7); x.stroke();
    x.save();
    x.translate(450, 320);
    x.beginPath();
    x.moveTo(0, 110);
    x.bezierCurveTo(-105, 30, -70, -95, 0, -120);
    x.bezierCurveTo(70, -95, 105, 30, 0, 110);
    x.fill();
    x.globalCompositeOperation = "destination-out";
    x.lineWidth = 10;
    x.beginPath(); x.moveTo(0, 100); x.lineTo(0, -100); x.stroke();
    x.beginPath(); x.moveTo(0, 40); x.quadraticCurveTo(-30, 20, -52, -14); x.stroke();
    x.beginPath(); x.moveTo(0, 10); x.quadraticCurveTo(30, -10, 50, -44); x.stroke();
    x.restore();
    x.textAlign = "center";
    x.font = "600 128px Georgia, serif";
    x.fillText("AURELIA", 450, 660);
    x.font = "400 52px Georgia, serif";
    x.fillText("B O T A N I C A L S", 450, 760);
    return c.toDataURL("image/png");
  });
  fs.writeFileSync(path.join(__dirname, "logo.png"), Buffer.from(logo.split(",")[1], "base64"));
  console.log("wrote logo");
  await browser.close();
})();
