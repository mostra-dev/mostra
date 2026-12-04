---
"@mostra/shell": patch
"@mostra/runtime": patch
---

The shell no longer ships or serves a source map (#269): its build makes none, and neither a local instance nor a remote server serves a `.map` file of the shell, whatever a build left beside its scripts.
