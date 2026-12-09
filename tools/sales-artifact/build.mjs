// Builds a working copy of the CRM's sales pages as a claude.ai artifact (8 Dec 2026, owner: "one for Sameer, one for
// Faize, working end to end"): the CRM's own React components, with a built-in stand-in for the backend
// (mock-api.ts) answering from .local/artifacts/sales-snapshot.json (snapshot.py).
//
//   node tools/sales-artifact/build.mjs sameer          -> .local/artifacts/sameer/   (the Sales Head's whole sales CRM)
//   node tools/sales-artifact/build.mjs "Agha Faize"    -> .local/artifacts/agha-faize/ (that sales manager's own page)
//
// A sales manager's copy holds only their own leads (with their Pipeline disposition), money, calendar and incentive.
//   node tools/sales-artifact/build.mjs "Ankul Sama" --months 6   -> .local/artifacts/ankul-sama-6m/ (the last six months only)
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "../..");
const who = process.argv[2];
const salesConfig = JSON.parse(readFileSync(new URL("../../backend/sales_sheet.json", import.meta.url), "utf8"));
// --months 6: only the leads given in the last six months (this month and the five before), and their money, calendar and incentive.
const mi = process.argv.indexOf("--months");
const months = mi > 0 ? Number(process.argv[mi + 1]) : 0;
if (!who) throw new Error('Name the copy: "sameer" or a sales manager\'s tab, e.g. "Agha Faize".');
const head = who.toLowerCase() === "sameer";
const persona = head ? { kind: "head" } : { kind: "sm", sm: who };
const slug = (head ? "sameer" : who.toLowerCase().replace(/[^a-z0-9]+/g, "-")) + (months ? `-${months}m` : "");
const OUT = join(ROOT, ".local/artifacts", slug);
mkdirSync(OUT, { recursive: true });

// ---------- the data, cut to what this person may see ----------
const snap = JSON.parse(readFileSync(join(ROOT, ".local/artifacts/sales-snapshot.json"), "utf8"));
for (const k of ["quote", "plan", "closure"]) Object.assign(snap[k], { dealId: null, client: null, title: null, owner: null, values: {}, saved: null, answers: {} });
if (!head) {
  const s = snap.sheet;
  if (!s.rows[who]) throw new Error(`No sales manager tab "${who}" in the snapshot.`);
  const deals = new Set(s.rows[who].map((x) => x.dealId));
  s.rows = { [who]: s.rows[who] };
  s.smIds = { [who]: s.smIds[who] };
  s.targets = { [who]: s.targets[who] || {} };
  s.achieved = { [who]: s.achieved[who] || {} };
  s.edits = {};
  snap.money = Object.fromEntries(Object.entries(snap.money).filter(([d]) => deals.has(d)));
  snap.pi = Object.fromEntries(Object.entries(snap.pi).filter(([k]) => deals.has(k.split("|")[0])));
  snap.calendar = { [who]: snap.calendar[who] };
  snap.incentive = Object.fromEntries(Object.entries(snap.incentive).filter(([k]) => k.split("|")[1] === who));
  snap.columnValues = Object.fromEntries(Object.entries(snap.columnValues || {}).filter(([d]) => deals.has(d)));
  snap.layout = { styles: [], dxfs: [], tabs: [] }; // the Master Sheet's layout (team names, Google's figures) is not on their page
}
if (months) {
  const d = new Date(snap.built + "T00:00:00");
  const since = new Date(d.getFullYear(), d.getMonth() - (months - 1), 1).toLocaleDateString("en-CA");
  const keep = new Set();
  for (const [sm, rows] of Object.entries(snap.sheet.rows)) {
    snap.sheet.rows[sm] = rows.filter((x) => (x.Date_Given || "") >= since);
    snap.sheet.rows[sm].forEach((x) => keep.add(x.dealId));
  }
  snap.money = Object.fromEntries(Object.entries(snap.money).filter(([k]) => keep.has(k)));
  snap.columnValues = Object.fromEntries(Object.entries(snap.columnValues || {}).filter(([d]) => keep.has(d)));
  snap.pi = Object.fromEntries(Object.entries(snap.pi).filter(([k]) => keep.has(k.split("|")[0])));
  for (const c of Object.values(snap.calendar)) {
    if (!c) continue;
    c.followUps = c.followUps.filter((x) => keep.has(x.dealId));
    c.calls = c.calls.filter((x) => keep.has(x.dealId));
    c.events = c.events.filter((x) => (x.at || "") >= since);
  }
  const ym = since.slice(0, 7);
  snap.incentive = Object.fromEntries(Object.entries(snap.incentive).filter(([k]) => k.slice(0, 7) >= ym));
  snap.since = since;
}
writeFileSync(join(OUT, "data.json"), JSON.stringify(snap));

// ---------- the app: the CRM's components, Next.js swapped for small stand-ins ----------
const shim = (p) => join(HERE, "shims", p);
const ALIAS = {
  "next/link": shim("next-link.tsx"), "next/navigation": shim("next-navigation.ts"),
  "@/hooks/use-realtime": shim("noop.ts"), "@/hooks/use-idle-session": shim("noop.ts"),
  "@/components/layout/notification-bell": shim("notification-bell.tsx"), "@/components/layout/profile-menu": shim("profile-menu.tsx"),
};
const dataUri = (file, type) => `data:${type};base64,${readFileSync(join(ROOT, "public", file)).toString("base64")}`;
await build({
  entryPoints: [join(HERE, "main.tsx")], bundle: true, minify: true, format: "iife", target: "es2020", jsx: "automatic",
  outfile: join(OUT, "app.js"), tsconfig: join(ROOT, "tsconfig.json"), legalComments: "none", logLevel: "warning",
  define: { "process.env.NODE_ENV": '"production"', "process.env.NEXT_PUBLIC_SOCKET_URL": "undefined", __PERSONA__: JSON.stringify(persona),
    // The sales config's own settings the pages read (colours), so a copy built from an older snapshot still follows them.
    __CONFIG__: JSON.stringify({ colourOverrides: Object.fromEntries(Object.entries(salesConfig.colourOverrides || {}).filter(([k]) => !k.startsWith("_"))) }) },
  plugins: [{ name: "alias", setup(b) { b.onResolve({ filter: /^(next\/link|next\/navigation|@\/hooks\/use-realtime|@\/hooks\/use-idle-session|@\/components\/layout\/(notification-bell|profile-menu))$/ }, (a) => ({ path: ALIAS[a.path] })); } }],
});
let js = readFileSync(join(OUT, "app.js"), "utf8").replaceAll("/brand/sunrooof-logo-white.png", dataUri("brand/sunrooof-logo-white.png", "image/png"));
writeFileSync(join(OUT, "app.js"), js);

// ---------- styles: Tailwind over the CRM's own CSS, plus the component CSS esbuild collected ----------
execFileSync(join(ROOT, "node_modules/.bin/tailwindcss"), ["-c", join(ROOT, "tailwind.config.ts"), "-i", join(ROOT, "src/app/globals.css"), "-o", join(OUT, "tw.css"), "--minify"], { cwd: ROOT, stdio: "pipe" });
const css = readFileSync(join(OUT, "tw.css"), "utf8").replaceAll('url("/brand/sunroom.webp")', `url("${dataUri("brand/sunroom.webp", "image/webp")}")`).replaceAll("url(/brand/sunroom.webp)", `url(${dataUri("brand/sunroom.webp", "image/webp")})`)
  + "\n" + readFileSync(join(OUT, "app.css"), "utf8");
writeFileSync(join(OUT, "app.css"), css);

// ---------- the page ----------
const title = head ? "Sameer · Sunrooof sales" : `${who} · Sunrooof sales`;
const about = head
  ? "A working copy of the Sunrooof sales CRM for the Sales Head: the Master Sheet with its formulas, master data, each sales manager's page, the dashboard, incentives and the bin. Stage moves, closure forms, payments and calendar entries work as in the CRM and stay in this browser."
  : "A working copy of one sales manager's own page in the Sunrooof sales CRM: their leads by stage, target and incentive, calendar, stage forms and payments. Changes stay in this browser.";
writeFileSync(join(OUT, "index.html"), `<!DOCTYPE html>
<html lang="en" data-theme="light">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<meta name="claude:search" content="${about}">
<link rel="stylesheet" href="app.css">
<style>#boot{font:15px/1.5 system-ui,sans-serif;color:#475569;padding:48px 24px;text-align:center}</style>
</head>
<body>
<p id="boot">Loading the CRM…</p>
<div id="root"></div>
<script src="app.js"></script>
</body>
</html>
`);
console.log(`built ${OUT}: app.js ${(js.length / 1024) | 0} KB, app.css ${(css.length / 1024) | 0} KB, data.json ${(JSON.stringify(snap).length / 1024) | 0} KB`);
