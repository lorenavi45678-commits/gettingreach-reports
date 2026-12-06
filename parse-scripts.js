// פירוק מסמך תסריטים שהודבק מגוגל דוקס לרשימת תסריטים מסודרת
// כל תסריט: { n, title, blocks:[{type:'h'|'p'|'intro'|'disclaimer', text}], teasers:[], notes:[] }
window.parseScripts = function (html, plain) {
  const paras = [];
  if (html && /<\w/.test(html)) {
    const doc = new DOMParser().parseFromString(html, "text/html");
    const isBoldNode = (node, block) => {
      for (let el = node.parentElement; el && el !== block.parentElement; el = el.parentElement) {
        const fw = (el.style && el.style.fontWeight) || "";
        if (fw === "normal" || fw === "400") return false;
        if (fw === "bold" || parseInt(fw, 10) >= 600) return true;
        if (el.tagName === "STRONG") return true;
        if (el.tagName === "B" && !fw) return true;
      }
      return false;
    };
    doc.body.querySelectorAll("p,h1,h2,h3,h4,h5,h6,li").forEach((el) => {
      if (el.querySelector("p,li")) return; // רק בלוקים פנימיים
      const text = el.textContent.replace(/\s+/g, " ").trim();
      if (!text) return;
      const walker = doc.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      let any = false, allB = true, someB = false, n;
      while ((n = walker.nextNode())) {
        if (!n.textContent.trim()) continue;
        any = true;
        const b = isBoldNode(n, el);
        allB = allB && b; someB = someB || b;
      }
      paras.push({ text, heading: /^H[1-6]$/.test(el.tagName), bold: any && allB, someBold: someB });
    });
  } else {
    String(plain || "").split(/\n+/).forEach((l) => {
      const raw = l.trim();
      const heading = /^#{1,6}\s/.test(raw);
      const core = raw.replace(/^#{1,6}\s+/, "").replace(/\\/g, "");
      const bold = /^\*\*[^*].*\*\*:?$/.test(core);
      const someBold = /\*\*/.test(core);
      const text = core.replace(/\*\*/g, "").replace(/^\*|\*$/g, "").replace(/^(\d+[.)])\s*#+\s*/, "$1 ").replace(/^#+\s*/, "").trim();
      if (text) paras.push({ text, heading, bold, someBold });
    });
  }

  const scripts = [];
  let cur = null, mode = "body";
  for (const p of paras) {
    const t = p.text.replace(/^[#*\s]+|[*\s]+$/g, "");
    const next = scripts.length + 1;
    const m = t.match(new RegExp("^" + next + "[.)]\\s*(.+)"));
    const isTitle = (m && (p.heading || p.bold || t.length < 140)) || (!scripts.length && p.heading && t.length < 160);
    if (isTitle) {
      cur = { n: next, title: (m ? m[1] : t).trim(), blocks: [], teasers: [], notes: [] };
      scripts.push(cur); mode = "body"; continue;
    }
    if (!cur) continue;
    if (/^(טיזר|טיזרים)\s*\d*\s*:?$/.test(t)) { mode = "teaser"; continue; }
    if (mode === "teaser") { cur.teasers.push(t.replace(/^\d+[.)]\s*/, "")); continue; }
    if (/^\(.*\)$/.test(t)) { cur.notes.push(t.replace(/^\(|\)$/g, "").replace(/\.+$/, "").trim()); continue; }
    const head = p.heading || (p.bold && t.length < 90) || (t.length < 60 && /\?$/.test(t) && p.someBold);
    if (head) { cur.blocks.push({ type: "h", text: t.replace(/:$/, "") }); continue; }
    let type = "p";
    if (t.includes("למטרות ידע")) type = "disclaimer";
    else if (/^אנחנו\s/.test(t) && cur.blocks.filter((b) => b.type === "h").length === 0) type = "intro";
    cur.blocks.push({ type, text: t });
  }
  return scripts;
};
