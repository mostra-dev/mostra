## This page's template: demo

Your project's own front end, built into the page and shown in a phone frame beside the questions about it. Mostra builds it at verify and publish (`demos` in the manifest), keeps the built files with the version, and serves them beside the page, so it works the same on this machine, through a share, on a server and in an export.

1. Point `demos.checkout` at your project: `source` is its folder relative to this directory (for example `"../web"`), `build` its build command (`["pnpm", "build"]`), `output` the folder the build writes. Then delete `app/`, which is only a stand-in.
2. Build for the path Mostra serves the demo at, which the build reads from `MOSTRA_DEMO_BASE`: Vite's `base: process.env.MOSTRA_DEMO_BASE`, Next.js's `basePath` with `output: "export"`, a router's `basename`. A demo has no server of its own: its data is fixtures or mock files.
3. `mostra demo build .` builds it now and prints the outcome; then verify until it passes, with the demo in both screenshots.
4. Publish, give the person the link, `mostra wait . --until submitted`, and read `mostra results .` and `mostra review export . --out ./review` for the comments pinned on the demo.

`routing: "hash"` keeps a demo working when the page is sent as a file (`mostra export . --as static`); `mostra docs guide/demos` has the rest.
