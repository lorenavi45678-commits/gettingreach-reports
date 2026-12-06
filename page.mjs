// דף הלקוח: /p/<קוד>/<שם> – מגיש את התבנית עם כותרת ותצוגה מקדימה לוואטסאפ
import { store } from "../../lib/store.mjs";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const DAYS = ["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת"];
const fmtDate = (d) => { const x = new Date(d + "T00:00:00"); return isNaN(x) ? "" : `יום ${DAYS[x.getDay()]} ${x.getDate()}.${x.getMonth() + 1}`; };

export default async (req) => {
  const url = new URL(req.url);
  const token = url.pathname.split("/")[2] || "";
  const tpl = await (await fetch(new URL("/client.html", url))).text();
  const id = token && (await store("tokens").get(token, { type: "json" }));
  const p = id && (await store("productions").get(id, { type: "json" }));
  if (!p || p.hidden) {
    return new Response(tpl.replace("<!--OG-->", "<title>הדף לא נמצא – Getting Reach</title>"), { status: 404, headers: { "content-type": "text/html; charset=utf-8" } });
  }
  const client = p.clientId ? await store("clients").get(p.clientId, { type: "json" }) : null;
  const cname = client?.name || p.clientName || "";
  const title = [p.title, cname, p.date && fmtDate(p.date)].filter(Boolean).join(" | ");
  const desc = p.ogDescription || [p.schedule?.length && "לו״ז יום הצילום", p.scripts?.length && `${p.scripts.length} תסריטים לאישור`].filter(Boolean).join(" · ") || "דף הפקה של Getting Reach";
  const og = `<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Getting Reach">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(url.origin + url.pathname)}">
<meta property="og:image" content="${esc(url.origin)}/og.jpg">
<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="robots" content="noindex">`;
  return new Response(tpl.replace("<!--OG-->", og), { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
};

export const config = { path: "/p/*" };
