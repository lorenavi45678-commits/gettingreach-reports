// אחסון: Netlify Blobs באוויר, תיקייה מקומית בבדיקות (LOCAL_STORE)
import { getStore } from "@netlify/blobs";
import fs from "node:fs/promises";
import path from "node:path";

const fileStore = (dir) => ({
  async get(key, opts = {}) {
    try {
      const s = await fs.readFile(path.join(dir, encodeURIComponent(key)), "utf8");
      return opts.type === "json" ? JSON.parse(s) : s;
    } catch { return null; }
  },
  async setJSON(key, val) {
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, encodeURIComponent(key)), JSON.stringify(val));
  },
  async delete(key) { try { await fs.unlink(path.join(dir, encodeURIComponent(key))); } catch {} },
  async list() {
    try { return { blobs: (await fs.readdir(dir)).map((f) => ({ key: decodeURIComponent(f) })) }; }
    catch { return { blobs: [] }; }
  }
});

export const store = (name) =>
  process.env.LOCAL_STORE ? fileStore(path.join(process.env.LOCAL_STORE, name)) : getStore({ name, consistency: "strong" });

export async function all(name) {
  const s = store(name);
  const { blobs } = await s.list();
  const items = await Promise.all(blobs.map((b) => s.get(b.key, { type: "json" })));
  return items.filter(Boolean);
}
