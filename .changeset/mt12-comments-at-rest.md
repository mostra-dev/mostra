---
"@mostra/react": patch
---

Long pages with comments no longer keep the browser busy. The review layer reads the page's text once per change of that text, not for every comment on every scroll, change and second, so a long page idles like one without comments, whether or not the commented words are still on it. The selection's Comment button appears as soon as the pointer comes up. Publish a page again to give it this: a published version keeps the comment code it was built with.
