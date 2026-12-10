---
"@mostra/react": patch
"@mostra/protocol": patch
"@mostra/shell": patch
---

Older comments no longer appear in the wrong place. A comment's anchor now records its format (`ReviewAnchor.format`, `2`); one without it, and without the tab or section it was made in, is placed only where its words stand once with all their recorded surrounding text, never by its path or its box. Where a comment's words stand in several places and none of their surrounding text agrees, no pin is drawn. A thread whose place isn't found says "Its place wasn't found on this version of the page." Comments made before 0.24.0 may show no pin and say so.
