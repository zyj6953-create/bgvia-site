// BGVia — local AI background removal via @imgly/background-removal (CDN, no build step)
import { removeBackground } from "https://cdn.jsdelivr.net/npm/@imgly/background-removal@1.7.0/+esm";

const FREE_PER_DAY = 3;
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
  if (quota().used >= FREE_PER_DAY) {
    work.hidden = false; drop.hidden = true;
    return showError("Daily free limit reached — Go Pro for unlimited images, or come back tomorrow.");
  }
  drop.hidden = true; work.hidden = false;
  downloadBtn.disabled = true;
  busy.hidden = false;
  busyText.textContent = "Removing background… first run downloads the AI model (~40 MB), then it's cached.";
  preview.removeAttribute("src");
  try {
    resultBlob = await removeBackground(file, {
      progress: (key, current, total) => {
        if (total > 0 && key.startsWith("fetch")) {
          busyText.textContent = `Downloading AI model… ${Math.round(current / total * 100)}% (one time, then cached)`;
        } else if (key.startsWith("compute")) {
          busyText.textContent = "Removing background…";
        }
      },
      output: { format: "image/png", quality: 1 },
    });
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

function showError(msg) { errorEl.textContent = msg; errorEl.hidden = false; }

// ---- compose final image (bg mode + free-plan watermark) ----
async function compose() {
  const bmp = await createImageBitmap(resultBlob);
  const canvas = document.createElement("canvas");
  canvas.width = bmp.width; canvas.height = bmp.height;
  const ctx = canvas.getContext("2d");
  if (bgMode === "white") { ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, canvas.width, canvas.height); }
  ctx.drawImage(bmp, 0, 0);
  // free-plan watermark (remove when Pro entitlement is wired to PayPal)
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
  canvas.toBlob((blob) => {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = URL.createObjectURL(blob);
    preview.src = objectUrl;
  }, "image/png");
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
