# BGVia MVP

Static background-remover site for bgvia.com. No build step: deploy the folder as-is (Cloudflare Pages / Vercel / any static host).

- `index.html` — landing + tool + pricing + FAQ, SEO meta/OG/JSON-LD
- `style.css` — all styles
- `app.js` — upload/drag-drop, local AI removal, transparent/white toggle, PNG download, free quota (3/day, localStorage) + watermark

Model: `@imgly/background-removal@1.7.0` via jsDelivr ESM CDN; model resources (~40 MB) download once from IMG.LY CDN and cache in browser. Images never leave the device.

TODO before launch:
- Replace Pro button `href="#pricing"` with PayPal subscription checkout; gate watermark/quota on Pro entitlement (currently always free-plan behavior).
- Batch processing for Pro (UI promise only).
- Verify model download + inference in a real browser (smoke test here was HTTP + JS syntax only; no headless browser on this VM).
