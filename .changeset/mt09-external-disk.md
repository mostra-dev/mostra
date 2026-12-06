---
"@mostra/verify": patch
"@mostra/runtime": patch
---

`verify` works with its browser on an external disk on macOS (#106). The system's privacy control for removable volumes kept the browser's separate GPU process from reading its own files there, so every page ended `MOSTRA_RUNTIME_NOT_READY` or `MOSTRA_VERIFY_CRASHED`; on macOS the verify browser now draws in its own process, which reads them, with the same pixels.
