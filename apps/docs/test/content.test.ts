/**
 * The site's generated parts (AX-07, D187): the Skill's links become the site's addresses, the
 * GitHub Pages redirect site covers every address a release links to, and the gallery's data
 * names only templates and examples that exist, in the order M114 set.
 */
import { existsSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ARTIFACT_TEMPLATES } from "@mostra/protocol";
import { describe, expect, it } from "vitest";
import { guideLinks, ROOT, withoutComments } from "../scripts/content.ts";
import { notFoundPage, redirectPage, writeRedirectSite } from "../scripts/pages.ts";
import { GALLERY, makeOneLikeThis, sourceDir } from "../src/gallery.ts";

describe("the Skill's links on the site", () => {
  it("point at the guide's pages, anchors kept", () => {
    expect(guideLinks("[x](references/teams.md#waits)", false)).toBe("[x](/guide/teams#waits)");
    expect(guideLinks("[x](teams.md)", true)).toBe("[x](/guide/teams)");
    expect(guideLinks("[x](../SKILL.md)", true)).toBe("[x](/guide)");
    expect(guideLinks("[x](assets/examples/inbox/)", false)).toBe("[x](/guide/examples/inbox)");
    expect(guideLinks("[x](https://example.com/a.md)", true)).toBe("[x](https://example.com/a.md)");
    expect(guideLinks("[x](#top)", true)).toBe("[x](#top)");
  });
});

describe("the generated pages' comments", () => {
  it("go entirely, a comment opened inside another too", () => {
    expect(withoutComments("<!-- generated -->\n# MOSTRA_X\n")).toBe("# MOSTRA_X\n");
    expect(withoutComments("a <!-- one <!-- two --> --> b")).not.toContain("<!--");
    expect(withoutComments("a <!--<!-- x -->- y --> b")).not.toContain("<!--");
    expect(withoutComments("text with no comment")).toBe("text with no comment");
    // An opener never closed hides all that follows it, as it would in a page.
    expect(withoutComments("kept <!-- never closed\nlost")).toBe("kept ");
    expect(withoutComments("<!<!-- x -->-- y -->z")).toBe("z");
  });
});

describe("the GitHub Pages redirect site", () => {
  it("sends every known path to the same path on docs.mostradev.com, and forwards the rest", () => {
    const out = mkdtempSync(join(tmpdir(), "pages-"));
    writeRedirectSite(out, ["/cli", "/errors/MOSTRA_CLI_USAGE", "/guide", "/guide/examples/inbox"]);
    const page = readFileSync(join(out, "errors", "MOSTRA_CLI_USAGE.html"), "utf8");
    expect(page).toContain(
      '<meta http-equiv="refresh" content="0; url=https://docs.mostradev.com/errors/MOSTRA_CLI_USAGE">',
    );
    expect(page).toContain(
      '<link rel="canonical" href="https://docs.mostradev.com/errors/MOSTRA_CLI_USAGE">',
    );
    expect(page).toContain('<a href="https://docs.mostradev.com/errors/MOSTRA_CLI_USAGE">');
    expect(existsSync(join(out, "guide", "examples", "inbox.html"))).toBe(true);
    // A path that is also a folder answers as a folder too (the Opus review of WP-26, finding 8).
    for (const folder of ["guide", "errors/MOSTRA_CLI_USAGE", "cli"]) {
      const index = readFileSync(join(out, folder, "index.html"), "utf8");
      expect(index).toContain(`url=https://docs.mostradev.com/${folder}"`);
    }
    expect(existsSync(join(out, ".nojekyll"))).toBe(true);
    expect(readFileSync(join(out, "index.html"), "utf8")).toContain(
      'url=https://docs.mostradev.com/"',
    );
  });

  it("forwards an unknown path by script, the project's prefix taken off", () => {
    const script = /<script>([\s\S]*)<\/script\s*>/i.exec(notFoundPage())?.[1] ?? "";
    const location = {
      pathname: "/mostra/errors/MOSTRA_NEW_CODE",
      search: "?a=1",
      hash: "#h",
      replaced: "",
    };
    new Function("location", script.replace("location.replace(", "location.replaced = ("))(
      location,
    );
    expect(location.replaced).toBe("https://docs.mostradev.com/errors/MOSTRA_NEW_CODE?a=1#h");
    const root = { pathname: "/mostra", search: "", hash: "", replaced: "" };
    new Function("location", script.replace("location.replace(", "location.replaced = ("))(root);
    expect(root.replaced).toBe("https://docs.mostradev.com");
  });

  it("escapes what it puts in an attribute", () => {
    expect(redirectPage('https://x/"a"')).not.toContain('"a"');
  });
});

describe("the gallery's data", () => {
  it("has every template, and each entry's source exists", () => {
    const templates = GALLERY.filter((entry) => entry.kind === "template").map(
      (entry) => entry.name,
    );
    expect(new Set(templates)).toEqual(new Set(ARTIFACT_TEMPLATES));
    for (const entry of GALLERY) {
      expect(existsSync(join(ROOT, sourceDir(entry), "index.tsx")), entry.id).toBe(true);
      expect(entry.id).toBe(`${entry.kind}-${entry.name}`);
    }
    const examples = readdirSync(join(ROOT, "skills", "mostra", "assets", "examples"));
    for (const entry of GALLERY.filter((item) => item.kind === "example")) {
      expect(examples).toContain(entry.name);
    }
  });

  it("leads with the entries that put the most people on one page (M114)", () => {
    expect(GALLERY.slice(0, 4).map((entry) => entry.name)).toEqual([
      "date-poll",
      "panel",
      "proposal",
      "questionnaire",
    ]);
  });

  it("has long-lived entries beside one-off ones (LL-06)", () => {
    const longLived = GALLERY.filter((entry) => entry.lifetime === "long-lived").map((e) => e.name);
    expect(longLived).toEqual(expect.arrayContaining(["dashboard", "tasks"]));
    for (const name of longLived) {
      const info = JSON.parse(
        readFileSync(join(ROOT, "templates", name, "template.json"), "utf8"),
      ) as {
        lifetime: string;
      };
      expect(info.lifetime).toBe("long-lived");
    }
  });

  it('makes each "Make one like this" a prompt that starts from the entry, pinned to the release', () => {
    const template = GALLERY.find((entry) => entry.name === "panel");
    const example = GALLERY.find((entry) => entry.name === "decision");
    if (!template || !example) throw new Error("entries missing");
    expect(makeOneLikeThis(template, "0.22.0")).toContain(
      "`npx -y @mostra/cli@0.22.0 new ./panel --template panel`",
    );
    expect(makeOneLikeThis(example, "0.22.0")).toContain(
      "`npx -y @mostra/cli@0.22.0 docs guide/examples/decision`",
    );
  });
});
