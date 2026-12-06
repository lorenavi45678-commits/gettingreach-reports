// מסדר את הקבצים לתיקיות לפני הבנייה ב-Netlify (הקבצים הועלו לגיטהאב בתיקייה אחת)
import fs from "node:fs";
const move = (f, dir) => { fs.mkdirSync(dir, { recursive: true }); if (fs.existsSync(f)) fs.copyFileSync(f, `${dir}/${f}`); };
["api.mjs", "page.mjs", "deckpage.mjs"].forEach(f => move(f, "netlify/functions"));
["store.mjs", "auth.mjs", "ai.mjs"].forEach(f => move(f, "lib"));
["admin.html", "client.html", "deck.html", "parse-scripts.js", "og.jpg"].forEach(f => move(f, "public"));
move("logo.jpg", "public/assets");
console.log("setup done");
