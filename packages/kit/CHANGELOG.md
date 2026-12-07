# @mostra/kit

## 0.24.0

### Patch Changes

- [#341](https://github.com/mostra-dev/mostra/pull/341) [`fc9d6fd`](https://github.com/mostra-dev/mostra/commit/fc9d6fd1d877b8e1e238bcec86dfa3fcee087eff) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - The kit's source, which `mostra add` copies into a page, and `@mostra/react's` comments no longer cite internal planning references ([#309](https://github.com/mostra-dev/mostra/issues/309)).

- [#352](https://github.com/mostra-dev/mostra/pull/352) [`7331c27`](https://github.com/mostra-dev/mostra/commit/7331c279b4f1385dcc9fa011fb5ecc58f5f3dea4) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - The kit's on-demand whiteboard (Excalidraw) and 3D scene (drei) install cross-spawn 7.1.1 or later, which fixes GHSA-ghv9-86vm-4v8m, GHSA-m6qr-m48x-3xhh and GHSA-w3gc-668g-rf8f (command and argument injection on Windows) in the cross-env they bring.

- [#348](https://github.com/mostra-dev/mostra/pull/348) [`83290ee`](https://github.com/mostra-dev/mostra/commit/83290eefe3bc655196269c26af0cfcfed5421e57) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - Third-party minor and patch releases: ws 8.23.0 (fixes GHSA-37g9-w4hg-h9qr) under the remote server's binding, React Router 8.5.2 (fixes GHSA-2rq8-3rm6-2w8f and GHSA-qhgm-jj2j-75wj) in the warm set pages use, axe-core 4.14.1 in verify's accessibility check, and Vite 8.3.8, Rolldown 1.3.3, Tailwind CSS 4.3.5 and the kit's libraries at their latest patches. The published type declarations keep a number written in hexadecimal as written (`WAIT_MAX_MS = 0x7fffffff`, the same value).

- [#338](https://github.com/mostra-dev/mostra/pull/338) [`0e55f13`](https://github.com/mostra-dev/mostra/commit/0e55f13c24e258f9b89ea9e41b91651970a6aa57) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - The kit's on-demand whiteboard (Excalidraw) no longer installs Sass, which Excalidraw lists as a dependency but never uses.
- Updated dependencies [[`fc9d6fd`](https://github.com/mostra-dev/mostra/commit/fc9d6fd1d877b8e1e238bcec86dfa3fcee087eff), [`2a08af5`](https://github.com/mostra-dev/mostra/commit/2a08af5953143abdf1d0063d92f2308b609a0e09), [`6abf71d`](https://github.com/mostra-dev/mostra/commit/6abf71d10f1fa1306e28b00e3c32c359ecf6f865), [`c90fc4d`](https://github.com/mostra-dev/mostra/commit/c90fc4d75587b7fec4e76ec5debcc85a00ab3d14), [`081222e`](https://github.com/mostra-dev/mostra/commit/081222e66771d2e0eea8edcf79d4f70111254f26)]:
  - @mostra/react@0.24.0

## 0.23.1

### Patch Changes

- Updated dependencies []:
  - @mostra/react@0.23.1

## 0.23.0

### Patch Changes

- [#266](https://github.com/mostra-dev/mostra/pull/266) [`5089995`](https://github.com/mostra-dev/mostra/commit/508999548fcd76f128a5432ed6d6901a3ddafb42) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - In a `Page` with no title of its own, a questionnaire's title is the page's heading again (`h1`); it is a section's (`h2`) only under the page's own title ([#242](https://github.com/mostra-dev/mostra/issues/242)).
- Updated dependencies []:
  - @mostra/react@0.23.0

## 0.22.0

### Minor Changes

- [#255](https://github.com/mostra-dev/mostra/pull/255) [`0ec0391`](https://github.com/mostra-dev/mostra/commit/0ec0391726c91a17a4b78be8ad2b3a2519dacf93) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - The kit wraps every library of its default set, each a module that reads the page's theme and takes `className`: `@mostra/kit/charts` (bar, line, area and donut charts on Recharts), `/echarts`, `/data-table` (TanStack Table 9), `/mermaid`, `/flow` (React Flow 13), `/code` (Shiki, and a CodeMirror editor that saves as a field), `/math` (KaTeX), and, installed on demand at the kit's pins, `/map` (MapLibre and deck.gl on a world outline that needs no tile server), `/scene` (react-three-fiber) and `/whiteboard` (Excalidraw, saved as a field). `@mostra/kit/team` shows who is here, their cursors, who has answered and who changed a shared field, from the team hooks. A questionnaire inside a `Page` titles itself as a section, and a lone button in a `Page` keeps its own width ([#242](https://github.com/mostra-dev/mostra/issues/242)). Verify reads the editor's and the whiteboard's fields, type-checks a kit module's on-demand libraries against the installed ones, and leaves an input inside `data-mostra-transient` (a table's search) unjudged.

- [#255](https://github.com/mostra-dev/mostra/pull/255) [`25aa8ed`](https://github.com/mostra-dev/mostra/commit/25aa8ed8c33f58f5c1c016fca75ce6b363d54e84) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - The kit draws data that keeps arriving: `@mostra/kit/live-chart` (`LiveChart`, uPlot over a live source in append mode or the page's own points, in the theme's series colours) and `@mostra/kit/tokens` (`useTokens`, the page's theme as resolved colours a canvas library can take, kept current with its light or dark). A live source in append mode costs the page constant time per value. A slow device keeps up with a fast live source: applying a burst of values gives the page's event loop turns, the page renews its interest in its sources 20 seconds after each read even while it takes in a burst, and a ring it already holds is renewed by its newest value alone instead of being read again whole. The runtime stores a producer's burst of values in a few transactions rather than one for each value, so a burst no longer holds the instance up on a slow disk. A kit module's on-demand libraries install with the artifact at the versions the kit pins.

### Patch Changes

- Updated dependencies [[`25aa8ed`](https://github.com/mostra-dev/mostra/commit/25aa8ed8c33f58f5c1c016fca75ce6b363d54e84)]:
  - @mostra/react@0.22.0

## 0.21.0

### Minor Changes

- [#253](https://github.com/mostra-dev/mostra/pull/253) [`b6384f2`](https://github.com/mostra-dev/mostra/commit/b6384f2a200c1c552a2f94e79466a0899580db50) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - Web demos and exports (WP-24, D185). A page shows a front end the project builds, a Vite app, a
  Next.js static export or any build that writes static files, as a demo: the manifest's `demos` name
  its source folder, build command and output folder; Mostra builds it at verify and publish (and with
  `mostra demo build`), checks its output, keeps it with the version and serves it on the artifact's
  own origin under `/_mostra/demos/<name>/`, with deep links and the review agent; `<WebDemo>` from
  `@mostra/kit/demo` shows it in a phone, tablet or browser frame. A demo works the same locally,
  through a share, on a remote server and in every export, and a failed build fails verify with its
  log. `mostra export --as static | html | snapshot` writes the page's front end as a folder that opens
  from disk and on any static host (`--base` for a subpath), one HTML file, or a snapshot of its
  answers and state (`--submission`, `--no-shared-state`); every export names what it loses and what
  needs a network, never carries server code or secrets, and `--strict` makes its warnings an error.
  Controls that need the server show themselves unavailable in an export: `useAction().available`,
  `useLive().frozen` and `ActionButton` from `@mostra/kit/action`.

### Patch Changes

- Updated dependencies [[`b6384f2`](https://github.com/mostra-dev/mostra/commit/b6384f2a200c1c552a2f94e79466a0899580db50)]:
  - @mostra/react@0.21.0

## 0.20.0

### Minor Changes

- [#244](https://github.com/mostra-dev/mostra/pull/244) [`12b5b07`](https://github.com/mostra-dev/mostra/commit/12b5b0796ee09e6aa50e0410679c049f9df71795) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - The review layer (WP-20): comments pinned on any content in the shell's overlay, with replies, resolve and reopen, mentions, every anchor layer and a crop of each place; review sets in `@mostra/kit/review` (gallery, focus, synchronized compare with a difference view, and the trusted Choose); `registerAnchorProvider` and `useReviewSurface` in `@mostra/react`; `mostra review export`; and the `reviews` and `capture` host ports.

### Patch Changes

- Updated dependencies [[`c06fa31`](https://github.com/mostra-dev/mostra/commit/c06fa31bed473eddc348b3cc0bc638c0f7a1ff47), [`b4d39b0`](https://github.com/mostra-dev/mostra/commit/b4d39b033760a8b80ee615f0d46b04ad09d61ee9), [`bcfd78a`](https://github.com/mostra-dev/mostra/commit/bcfd78a4926ffde4c0a325e8e2999a04219efc8f), [`12b5b07`](https://github.com/mostra-dev/mostra/commit/12b5b0796ee09e6aa50e0410679c049f9df71795), [`8720320`](https://github.com/mostra-dev/mostra/commit/87203205993c53e10f5d61167751d6725b2bc849), [`552ae52`](https://github.com/mostra-dev/mostra/commit/552ae5275017c14efadf7be961f805bf92271df6)]:
  - @mostra/react@0.20.0

## 0.19.1

### Patch Changes

- Updated dependencies []:
  - @mostra/react@0.19.1

## 0.19.0

### Minor Changes

- [#215](https://github.com/mostra-dev/mostra/pull/215) [`837f993`](https://github.com/mostra-dev/mostra/commit/837f99365ce1c2de2c05095841a68d4942116982) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - The kit (WP-18, D181). `@mostra/kit` is new: shadcn 4.23.0's components for both bases (Base UI, the default, and Radix with `kit: { base: "radix" }`), restyled onto the themes' tokens, which `@/components/ui/<name>` imports with nothing installed and `mostra add <name>` copies for editing; `@mostra/kit/layout` (`Page`, `Section`, `Figures`, `Figure`); and `@mostra/kit/questionnaire`, whose every answer is a field. Every page wears a theme stack (`kit: { theme: "studio" | "arcata" | [...] }`): `@mostra/themes` ships Studio, now an editorial look, and Arcata, the brand's flat, round other half, both in light and dark, plus `frame`, UX-01's look, which the shell and a server's pages keep. A stack takes plugins' themes, the artifact's own CSS layers and `"host"`, and a theme is data with a JSON schema (`theme.schema.json`). A theme layer's faces, name and CSS are checked as CSS takes them, so a plugin's theme can add no rule and load nothing; `@/` keeps its query (`?raw`, `?url`) and works in stylesheets too.

### Patch Changes

- Updated dependencies [[`3ee3dc4`](https://github.com/mostra-dev/mostra/commit/3ee3dc4bcd61998803f6ea19b8827a1b88f4f680), [`837f993`](https://github.com/mostra-dev/mostra/commit/837f99365ce1c2de2c05095841a68d4942116982)]:
  - @mostra/react@0.19.0
