// The demo's build: copies src/ into dist/ and points the page at the path Mostra serves it
// under (MOSTRA_DEMO_BASE). Replace it with your project's own build (`npm run build`, output
// `dist`), with the manifest's `demos` naming its folder, command and output.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";

const base = process.env.MOSTRA_DEMO_BASE ?? "/";
rmSync("dist", { recursive: true, force: true });
mkdirSync("dist");
cpSync("src", "dist", { recursive: true });
const html = readFileSync("dist/index.html", "utf8").replace("%BASE%", base);
writeFileSync("dist/index.html", html);
