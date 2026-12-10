---
"@mostra/cli": patch
---

Anonymous CLI usage data now works in release builds. Earlier releases were built without the telemetry endpoint and sent nothing. The standalone `mostra` CLI sends the anonymous events listed at https://docs.mostradev.com/telemetry. It prints a notice once before it sends anything; in the EU, the EEA, the UK, Switzerland and nearby countries, and when the time zone is UTC or unknown, it asks first and sends nothing until you say yes. Turn it off with `mostra telemetry off`, `MOSTRA_TELEMETRY=0` or `DO_NOT_TRACK=1`. Embedded use never sends anything: the SDK, the Rust crate, an instance a host starts, and `mostra mcp --embedded`, as harness plugins start it.
