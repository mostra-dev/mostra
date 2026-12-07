#!/usr/bin/env node
/**
 * The GHSA IDs `osv-scanner.toml` explains, comma-separated on stdout, for GitHub's dependency
 * review (`allow-ghsas` in ci.yml): one home for every explanation (MT-10, D191 item 3). Fails,
 * printing nothing, when the file breaks the policy's form.
 *
 *   node tools/advisories/explained.ts [osv-scanner.toml]
 *
 * Node.js built-ins only: the dependency review job installs nothing.
 */
import { readFileSync } from "node:fs";
import { explainedGhsas } from "./policy.ts";

const { ids, problems } = explainedGhsas(
  readFileSync(process.argv[2] ?? "osv-scanner.toml", "utf8"),
);
if (problems.length > 0) {
  console.error(`✗ osv-scanner.toml:\n  ${problems.join("\n  ")}`);
  process.exit(1);
}
process.stdout.write(ids.join(","));
