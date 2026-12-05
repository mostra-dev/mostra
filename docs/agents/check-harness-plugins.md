# Check the harness plugins

Use when a change touches the harness plugin (`tools/plugins/`), turns on one of its features
(`features.localMcp` in WP-15, `features.remoteMcp` in WP-30), changes the Skill's frontmatter or
layout, or before a plugin is submitted to a directory. CI's `docs` job builds the plugin and
runs `node tools/plugins/cli.ts check` on every such change; this playbook adds what CI can't:
each harness's own CLI loading it (D162).

1. **Install the harness CLIs** you don't have, outside the repository (D49; the external `Active`
   disk when the system disk is tight): `npm install @google/gemini-cli @github/copilot skills`
   into a scratch directory, and `uv` for skills-ref. Claude Code and Codex are usually installed.
   Record each version you use. The versions `harness-plugins.yml` runs, and its loopback registry,
   are pinned with their whole trees in `tools/plugins/harnesses/package-lock.json`, installed with
   `npm ci --prefix tools/plugins/harnesses` (MT-10); move them there, through Renovate or by hand
   with `npm install --package-lock-only` in that folder.
2. **Run** `tools/plugins/try-harnesses.sh <empty scratch dir>`, with
   `MOSTRA_HARNESS_BIN=<scratch>/node_modules/.bin` when the CLIs aren't on `PATH`. It builds the
   plugin, runs the check, and loads it in Claude Code (`claude plugin validate --strict`, then an
   install in a scratch `CLAUDE_CONFIG_DIR`), Codex (a scratch `CODEX_HOME`), Gemini CLI, Copilot
   CLI (scratch homes), the `skills` CLI and skills-ref. Each line says what the harness found.
3. **With a server feature on**, also start the server the plugin declares from each harness, and
   check that it sends nothing (D148). On this machine: `tools/plugins/try-servers.sh <built
   plugin> <empty scratch dir>` starts it from Claude Code (`claude mcp list`), Gemini CLI
   (`gemini mcp list`) and Codex (its app server's `mcpServerStatus/list`, no model asked), lists
   it in Copilot CLI (which starts servers only signed in), and fails when a loopback collector
   receives an event or an install ID or queue appears; `npm_config_registry` must serve the
   launch's `@mostra/cli` version (a loopback registry of the branch's packed tarballs, before a
   release). On macOS, Linux and native Windows (x64 and arm64): add the label `check:harnesses`
   to the pull request, which runs `.github/workflows/harness-plugins.yml` (the same tool, the
   branch's tarballs in a loopback registry, the plugin built with `--prove localMcp` so the run
   proves a launch the definition hasn't turned on yet). On Windows `npx` is `npx.cmd`, which a
   harness that starts servers without a shell can't run. Where one can't, change that harness's
   launch in `tools/plugins/build.ts` and prove it again on all three: every system reads the same
   manifest, so a `cmd /c npx …` launch would break macOS and Linux; use the harness's own
   per-system setting where it has one. List each system the launch started on in
   `features.localMcp.verifiedOn`; the check keeps the feature off until all three are there.
4. **Cursor and Muse Code** need what the script can't give them: Cursor's agent CLI manages
   marketplaces only after sign-in (copy the built plugin to `~/.cursor/plugins/local/mostra` and
   reload Cursor instead), and Muse Code's plugins are a developer preview (`muse plugins
   validate`). Check them when an account is at hand, and say so when not.
5. **Re-verify the directories' rules** before a submission, against their own pages on the day
   (D147): Anthropic's pre-submission checklist, OpenAI's submission and desktop-only pages, Grok
   Build's `CONTRIBUTING.md`. A rule that changed goes into `tools/plugins/check.ts` with a seed in
   `tools/test/plugins.test.ts`, and into `docs/design/VERIFIED_FACTS.md`. Submitting is Mirza's.
6. **Claude's directory's folder** (MT-07). The build writes `claude-directory/` beside the full
   plugin (`features.claudeDirectory`, `tools/plugins/claude-directory.ts`): the Skill with each
   example as one Markdown file, the remote MCP server alone, and nothing the directory refuses
   from an organization that isn't verified. `check` holds it to the directory's own rules
   (`checkClaudeDirectory` in `check.ts`: each rule names its source and the day it was read, and
   `tools/test/claude-directory.test.ts` plants a violation of each); everything outside the folder
   stays byte for byte as without it. Step 2's script installs the folder in Claude Code from disk
   and fails unless it loads one Skill and the remote server alone, and unless every harness still
   loads exactly one Skill from the root. Claude Code's own `claude plugin validate` doesn't apply
   the rules for organizations that aren't verified (it passes the root too), so the portal's
   **Validate** is the check of record: push the tree to a branch of `mostra-dev/mostra-plugin`
   (`git push` of a build, never to `main` or a `v*` tag), then Mirza opens
   `claude.ai/directory/manage`, **Submit new**, **Plugin bundle**, the repository with plugin path
   `claude-directory` and that branch, and **Validate**, and stops there: nothing is submitted
   until he chooses to. Record the report's findings in VERIFIED_FACTS. A rule the portal adds
   goes into `checkClaudeDirectory` with its seed; a release the portal refuses is a finding for
   the next unit, never a reason to loosen the check.

**Done when** the script reports every installed harness `✓` and none `✗`, the harnesses it
skipped are named in your report with the reason, any rule that changed is in the check, and,
before a submission from `claude-directory/`, the portal's validation of it has no blocking
finding.
