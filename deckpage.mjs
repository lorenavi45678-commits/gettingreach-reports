// דף מצגת ללקוח: /r/<קוד>/<שם> – עם תצוגה מקדימה לוואטסאפ
import { store } from "../../lib/store.mjs";
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export default async (req) => {
  const url = new URL(req.url);
  const token = url.pathname.split("/")[2] || "";
  const tpl = await (await fetch(new URL("/deck.html", url))).text();
  const id = token && (await store("rtokens").get(token, { type: "json" }));
  const r = id && (await store("reports").get(id, { type: "json" }));
  if (!r || r.hidden) return new Response(tpl.replace("<!--OG-->", "<title>הדוח לא נמצא – Getting Reach</title>"), { status: 404, headers: { "content-type": "text/html; charset=utf-8" } });
  const client = r.clientId ? await store("clients").get(r.clientId, { type: "json" }) : null;
  const title = [client?.name, r.title].filter(Boolean).join(" | ");
  const og = `<title>${esc(title)} | Getting Reach</title><meta property="og:type" content="website"><meta property="og:site_name" content="Getting Reach"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="מצגת סיכום מ-Getting Reach"><meta property="og:image" content="${esc(url.origin)}/og.jpg"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta name="twitter:card" content="summary_large_image"><meta name="robots" content="noindex">`;
  return new Response(tpl.replace("<!--OG-->", og), { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
};
export const config = { path: "/r/*" };
