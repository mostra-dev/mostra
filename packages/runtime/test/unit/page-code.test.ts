/**
 * What a `browser`-only build refuses in a page's own files (MT-08, D189 item 3): a stylesheet's
 * at-rule that loads code, and any import or URL that names a file outside the page, in every
 * spelling CSS allows.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { fileBringsCode } from "../../src/publish/page-code.ts";
import { tempDir } from "../support.ts";

/** A page's directory holding `files`; resolves with what the check says of it. */
async function judged(files: Record<string, string>): Promise<string | undefined> {
  const dir = tempDir("page-code");
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(dir, path, ".."), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  return fileBringsCode(dir, Object.keys(files));
}

describe("a browser-only page's own files (MT-08)", () => {
  it("takes a page whose stylesheets and URLs stay among its own files and its packages", async () => {
    expect(
      await judged({
        "index.tsx": `import "./styles.css";\nconst logo = new URL("./logo.svg", import.meta.url).href;\nconst wild = new URL(\`\${name}.png\`, import.meta.url);\n`,
        "logo.svg": "<svg/>",
        "styles.css": `@import "tailwindcss";\n@import "./parts/more.css";\n@import"tw-animate-css";\n@source inline("underline");\nbody { background: url("./logo.svg"), url(data:image/png;base64,AA==), url("https://example.com/x.png"); }\n.icon { background-image: image-set("./logo.svg" 1x); }\n`,
        "parts/more.css": `.a { background: url("../logo.svg#frag"); }\n`,
        "public/fonts/a.woff2": "font",
        "fonts.css": `@font-face { src: url("/fonts/a.woff2"); }\n`,
        "content.css": `.q::before { content: "\\201C"; }\n`,
      }),
    ).toBeUndefined();
  });

  it("refuses an at-rule that loads code, however it is spelled", async () => {
    for (const css of [
      '@plugin "./x.js";',
      '@config "./t.js";',
      '@\\70 lugin "./x.js";',
      "@PLUGIN './x.js';",
    ]) {
      expect(await judged({ "a.css": css }), css).toMatch(/@plugin or @config/);
    }
  });

  it("refuses a stylesheet's import of a file outside the page, by any path", async () => {
    for (const target of [
      "/data/homes/other/workspace/x/evil.css",
      "../outside.css",
      "./parts/../../outside.css",
      "file:///etc/x.css",
      "~/x.css",
      "\\\\server\\share\\x.css",
      "tailwindcss/../../../x.css",
    ]) {
      expect(await judged({ "a.css": `@import "${target}";` }), target).toMatch(/outside its own/);
      expect(await judged({ "a.css": `@reference url(${target});` }), target).toMatch(/outside/);
    }
    // An escaped at-keyword could spell any at-rule: refused as one that may load code.
    expect(await judged({ "a.css": '@\\69 mport "/abs/x.css";' })).toMatch(/@plugin or @config/);
    // No space, an escaped path, a comment in the way: the same import.
    for (const css of [
      '@import"/abs/x.css";',
      '@import /* x */ "/abs/x.css";',
      '@import "\\2f abs/x.css";',
      '@source "/abs";',
      '@source not "/abs";',
    ]) {
      expect(await judged({ "a.css": css }), css).toMatch(/outside its own/);
    }
  });

  it("judges a file a stylesheet imports as a stylesheet, whatever its extension", async () => {
    expect(
      await judged({ "a.css": '@import "./b.txt";', "b.txt": '@import "/abs/evil.css";' }),
    ).toMatch(/b\.txt: \/abs\/evil\.css/);
  });

  it("refuses a type-check configuration that names a file outside the page", async () => {
    for (const value of [
      '"extends": "/data/homes/other/tsconfig.json"',
      '"extends": "../../tsconfig.json"',
      '"references": [{ "path": "../other" }]',
      '"paths": { "@/*": ["../../*"] }',
    ]) {
      expect(await judged({ "tsconfig.json": `{ ${value} }` }), value).toMatch(/outside its own/);
    }
    expect(
      await judged({
        "tsconfig.json": `{ "compilerOptions": { "jsx": "react-jsx", "paths": { "@/*": ["./*"] } }, "include": ["./src/**/*"] }`,
      }),
    ).toBeUndefined();
  });

  it("refuses a URL a stylesheet or a module names outside the page", async () => {
    for (const css of [
      'body { background: url("/private/tmp/other/secret.txt"); }',
      "body { background: url(../secret.txt); }",
      'body { background: url("file:///etc/passwd"); }',
      '.a { background: image-set("/abs/x.png" 1x); }',
      "body { background: url(\\2f private\\2f x); }",
    ]) {
      expect(await judged({ "a.css": css }), css).toMatch(/outside its own/);
    }
    for (const js of [
      'new URL("/private/tmp/other/secret.txt", import.meta.url)',
      "new URL('../secret.txt', import.meta.url)",
      "new URL(`../${x}.png`, import.meta.url)",
    ]) {
      expect(await judged({ "index.tsx": `const u = ${js};` }), js).toMatch(/outside its own/);
    }
  });
});
