---
"@mostra/runtime": patch
---

The Windows runtime bundles' helpers (`mostra-win`) are built with serde_json 1.0.157, which fixes RUSTSEC-2026-0649 (a `RawValue` deserialized from a map skipped JSON validation) and RUSTSEC-2026-0650 (parsing a `Value` from untrusted input could overflow the stack). The published `mostra-host` crate's range already admits it: `cargo update -p serde_json` takes it.
