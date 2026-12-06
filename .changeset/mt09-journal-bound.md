---
"@mostra/protocol": patch
"@mostra/react": patch
"@mostra/shell": patch
---

A live page starts at once when the browser's store for unsent answers (IndexedDB) is slow to open or never does (#222). Until it opens, edits are kept in memory and saved as they go; if it hasn't opened after 8 seconds, the page says plainly that this browser isn't keeping answers on the device. When the store opens later, everything kept meanwhile moves into it, and what a closed tab left there is sent. A page inline in a chat app follows the same rule and says so in its bar. `mostra/fields` gains `journal: "memory"` for the shell.
