---
"@mostra/protocol": patch
"@mostra/react": patch
"@mostra/shell": patch
"@mostra/verify": patch
"@mostra/runtime": patch
---

Comments work inside tabs and other parts of a page that can be hidden (#250). A comment's anchor keeps the tab, `details` or named part it was made in and the field it points at, and never a path through an ID React or a component library generated. While its tab isn't shown, the comment draws no pin, and its thread says where it is ("In the tab “Round 1”"). Showing the comment chooses that tab again. Its crop is taken with that tab open, and a place the page no longer shows fails with its reason rather than picturing another place. Comments made before this release keep their anchor; one whose words are gone shows no pin instead of one where they stood.

The Comment button beside selected words stays readable on hover and while pressed, in both themes, and stays where it first appears, so the first click opens the comment box (#257). Pressing it no longer moves it, and it appears once the selection is made rather than following the words while they are still being dragged over.
