#!/usr/bin/env node
/**
 * GitHub repository settings as code (REPO_STANDARDS §6, §10; STANDARDS supply chain; D76, D79).
 * The desired settings live here and in `.github/rulesets/*.json`; this tool applies them through
 * `gh api` and verifies the live repository matches.
 *
 * It covers the plugin's own repository too (WP-14).
 *
 *   node tools/github/settings.ts verify   report every setting that differs (read-only)
 *   node tools/github/settings.ts apply    apply the settings, then verify
 *
 * Needs `gh` signed in with admin rights on the repository. Not part of CI: the default
 * workflow token can't read these settings, and CI never holds admin credentials.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fail, fromRoot, runSync } from "../lib/repo.ts";

const REPO = "mostra-dev/mostra";

/** Repository fields (PATCH /repos/{repo}). */
const REPOSITORY = {
  allow_merge_commit: true,
  allow_squash_merge: false,
  allow_rebase_merge: false,
  allow_auto_merge: true,
  delete_branch_on_merge: true,
  allow_update_branch: true,
  merge_commit_title: "PR_TITLE",
  merge_commit_message: "PR_BODY",
  has_wiki: false,
  web_commit_signoff_required: true,
} as const;

const SECURITY = {
  secret_scanning: "enabled",
  secret_scanning_push_protection: "enabled",
} as const;

/** One deployment environment and the refs that may deploy to it. */
interface Environment {
  readonly name: string;
  readonly policies: readonly { readonly name: string; readonly type: "branch" | "tag" }[];
}

/**
 * The environment the release workflow publishes from (D67, EN-05): only `main` may deploy to it,
 * so only a merged version pull request reaches npm, crates.io and the GitHub release.
 */
const RELEASE_ENVIRONMENT = "release";

/**
 * Every environment the workflows deploy from, and who may (D187 item 3), all from `main` alone:
 * the release, docs.mostradev.com's Worker among it (built from the release's tag, so the docs
 * describe a version people can install); the docs preview; the GitHub Pages redirect site. No
 * environment deploys from a tag, which anyone who may push can create (the Opus review of WP-26,
 * finding 1). The release and the preview hold `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`,
 * set by hand (docs/agents/release.md). An environment the repository has beyond these is a
 * problem `verify` reports, since it may still hold a secret.
 */
const ENVIRONMENTS: readonly Environment[] = [
  { name: RELEASE_ENVIRONMENT, policies: [{ name: "main", type: "branch" }] },
  { name: "docs-preview", policies: [{ name: "main", type: "branch" }] },
  { name: "github-pages", policies: [{ name: "main", type: "branch" }] },
];

/** A policy as one comparable word: `branch:main`, `tag:v*`. */
function policyKey(policy: { readonly name: string; readonly type?: string }): string {
  return (policy.type ?? "branch") + ":" + policy.name;
}

/**
 * Who needs a maintainer's approval before Actions runs their pull request: everyone outside the
 * repository, not only first-time contributors (D152). A fork's run gets no secrets, but it still
 * spends runner time; nothing runs for a stranger until someone looks.
 */
const FORK_APPROVAL = "all_external_contributors";

/**
 * Labels the workflows read: `ci:full` runs a pull request as the merge queue does (D152);
 * `check:harnesses` starts the plugin's server from each harness on each system (D164).
 */
const LABELS = [
  {
    name: "ci:full",
    color: "1d76db",
    description: "Run every CI leg on this pull request, as the merge queue does (D152)",
  },
  {
    name: "check:harnesses",
    color: "0e8a16",
    description: "Start the plugin's MCP server from each harness on each system (D164)",
  },
] as const;

interface Ruleset {
  readonly name: string;
  readonly [key: string]: unknown;
}

function gh(args: readonly string[], input?: string): unknown {
  const result = runSync("gh", ["api", ...args], input === undefined ? {} : { input });
  if (result.code !== 0) throw new Error(`gh api ${args.join(" ")}: ${result.stderr.trim()}`);
  return result.stdout.trim() ? JSON.parse(result.stdout) : undefined;
}

function desiredRulesets(folder = ".github/rulesets"): Ruleset[] {
  const dir = fromRoot(folder);
  return readdirSync(dir)
    .filter((file) => file.endsWith(".json"))
    .map((file) => JSON.parse(readFileSync(join(dir, file), "utf8")) as Ruleset);
}

/** The subset of `actual` that `desired` names, for comparison. */
function pick(desired: unknown, actual: unknown): unknown {
  if (Array.isArray(desired) && Array.isArray(actual))
    return desired.map((item, i) => pick(item, actual[i]));
  if (desired && typeof desired === "object" && actual && typeof actual === "object") {
    return Object.fromEntries(
      Object.keys(desired).map((key) => [
        key,
        pick((desired as Record<string, unknown>)[key], (actual as Record<string, unknown>)[key]),
      ]),
    );
  }
  return actual;
}

const same = (desired: unknown, actual: unknown): boolean =>
  JSON.stringify(desired) === JSON.stringify(pick(desired, actual));

function verify(): string[] {
  const problems: string[] = [];
  const repo = gh([`repos/${REPO}`]) as Record<string, unknown> & {
    security_and_analysis: Record<string, { status: string }>;
  };
  for (const [key, value] of Object.entries(REPOSITORY)) {
    if (repo[key] !== value)
      problems.push(
        `repository ${key} is ${JSON.stringify(repo[key])}, want ${JSON.stringify(value)}`,
      );
  }
  for (const [key, value] of Object.entries(SECURITY)) {
    if (repo.security_and_analysis[key]?.status !== value) problems.push(`${key} is not ${value}`);
  }
  const reporting = gh([`repos/${REPO}/private-vulnerability-reporting`]) as { enabled: boolean };
  if (!reporting.enabled) problems.push("private vulnerability reporting is off");
  const actions = gh([`repos/${REPO}/actions/permissions`]) as { sha_pinning_required?: boolean };
  if (actions.sha_pinning_required !== true) problems.push("Actions SHA pinning is not required");
  const workflow = gh([`repos/${REPO}/actions/permissions/workflow`]) as {
    default_workflow_permissions: string;
    can_approve_pull_request_reviews: boolean;
  };
  if (workflow.default_workflow_permissions !== "read")
    problems.push("the default workflow token is not read-only");
  if (workflow.can_approve_pull_request_reviews)
    problems.push("workflows can approve pull requests");
  const environments = gh([`repos/${REPO}/environments`]) as {
    environments: {
      name: string;
      deployment_branch_policy: { custom_branch_policies: boolean } | null;
    }[];
  };
  for (const environment of environments.environments) {
    if (!ENVIRONMENTS.some((want) => want.name === environment.name))
      problems.push(
        `the "${environment.name}" environment isn't one the workflows deploy from: delete it`,
      );
  }
  for (const want of ENVIRONMENTS) {
    const environment = environments.environments.find((env) => env.name === want.name);
    if (!environment) {
      problems.push(`the "${want.name}" environment is missing`);
      continue;
    }
    if (environment.deployment_branch_policy?.custom_branch_policies !== true) {
      problems.push(`the "${want.name}" environment lets any branch deploy`);
      continue;
    }
    const policies = gh([`repos/${REPO}/environments/${want.name}/deployment-branch-policies`]) as {
      branch_policies: { name: string; type?: string }[];
    };
    const have = policies.branch_policies.map(policyKey).sort();
    const expected = want.policies.map(policyKey).sort();
    if (JSON.stringify(have) !== JSON.stringify(expected))
      problems.push(
        `the "${want.name}" environment deploys from ${have.join(", ") || "nothing"}, want ${expected.join(", ")}`,
      );
  }
  const immutable = gh([`repos/${REPO}/immutable-releases`]) as { enabled: boolean };
  if (!immutable.enabled) problems.push("immutable releases are off");
  const approval = gh([`repos/${REPO}/actions/permissions/fork-pr-contributor-approval`]) as {
    approval_policy: string;
  };
  if (approval.approval_policy !== FORK_APPROVAL)
    problems.push(
      `fork pull requests need approval for ${approval.approval_policy}, want ${FORK_APPROVAL}`,
    );
  const labels = gh([`repos/${REPO}/labels?per_page=100`]) as { name: string }[];
  for (const label of LABELS)
    if (!labels.some((candidate) => candidate.name === label.name))
      problems.push(`the label "${label.name}" is missing`);
  const live = gh([`repos/${REPO}/rulesets`]) as { id: number; name: string }[];
  for (const ruleset of desiredRulesets()) {
    const match = live.find((candidate) => candidate.name === ruleset.name);
    if (!match) {
      problems.push(`ruleset "${ruleset.name}" is missing`);
      continue;
    }
    const full = gh([`repos/${REPO}/rulesets/${match.id}`]);
    if (!same(ruleset, full))
      problems.push(`ruleset "${ruleset.name}" differs from .github/rulesets`);
  }
  return problems;
}

function apply(): void {
  const fields = Object.entries(REPOSITORY).flatMap(([key, value]) => [
    typeof value === "boolean" ? "-F" : "-f",
    `${key}=${value}`,
  ]);
  const security = Object.entries(SECURITY).flatMap(([key, value]) => [
    "-f",
    `security_and_analysis[${key}][status]=${value}`,
  ]);
  gh(["-X", "PATCH", `repos/${REPO}`, ...fields, ...security]);
  gh(["-X", "PUT", `repos/${REPO}/private-vulnerability-reporting`]);
  gh(["-X", "PUT", `repos/${REPO}/vulnerability-alerts`]);
  gh([
    "-X",
    "PUT",
    `repos/${REPO}/actions/permissions`,
    "-F",
    "enabled=true",
    "-f",
    "allowed_actions=all",
    "-F",
    "sha_pinning_required=true",
  ]);
  gh([
    "-X",
    "PUT",
    `repos/${REPO}/actions/permissions/workflow`,
    "-f",
    "default_workflow_permissions=read",
    "-F",
    "can_approve_pull_request_reviews=false",
  ]);
  for (const want of ENVIRONMENTS) {
    gh(
      ["-X", "PUT", `repos/${REPO}/environments/${want.name}`, "--input", "-"],
      JSON.stringify({
        deployment_branch_policy: { protected_branches: false, custom_branch_policies: true },
      }),
    );
    const policies = gh([`repos/${REPO}/environments/${want.name}/deployment-branch-policies`]) as {
      branch_policies: { id: number; name: string; type?: string }[];
    };
    const wanted = new Set(want.policies.map(policyKey));
    for (const policy of policies.branch_policies) {
      if (!wanted.has(policyKey(policy)))
        gh([
          "-X",
          "DELETE",
          `repos/${REPO}/environments/${want.name}/deployment-branch-policies/${policy.id}`,
        ]);
    }
    for (const policy of want.policies) {
      if (policies.branch_policies.some((have) => policyKey(have) === policyKey(policy))) continue;
      gh(
        [
          "-X",
          "POST",
          `repos/${REPO}/environments/${want.name}/deployment-branch-policies`,
          "--input",
          "-",
        ],
        JSON.stringify(policy),
      );
    }
  }
  gh(["-X", "PUT", `repos/${REPO}/immutable-releases`]);
  gh([
    "-X",
    "PUT",
    `repos/${REPO}/actions/permissions/fork-pr-contributor-approval`,
    "-f",
    `approval_policy=${FORK_APPROVAL}`,
  ]);
  const labels = gh([`repos/${REPO}/labels?per_page=100`]) as { name: string }[];
  for (const label of LABELS) {
    const exists = labels.some((candidate) => candidate.name === label.name);
    gh([
      "-X",
      exists ? "PATCH" : "POST",
      exists ? `repos/${REPO}/labels/${encodeURIComponent(label.name)}` : `repos/${REPO}/labels`,
      ...(exists ? [] : ["-f", `name=${label.name}`]),
      "-f",
      `color=${label.color}`,
      "-f",
      `description=${label.description}`,
    ]);
  }
  const live = gh([`repos/${REPO}/rulesets`]) as { id: number; name: string }[];
  for (const ruleset of desiredRulesets()) {
    const match = live.find((candidate) => candidate.name === ruleset.name);
    const body = JSON.stringify(ruleset);
    if (match) gh(["-X", "PUT", `repos/${REPO}/rulesets/${match.id}`, "--input", "-"], body);
    else gh(["-X", "POST", `repos/${REPO}/rulesets`, "--input", "-"], body);
    console.log(`${match ? "updated" : "created"} ruleset "${ruleset.name}"`);
  }
}

/**
 * The harness plugin's own repository (D147, WP-14): public, without issues (they go to the main
 * repository), its `main` never rewritten and its `v*` release tags never moved or deleted
 * (`.github/plugin-rulesets`), written only by the release's deploy key, whose private half is the
 * `release` environment's `PLUGIN_DEPLOY_KEY` (docs/agents/release.md). The organization allows
 * deploy keys for that key.
 */
const PLUGIN_REPO = "mostra-dev/mostra-plugin";
const PLUGIN_REPOSITORY = { visibility: "public", has_issues: false, has_wiki: false } as const;
const PLUGIN_DEPLOY_KEY = { title: "release", read_only: false } as const;

function verifyPlugin(): string[] {
  const problems: string[] = [];
  const org = gh([`orgs/${REPO.split("/")[0]}`]) as {
    deploy_keys_enabled_for_repositories?: boolean;
  };
  if (org.deploy_keys_enabled_for_repositories !== true)
    problems.push("the organization doesn't allow deploy keys, which the plugin's release uses");
  const repo = gh([`repos/${PLUGIN_REPO}`]) as Record<string, unknown> & {
    security_and_analysis: Record<string, { status: string }>;
  };
  for (const [key, value] of Object.entries(PLUGIN_REPOSITORY))
    if (repo[key] !== value)
      problems.push(
        `${PLUGIN_REPO} ${key} is ${JSON.stringify(repo[key])}, want ${JSON.stringify(value)}`,
      );
  for (const [key, value] of Object.entries(SECURITY))
    if (repo.security_and_analysis[key]?.status !== value)
      problems.push(`${PLUGIN_REPO} ${key} is not ${value}`);
  const keys = gh([`repos/${PLUGIN_REPO}/keys`]) as { title: string; read_only: boolean }[];
  if (
    !keys.some(
      (key) =>
        key.title === PLUGIN_DEPLOY_KEY.title && key.read_only === PLUGIN_DEPLOY_KEY.read_only,
    )
  )
    problems.push(`${PLUGIN_REPO} has no write deploy key "${PLUGIN_DEPLOY_KEY.title}"`);
  if (keys.length !== 1)
    problems.push(`${PLUGIN_REPO} has ${keys.length} deploy keys, want only the release's`);
  const secrets = gh([`repos/${REPO}/environments/${RELEASE_ENVIRONMENT}/secrets`]) as {
    secrets: { name: string }[];
  };
  if (!secrets.secrets.some((secret) => secret.name === "PLUGIN_DEPLOY_KEY"))
    problems.push(`the "${RELEASE_ENVIRONMENT}" environment has no PLUGIN_DEPLOY_KEY`);
  const live = gh([`repos/${PLUGIN_REPO}/rulesets`]) as { id: number; name: string }[];
  for (const ruleset of desiredRulesets(".github/plugin-rulesets")) {
    const match = live.find((candidate) => candidate.name === ruleset.name);
    if (!match) {
      problems.push(`${PLUGIN_REPO} ruleset "${ruleset.name}" is missing`);
      continue;
    }
    if (!same(ruleset, gh([`repos/${PLUGIN_REPO}/rulesets/${match.id}`])))
      problems.push(
        `${PLUGIN_REPO} ruleset "${ruleset.name}" differs from .github/plugin-rulesets`,
      );
  }
  return problems;
}

/** The plugin repository's settings and rulesets; its deploy key is made once, by hand (release.md). */
function applyPlugin(): void {
  gh([
    "-X",
    "PATCH",
    `orgs/${REPO.split("/")[0]}`,
    "-F",
    "deploy_keys_enabled_for_repositories=true",
  ]);
  gh([
    "-X",
    "PATCH",
    `repos/${PLUGIN_REPO}`,
    "-F",
    "has_issues=false",
    "-F",
    "has_wiki=false",
    ...Object.entries(SECURITY).flatMap(([key, value]) => [
      "-f",
      `security_and_analysis[${key}][status]=${value}`,
    ]),
  ]);
  const live = gh([`repos/${PLUGIN_REPO}/rulesets`]) as { id: number; name: string }[];
  for (const ruleset of desiredRulesets(".github/plugin-rulesets")) {
    const match = live.find((candidate) => candidate.name === ruleset.name);
    const body = JSON.stringify(ruleset);
    if (match) gh(["-X", "PUT", `repos/${PLUGIN_REPO}/rulesets/${match.id}`, "--input", "-"], body);
    else gh(["-X", "POST", `repos/${PLUGIN_REPO}/rulesets`, "--input", "-"], body);
  }
}

const mode = process.argv[2];
if (mode === "apply") {
  apply();
  applyPlugin();
} else if (mode !== "verify") {
  console.error("usage: settings.ts <verify|apply>");
  process.exit(2);
}
const problems = [...verify(), ...verifyPlugin()];
if (problems.length > 0) fail(problems, `GitHub settings of ${REPO} and ${PLUGIN_REPO}`);
console.log(
  `✓ GitHub settings of ${REPO} and ${PLUGIN_REPO} match tools/github/settings.ts, .github/rulesets and .github/plugin-rulesets`,
);
