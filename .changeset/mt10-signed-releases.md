---
"@mostra/cli": patch
---

Each release's tag is now an annotated tag signed with gitsign by the release workflow, and each GitHub release carries the runtime bundles' build provenance as `mostra-<version>.intoto.jsonl`; SECURITY.md says how to verify a tag, a bundle and an npm package.
