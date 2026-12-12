const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const out = path.join(root, "www");
fs.mkdirSync(out, { recursive: true });
for (const name of ["index.html", "app.js", "features.js", "styles.css", "manifest.webmanifest", "sw.js", "assets"]) {
  fs.cpSync(path.join(root, name), path.join(out, name), { recursive: true });
}
console.log("Mobile web assets prepared.");

const sdk = path.join(root, "node_modules", "@supabase", "supabase-js", "dist", "umd", "supabase.js");
const vendor = path.join(out, "vendor");
fs.mkdirSync(vendor, { recursive: true });
fs.copyFileSync(sdk, path.join(vendor, "supabase.js"));
const htmlPath = path.join(out, "index.html");
const html = fs.readFileSync(htmlPath, "utf8");
const remote = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/dist/umd/supabase.js";
if (!html.includes(remote)) throw new Error("Supabase SDK reference changed; update mobile build.");
fs.writeFileSync(htmlPath, html.replace(remote, "./vendor/supabase.js"));
