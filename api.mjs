// כל נקודות הקצה של המערכת: /api/*
import crypto from "node:crypto";
import { store, all } from "../../lib/store.mjs";
import { checkLogin, sessionCookie, clearCookie, currentUser } from "../../lib/auth.mjs";
import { fetchGoogleFile, htmlToText, extractDetails, extractDeck } from "../../lib/ai.mjs";
import fsMock from "node:fs/promises";

const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers } });
const err = (msg, status = 400) => json({ error: msg }, status);

const MAX_DOC = 2_000_000; // כ־2MB לרשומה (לוגו + תסריטים)
const newId = () => crypto.randomUUID();
const newToken = () => crypto.randomBytes(6).toString("base64url").replace(/[-_]/g, "x").slice(0, 8).toLowerCase();
const slugify = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "production";
const str = (v, max = 5000) => (v == null ? "" : String(v).slice(0, max));

async function body(req) {
  const t = await req.text();
  if (t.length > MAX_DOC) throw Object.assign(new Error("הנתונים גדולים מדי"), { status: 413 });
  try { return t ? JSON.parse(t) : {}; } catch { throw Object.assign(new Error("JSON לא תקין"), { status: 400 }); }
}

// מה שהלקוח רואה – בלי הערות פנימיות
function publicView(p, client) {
  const { internalNotes, ...rest } = p;
  return { production: rest, client: client ? { name: client.name, logo: client.logo || "" } : { name: p.clientName || "" } };
}

async function feedbackFor(id) {
  return (await store("feedback").get(id, { type: "json" })) || {};
}

function looksLikeScripts(text) {
  const lines = String(text || "").split("\n");
  const titles = [];
  lines.forEach((l, i) => { const m = l.replace(/[\*#]/g, "").trim().match(/^(\d{1,2})[.)]\s*\S/); if (m) titles.push({ n: +m[1], i }); });
  // רצף 1,2,3… של כותרות, עם הרבה טקסט ביניהן (תסריט ולא רשימת שאלות)
  // השרשרת הארוכה ביותר של כותרות ממוספרות ברצף (n, n+1, n+2…)
  let seq = [];
  for (let a = 0; a < titles.length; a++) {
    const chain = [titles[a]];
    for (let j = a + 1; j < titles.length; j++) if (titles[j].n === chain[chain.length - 1].n + 1) chain.push(titles[j]);
    if (chain.length > seq.length) seq = chain;
  }
  if (seq.length < 2) return false;
  // כל תסריט (חוץ מהאחרון) צריך גוף טקסט ארוך – רשימת שאלות ממוספרת לא עוברת את זה
  for (let k = 0; k + 1 < seq.length; k++) if (lines.slice(seq[k].i + 1, seq[k + 1].i).join(" ").length < 300) return false;
  return true;
}

export default async (req) => {
  const url = new URL(req.url);
  const parts = url.pathname.replace(/^\/api\/?/, "").split("/").filter(Boolean).map(decodeURIComponent);
  const m = req.method;
  try {
    // ---------- ציבורי ----------
    if (parts[0] === "public" && parts[1]) {
      const id = await store("tokens").get(parts[1], { type: "json" });
      const p = id && (await store("productions").get(id, { type: "json" }));
      if (!p || p.hidden) return err("הדף לא נמצא", 404);
      if (m === "GET" && !parts[2]) {
        const client = p.clientId ? await store("clients").get(p.clientId, { type: "json" }) : null;
        const settings = p.showGuide !== true ? null : await store("settings").get("agency", { type: "json" });
        return json({ ...publicView(p, client), feedback: await feedbackFor(p.id), guide: settings?.guide || "" });
      }
      if (m === "POST" && parts[2] === "feedback") {
        const b = await body(req);
        const key = b.n === "general" ? "general" : String(parseInt(b.n, 10));
        const valid = key === "general" || (p.scripts || []).some((s) => String(s.n) === key);
        if (!valid) return err("תסריט לא קיים");
        const v = ["ok", "cm", ""].includes(b.v) ? b.v : "";
        const fb = await feedbackFor(p.id);
        const prev = fb[key] || {};
        fb[key] = { v, c: str(b.c, 4000), name: str(b.name, 80) || prev.name || "", at: new Date().toISOString(),
          history: [...(prev.history || []).slice(-19), ...(prev.v !== v || prev.c !== str(b.c, 4000) ? [{ v: prev.v || "", c: prev.c || "", at: prev.at || null }] : [])].filter((h) => h.at) };
        await store("feedback").setJSON(p.id, fb);
        return json({ ok: true, item: fb[key] });
      }
      return err("לא נתמך", 405);
    }

    // ---------- דוח ציבורי ----------
    if (parts[0] === "public-report" && parts[1] && m === "GET") {
      const id = await store("rtokens").get(parts[1], { type: "json" });
      const r = id && (await store("reports").get(id, { type: "json" }));
      if (!r || r.hidden) return err("הדוח לא נמצא", 404);
      const client = r.clientId ? await store("clients").get(r.clientId, { type: "json" }) : null;
      return json({ title: r.title, dataNote: r.dataNote || "", slides: r.slides || [], clientName: client?.name || "", clientLogo: client?.logo || "" });
    }

    // ---------- כניסה ----------
    if (parts[0] === "login" && m === "POST") {
      const b = await body(req);
      const u = checkLogin(str(b.name, 80), str(b.password, 200));
      if (!u) return err("שם או סיסמה שגויים", 401);
      return json({ ok: true, name: u.name }, 200, { "set-cookie": sessionCookie(u.name) });
    }
    if (parts[0] === "logout") return json({ ok: true }, 200, { "set-cookie": clearCookie() });

    const user = currentUser(req);
    if (parts[0] === "me") return user ? json({ name: user }) : err("לא מחובר", 401);
    if (!user) return err("לא מחובר", 401);

    // ---------- מסמך הפקה כללי ----------
    if (parts[0] === "settings") {
      if (m === "GET") return json((await store("settings").get("agency", { type: "json" })) || {});
      if (m === "PUT") { const b = await body(req); const g = { ...b, guide: str(b.guide, 100000), updatedAt: new Date().toISOString(), updatedBy: user }; await store("settings").setJSON("agency", g); return json(g); }
    }

    // ---------- מילוי חכם ----------
    if (parts[0] === "autofill" && m === "POST") {
      const b = await body(req);
      const urls = [...new Set([...(Array.isArray(b.urls) ? b.urls : []), b.prodUrl, b.url].map((u) => str(u, 500).trim()).filter(Boolean))].slice(0, 8);
      const getFile = async (u) => process.env.DOC_MOCK
        ? { kind: /spreadsheets/.test(u) ? "sheet" : "doc", url: u, html: await fsMock.readFile(/spreadsheets/.test(u) && process.env.SHEET_MOCK ? process.env.SHEET_MOCK : process.env.DOC_MOCK, "utf8") }
        : await fetchGoogleFile(u);
      const files = await Promise.all(urls.map(getFile));
      const nameOf = (html) => (String(html).match(/<title>([^<]*)<\/title>/i)?.[1] || "").replace(/\s*-\s*Google (Docs|Sheets).*$/i, "").replace(/&amp;/g, "&").trim();
      files.forEach((f) => { f.name = nameOf(f.html); });
      const label = (f) => (f.kind === "sheet" ? "גוגל שיטס" : "גוגל דוקס") + (f.name ? ` – שם הקובץ: "${f.name}"` : "") + ` (${f.url})`;
      const text = [...files.map((f) => `${label(f)}:\n` + htmlToText(f.html)), b.text && "טקסט נוסף:\n" + str(b.text, 60000)].filter(Boolean).join("\n\n---\n\n");
      if (!text.trim()) return err("צריך קישור למסמך או טקסט");
      const client = b.clientId ? await store("clients").get(b.clientId, { type: "json" }) : null;
      const settings = await store("settings").get("agency", { type: "json" });
      const known = [client?.address && `כתובת: ${client.address}`, client?.parking && `חניה: ${client.parking}`, (client?.contacts || []).length && `אנשי קשר: ${client.contacts.map((c) => c.name).join(", ")}`, (settings?.people || []).length && `צוות קבוע: ${settings.people.map((x) => x.name).join(", ")}`].filter(Boolean).join("; ");
      // אם במסמכים אין רשימה ממוספרת (1. … 2. …) – Claude מחלץ את התוכן לפי הקונספט
      const docText = files.filter((f) => f.kind === "doc").map((f) => htmlToText(f.html)).join("\n");
      const needScripts = !b.general && !b.skipScripts && !looksLikeScripts(docText);
      const details = process.env.AI_MOCK ? JSON.parse(await fsMock.readFile(process.env.AI_MOCK, "utf8")) : await extractDetails(text, { clientName: client?.name, known, needScripts });
      if (!details.title) details.title = files.map((f) => f.name).find(Boolean) || "";
      return json({ docs: files.filter((f) => f.kind === "doc").map((f) => ({ url: f.url, html: f.html, name: f.name })), html: files.find((f) => f.kind === "doc")?.html || "", details });
    }

    // ---------- לקוחות ----------
    if (parts[0] === "clients") {
      const s = store("clients");
      if (m === "GET" && !parts[1]) return json((await all("clients")).sort((a, b) => a.name.localeCompare(b.name, "he")));
      if (m === "PUT" && parts[1]) {
        const b = await body(req);
        if (!str(b.name).trim()) return err("חסר שם לקוח");
        const prev = (await s.get(parts[1], { type: "json" })) || {};
        const c = { ...b, id: parts[1], name: str(b.name, 120).trim(), updatedAt: new Date().toISOString(), updatedBy: user, createdAt: prev.createdAt || new Date().toISOString() };
        await s.setJSON(c.id, c);
        return json(c);
      }
      if (m === "DELETE" && parts[1]) {
        const used = (await all("productions")).some((p) => p.clientId === parts[1]);
        if (used) return err("ללקוח יש הפקות. קודם מוחקים או מעבירים אותן.", 409);
        await s.delete(parts[1]);
        return json({ ok: true });
      }
    }

    // ---------- דוחות ----------
    if (parts[0] === "reports") {
      const s = store("reports");
      if (m === "GET" && !parts[1]) return json((await all("reports")).map((r) => ({ id: r.id, clientId: r.clientId, title: r.title, token: r.token, slug: r.slug, slides: (r.slides || []).length, updatedAt: r.updatedAt, hidden: !!r.hidden })).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))));
      if (m === "GET" && parts[1]) { const r = await s.get(parts[1], { type: "json" }); return r ? json(r) : err("לא נמצא", 404); }
      if (m === "POST" && parts[1] === "build") {
        const b = await body(req);
        const urls = (Array.isArray(b.urls) ? b.urls : []).map((u) => str(u, 500).trim()).filter(Boolean).slice(0, 8);
        const files = await Promise.all(urls.map((u) => fetchGoogleFile(u)));
        const text = [str(b.text, 60000), ...files.map((f) => (f.kind === "sheet" ? "גוגל שיטס" : "גוגל דוקס") + ":\n" + htmlToText(f.html))].filter(Boolean).join("\n\n---\n\n");
        if (!text.trim()) return err("צריך לכתוב את העיקרים או להדביק קישור");
        const client = b.clientId ? await store("clients").get(b.clientId, { type: "json" }) : null;
        const deck = process.env.DECK_MOCK ? JSON.parse(await fsMock.readFile(process.env.DECK_MOCK, "utf8")) : await extractDeck(text, { clientName: client?.name, kind: str(b.kind, 80) });
        return json(deck);
      }
      if (m === "POST" && !parts[1]) {
        const b = await body(req); const id = newId(); let token = newToken();
        while (await store("rtokens").get(token)) token = newToken();
        const r = { slides: [], ...b, id, token, slug: slugify(b.slug || b.title), createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), updatedBy: user };
        await s.setJSON(id, r); await store("rtokens").setJSON(token, id); return json(r, 201);
      }
      if (m === "PUT" && parts[1]) {
        const prev = await s.get(parts[1], { type: "json" }); if (!prev) return err("לא נמצא", 404);
        const b = await body(req);
        const r = { ...prev, ...b, id: prev.id, token: prev.token, slug: slugify(b.slug || prev.slug), createdAt: prev.createdAt, updatedAt: new Date().toISOString(), updatedBy: user };
        await s.setJSON(r.id, r); return json(r);
      }
      if (m === "DELETE" && parts[1]) { const r = await s.get(parts[1], { type: "json" }); if (r) { await store("rtokens").delete(r.token); await s.delete(r.id); } return json({ ok: true }); }
    }

    // ---------- הפקות ----------
    if (parts[0] === "productions") {
      const s = store("productions");
      if (m === "GET" && !parts[1]) {
        const list = await all("productions");
        const fbs = await Promise.all(list.map((p) => feedbackFor(p.id)));
        return json(list.map((p, i) => {
          const f = Object.values(fbs[i]);
          return { id: p.id, clientId: p.clientId, title: p.title, date: p.date, token: p.token, slug: p.slug, hidden: !!p.hidden,
            scriptsCount: (p.scripts || []).length, ok: f.filter((x) => x.v === "ok").length, cm: f.filter((x) => x.v === "cm").length,
            lastFeedback: f.map((x) => x.at).sort().pop() || null, updatedAt: p.updatedAt };
        }).sort((a, b) => String(b.date).localeCompare(String(a.date))));
      }
      if (m === "GET" && parts[1]) {
        const p = await s.get(parts[1], { type: "json" });
        return p ? json({ ...p, feedback: await feedbackFor(p.id) }) : err("לא נמצא", 404);
      }
      if (m === "POST" && !parts[1]) {
        const b = await body(req);
        const id = newId();
        let token = newToken();
        while (await store("tokens").get(token)) token = newToken();
        const p = { scripts: [], schedule: [], people: [], props: [], dress: [], facts: [], keys: [], links: [], ...b,
          id, token, slug: slugify(b.slug || b.title), createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), updatedBy: user };
        await s.setJSON(id, p);
        await store("tokens").setJSON(token, id);
        return json(p, 201);
      }
      if (m === "PUT" && parts[1]) {
        const prev = await s.get(parts[1], { type: "json" });
        if (!prev) return err("לא נמצא", 404);
        const b = await body(req);
        delete b.feedback;
        const p = { ...prev, ...b, id: prev.id, token: prev.token, slug: slugify(b.slug || prev.slug), createdAt: prev.createdAt, updatedAt: new Date().toISOString(), updatedBy: user };
        await s.setJSON(p.id, p);
        return json(p);
      }
      if (m === "DELETE" && parts[1]) {
        const p = await s.get(parts[1], { type: "json" });
        if (p) { await store("tokens").delete(p.token); await store("feedback").delete(p.id); await s.delete(p.id); }
        return json({ ok: true });
      }
      if (m === "POST" && parts[2] === "duplicate") {
        const src = await s.get(parts[1], { type: "json" });
        if (!src) return err("לא נמצא", 404);
        const { id, token, createdAt, updatedAt, ...rest } = src;
        const nid = newId(); let nt = newToken();
        while (await store("tokens").get(nt)) nt = newToken();
        const p = { ...rest, title: src.title + " (עותק)", id: nid, token: nt, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), updatedBy: user };
        await s.setJSON(nid, p); await store("tokens").setJSON(nt, nid);
        return json(p, 201);
      }
    }
    return err("לא נמצא", 404);
  } catch (e) {
    console.error(e);
    return err(e.status ? e.message : "שגיאה בשרת", e.status || 500);
  }
};

export const config = { path: "/api/*" };
