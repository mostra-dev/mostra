"use server";
import { abortSignal, dryRun, progress, secret } from "@mostra/server";

/**
 * Asks for the kickoff call in the slot the client picked. It runs on the machine that shared the
 * page, with that machine's secret; on a hosted page whose owner is away it waits and runs once
 * when the owner is back (the manifest's `hosted.offline`). Replace the body with your own
 * calendar's or CRM's API.
 */
export async function requestKickoff(slot: string): Promise<{ requestedAt: string }> {
  if (dryRun()) return { requestedAt: new Date().toISOString() };
  progress({ message: "Asking for the call…" });
  const response = await fetch(`${secret("CALENDAR_API")}/requests`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${secret("CALENDAR_TOKEN")}`,
      "content-type": "application/json",
      "idempotency-key": `kickoff-${slot}`,
    },
    body: JSON.stringify({ topic: "Northwind onboarding: kickoff", slot }),
    signal: abortSignal,
  });
  if (!response.ok) throw new Error(`The calendar answered ${response.status}.`);
  return { requestedAt: new Date().toISOString() };
}
