---
"@mostra/verify": patch
"@mostra/runtime": patch
---

`mostra verify` names an error event that carries no error object by its message and place, instead of reporting "null" (#288), and takes the browser's own "ResizeObserver loop completed with undelivered notifications" notice as a hint (`MOSTRA_CONSOLE_WARNING`), since it breaks nothing, so a page that scales an element to its container passes.
