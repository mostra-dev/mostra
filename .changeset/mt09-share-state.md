---
"@mostra/protocol": patch
"@mostra/runtime": patch
"@mostra/cli": patch
---

`mostra share --cloud` now carries the artifact's shared state (its fields with `scope: "artifact"` and their revision) to the hosted copy, so `mostra state get` and every viewer see the same values before and after the share, and `mostra share stop` brings the hosted state back into the home, with nothing written meanwhile lost (#232). While an artifact is shared, its shared state changes only on the hosted copy: its owner's own local pages are told it lives there (`MOSTRA_REMOTE_STATE_ELSEWHERE`), and a hosted page left open after the share stopped is told its changes aren't kept. When the state can't be carried (a server older than this release, or a hosted copy holding newer state it never handed back), the share is refused with `MOSTRA_REMOTE_STATE_NOT_CARRIED` and nothing changes; `--keep-hosted-state` keeps what the hosted copy holds. A share whose link expired keeps the state on the server until `mostra share stop`. Shares made before this release started their hosted copy empty: their state is whatever the hosted copy holds, and stopping them brings that home. Server operators: this release adds ledger migration 21 and the `hosted/release` method; update the server before the owners who share to it.
