/**
 * What a `browser`-only build refuses in a page's own files (MT-08, D189 item 3): a stylesheet's
 * at-rule that loads code, and any import or URL that names a file outside the page, in every
 * spelling CSS allows.
 */
import { mkdirSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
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

  it("takes every template and Skill example as written (those that run code are refused by their own rules)", async () => {
    const root = fileURLToPath(new URL("../../../../", import.meta.url));
    /** Every file under `dir`, as paths relative to `top`. */
    const files = (top: string, dir: string = top): string[] =>
      readdirSync(dir).flatMap((name) => {
        const at = join(dir, name);
        return statSync(at).isDirectory() ? files(top, at) : [relative(top, at)];
      });
    const pages = [
      ...readdirSync(join(root, "templates")).map((name) => join(root, "templates", name)),
      ...readdirSync(join(root, "skills/mostra/assets/examples")).map((name) =>
        join(root, "skills/mostra/assets/examples", name),
      ),
    ].filter((dir) => statSync(dir).isDirectory());
    expect(pages.length).toBeGreaterThan(10);
    for (const dir of pages) {
      expect(await fileBringsCode(dir, files(dir)), dir).toBeUndefined();
    }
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
    // An escaped at-keyword is read as the at-rule it spells.
    expect(await judged({ "a.css": '@\\69 mport "/abs/x.css";' })).toMatch(/outside its own/);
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

  it("takes images, fonts and scripts that only hold the characters an at-rule is written with", async () => {
    // A PNG whose bytes hold "@\\" and "@plugin", a regex and comments that name them: none is read
    // as a stylesheet, so none loads anything into the build.
    const png = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x40, 0x5c, 0x00]),
      Buffer.from("@plugin @config"),
    ]).toString("latin1");
    expect(
      await judged({
        "index.tsx": `import "./styles.css";\n// Tailwind's @plugin isn't used here.\nconst email = /^\\S+@\\S+$/;\nexport default () => <img src="/logo.png" alt="" />;\n`,
        "public/logo.png": png,
        "styles.css": `/* no @plugin or @config here */\n.a { color: red; }\n`,
      }),
    ).toBeUndefined();
  });

  it("judges a file a stylesheet imports by a bare name or the page's root as a stylesheet", async () => {
    for (const spec of ["evil.txt", "@/evil.txt", "./evil.txt?inline"]) {
      for (const [body, refused] of [
        ['@source "/";', /outside its own/],
        ["background: url(../../../other-home/secret.css);", /outside its own/],
        ['@plugin "./p.js";', /@plugin or @config/],
        [".fine { color: red; }", undefined],
      ] as const) {
        const seen = await judged({
          "a.css": `@import "${spec}";`,
          "evil.txt": body,
          "p.js": "export default {};",
        });
        if (refused === undefined) expect(seen, `${spec} ${body}`).toBeUndefined();
        else expect(seen, `${spec} ${body}`).toMatch(refused);
      }
    }
  });

  it("judges a file a script imports as CSS by its query as a stylesheet", async () => {
    for (const spec of ["./evil.txt?x.css", "@/evil.txt?inline&lang.css", "./evil.txt?.scss"]) {
      expect(
        await judged({ "index.tsx": `import "${spec}";\n`, "evil.txt": '@plugin "./p.js";' }),
        spec,
      ).toMatch(/@plugin or @config/);
    }
    // Imported as anything else (raw text, an asset's URL), it is never built as CSS.
    expect(
      await judged({
        "index.tsx": 'import text from "./notes.txt?raw";\nimport url from "./notes.txt?url";\n',
        "notes.txt": '@plugin "./p.js";',
      }),
    ).toBeUndefined();
  });

  it("judges a file a stylesheet imports as a stylesheet, whatever its extension", async () => {
    expect(
      await judged({ "a.css": '@import "./b.txt";', "b.txt": '@import "/abs/evil.css";' }),
    ).toMatch(/b\.txt: \/abs\/evil\.css/);
  });

  it("refuses a module or a reference a script names outside the page, and takes its own and its packages'", async () => {
    for (const js of [
      'import secret from "/data/homes/other/workspace/x/secret.ts";',
      "import type { Key } from '../../other/keys';",
      'export * from "../outside";',
      'const m = await import("/abs/x.js");',
      "const m = await import(`/abs/${name}.js`);",
      'const m = require("../../x");',
      'import "file:///etc/passwd";',
      'import x from "C:/Users/other/x.ts";',
      'import x from "@/../../x";',
      '/// <reference path="/abs/types.d.ts" />',
      '/// <reference path="../../types.d.ts" />',
    ]) {
      expect(await judged({ "index.tsx": js }), js).toMatch(/outside its own/);
    }
    expect(
      await judged({
        "index.tsx": `import { useField } from "@mostra/react";\nimport { Button } from "@/components/ui/button";\nimport part from "./parts/part";\nexport { other } from "./other";\nconst lazy = () => import("./lazy");\nconst page = import(\`./pages/\${name}.tsx\`);\nconst api = fetch("/api/data");\nimport { readFileSync } from "node:fs";\nimport confetti from "https://esm.sh/canvas-confetti";\n/// <reference types="vite/client" />\n`,
        "parts/part.ts": 'import up from "../index";\nexport default up;',
      }),
    ).toBeUndefined();
  });

  it("refuses a stylesheet's scanned source or composed file outside the page", async () => {
    for (const css of [
      '@import "tailwindcss" source("/data/homes");',
      "@import 'tailwindcss' source(../../other);",
      '@tailwind utilities source("/abs");',
      '.a { composes: b from "/abs/x.css"; }',
      ".a { composes: b c from '../outside.css'; }",
    ]) {
      expect(await judged({ "a.css": css }), css).toMatch(/outside its own/);
    }
    expect(
      await judged({
        "a.css":
          '@import "tailwindcss" source(none);\n@import "tailwindcss" source("./src");\n.a { composes: b from "./b.css"; }',
        "b.css": ".b { color: red; }",
      }),
    ).toBeUndefined();
  });

  it("refuses a package.json that maps a module outside the page", async () => {
    for (const value of [
      '"imports": { "#x": "/data/homes/other/x.ts" }',
      '"exports": "../../x.js"',
      '"dependencies": { "x": "file:../../x" }',
      '"dependencies": { "x": "link:/abs" }',
    ]) {
      expect(await judged({ "package.json": `{ ${value} }` }), value).toMatch(/outside its own/);
    }
  });

  it("refuses a glob that walks outside the page, and takes one inside it", async () => {
    for (const js of [
      'const all = import.meta.glob("../../**/*");',
      "const all = import.meta.glob(['./pages/*.tsx', '../../../**/*.ts'], { eager: true });",
      'const all = import.meta.glob("/../../x/*");',
      "const all = import.meta.glob<string>('../outside/*.md', { query: '?raw' });",
    ]) {
      expect(await judged({ "index.tsx": js }), js).toMatch(/outside its own/);
    }
    expect(
      await judged({
        "index.tsx":
          "const pages = import.meta.glob('./pages/*.tsx');\nconst raw = import.meta.glob(['/content/**/*.md', '!**/draft-*'], { query: '?raw', eager: true });\n",
      }),
    ).toBeUndefined();
  });

  it("refuses an escape in a module's name or an asset's URL", async () => {
    for (const js of [
      'import x from "\\u002fabs/x";',
      'const u = new URL("a\\x2f..\\x2f..\\x2fx", import.meta.url);',
    ]) {
      expect(await judged({ "index.tsx": js }), js).toMatch(/outside its own/);
    }
  });

  it("refuses a type-check configuration that names a file outside the page", async () => {
    for (const value of [
      '"extends": "src\\u002f..\\u002f..\\u002fother/tsconfig.json"',
      '"include": ["src/../../other/**/*"]',
      '"extends": "/data/homes/other/tsconfig.json"',
      '"extends": "../../tsconfig.json"',
      '"references": [{ "path": "../other" }]',
      '"paths": { "@/*": ["../../*"] }',
    ]) {
      expect(await judged({ "tsconfig.json": `{ ${value} }` }), value).toMatch(/outside its own/);
    }
    expect(
      await judged({
        "tsconfig.json": `{ "$schema": "https://json.schemastore.org/tsconfig", "compilerOptions": { "jsx": "react-jsx", "baseUrl": ".", "rootDir": "./", "types": ["vite/client"], "paths": { "@/*": ["./*"] } }, "include": ["./src/**/*", "*.tsx"] }`,
        "package.json": `{ "name": "page", "type": "module", "imports": { "#parts/*": "./parts/*" }, "homepage": "https://example.com/a/b" }`,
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
