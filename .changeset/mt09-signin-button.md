---
"@mostra/protocol": patch
"@mostra/runtime": patch
---

An identity provider can name its own sign-in button: `IdentityProvider.button` (from an operator module) and `button` on an `identityProviders` entry (1 to 64 characters, at least one of them visible, with no control, format or line separator characters, else the server stops with `MOSTRA_REMOTE_CONFIG_INVALID` naming the key; an operator module's button the page can't show is logged and left out) make the button read exactly those words ("Log in with your Acme account") in place of "Continue with" and the provider's label, which stays its name everywhere else. The sign-in page no longer says that the server never sees your password.
