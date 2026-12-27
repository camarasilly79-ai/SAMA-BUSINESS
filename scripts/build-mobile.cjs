const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const out = path.join(root, "www");
fs.mkdirSync(out, { recursive: true });
// Même liste pour la PWA et le paquet mobile. Les vidéos restent en ligne.
const worker = fs.readFileSync(path.join(root, "sw.js"), "utf8");
const shell = JSON.parse(worker.match(/const CORE_FILES\s*=\s*(\[[^;]+\]);/)[1]);
const names = new Set(["assets", "sw.js"]);
for (const ref of shell) {
  const file = ref.split("?")[0].replace(/^\.\//, "");
  if (!file || file.startsWith("assets/")) continue;
  if (!/^[a-z0-9._-]+\.(html|js|css|webmanifest)$/i.test(file)) throw Error("Unexpected mobile file " + file);
  names.add(file);
}
const index = fs.readFileSync(path.join(root, "index.html"), "utf8");
for (const [, file] of index.matchAll(/(?:src|href)="([\w.-]+\.(?:js|css|webmanifest))(?:\?[^"]*)?"/g)) {
  if (!names.has(file)) throw Error("Mobile dependency missing from sw.js: " + file);
}
for (const name of names) {
  fs.cpSync(path.join(root, name), path.join(out, name), { recursive: true });
}
for (const file of names) {
  if (!file.endsWith(".html")) continue;
  const target = path.join(out,file);
  const local = fs.readFileSync(target,"utf8").replace(/href="(video|legal|dpa|vitrine)\.html/g,'href="https://sama.elcamorgroup.com/$1.html');
  fs.writeFileSync(target,local);
}

const sdk = path.join(root, "node_modules", "@supabase", "supabase-js", "dist", "umd", "supabase.js");
const vendor = path.join(out, "vendor");
fs.mkdirSync(vendor, { recursive: true });
fs.copyFileSync(sdk, path.join(vendor, "supabase.js"));
const htmlPath = path.join(out, "index.html");
const html = fs.readFileSync(htmlPath, "utf8");
const remote = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/dist/umd/supabase.js";
if (!html.includes(remote)) throw new Error("Supabase SDK reference changed; update mobile build.");
fs.writeFileSync(htmlPath, html.replace(remote, "./vendor/supabase.js"));
