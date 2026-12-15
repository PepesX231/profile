// Builds a static demo of the kit for GitHub Pages into ./out (node scripts/build-pages.mjs).
// GitHub Pages only serves files, so for this build:
// - the fake API folder is set aside, and the page gets its sample answers from a small script instead;
// - files in /public are re-pointed under the repo's sub-path (/profile).
// Nothing in src/ is changed; the normal `npm run build` is unaffected.
import { execSync } from "node:child_process";
import { readdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const BASE = process.env.PAGES_BASE_PATH || "/profile";
const api = "src/app/api";
const parked = "src/.api-parked";

const { ENROLLMENTS, REFERRALS } = await import("../src/mock/fixtures.ts");

// The page reads ?view=account on the server; a file host can't, so this build always opens the profile.
const pageFile = "src/app/profile/me/page.tsx";
const page = readFileSync(pageFile, "utf8");
const staticPage = page
  .replace("export default async function ProfileMe({ searchParams }: { searchParams?: Promise<{ view?: string }> }) {\n  const params = await searchParams;\n", "export default function ProfileMe() {\n")
  .replace('initialView={params?.view === "account" ? "account" : "profile"}', 'initialView="profile"');
if (staticPage.includes("searchParams")) throw new Error("page.tsx changed; update scripts/build-pages.mjs");

renameSync(api, parked);
writeFileSync(pageFile, staticPage);
try {
  execSync("npx next build", { stdio: "inherit", env: { ...process.env, PAGES_BASE_PATH: BASE } });
} finally {
  writeFileSync(pageFile, page);
  renameSync(parked, api);
}

// Same answers as src/app/api/[...path]/route.ts, served in the browser.
const shim = `(() => {
  const answers = ${JSON.stringify({ "/api/profile/me/enrollments": { success: true, enrollments: ENROLLMENTS }, "/api/profile/referrals": REFERRALS })};
  const realFetch = window.fetch.bind(window);
  window.fetch = (input, init) => {
    const url = new URL(typeof input === "string" ? input : input.url, location.href);
    if (url.origin !== location.origin || !url.pathname.startsWith("/api/")) return realFetch(input, init);
    const method = ((init && init.method) || (typeof input === "string" ? "GET" : input.method) || "GET").toUpperCase();
    const found = answers[url.pathname];
    const body = method !== "GET" ? { success: true } : found || { success: false, error: "ไม่มีในชุดตัวอย่าง" };
    return Promise.resolve(new Response(JSON.stringify(body), { status: method === "GET" && !found ? 404 : 200, headers: { "Content-Type": "application/json" } }));
  };
})();`;
writeFileSync("out/static-demo.js", shim);
writeFileSync("out/.nojekyll", "");

// Top-level folders of /public. A folder named like the base path (public/profile) is listed by its sub-folders,
// so "/profile/_next" and page links are left alone.
const baseName = BASE.replace(/^\//, "");
const publicDirs = readdirSync("public").filter((name) => statSync(join("public", name)).isDirectory()).flatMap((name) =>
  name === baseName ? readdirSync(join("public", name)).filter((sub) => statSync(join("public", name, sub)).isDirectory()).map((sub) => `${name}/${sub}`) : [name]);
const assetPattern = new RegExp(`(["'\`(])/(${publicDirs.map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})/`, "g");
const walk = (dir) => readdirSync(dir).flatMap((name) => {
  const path = join(dir, name);
  return statSync(path).isDirectory() ? walk(path) : [path];
});
for (const file of walk("out")) {
  if (!/\.(html|js|css|txt)$/.test(file) || file.endsWith("static-demo.js")) continue;
  let text = readFileSync(file, "utf8");
  const before = text;
  text = text.replace(assetPattern, (_, quote, dir) => `${quote}${BASE}/${dir}/`);
  if (file.endsWith(".html")) text = text.replace("<head>", `<head><script src="${BASE}/static-demo.js"></script>`);
  if (text !== before) writeFileSync(file, text);
}
// The kit's home page only redirects; on a file host a plain meta refresh does that.
{
  writeFileSync("out/index.html", `<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0; url=${BASE}/profile/me/"><a href="${BASE}/profile/me/">เปิดหน้าโปรไฟล์</a>`);
}
console.log(`Static demo ready in ./out (base path ${BASE})`);
