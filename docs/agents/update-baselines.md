# Update the examples' baselines

Every template (`templates/<name>/`) and every Skill example (`skills/mostra/assets/examples/<name>/`) is a CI test (EN-03): the `examples` job runs `mostra verify` on each, as an agent would after `mostra new --template <name>`, and compares what it rendered with the baselines committed in `tests/baselines/<entry>/`: `desktop.png` (1280×800) and `mobile.png` (390×844) with no pixel beyond pixelmatch's per-pixel colour threshold, and both ARIA snapshots (`*.aria.yml`) exactly. Renders on CI's Linux are identical from run to run, so a page must show nothing that changes between runs: a live page says how long ago its data loaded ("Updated just now"), never the clock time. The docs site's gallery shows the same images, so a baseline is also what people see of a page. The suite is `packages/cli/test/examples/examples.test.ts`.

The comparison runs on Linux only: fonts are drawn differently on macOS and Windows, so baselines made there never match. Never commit baselines rendered on a Mac.

## When a change moves a page's look on purpose

1. Push the change. The `examples` job fails on each entry whose render moved, and uploads what it rendered as the artifact `examples-actual-<shard>-linux`: `tests/baselines/.actual/<entry>/` with the new `desktop.png`, `mobile.png`, ARIA snapshots and a `*.diff.png` of every changed picture (changed pixels in red).
2. Download it: `gh run download <run id> --pattern 'examples-actual-*' --dir <scratch>`.
3. Look at every `*.diff.png` and every new picture. The change should be exactly what you meant, at both sizes, and nothing else should have moved. For an ARIA snapshot, `diff` the old and new `.aria.yml`: a lost heading, label or landmark is a regression, not a baseline to accept.
4. Copy the accepted files into `tests/baselines/<entry>/`, leaving out the `*.diff.png`.
5. Commit them with the change that moved them, saying why in the message, for example `test(templates): the panel's baselines, with its new progress bar`.

## A new template or example

A new template's first run has no baseline: the job fails with `no baseline committed` and uploads its renders the same way. Review them as above and commit them in `tests/baselines/template-<name>/` (an example's in `example-<name>/`). The docs build refuses a gallery entry without its baselines.

## On a Linux machine

`MOSTRA_BASELINES=update pnpm --filter @mostra/cli test:examples` writes every entry's renders into `tests/baselines/` instead of comparing them (`MOSTRA_EXAMPLES_SHARD=1/2` runs half). Review `git diff --stat tests/baselines` and each changed picture before committing.

**Done when** the `examples` job is green on the pull request, and every baseline it changed was looked at and is named in a commit message.
