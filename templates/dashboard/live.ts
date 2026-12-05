import { defineLive } from "@mostra/server";

export interface Support {
  readonly open: number;
  readonly openChange: number;
  readonly firstResponseMinutes: number;
  readonly satisfaction: number;
  readonly days: readonly {
    readonly day: string;
    readonly opened: number;
    readonly solved: number;
  }[];
}

/**
 * Loads again every minute while someone looks. Replace the body with a call to your help desk's
 * API (its token through `secret("HELPDESK_TOKEN")`, set with `mostra secret set HELPDESK_TOKEN`).
 */
export const support = defineLive({
  refresh: "1m",
  load: async (): Promise<Support> => ({
    open: 37,
    openChange: -6,
    firstResponseMinutes: 42,
    satisfaction: 91,
    days: [
      { day: "Mon", opened: 58, solved: 51 },
      { day: "Tue", opened: 64, solved: 66 },
      { day: "Wed", opened: 49, solved: 57 },
      { day: "Thu", opened: 61, solved: 63 },
      { day: "Fri", opened: 44, solved: 52 },
    ],
  }),
});
