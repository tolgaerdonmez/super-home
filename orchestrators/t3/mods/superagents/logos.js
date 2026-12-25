// A project's logo, looked for where T3 Code looks first. In the thread list T3 Code draws it itself; a page of a mod has to bring its own.
import fs from "node:fs";
import path from "node:path";

const PLACES = [
  ...["", "public/", "web/public/"].flatMap((folder) => ["svg", "ico", "png"].map((end) => `${folder}favicon.${end}`)),
  "app/favicon.ico", "app/favicon.png", "app/icon.svg", "app/icon.png", "app/icon.ico", "src/favicon.ico", "src/favicon.svg", "src/app/favicon.ico", "src/app/icon.svg", "src/app/icon.png",
  "assets/icon.svg", "assets/icon.png", "assets/logo.svg", "assets/logo.png", ".idea/icon.svg", "web/favicon.png", "static/favicon.svg", "static/favicon.ico", "static/favicon.png", "src/lib/assets/favicon.svg",
];
const TYPES = { ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon" }, MOST = 200_000;
export function logoOf(folder) {
  if (typeof folder !== "string") return null;
  for (const place of PLACES) {
    const file = path.join(folder, place);
    try { const { size } = fs.statSync(file); if (size > 0 && size < MOST) return `data:${TYPES[path.extname(file)]};base64,${fs.readFileSync(file).toString("base64")}`; } catch { /* not there */ }
  }
  return null;
}
