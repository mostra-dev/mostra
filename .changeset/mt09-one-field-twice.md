---
"@mostra/react": patch
---

One field ID used twice on a page is one shared value again (#233). Two `useField` calls with the same ID no longer loop the page into React's "Maximum update depth exceeded" when each gives its own label or options: the field's declaration is its first mount's. Two calls that declare the ID with another initial type, or through another hook, say so on the console, naming the ID and both declarations, beside verify's `MOSTRA_FIELD_DUPLICATE_ID`.
