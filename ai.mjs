// מילוי חכם: קריאת מסמך גוגל + חילוץ פרטי ההפקה בעזרת Claude
// דורש משתנה סביבה ANTHROPIC_API_KEY (ואופציונלי ANTHROPIC_MODEL)

const MODEL = () => process.env.ANTHROPIC_MODEL || "claude-sonnet-5-5";

export function docIdFromUrl(url) {
  const m = String(url || "").match(/docs\.google\.com\/document\/(?:u\/\d+\/)?d\/([a-zA-Z0-9_-]{20,})/);
  return m ? m[1] : null;
}

export function sheetFromUrl(url) {
  const m = String(url || "").match(/docs\.google\.com\/spreadsheets\/(?:u\/\d+\/)?d\/([a-zA-Z0-9_-]{20,})/);
  if (!m) return null;
  const g = String(url).match(/[#&?]gid=(\d+)/);
  return { id: m[1], gid: g ? g[1] : null };
}

const notShared = () => Object.assign(new Error("לא הצלחתי לפתוח את הקובץ. בשיתוף שלו צריך לבחור: כל מי שיש לו את הקישור – צופה."), { status: 422 });

// גוגל שיטס: כל הגיליונות כטבלאות HTML
export async function fetchGoogleSheet(url) {
  const sh = sheetFromUrl(url);
  if (!sh) throw Object.assign(new Error("זה לא נראה כמו קישור לגוגל שיטס"), { status: 400 });
  let r = await fetch(`https://docs.google.com/spreadsheets/d/${sh.id}/htmlview`, { redirect: "follow" });
  if (r.ok && !/accounts\.google\.com|ServiceLogin/.test(r.url)) {
    const html = await r.text();
    if (/<table/i.test(html)) return html;
  }
  r = await fetch(`https://docs.google.com/spreadsheets/d/${sh.id}/export?format=csv${sh.gid ? "&gid=" + sh.gid : ""}`, { redirect: "follow" });
  if (!r.ok || /accounts\.google\.com|ServiceLogin/.test(r.url) || /text\/html/.test(r.headers.get("content-type") || "")) throw notShared();
  const csv = await r.text();
  const esc = (t) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  return "<table>" + csv.split(/\r?\n/).map((line) => "<tr>" + line.split(",").map((c) => `<td>${esc(c.replace(/^"|"$/g, ""))}</td>`).join("") + "</tr>").join("") + "</table>";
}

// קישור כלשהו: דוקס או שיטס
export async function fetchGoogleFile(url) {
  if (sheetFromUrl(url)) return { kind: "sheet", url, html: await fetchGoogleSheet(url) };
  if (docIdFromUrl(url)) return { kind: "doc", url, html: await fetchGoogleDoc(url) };
  throw Object.assign(new Error("אפשר להדביק רק קישורים לגוגל דוקס או לגוגל שיטס"), { status: 400 });
}

export async function fetchGoogleDoc(url) {
  const id = docIdFromUrl(url);
  if (!id) throw Object.assign(new Error("זה לא נראה כמו קישור למסמך גוגל דוקס"), { status: 400 });
  const r = await fetch(`https://docs.google.com/document/d/${id}/export?format=html`, { redirect: "follow" });
  const ct = r.headers.get("content-type") || "";
  if (!r.ok || /accounts\.google\.com|ServiceLogin/.test(r.url) || !ct.includes("text/html")) {
    throw Object.assign(new Error("לא הצלחתי לפתוח את המסמך. בשיתוף של המסמך צריך לבחור: כל מי שיש לו את הקישור – צופה."), { status: 422 });
  }
  const html = await r.text();
  if (/<title>[^<]*(Sign in|כניסה)/i.test(html)) throw Object.assign(new Error("המסמך לא משותף. בשיתוף: כל מי שיש לו את הקישור – צופה."), { status: 422 });
  return html;
}

export function htmlToText(html) {
  return String(html)
    .replace(/<style[\s\S]*?<\/style>/gi, "").replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<(br|\/p|\/h[1-6]|\/li|\/tr|\/div)[^>]*>/gi, "\n").replace(/<\/t[dh]>/gi, " | ")
    .replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();
}

export const TOOL = {
  name: "fill_production",
  description: "ממלא את פרטי ההפקה שנמצאו בטקסט. רק מה שכתוב בטקסט – בלי להמציא.",
  input_schema: {
    type: "object",
    properties: {
      title: { type: "string", description: "שם ההפקה לפי שם הקובץ ותוכנו (למשל שם הקובץ 'הפקת יוטיוב#9 | דצמבר 2026' → 'הפקת יוטיוב #9'). לא להמציא ולא להעתיק שם מהפקה אחרת" },
      date: { type: "string", description: "תאריך יום הצילום בפורמט YYYY-MM-DD, או ריק" },
      location: { type: "string" },
      keys: { type: "array", description: "עד 4 נתונים בולטים לראש הדף (שעת הגעה, תחילת צילום, מספר סרטונים, זמן מסירה)", items: { type: "object", properties: { v: { type: "string" }, l: { type: "string" } }, required: ["v", "l"] } },
      schedule: { type: "array", items: { type: "object", properties: {
        from: { type: "string", description: "HH:MM" }, to: { type: "string", description: "HH:MM או ריק" }, title: { type: "string" },
        kind: { type: "string", enum: ["video", "broll", "setup", "break", "other"] }, where: { type: "string" }, who: { type: "string" }, note: { type: "string" },
        scripts: { type: "string", description: "מספרי התסריטים שמצולמים במשבצת הזו, למשל '1-3' או '4,6'. ריק אם לא ידוע" } }, required: ["from", "title", "kind"] } },
      people: { type: "array", items: { type: "object", properties: { role: { type: "string" }, name: { type: "string" }, phone: { type: "string" } }, required: ["name"] } },
      dress: { type: "array", description: "כרטיסי לבוש. items = דגשים מופרדים בשורה חדשה. no=true לכרטיס של דברים להימנע מהם", items: { type: "object", properties: { title: { type: "string" }, items: { type: "string" }, no: { type: "boolean" } }, required: ["title", "items"] } },
      props: { type: "array", items: { type: "object", properties: { item: { type: "string" }, qty: { type: "string" }, owner: { type: "string", enum: ["client", "prod"] }, note: { type: "string" } }, required: ["item", "owner"] } },
      facts: { type: "array", description: "פרטים נוספים: פורמט, חניה, תהליך אישור, דדליין וכו׳", items: { type: "object", properties: { k: { type: "string" }, v: { type: "string" } }, required: ["k", "v"] } },
      links: { type: "array", items: { type: "object", properties: { label: { type: "string" }, url: { type: "string" } }, required: ["label", "url"] } },
      scriptNotes: { type: "array", description: "דגשי הפקה לתסריט מסוים (לבוש, לוקיישן, אביזר) לפי מספר התסריט", items: { type: "object", properties: { n: { type: "integer" }, note: { type: "string" } }, required: ["n", "note"] } },
      contentLabel: { type: "string", description: "איך לקרוא לפריטי התוכן לאישור בלשון רבים לפי הקונספט: 'תסריטים', 'שאלות', 'סרטונים', 'נושאים'…" },
      itemLabel: { type: "string", description: "אותו דבר ביחיד: 'תסריט', 'שאלה', 'סרטון'…" },
      scripts: { type: "array", description: "רק אם התבקש: פריטי התוכן לאישור (תסריטים, שאלות לראיון, רעיונות לסרטונים – לפי הקונספט), ממוספרים לפי הסדר. התסריטים המלאים מתוך הטקסט, מילה במילה. blocks: פסקאות לפי הסדר (type 'h' לכותרת ביניים, 'p' לטקסט)", items: { type: "object", properties: {
        n: { type: "integer" }, title: { type: "string" }, blocks: { type: "array", items: { type: "object", properties: { type: { type: "string", enum: ["h", "p"] }, text: { type: "string" } }, required: ["type", "text"] } },
        teasers: { type: "array", items: { type: "string" } }, notes: { type: "array", items: { type: "string" } } }, required: ["n", "title", "blocks"] } },
      missing: { type: "array", description: "פרטים חשובים ליום צילום שלא נמצאו בטקסט (בעברית, קצר)", items: { type: "string" } }
    },
    required: ["title", "date", "schedule", "people", "dress", "props", "facts", "keys", "missing"]
  }
};

export async function extractDetails(text, ctx = {}) {
  if (!process.env.ANTHROPIC_API_KEY) throw Object.assign(new Error("המילוי החכם עוד לא הופעל: חסר מפתח ANTHROPIC_API_KEY בהגדרות האתר"), { status: 503 });
  const today = new Date().toISOString().slice(0, 10);
  const system = `את/ה עוזר/ת הפקה בסוכנות וידאו ישראלית (Getting Reach). קוראים מסמך תסריטים, מייל או הערות, וממלאים את פרטי יום הצילום בכלי fill_production.
כללים:
- רק מידע שכתוב בטקסט. לא ממציאים שמות, טלפונים, שעות או אביזרים. אם משהו לא כתוב – משאירים ריק ומציינים ב-missing.
- הכל בעברית, בניסוח קצר וברור ללקוח.
- תאריך: היום ${today}. תאריך בלי שנה = המופע הקרוב הבא שלו.
- לו״ז: אם כתוב רק "צילומים 09:00–15:00" זו שורה אחת. הקמה/הגעה = setup, הפסקה = break.
- אביזרים שהלקוח מביא/מכין = client, ציוד צילום/הפקה = prod.
- דגשים שקשורים לתסריט מסוים (למשל "בסרטון 15 חולצה מכופתרת") – ב-scriptNotes, וגם בכרטיס לבוש אם זה לבוש.
- טבלאות מגוגל שיטס מגיעות כשורות עם "|" בין העמודות – קוראים לפי כותרות העמודות.
- contentLabel/itemLabel תמיד לפי מה שבאמת מצלמים (למשל ראיון = שאלות).
- בלו״ז: אם ידוע אילו סרטונים/תסריטים מצולמים בכל משבצת – למלא scripts (למשל "1-3").
${ctx.needScripts ? "- התוכן לאישור לא הגיע בפורמט ממוספר: למלא את scripts לפי הקונספט של ההפקה – תסריטים, שאלות לראיון/פודקאסט, רעיונות לסרטונים או כל מבנה אחר. כל פריט: title קצר וברור, blocks עם הטקסט מילה במילה (בלי לקצר ובלי לשכתב). שאלות בלי טקסט נוסף – title הוא השאלה ו-blocks ריק. במסמך שאלות לראיון שמחולק לחלקים (שאלות קבועות, לפי מחלקות, השלמת משפטים…) – כל פריט = חלק ראשי במסמך: title = שם החלק, blocks = תתי-הכותרות כ-'h' וכל שאלה/שורה כ-'p' מילה במילה. הנחיות כלליות למראיין (דגשים, הערה להפקה) – פריט ראשון בשם 'דגשים לריאיון'." : "- לא להעתיק את טקסט התסריטים עצמם – הם נקלטים בנפרד (scripts נשאר ריק)."}`;
  const user = `${ctx.clientName ? `לקוח: ${ctx.clientName}\n` : ""}${ctx.known ? `ידוע מתיק הלקוח (לא צריך לחזור עליו): ${ctx.known}\n` : ""}\nהטקסט:\n"""\n${String(text).slice(0, 120000)}\n"""`;
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": process.env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({ model: MODEL(), max_tokens: ctx.needScripts ? 32000 : 6000, system, tools: [TOOL], tool_choice: { type: "tool", name: TOOL.name }, messages: [{ role: "user", content: user }] })
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    console.error("anthropic", r.status, JSON.stringify(data).slice(0, 500));
    throw Object.assign(new Error(r.status === 401 ? "מפתח ה-API של Claude לא תקין" : r.status === 429 ? "יותר מדי בקשות – נסו שוב בעוד דקה" : "המילוי החכם נכשל – נסו שוב"), { status: 502 });
  }
  const use = (data.content || []).find((c) => c.type === "tool_use");
  if (!use) throw Object.assign(new Error("לא התקבלה תשובה מסודרת – נסו שוב"), { status: 502 });
  return use.input;
}


// ---------- מצגת סיכום ללקוח ----------
export const DECK_TOOL = {
  name: "build_deck",
  description: "בונה מצגת סיכום ללקוח מהעיקרים שנכתבו. רק מידע שנמסר – בלי להמציא מספרים.",
  input_schema: {
    type: "object",
    properties: {
      title: { type: "string", description: "שם הדוח, למשל 'סיכום 2026 ותוכנית 2027'" },
      dataNote: { type: "string", description: "שורת תחתית קצרה, למשל 'הנתונים נכונים ל-30.11.2026'" },
      missing: { type: "array", items: { type: "string" }, description: "נתונים שכדאי להוסיף כדי לחזק את המצגת" },
      slides: { type: "array", items: { type: "object", properties: {
        type: { type: "string", enum: ["cover", "section", "kpis", "chart", "bars", "list", "columns", "statement", "media", "stats", "closing"] },
        social: { type: "boolean", description: "שקף בחלק של הרשתות החברתיות (עיצוב כהה עם אימוג׳ים מרחפים)" },
        bigLabel: { type: "string", description: "stats: מה המספר הענק (למשל 'צפיות ב-60 סרטונים')" },
        kicker: { type: "string", description: "תווית קטנה: 'השנה שהייתה · צמיחה', '2027 · היעדים'" },
        title: { type: "string", description: "כותרת שהיא תובנה, עם המספר החשוב בתוכה" },
        accent: { type: "string", description: "חלק מתוך title שיודגש בצבע (בדרך כלל המספר)" },
        text: { type: "string" }, footnote: { type: "string" },
        big: { type: "string", description: "statement: המספר הענק" },
        items: { type: "array", items: { type: "object", properties: {
          v: { type: "string" }, l: { type: "string" }, sub: { type: "string" }, accent: { type: "boolean" },
          label: { type: "string" }, value: { type: "number" }, display: { type: "string" },
          title: { type: "string" }, text: { type: "string" }, when: { type: "string" },
          metric: { type: "string" }, note: { type: "string" }, url: { type: "string" }, icon: { type: "string", enum: ["like", "comment", "save", "share", "follow", "view", "play"] } } } },
        cols: { type: "array", items: { type: "object", properties: { title: { type: "string" }, tone: { type: "string", enum: ["good", "bad", "neutral"] }, items: { type: "array", items: { type: "string" } } } } },
        chartType: { type: "string", enum: ["line", "bar"] }, seriesLabel: { type: "string" },
        labels: { type: "array", items: { type: "string" } }, values: { type: "array", items: { type: "number" } },
        prefix: { type: "string" }, suffix: { type: "string" }, highlightIndex: { type: "integer" }, numbered: { type: "boolean" }
      }, required: ["type"] } }
    },
    required: ["title", "slides"]
  }
};

export const DECK_GUIDE = `בונים מצגת סיכום ללקוח של סוכנות התוכן Getting Reach (בסגנון פגישה שנתית: "מה השגנו, מה למדנו, לאן ממשיכים").
מבנה מומלץ (רק חלקים שיש להם תוכן):
1. cover – שם הלקוח, שם הדוח (accent על החלק של השנה הבאה), שורת הסבר, ו-footnote עם תאריך הנתונים.
2. kpis – "התמונה הכללית": 3–5 מספרים גדולים (v = המספר עם יחידות, l = מה הוא). הכותרת = המשפט שמסכם את השנה, עם המספר המרכזי ב-accent.
3. chart – מגמה לפי חודשים/רבעונים (labels + values כמספרים, prefix "₪" או suffix "%"), כותרת שאומרת מה רואים.
4. bars – השוואה בין ערוצים/קמפיינים/סרטונים (label, value מספר, display טקסט מוצג).
5. media – הסרטונים/הקריאייטיבים המובילים (title, metric, note למה עבד, url אם יש).
6. columns – "מה עבד / מה פחות" (tone good/bad).
7. list – "מה למדנו" (3 מסקנות, title + text).
8. section – מעבר ל"השנה הבאה".
9. statement או kpis – היעד לשנה הבאה (big = המספר).
10. list – עמודי התווך / כיווני עבודה; bars או kpis – תקציב מוצע.
11. list עם when – "הצעדים הבאים" (מתי + מה).
12. closing – תודה / משפט סיום.
חלק רשתות חברתיות (אם יש נתוני אורגני/טיקטוק/אינסטגרם): פותחים ב-section עם social=true ("עכשיו עוברים ל…"), ואז שקפים עם social=true: stats (big = סך הצפיות, bigLabel, items = לייקים/תגובות/שמירות/שיתופים/עוקבים עם icon מתאים), media לסרטונים המובילים, list לתובנות לשנה הבאה. כל שקף בחלק הזה מסומן social=true.
כללים: עברית, משפטים קצרים וחדים. כל כותרת היא תובנה ולא שם נושא ("מיולי העלות לליד יורדת" ולא "עלות לליד"). לא ממציאים מספרים, שמות או קישורים – מה שחסר ב-missing. kicker בפורמט "<חלק> · <נושא>".`;

export async function extractDeck(text, ctx = {}) {
  if (!process.env.ANTHROPIC_API_KEY) throw Object.assign(new Error("חסר מפתח ANTHROPIC_API_KEY בהגדרות האתר"), { status: 503 });
  const today = new Date().toISOString().slice(0, 10);
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": process.env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({ model: MODEL(), max_tokens: 12000, system: DECK_GUIDE + `\nהיום ${today}.`, tools: [DECK_TOOL], tool_choice: { type: "tool", name: DECK_TOOL.name },
      messages: [{ role: "user", content: `לקוח: ${ctx.clientName || ""}\nסוג הדוח: ${ctx.kind || "סיכום שנתי"}\n\nהעיקרים והחומרים:\n"""\n${String(text).slice(0, 120000)}\n"""` }] })
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) { console.error("anthropic deck", r.status, JSON.stringify(data).slice(0, 400)); throw Object.assign(new Error(r.status === 401 ? "מפתח ה-API של Claude לא תקין" : "בניית המצגת נכשלה – נסו שוב"), { status: 502 }); }
  const use = (data.content || []).find((c) => c.type === "tool_use");
  if (!use) throw Object.assign(new Error("לא התקבלה מצגת – נסו שוב"), { status: 502 });
  return use.input;
}
