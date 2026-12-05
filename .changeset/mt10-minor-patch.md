---
"@mostra/runtime": patch
"@mostra/verify": patch
"@mostra/kit": patch
"@mostra/protocol": patch
---

Third-party minor and patch releases: ws 8.23.0 (fixes GHSA-37g9-w4hg-h9qr) under the remote server's binding, React Router 8.5.2 (fixes GHSA-2rq8-3rm6-2w8f and GHSA-qhgm-jj2j-75wj) in the warm set pages use, Playwright 1.65.1 under verify (a newer Chrome Headless Shell, which setup fetches once), and Vite 8.3.8, Rolldown 1.3.3, Tailwind CSS 4.3.5 and the kit's libraries at their latest patches. The published type declarations keep a number written in hexadecimal as written (`WAIT_MAX_MS = 0x7fffffff`, the same value).
