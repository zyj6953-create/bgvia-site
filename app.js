// BGVia — local AI background removal via @imgly/background-removal (CDN, no build step)
import { removeBackground } from "https://cdn.jsdelivr.net/npm/@imgly/background-removal@1.7.0/+esm";

const FREE_PER_DAY = 3;
// ---- Pro entitlement (MVP, no backend) ----
// PayPal subscription return URL: https://bgvia.com/?pro=<unlock-code>
// Only the SHA-256 hash of the code ships in this file. Rotate by
// replacing the hash + the PayPal return URL if the code leaks.
const PRO_CODE_HASH = "97d8b4fb1516526c8d2275e699f3902f8922abd946cff8e8d7a0fbdafc3d856b";
const isPro = () => localStorage.getItem("bgvia_pro") === "1";
async function tryActivate(code) {
  if (!code) return false;
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(code.trim().toUpperCase()));
  const hex = [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("");
  if (hex === PRO_CODE_HASH) {
    localStorage.setItem("bgvia_pro", "1");
    localStorage.setItem("bgvia_pro_since", new Date().toISOString().slice(0, 10));
    return true;
  }
  return false;
}
const $ = (id) => document.getElementById(id);
const drop = $("drop"), fileInput = $("file"), work = $("work"), preview = $("preview");
const busy = $("busy"), busyText = $("busyText"), downloadBtn = $("download");
const quotaEl = $("quota"), errorEl = $("error");

let resultBlob = null;      // transparent PNG blob from model
let bgMode = "transparent"; // or "white"
let objectUrl = null;

// ---- free quota (localStorage, per calendar day) ----
function quota() {
  const today = new Date().toISOString().slice(0, 10);
  let q;
  try { q = JSON.parse(localStorage.getItem("bgvia_quota") || "{}"); } catch { q = {}; }
  if (q.date !== today) q = { date: today, used: 0 };
  return q;
}
function saveQuota(q) { localStorage.setItem("bgvia_quota", JSON.stringify(q)); }
function renderQuota() {
  if (isPro()) { quotaEl.innerHTML = "Pro active ✓ — unlimited images, no watermark"; return; }
  const left = Math.max(0, FREE_PER_DAY - quota().used);
  quotaEl.innerHTML = left > 0
    ? `Free plan: <strong>${left}</strong> of ${FREE_PER_DAY} images left today · <a href="#pricing">Go Pro for unlimited</a>`
    : `You've used today's ${FREE_PER_DAY} free images. <a href="#pricing">Go Pro — $6.99/mo unlimited, no watermark</a>`;
}
renderQuota();

// ---- upload handling ----
drop.addEventListener("click", () => fileInput.click());
drop.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") fileInput.click(); });
["dragover", "dragenter"].forEach(ev => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add("over"); }));
["dragleave", "drop"].forEach(ev => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove("over"); }));
drop.addEventListener("drop", (e) => { const f = e.dataTransfer.files[0]; if (f) process(f); });
fileInput.addEventListener("change", () => { if (fileInput.files[0]) process(fileInput.files[0]); fileInput.value = ""; });
$("again").addEventListener("click", () => { work.hidden = true; drop.hidden = false; resultBlob = null; });

async function process(file) {
  errorEl.hidden = true;
  if (!file.type.startsWith("image/")) return showError("Please choose an image file (JPG, PNG or WebP).");
  if (!isPro() && quota().used >= FREE_PER_DAY) {
    work.hidden = false; drop.hidden = true;
    return showError("Daily free limit reached — Go Pro for unlimited images, or come back tomorrow.");
  }
  drop.hidden = true; work.hidden = false;
  downloadBtn.disabled = true;
  busy.hidden = false;
  busyText.textContent = "Removing background… first run downloads the AI model (~40 MB), then it's cached.";
  preview.removeAttribute("src");
  try {
    const input = await normalizeInput(file);
    resultBlob = await withTimeout(removeBackground(input, {
      model: "medium",
      progress: (key, current, total) => {
        if (total > 0 && key.startsWith("fetch")) {
          busyText.textContent = `Downloading AI model… ${Math.round(current / total * 100)}% (one time, then cached)`;
        } else if (key.startsWith("compute")) {
          busyText.textContent = "Removing background…";
        }
      },
      output: { format: "image/png", quality: 1, type: "foreground" },
    }), 240000);
    const q = quota(); q.used += 1; saveQuota(q); renderQuota();
    await renderPreview();
    downloadBtn.disabled = false;
  } catch (err) {
    console.error(err);
    showError("Something went wrong processing that image. Try a smaller JPG/PNG, or reload the page.");
  } finally {
    busy.hidden = true;
  }
}


// ---- helpers: timeout, input normalization, alpha strengthening ----
// Some phone photos are 4000px+ / rotated; feeding them raw makes the
// model return a faint, outline-only matte on some devices. Downscale to
// a sane size and bake EXIF orientation before inference.
function withTimeout(promise, ms) {
  return Promise.race([promise, new Promise((_, reject) =>
    setTimeout(() => reject(new Error("timeout")), ms))]);
}
async function normalizeInput(file) {
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
    const MAX = 2048;
    const scale = Math.min(1, MAX / Math.max(bmp.width, bmp.height));
    if (scale === 1 && file.type === "image/png") return file;
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext("2d").drawImage(bmp, 0, 0, canvas.width, canvas.height);
    return await new Promise(r => canvas.toBlob(r, "image/png"));
  } catch { return file; }
}
// The model sometimes returns a semi-transparent foreground (preview looks
// washed out / outline-only). Push solid interior pixels to full opacity
// while keeping soft edges for hair/fur.
function strengthenAlpha(ctx, w, h) {
  const img = ctx.getImageData(0, 0, w, h), d = img.data;
  for (let i = 3; i < d.length; i += 4) {
    const a = d[i];
    if (a <= 12) d[i] = 0;            // clear background haze
    else if (a >= 90) d[i] = 255;     // solid interior fully opaque
    else d[i] = Math.round(255 * Math.pow((a - 12) / 78, 0.55)); // firm up soft matte
  }
  ctx.putImageData(img, 0, 0);
}

function showError(msg) { errorEl.textContent = msg; errorEl.hidden = false; }

// ---- compose final image (bg mode + free-plan watermark) ----
async function compose() {
  const bmp = await createImageBitmap(resultBlob);
  const canvas = document.createElement("canvas");
  canvas.width = bmp.width; canvas.height = bmp.height;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(bmp, 0, 0);
  strengthenAlpha(ctx, canvas.width, canvas.height);
  if (bgMode === "white") {
    ctx.globalCompositeOperation = "destination-over";
    ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.globalCompositeOperation = "source-over";
  }
  if (isPro()) return canvas;
  // free-plan watermark
  const fs = Math.max(14, Math.round(canvas.width * 0.022));
  ctx.font = `600 ${fs}px system-ui, sans-serif`;
  ctx.textAlign = "right";
  ctx.fillStyle = "rgba(108,76,241,0.55)";
  ctx.fillText("bgvia.com", canvas.width - fs * 0.6, canvas.height - fs * 0.6);
  return canvas;
}

async function renderPreview() {
  const canvas = await compose();
  document.querySelector(".preview-wrap").classList.toggle("white", bgMode === "white");
  const blob = await new Promise(r => canvas.toBlob(r, "image/png"));
  if (objectUrl) URL.revokeObjectURL(objectUrl);
  objectUrl = URL.createObjectURL(blob);
  preview.src = objectUrl;
  await preview.decode().catch(() => {});
}

// ---- background toggle ----
function setBg(mode) {
  bgMode = mode;
  $("bgTransparent").classList.toggle("active", mode === "transparent");
  $("bgWhite").classList.toggle("active", mode === "white");
  if (resultBlob) renderPreview();
}
$("bgTransparent").addEventListener("click", () => setBg("transparent"));
$("bgWhite").addEventListener("click", () => setBg("white"));

// ---- download ----
downloadBtn.addEventListener("click", async () => {
  if (!resultBlob) return;
  const canvas = await compose();
  canvas.toBlob((blob) => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = bgMode === "white" ? "bgvia-white.png" : "bgvia-transparent.png";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }, "image/png");
});

// ---- activation on load: ?pro=CODE from PayPal return, or manual entry ----
(async () => {
  const params = new URLSearchParams(location.search);
  if (params.has("pro")) {
    const ok = await tryActivate(params.get("pro"));
    history.replaceState(null, "", location.pathname);
    if (ok) { renderQuota(); alert("Welcome to BGVia Pro! Unlimited images, no watermark — active on this browser."); }
  }
  const btn = document.getElementById("activateBtn");
  if (btn) btn.addEventListener("click", async () => {
    const code = document.getElementById("activateCode").value;
    const ok = await tryActivate(code);
    document.getElementById("activateMsg").textContent = ok
      ? "Pro activated on this browser ✓" : "That code doesn't look right — check your PayPal receipt email.";
    if (ok) renderQuota();
  });
  if (isPro()) {
    const proBtn = document.getElementById("proBtn");
    if (proBtn) { proBtn.textContent = "Pro active ✓"; proBtn.href = "#tool"; }
  }
})();
