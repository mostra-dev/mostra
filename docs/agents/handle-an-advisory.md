# Handle a dependency advisory

Use when the `advisories` job is red (in a pull request, the merge queue, a full run, or the daily
`Advisories` workflow on `main`, `advisories.yml`), when
Dependabot or Renovate reports an advisory, or when an explanation in `osv-scanner.toml` reaches its
review date. The policy is D191; the check is `tools/advisories/` (`pnpm check --job advisories`).

1. **Read it.** `node tools/advisories/cli.ts` lists each advisory that is neither fixed nor
   explained, by lockfile, package version and ID, with the versions OSV names as fixing it. Read
   the advisory itself (osv.dev or the GitHub advisory) and find what depends on the package:
   `pnpm why -r <name> --depth 6`, or `cargo tree -i <crate> --target all`.
2. **Fix it when a fixed release exists**, each as its own pull request with `ci:full` (D191 item 2):
   - a dependency the repository names: its Renovate pull request, or the catalog entry
     (`docs/agents/update-dependency.md`);
   - a package only a dependency names, with a fixed release inside the dependent's range: an
     override in `pnpm-workspace.yaml` from below the fixed release to its line
     (`name@<1.2.3: ^1.2.3`), with a comment naming the advisory and who depends on it, then
     `pnpm install --lockfile-only`. If that resolution changes more than the package (an optional
     peer bound across projects, as Excalidraw's Sass was), find why before committing, and run
     `pnpm install --lockfile-only --fix-lockfile` to drop a stale binding;
   - a crate: `cargo update -p <crate>`, then `cargo deny --locked check`;
   - a release younger than the 7-day age waits until it is old enough (pnpm refuses it before).
   A change to what a runtime bundle ships gets a changeset for `@mostra/runtime`.
3. **Explain it when no fixed release can be taken** (none exists, or only a major the dependents'
   ranges exclude) **and it doesn't reach Mostra's users**: add to `osv-scanner.toml`

   ```toml
   [[IgnoredVulns]]
   id = "GHSA-xxxx-xxxx-xxxx"
   effectiveUntil = 2027-03-04
   reason = "What the advisory is, the one path by which it reaches Mostra and why that path can't be exploited, and what would fix it."
   ```

   One entry per advisory ID (an alias matches too; an npm advisory by its GHSA ID, which GitHub's
   dependency review then allows too, through `tools/advisories/explained.ts`), a reason that names
   the path, and a review date at most 183 days away. An advisory that can be exploited through
   what users install or run is fixed, never explained: a fix that needs a code change, or an
   override across a major, is a finding for the package that owns the code.
4. **At a review date**, the advisory is reported again: fix it now if a fixed release exists, or
   check the reason still holds and move the date, in a pull request of its own.
5. **An explanation whose advisory is gone** (fixed, or withdrawn) fails the check: remove it.

**Done when** `node tools/advisories/cli.ts` prints `✓ advisories`, the pull request's `advisories`
leg is green, and every new entry in `osv-scanner.toml` names its path and its review date.
