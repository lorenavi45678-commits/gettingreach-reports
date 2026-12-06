// כניסה לאזור הניהול: משתמשים וסיסמאות מוגדרים במשתני סביבה
// ADMIN_USERS="לורן:סיסמה1,משרד:סיסמה2"   SESSION_SECRET="מחרוזת ארוכה אקראית"
import crypto from "node:crypto";

const COOKIE = "gr_session";
const DAYS = 30;

const secret = () => {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 16) throw new Error("SESSION_SECRET חסר או קצר מדי");
  return s;
};
const sign = (v) => crypto.createHmac("sha256", secret()).update(v).digest("base64url");

export function users() {
  return (process.env.ADMIN_USERS || "")
    .split(",").map((p) => p.trim()).filter(Boolean)
    .map((p) => { const i = p.indexOf(":"); return { name: p.slice(0, i).trim(), password: p.slice(i + 1) }; })
    .filter((u) => u.name && u.password);
}

const safeEq = (a, b) => {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

export function checkLogin(name, password) {
  return users().find((u) => u.name === name && safeEq(u.password, password)) || null;
}

export function sessionCookie(name) {
  const exp = Date.now() + DAYS * 864e5;
  const payload = Buffer.from(JSON.stringify({ n: name, e: exp })).toString("base64url");
  return `${COOKIE}=${payload}.${sign(payload)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${DAYS * 86400}`;
}
export const clearCookie = () => `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;

export function currentUser(req) {
  const raw = (req.headers.get("cookie") || "").split(";").map((c) => c.trim()).find((c) => c.startsWith(COOKIE + "="));
  if (!raw) return null;
  const [payload, sig] = raw.slice(COOKIE.length + 1).split(".");
  if (!payload || !sig || !safeEq(sign(payload), sig)) return null;
  try {
    const { n, e } = JSON.parse(Buffer.from(payload, "base64url").toString());
    if (Date.now() > e) return null;
    return users().some((u) => u.name === n) ? n : null;
  } catch { return null; }
}
