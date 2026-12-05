import { defineConfig } from "vitest/config";

/**
 * The access-control regression suite (MT-08) against real `mostra-runtime server` processes and
 * real owner daemons, run by the `hygiene` CI job beside the runtime's hygiene checklist. Real
 * processes compete for the CPU: one file at a time, and limits that bound hangs, never speed.
 */
export default defineConfig({
  resolve: { conditions: ["@mostra/source"] },
  ssr: { resolve: { conditions: ["@mostra/source"] } },
  test: {
    include: ["*.test.ts"],
    testTimeout: 120_000,
    hookTimeout: 300_000,
    fileParallelism: false,
  },
});
