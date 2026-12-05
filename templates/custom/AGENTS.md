## This page's template: custom

A page in its own design: no theme and none of the kit, only `styles.css` over Tailwind's baseline. Start here when the person's brand, or a look you were asked to match, matters more than Mostra's themes. Fields, the trusted Submit and counts by choice work the same as on any page.

1. Replace the invitation with your page, and `styles.css` with your design. Plain CSS works as it is; a file that uses `@theme` or `@apply` needs `@import "tailwindcss";` as its first line, or a place in the manifest's `kit.theme` stack.
2. Keep every answer a field with a stable ID and a label, and give every input a real `<label>`.
3. Verify, and look at both screenshots: with no theme, contrast and the phone layout are yours to check. Verify's accessibility check reports text below contrast.
4. Publish. For one person, hand out the link. For several people, name each with `mostra roster add . ada@example.com --name "Ada Lovelace"` and give each their own link: on this one-answer-per-person page, a shared link would show one person's answers to the next. Then wait with `mostra wait . --until submitted:all`.

To keep your design but borrow a part, use the kit's parts anyway (`@/components/ui/button`) and restyle them with `className`; `mostra add button` copies a part here to edit.
