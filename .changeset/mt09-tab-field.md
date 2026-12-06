---
"@mostra/runtime": patch
---

`verify` no longer reports `MOSTRA_REGRESSION_FIELD_REMOVED` for a shared field (`scope: "artifact"`) the source still uses, as it did for every one, wherever it was used (#260); a field really removed from the source still is reported.
