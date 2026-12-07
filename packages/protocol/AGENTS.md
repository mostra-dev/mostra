# @mostra/protocol

The vocabulary every other package imports: IDs, protocol revisions, diagnostics, protocol
method schemas, and the one JSON-RPC 2.0 core every Mostra connection uses (D83). Audience:
everything. It runs in browsers, workers and Node, so it has no I/O and
imports nothing but `zod` (tools/package-map.ts).

## Invariants it owns

- **Additive evolution (D32, HO-07).** Within a revision, wire schemas only gain optional fields,
  definitions and enum values. The `api` job's schema check rejects anything else against the
  base; a breaking change needs a new entry in `HOST_PROTOCOL_REVISIONS`. A receiver reads what
  a peer sends through `receivable(schema)`, which accepts enum values and union members a newer
  peer added and still checks everything else (#45); `RpcPeer.call` does so for results. Code
  that gates on such a value (a verdict, a check, a wait) passes only on a value it knows means
  passing, so a newer value fails closed.
- **Stable diagnostic codes (AX-03).** A released code keeps its meaning and is never removed; mark
  it `deprecated` instead. Every code has a title, hint and docs text.
- **One JSON-RPC core (D83).** `src/rpc/` holds the only JSON-RPC implementation: `RpcPeer`,
  `RpcError`, the message schemas and newline framing. Every connection uses it: the host protocol,
  child-process messaging and the shell bridge. It has no batches in revision `2026-10-10`, no I/O
  and no Node built-ins, and its size is gated (`size-limit`). Errors always carry a diagnostic in
  `error.data`.
- **The shell's side of the bridge has a budget (D189 item 9).** `connectBridge` with `budgetMs`
  (the shell's default `BRIDGE_SHELL_BUDGET_MS`, 250 ms a second, after a burst of
  `BRIDGE_SHELL_BURST_MS`, 1 s, so a page's load is read at once) reads over-budget messages in a
  later second, unread until then and in order, up to `BRIDGE_HELD_MAX` (past it, the newest are
  dropped, `over-budget`): a browser builds a message's data only when it is read, so a flood costs
  nothing it holds back; a message from a window that isn't its peer costs
  nothing. `schedule` and `now` are the timers and clock, for tests. The artifact's
  side has none. The clock is `globalThis.performance` or `Date.now`: the package has no platform
  types.
- **ID forms (INTERFACES §1).** IDs are opaque `<prefix>_<body>` strings; callers validate them and
  never read meaning from the body.

## Where things are

- `src/index.ts` is the public interface; `etc/protocol.api.md` is its committed API report.
- `src/operator.ts` is `@mostra/protocol/operator`, the remote server's operator contract (INTERFACES
  §18.6, D167): the ports, the server handle, their schemas, `OPERATOR_REVISION`,
  `OPERATOR_TIME_LIMITS` and `defineOperator`; since WP-31 the `invitations` port and its
  `Invitation` (D168 item 9); since MT-03 `LimitQuery.versionId`, the `bytes.held` counter and
  `IdentityProvider.verifies` (D169); since MT-08 `Invitation.sender.handle`, `LimitQuery.outputDigest`, `OperatorRefusal`
  (a delivery refused for good is set aside) and the handle's optional `setAside` and `redeliver`
  (D189 item 11). An operating layer imports nothing else of Mostra,
  so it imports nothing with I/O and evolves additively under its own report,
  `etc/protocol-operator.api.md` (`mostra-tools.apiReports` in `package.json` names each subpath
  with a report; the `mostra` key belongs to plugins, D172).
- `src/plugin.ts` is `@mostra/protocol/plugin`, the plugin system's rules (INTERFACES §14, D172):
  the manifest schema and `checkPluginManifest` (`src/plugin/manifest.ts`, published as
  `schemas/plugin-manifest.schema.json`), `PLUGIN_CONTRACTS` with the versions this release
  implements (`contract-versions.generated.ts`, written by `tools/release/versions.ts sync` from
  the contract packages) and `stampServed`, `CORE_COMMANDS` (every word of Mostra's own a plugin
  command can't take), license classing over the SPDX list (`license.ts`; the list is
  `data/spdx/`, and `node scripts/spdx.ts` writes `spdx.generated.ts`, which a test checks against
  it), and shadcn's registry item schema with `parsePackAddress` (`registry-item.ts`). Only the
  instance, the CLI and tools import it, so pages never load the SPDX table. Its wire types and
  the `plugin/*` and `pack/add` methods are in the main entry (`src/plugins.ts`,
  `src/methods/plugin/`, `src/methods/pack/`).
- `src/team.ts` holds the team's wire shapes (D168): respondents and the roster, the page's
  projection of them, presence; `src/team-settings.ts` the manifest's `team` setting, apart so
  `manifest.ts` imports nothing that imports it.
- `src/diagnostics/codes/<area>.ts` holds one area's codes. Add codes with `pnpm gen diagnostic`
  ([playbook](../../docs/agents/add-diagnostic.md)).
- `src/rpc/` is the JSON-RPC core; a transport feeds `RpcPeer.receive` or `receiveLine` and sends
  what its `send` callback gets.
- `src/methods/` holds protocol methods. Add one with `pnpm gen protocol-method`
  ([playbook](../../docs/agents/add-protocol-method.md)).
- `scripts/wire-schemas.ts` lists the published JSON Schema bundles; `schemas/` holds them.

## Tests to run

`pnpm --filter @mostra/protocol test`, then `pnpm check --affected`. After a schema change, run
`pnpm --filter @mostra/protocol gen:schemas`, then `cargo run -p mostra-host-codegen -- write` (the Rust
crate's wire types, whose snapshot test fails otherwise, D143); after a catalog change,
`node tools/docs/diagnostics.ts write`.

## Gotchas

- `isolatedDeclarations` is on, so every export needs an explicit type. Schemas are written as
  `export const X: z.ZodType<X> = …` next to a hand-written `interface X`: the public type stays
  readable and the schema is checked against it.
- Register every wire schema in `wireRegistry` with a stable `id`. The id is its name in the
  published JSON Schema and can't change within a revision.
- Use `exactOptional()` for optional fields, because `exactOptionalPropertyTypes` is on.
- Codes on the wire accept any area, so older clients survive newer codes. Producers use
  `createDiagnostic` with a cataloged code.
- The build keeps one module per source file (`unbundle`), so a browser bundle that imports only
  `RpcPeer` doesn't carry every diagnostic's text. Code in `src/rpc/` builds diagnostics from the
  HOST catalog alone (`hostDiagnostic`) for the same reason.
- No DOM or Node types: browser and timer globals the package needs are declared in
  `src/*.d.ts`.
