---
"@mostra/sdk": patch
"@mostra/cli": patch
---

The runtime bundle's archive is unpacked with tar 8 (twenty node-tar advisories fixed upstream). A bundle path with a backslash is now refused on every platform, as it already was outside Windows.
