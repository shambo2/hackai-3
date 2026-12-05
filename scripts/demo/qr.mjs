// One QR PNG per judge slot, plus a full-screen page showing both.
//   node scripts/demo/qr.mjs <baseUrl> <outDir>
// Uses the installed `qrcode` package; no network. Output goes to data/demo/qr (gitignored).
import fs from "node:fs";
import path from "node:path";
import QRCode from "qrcode";

const [baseArg, outArg] = process.argv.slice(2);
if (!baseArg || !/^https?:\/\/[^\s"'<>]+$/.test(baseArg)) {
  console.error("usage: node scripts/demo/qr.mjs <http(s)://base-url> [outDir]");
  process.exit(1);
}
const base = baseArg.replace(/\/+$/, "");
const outDir = path.resolve(outArg ?? "data/demo/qr");
fs.mkdirSync(outDir, { recursive: true });

const slots = [
  { slot: "a", label: "Judge A", role: "You pass the ask along" },
  { slot: "b", label: "Judge B", role: "You answer the ask" },
];
const opts = { errorCorrectionLevel: "M", margin: 2, width: 720, color: { dark: "#000000", light: "#ffffff" } };

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const cards = [];
for (const s of slots) {
  const url = `${base}/join?slot=${s.slot}`;
  const file = path.join(outDir, `judge-${s.slot}.png`);
  await QRCode.toFile(file, url, opts);
  const dataUrl = await QRCode.toDataURL(url, opts);
  cards.push(
    `<figure><figcaption><b>${s.label}</b><span>${s.role}</span></figcaption>` +
      `<img src="${dataUrl}" alt="QR code for ${s.label}"><code>${esc(url)}</code></figure>`,
  );
  console.log(`[qr] ${file} -> ${url}`);
}

const html = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Join the demo</title>
<style>
html,body{margin:0;height:100%;background:#fff;color:#111;font:20px/1.3 system-ui,sans-serif}
main{display:flex;gap:4vw;justify-content:center;align-items:center;min-height:100%;padding:2vh 2vw;box-sizing:border-box;flex-wrap:wrap}
figure{margin:0;text-align:center}
figcaption{display:flex;flex-direction:column;gap:.2em;margin-bottom:.6em}
figcaption b{font-size:2.2em}
figcaption span{font-size:1.1em;color:#444}
img{width:min(42vw,72vh);height:auto;image-rendering:pixelated}
code{display:block;margin-top:.5em;font-size:.8em;color:#555;word-break:break-all}
</style></head><body><main>${cards.join("")}</main></body></html>`;
const page = path.join(outDir, "index.html");
fs.writeFileSync(page, html, "utf8");
console.log(`[qr] ${page}`);
