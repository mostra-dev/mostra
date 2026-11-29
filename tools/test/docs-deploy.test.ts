/**
 * Where the docs site's Cloudflare token can be read (AX-07, D187 items 3 and 4; the Opus review of
 * WP-26, finding 1): only in a job of an environment that `main` alone deploys to, triggered only
 * from `main` or by the release, that installs nothing and runs `deploy.ts` with Node.js built-ins
 * from a tree whose digest it checked. A deploy reachable from a tag, or beside installed code,
 * fails here before it can reach a release.
 */
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { fromRoot } from "../lib/repo.ts";

interface Step {
  readonly uses?: string;
  readonly run?: string;
  readonly with?: Record<string, unknown>;
  readonly env?: Record<string, string>;
}

interface Job {
  readonly environment?: string | { readonly name: string };
  readonly needs?: string | readonly string[];
  readonly steps?: readonly Step[];
}

interface Workflow {
  readonly on: Record<string, unknown>;
  readonly jobs: Record<string, Job>;
}

const WORKFLOWS = fromRoot(".github", "workflows");
const workflows = readdirSync(WORKFLOWS)
  .filter((name) => name.endsWith(".yml"))
  .map((name) => ({
    name,
    workflow: parse(readFileSync(`${WORKFLOWS}/${name}`, "utf8")) as Workflow,
  }));

/** Every job that reads the Cloudflare token, with its workflow. */
const tokenJobs = workflows.flatMap(({ name, workflow }) =>
  Object.entries(workflow.jobs)
    .filter(([, job]) => JSON.stringify(job).includes("secrets.CLOUDFLARE_API_TOKEN"))
    .map(([id, job]) => ({ name, workflow, id, job })),
);

const environmentOf = (job: Job): string | undefined =>
  typeof job.environment === "string" ? job.environment : job.environment?.name;

describe("the docs site's deploy token (D187)", () => {
  it("is read by production's deploy in the release and by the preview's, and nowhere else", () => {
    expect(tokenJobs.map(({ name, id }) => `${name}:${id}`).sort()).toEqual([
      "docs.yml:deploy",
      "release.yml:docs",
    ]);
  });

  it("only in environments that main alone deploys to", () => {
    expect(tokenJobs.map(({ job }) => environmentOf(job)).sort()).toEqual([
      "docs-preview",
      "release",
    ]);
    const settings = readFileSync(fromRoot("tools", "github", "settings.ts"), "utf8");
    const listed = settings.slice(
      settings.indexOf("const ENVIRONMENTS"),
      settings.indexOf("];", settings.indexOf("const ENVIRONMENTS")),
    );
    expect(listed).not.toMatch(/type: "tag"/);
    for (const environment of ["release", "docs-preview"]) {
      expect(listed).toMatch(
        new RegExp(
          `name: (RELEASE_ENVIRONMENT|"${environment}"), policies: \\[\\{ name: "main", type: "branch" \\}\\]`,
        ),
      );
    }
  });

  it("only in workflows no tag or pull request starts", () => {
    for (const { name, workflow } of tokenJobs) {
      const triggers = Object.keys(workflow.on).sort();
      expect(triggers, name).toEqual(["push", "workflow_dispatch"]);
      expect(
        (workflow.on["push"] as { branches?: string[]; tags?: unknown }).branches,
        name,
      ).toEqual(["main"]);
      expect((workflow.on["push"] as { tags?: unknown }).tags, name).toBeUndefined();
    }
  });

  it("in a job that installs nothing, checks the built tree's digest and runs deploy.ts alone", () => {
    for (const { name, id, job } of tokenJobs) {
      const steps = job.steps ?? [];
      const actions = steps.flatMap((step) => (step.uses ? [step.uses.split("@")[0]] : []));
      expect(actions, `${name}:${id}`).toEqual([
        "actions/checkout",
        "actions/setup-node",
        "actions/download-artifact",
      ]);
      const checkout = steps.find((step) => step.uses?.startsWith("actions/checkout"));
      expect(
        String(checkout?.with?.["sparse-checkout"] ?? "")
          .trim()
          .split("\n")
          .sort(),
        `${name}:${id}`,
      ).toEqual([".node-version", "apps/docs/scripts/deploy.ts", "apps/docs/worker"]);
      expect(checkout?.with?.["persist-credentials"], `${name}:${id}`).toBe(false);
      const scripts = steps.flatMap((step) => (step.run ? [step.run] : [])).join("\n");
      expect(scripts, `${name}:${id}`).toMatch(/sha256sum --check --strict/);
      expect(scripts, `${name}:${id}`).not.toMatch(/\b(pnpm|npm|npx|yarn|corepack)\b/);
      const commands = scripts.split("\n").filter((line) => /^\s*node\s/.test(line));
      expect(commands.length, `${name}:${id}`).toBe(1);
      expect(commands[0], `${name}:${id}`).toMatch(/node apps\/docs\/scripts\/deploy\.ts /);
      // The token reaches only the step that deploys.
      const holders = steps.filter((step) => JSON.stringify(step).includes("CLOUDFLARE_API_TOKEN"));
      expect(holders.length, `${name}:${id}`).toBe(1);
      expect(holders[0]?.run, `${name}:${id}`).toMatch(/deploy\.ts/);
    }
  });

  it("production's site is built from the release's own tag", () => {
    const release = workflows.find(({ name }) => name === "release.yml")?.workflow as Workflow;
    const build = release.jobs["docs-build"] as Job;
    const run = (build.steps ?? []).flatMap((step) => (step.run ? [step.run] : [])).join("\n");
    expect(run).toMatch(/git checkout --detach "v\$VERSION"/);
    const deploy = release.jobs["docs"] as Job;
    const checkout = (deploy.steps ?? []).find((step) => step.uses?.startsWith("actions/checkout"));
    expect(checkout?.with?.["ref"]).toBe("refs/tags/v${{ needs.plan.outputs.version }}");
  });
});
