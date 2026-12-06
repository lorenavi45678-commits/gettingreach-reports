# מערכת ההפקות של Getting Reach

אתר שמנהל לקוחות והפקות ויוצר לכל הפקה דף ממותג ללקוח (יום צילום + תסריטים לאישור).

## מה יש בפנים
- `public/admin.html`: אזור הניהול (כתובת: `/admin`)
- `public/client.html`: הדף שהלקוח רואה (כתובת: `/p/<קוד>/<שם>`)
- `public/parse-scripts.js`: מפרק תסריטים שמודבקים מגוגל דוקס
- `netlify/functions/api.mjs`: השרת (לקוחות, הפקות, כניסה, הערות לקוח)
- `netlify/functions/page.mjs`: מגיש את דף הלקוח עם תצוגה מקדימה לוואטסאפ
- המידע נשמר ב־Netlify Blobs (כלול בחשבון Netlify, בלי שירות נוסף)

## הגדרות באתר ב־Netlify (Site configuration → Environment variables)
- `ADMIN_USERS` = `לורן:סיסמה-חזקה,משרד:סיסמה-חזקה-אחרת`
- `SESSION_SECRET` = מחרוזת אקראית ארוכה (לפחות 32 תווים)
- `ANTHROPIC_API_KEY` = המפתח מ־console.anthropic.com (למילוי האוטומטי)

## חיבור הכתובת reports.gettingreach.agency
1. ב־Netlify: Domain management → Add a domain → `reports.gettingreach.agency`
2. בניהול הדומיין (Google Workspace / Squarespace Domains): רשומת CNAME
   - שם: `reports`
   - ערך: הכתובת של האתר ב־Netlify (למשל `gettingreach-reports.netlify.app`)
3. Netlify מנפיק אבטחת HTTPS לבד תוך כמה דקות.

## בדיקה מקומית
```
npm install
node dev-server.mjs   # http://localhost:8888/admin  (לורן / test1)
```
