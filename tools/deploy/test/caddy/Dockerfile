# The test deployment's TLS front: Caddy with the Cloudflare DNS module, for a wildcard
# certificate on the user-content domain (DNS-01). Pinned, each image by its index digest (read from
# Docker Hub on 2026-12-04, MT-10); built on the test server.
FROM caddy:2.11.8-builder@sha256:d4eb070c36154bd2d4c94b40359a03c6168346d5af5404963c74691ab77fb63f AS build
RUN xcaddy build v2.11.8 --with github.com/caddy-dns/cloudflare@v0.2.4
FROM caddy:2.11.8@sha256:4fcafa98afd1c2e642e353e3c5cf9ddbe892fcee14bc990e7ba2c5b78e51f9cf
COPY --from=build /usr/bin/caddy /usr/bin/caddy
