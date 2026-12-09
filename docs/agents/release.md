# Release Mostra

Use after Mirza accepts a work package, whose acceptance authorizes publishing it (D36). One
release publishes every package of the fixed release group at one version, the six runtime
bundles, their `SHA256SUMS`, their provenance (an attestation, also attached as
`mostra-<version>.intoto.jsonl`), a tag signed with gitsign, and (once a crate is publishable) the crates
(EN-05, D67, `.github/workflows/release.yml`).

1. **The package is merged.** Its changesets are on `main`, merged through the merge queue, whose
   `CI` run of the merge group was green, its release rehearsal included (`release-build.yml`):
   every bundle built, audited and smoke-tested with no Node.js, every package packed and dry-run
   published, and the npm path smoke-tested on Node.js 22. `main` itself runs no rehearsal (D152);
   the nightly `CI` run checks it whole. Don't release from a `main` whose nightly is red.
2. **The first release only: Mirza's account steps.** He runs `tools/release/npm-setup.sh` in a
   terminal (signed in to npm as an owner of `@mostra` and `create-mostra`, 2FA on). It
   authenticates once (he chooses "skip two-factor authentication for the next 5 minutes"), then
   for each package publishes a placeholder if it's new, configures its trusted publisher
   (`mostra-dev/mostra`, `release.yml`, environment `release`, direct publish), checks npm now
   reports exactly that, and sets "Require two-factor authentication and disallow tokens". It stops
   on anything npm doesn't answer clearly, and can simply be run again; it ends with "Done: every
   package has its trusted publisher". Each configuration expires unless it publishes within 2
   days, so the release runs right after. `--check` reports the state without changing anything
   (it reads "unreadable EOTP" where npm wants a second factor). A package new to npm needs the
   same steps before the release that first carries it, named on the command line: the six
   extension contracts (WP-16, versioned on their own outside the group) are
   `tools/release/npm-setup.sh @mostra/contract-anchor-provider @mostra/contract-cli-command
   @mostra/contract-connector @mostra/contract-embed-engine @mostra/contract-exporter
   @mostra/contract-verify-check`.
3. **Open the version pull request.** From the new `origin/main`, on a branch `release/v<version>`:
   `GITHUB_TOKEN=$(gh auth token) pnpm changeset version` (the changelog names each change's pull
   request through GitHub's API), then `node tools/release/versions.ts sync` (the host crate and the
   Agent Skill's `@mostra/cli@<version>` pins take the group's version; Changesets knows nothing of
   Cargo or the Skill, and repo lint refuses a crate or a pin that differs),
   then `pnpm install` (the lockfile takes the new versions), then
   `pnpm check --job format-lint --job docs` (repository lint holds every version, the crate and
   the Skill's pins to one; the docs job rebuilds the references and the plugin that name it), a
   minute. Don't run `pnpm check --affected` here: a version touches every package, so it reruns
   every suite for half an hour on code the merge queue already checked, and the pull request's
   own CI (its release rehearsal included) and its merge-queue run check the same tree on every leg.
   Commit `chore(release): Mostra <version>` with `git commit -s`, push, and open the pull request
   with the version's changelog. Every package of the group, the host crate and the Skill's pins
   move to one version; nothing else changes. Before this pull request, `CI`'s release rehearsal rehearses
   the version its pending changesets make (`versions.ts plan` and `rehearse`), or the next patch
   when none is pending and npm already has the tree's version (#69): npm refuses even a dry run
   over a version it has. The version pull request itself rehearses its own version.
4. **Merge it through the merge queue when CI is green.** On `main` the `Release` workflow's `plan` job
   (`packages/bundle/scripts/github-release.ts state`) sees a version with no changeset pending
   and no published release, and the `publish` job runs in the `release` environment (only `main`
   may deploy there, one run at a time). In this order (D191): it attests the bundles; writes the
   attestation into the assets as `mostra-<version>.intoto.jsonl` and verifies every archive
   against it offline; makes the draft release `v<version>` with the six archives, their asset
   records, `SHA256SUMS` and that provenance (14 assets); signs the tag `v<version>` at the
   release's commit with gitsign through the run's OIDC identity, checks it with `git verify-tag`
   and `gitsign verify-tag` and pushes it (`packages/bundle/scripts/release-tag.ts`); publishes the
   release on that tag (immutable from then on); checks from outside that the release holds exactly
   those bytes and that each pinned URL downloads; then publishes the npm packages with provenance;
   and last the
   crates, from the release's tag with the same pins as `@mostra/sdk`
   (`crates/mostra-host/bundles.json`, which the crate's build embeds and refuses for another
   version), through crates.io trusted publishing (`tools/release/crates.ts plan` names what to
   publish). So the `@mostra/sdk` npm and the crate always pin archives that exist. Then the
   harness plugin, in two jobs so its deploy key never meets installed code: `plugin-build` builds
   and checks it from the release's tag (`tools/plugins/cli.ts build` and `check`, with the
   release's telemetry endpoint, so its README discloses what the CLI sends) and uploads it with
   its SHA-256; `plugin` (the `release` environment, `PLUGIN_DEPLOY_KEY`, nothing installed)
   checks that digest and publishes it to `mostra-dev/mostra-plugin` (`tools/plugins/publish.ts`):
   one commit on `main` tagged `v<version>`, or for a version older than one published already,
   the tag alone on a commit off `main`, which keeps the newest. A re-run is a no-op once the tag
   holds the same tree, and a tag that holds another tree fails the job: a published plugin tag
   never moves. The plan asks for the plugin while its repository lacks this version's tag and
   the tag's source has the generator, so a plugin job that failed after npm finished runs again
   on the next run, whatever npm holds. **The telemetry endpoint** is the repository variable
   `MOSTRA_RELEASE_TELEMETRY_ENDPOINT` (`https://telemetry.mostradev.com/v1/events`, set since
   1.0.1, D193); the plan reads it once, refuses to publish when it is empty or not an `https:`
   address (through 1.0.0 it was unset, and no release sent anything, #383), and every build of
   the release takes that value: the bundles' CLI, the npm packages and the plugin's README. To
   change it: `gh variable set MOSTRA_RELEASE_TELEMETRY_ENDPOINT --repo mostra-dev/mostra --body
   <https address>`; the next release carries it.
5. **A crate's first release only: Mirza's token.** crates.io configures a trusted publisher only
   for a crate that exists, so a crate's first version waits: the `publish` job's summary says
   "First release of mostra-host". Mirza runs `tools/release/crates-setup.sh <version>` in a
   terminal: it publishes the crate from the release's tag with the pins the published
   `@mostra/sdk` carries (checked against the release's `SHA256SUMS`), using a token he pastes
   (scope `publish-new`), then names the two last steps: add the trusted publisher on crates.io
   (`mostra-dev/mostra`, `release.yml`, environment `release`) and revoke the token. Every later
   release publishes the crate itself.
   **The plugin repository, once** (done in WP-14; `node tools/github/settings.ts verify` checks
   it): `mostra-dev/mostra-plugin` exists, public, without issues, with the rulesets of
   `.github/plugin-rulesets` (`main` never rewritten, `v*` tags never moved or deleted); the
   organization allows deploy keys; the repository's one deploy key, `release`, with write access,
   is the public half of `PLUGIN_DEPLOY_KEY`, and that secret is set on the `release` environment
   only. To replace the key:
   `ssh-keygen -t ed25519 -N '' -C mostra-plugin-release -f <scratch>/key`, then
   `gh repo deploy-key add <scratch>/key.pub --repo mostra-dev/mostra-plugin --allow-write --title release`
   and `gh secret set PLUGIN_DEPLOY_KEY --env release --repo mostra-dev/mostra < <scratch>/key`,
   then remove the old key (`gh repo deploy-key delete <id> --repo mostra-dev/mostra-plugin`) and
   delete the scratch key. Submitting the plugin to a directory is Mirza's (D147).
   **Then the docs site** (AX-07, D187): `docs (build)` checks out the release's tag and builds
   the site with no secret; `docs`, in the `release` environment (only `main` deploys there, as
   npm's publishing does), checks the built tree's digest and uploads it to the `mostra-docs`
   Worker with Node.js built-ins alone (`apps/docs/scripts/deploy.ts`, from the same tag). A push
   to `main` builds the preview the same way into `mostra-docs-preview` (`docs.yml`, the
   `docs-preview` environment, only `main`), with `noindex` on every response, and deploys the
   GitHub Pages redirect site. A docs deploy that failed is run again by running the Release
   workflow by hand on `main` (`gh workflow run release.yml --ref main`): with nothing to publish,
   it builds and deploys the current release's docs again. No environment deploys from a tag,
   which anyone who may push can create (the Opus review of WP-26, finding 1).
   **The Cloudflare token, once** (`node tools/github/settings.ts verify` checks the environments'
   policies, and reports any environment beyond them): Mirza makes a Cloudflare API token that can
   only edit the account's Workers scripts and sets it on both environments that deploy a Worker:
   `gh secret set CLOUDFLARE_API_TOKEN --env release` and `--env docs-preview`; the account's ID
   is a variable of both (`gh variable set CLOUDFLARE_ACCOUNT_ID --env release` and
   `--env docs-preview`). After the first production deploy he attaches the custom domain
   `docs.mostradev.com` to the `mostra-docs` Worker in Cloudflare's dashboard (Workers,
   `mostra-docs`, Settings, Domains), so the token needs no DNS permission.
   **The MCP Registry entry, by hand** (`server.json`, `com.mostradev/mostra`; published on the
   day the listings go out, never by the workflow). Once, Mirza proves the name: with
   `mcp-publisher` installed (github.com/modelcontextprotocol/registry, its releases) and OpenSSL 3
   (macOS's own `openssl` is LibreSSL, which lacks Ed25519: `brew install openssl@3`), he makes an
   Ed25519 key (`openssl genpkey -algorithm Ed25519 -out key.pem`), adds a TXT record on the apex
   of `mostradev.com` holding `v=MCPv1; k=ed25519; p=<public key, base64>` (its value is what
   `openssl pkey -in key.pem -pubout -outform DER | tail -c 32 | base64` prints), and keeps the key
   in his password manager, never here; the apex keeps its other TXT records, and a rotated key's
   old record comes off. Each listing: from the release's tag, after npm holds
   `@mostra/cli@<version>` with its `mcpName` (`npm view @mostra/cli@<version> mcpName` prints
   `com.mostradev/mostra`), `node tools/registry/check.ts` passes, then
   `MCP_PRIVATE_KEY=<the key's private bytes in hex> mcp-publisher login dns --domain mostradev.com`
   (the hex is what `openssl pkey -in key.pem -noout -text | sed -n '/priv:/,/pub:/p' | sed '1d;$d' | tr -d ' :
'`
   prints) and
   `mcp-publisher publish`; `curl "https://registry.modelcontextprotocol.io/v0/servers?search=com.mostradev/mostra"`
   shows the version.
6. **A failure part-way** finishes by itself, never by hand:
   - **Before the release is published** (a draft, nothing on npm): re-run the failed jobs, or let
     the next push to `main` run; the draft's assets are replaced by that run's, since nothing
     published names them yet.
   - **After the release is published, with npm incomplete:** re-run the failed jobs, or let the
     next push to `main` run. `plan` reports `finish`: the run builds every package from the
     release's tag, pins the release's own archives (never a new build), smoke-tests them, and
     publishes only what npm lacks. A package npm already has is skipped only when npm holds
     exactly that tarball; anything else fails the run before a byte is published. A re-run of
     the failed jobs keeps its plan's `fresh`, so its first step asks GitHub whether the release
     is published and, when it is, attests, drafts, signs and publishes nothing again: it takes
     the published release's own provenance asset, as `finish` does.
   - **npm has the version but the release isn't published** can't happen in this order; `plan`
     fails closed. Look before publishing anything by hand.
   - **The tag is pushed but the release isn't published** (the publish step failed after the
     signing step): re-run the failed jobs of that same run. Its `sign` step finds the tag at its
     own commit and verifies it instead of signing again. A later push to `main` can't finish it:
     its run builds another commit, and its first step after the plan (`release-tag.ts check`)
     stops at the tag ("a release tag never moves") before it attests or drafts anything, so the
     draft keeps the bytes the tag's run made; re-run the run whose commit the tag names.
   - **Signing failed** (Fulcio or Rekor unreachable, an OIDC error): nothing is published and no
     tag exists; re-run the failed jobs. The step's message names what refused it.

   - **npm refused a publish with 404** right after "Signed provenance statement": no trusted
     publisher matched (the job prints npm's `oidc` lines). Mirza runs `npm-setup.sh` again, then
     the failed `publish` job is re-run: the published release is kept and npm is finished.

   Never delete a tag or a published release: both are immutable (the release-tags ruleset,
   immutable releases); a release that can't be finished is replaced by the next version.
7. **Check it from outside** (external evidence for the progress report). npm's CDN keeps a 404
   it answered before the publish (the run asks for each version first) for a few minutes: a
   version that answers 404 right after a green `publish` job is read again with a cache-busting
   query (`…/<package>/<version>?nocache=<time>`) and the job's log, never republished
   (VERIFIED_FACTS, WP-15):
   - `npm view @mostra/cli@<version> dist.attestations` names a provenance attestation, and
     `npm audit signatures` in a project that installed it verifies;
   - `gh release view v<version>` lists six `mostra-<version>-<platform>.tar.gz`, their `.json`
     asset records, `SHA256SUMS` and `mostra-<version>.intoto.jsonl`;
     `gh attestation verify <archive> --repo mostra-dev/mostra --cert-identity
     https://github.com/mostra-dev/mostra/.github/workflows/release.yml@refs/heads/main` passes for
     one of them, and so does the same command with `--bundle mostra-<version>.intoto.jsonl`;
   - the `tag` job is green, and on a clean clone `git fetch origin tag v<version>` then
     `gitsign verify-tag v<version> --certificate-identity https://github.com/mostra-dev/mostra/.github/workflows/release.yml@refs/heads/main --certificate-oidc-issuer https://token.actions.githubusercontent.com`
     says `Validated Certificate claims: true` (SECURITY.md);
   - on a clean machine, `npm create mostra@latest my-artifact`, then
     `npx @mostra/cli verify my-artifact` and `npx @mostra/cli publish my-artifact`;
   - on a clean home (a fresh `HOME`, nothing in `MOSTRA_CONFIG_DIR`),
     `TZ=America/New_York npx -y @mostra/cli@<version> telemetry status --json` answers
     `"enabled":true` with the release's `"endpoint"`, and `"enabled":false` with
     `DO_NOT_TRACK=1` (`do-not-track`) and with `MOSTRA_TELEMETRY=0` (`variable`); in an ask-first
     zone (`TZ=Europe/Berlin`) it answers `"enabled":false` with `"askFirst":true` (#383, D193);
   - a fresh Rust program depending on `mostra-host = "<version>"` spawns an instance on a fresh
     `MOSTRA_CACHE_DIR`: it downloads, checks and caches the pinned bundle;
   - `git ls-remote https://github.com/mostra-dev/mostra-plugin v<version>` names the tag, and
     `claude plugin validate` passes on a clone of it;
   - the `Docs` workflow's run at `v<version>` is green, `curl -sI https://docs.mostradev.com/cli.md`
     answers 200 with `content-type: text/markdown`, `https://docs.mostradev.com/gallery.json`
     names `<version>`, and a diagnostic's link from the previous release
     (`https://mostra-dev.github.io/mostra/errors/MOSTRA_CLI_USAGE`) leads to its page there.

**Done when** the `publish`, `tag`, `plugin-build`, `plugin` and `docs` jobs are green, the release is published with its 14 assets on its signed tag, every
package of the group shows `<version>` on npm with provenance, `mostra-host` shows `<version>` on
crates.io, the plugin repository has the tag `v<version>`, the docs site serves `<version>`, and
the clean-machine checks passed.
