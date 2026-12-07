/**
 * What the open server holds and does for anyone, at most (MT-08): the bounds that keep one link,
 * address, account or page from filling the server's disk or memory, or holding its event loop,
 * for every other home it serves. Each is a setting (`RemoteServerConfig.bounds`, INTERFACES
 * §18.1) with the default below, and a refusal names the bound, what it bounds and the request.
 * What an operator allows each account is its own (`limits`, §18.6); these hold whatever an
 * operator configures, and with no operator at all.
 */
import { type Duration, durationMs } from "@mostra/protocol";
import type { RateLimit } from "./clients.ts";
import type { BoundsConfig, Rate } from "./config.ts";

/** The server's bounds, every one resolved: what the server's modules read. */
export interface ServerBounds {
  readonly draftBytesPerArtifact: number;
  readonly ledgerBytesPerHome: number;
  readonly newAnonymousViewers: RateLimit;
  readonly threadsPerArtifact: number;
  readonly commentBytesPerArtifact: number;
  readonly cropBytes: number;
  readonly liveKeysPerView: number;
  readonly bindingsPerAccount: number;
  readonly bindingFrameBytes: number;
  readonly oauthStateBytes: number;
  readonly deviceCodesPerIp: RateLimit;
  readonly deviceCodesLive: number;
  readonly deviceCodeGuesses: RateLimit;
  readonly wrongSecrets: RateLimit;
  readonly slowReaderMs: number;
  readonly pendingBytesPerClient: number;
  readonly mcpRequestsPerAccount: number;
}

const MIB = 1024 * 1024;

/** The defaults (MT-08, M118). */
export const DEFAULT_BOUNDS: ServerBounds = {
  draftBytesPerArtifact: 256 * MIB,
  ledgerBytesPerHome: 2 * 1024 * MIB,
  newAnonymousViewers: { count: 300, perMs: 60 * 60_000 },
  threadsPerArtifact: 2_000,
  commentBytesPerArtifact: 64 * MIB,
  cropBytes: 2 * MIB,
  liveKeysPerView: 64,
  bindingsPerAccount: 8,
  bindingFrameBytes: 32 * MIB,
  oauthStateBytes: 512,
  deviceCodesPerIp: { count: 10, perMs: 60_000 },
  deviceCodesLive: 1_000,
  deviceCodeGuesses: { count: 10, perMs: 10 * 60_000 },
  wrongSecrets: { count: 30, perMs: 60_000 },
  slowReaderMs: 30_000,
  pendingBytesPerClient: 64 * MIB,
  mcpRequestsPerAccount: 16,
};

const rate = (written: Rate | undefined, fallback: RateLimit): RateLimit =>
  written === undefined
    ? fallback
    : { count: written.count, perMs: durationMs(written.per as Duration) };

/** The bounds a configuration sets, each one it leaves out at its default. */
export function resolveBounds(config: BoundsConfig | undefined): ServerBounds {
  const given = config ?? {};
  return {
    draftBytesPerArtifact: given.draftBytesPerArtifact ?? DEFAULT_BOUNDS.draftBytesPerArtifact,
    ledgerBytesPerHome: given.ledgerBytesPerHome ?? DEFAULT_BOUNDS.ledgerBytesPerHome,
    newAnonymousViewers: rate(given.newAnonymousViewers, DEFAULT_BOUNDS.newAnonymousViewers),
    threadsPerArtifact: given.threadsPerArtifact ?? DEFAULT_BOUNDS.threadsPerArtifact,
    commentBytesPerArtifact:
      given.commentBytesPerArtifact ?? DEFAULT_BOUNDS.commentBytesPerArtifact,
    cropBytes: given.cropBytes ?? DEFAULT_BOUNDS.cropBytes,
    liveKeysPerView: given.liveKeysPerView ?? DEFAULT_BOUNDS.liveKeysPerView,
    bindingsPerAccount: given.bindingsPerAccount ?? DEFAULT_BOUNDS.bindingsPerAccount,
    bindingFrameBytes: given.bindingFrameBytes ?? DEFAULT_BOUNDS.bindingFrameBytes,
    oauthStateBytes: given.oauthStateBytes ?? DEFAULT_BOUNDS.oauthStateBytes,
    deviceCodesPerIp: rate(given.deviceCodesPerIp, DEFAULT_BOUNDS.deviceCodesPerIp),
    deviceCodesLive: given.deviceCodesLive ?? DEFAULT_BOUNDS.deviceCodesLive,
    deviceCodeGuesses: rate(given.deviceCodeGuesses, DEFAULT_BOUNDS.deviceCodeGuesses),
    wrongSecrets: rate(given.wrongSecrets, DEFAULT_BOUNDS.wrongSecrets),
    slowReaderMs:
      given.slowReaderSeconds !== undefined
        ? given.slowReaderSeconds * 1000
        : DEFAULT_BOUNDS.slowReaderMs,
    pendingBytesPerClient: given.pendingBytesPerClient ?? DEFAULT_BOUNDS.pendingBytesPerClient,
    mcpRequestsPerAccount: given.mcpRequestsPerAccount ?? DEFAULT_BOUNDS.mcpRequestsPerAccount,
  };
}
