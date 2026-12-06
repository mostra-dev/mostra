/**
 * The numbers of a limit a request met (MT-09, #271): which limit, how much it allows, how much is
 * used, and how much the request needed. An operator's `limits` refusal may carry them, and the
 * diagnostic the server answers carries them on, so a person reads them in the message and an
 * agent decides from them.
 */
import * as z from "zod";

/** A limit's numbers, in bytes or a count. */
export interface LimitFigures {
  /** The limit's name as a person reads it: `storage`, `pages`, `views this month`. */
  readonly name: string;
  /** What the numbers count. */
  readonly unit: "bytes" | "count";
  /** How much the limit allows. */
  readonly limit: number;
  /** How much is used now, before the request. */
  readonly used: number;
  /** How much the request needed. */
  readonly requested: number;
}

const amount = z.number().min(0).max(Number.MAX_SAFE_INTEGER);

/** The schema of `LimitFigures`, checked wherever an operator answers it. */
export const LimitFigures: z.ZodType<LimitFigures> = z.object({
  name: z.string().min(1).max(64),
  unit: z.enum(["bytes", "count"]),
  limit: amount,
  used: amount,
  requested: amount,
});

const BYTE_UNITS = ["bytes", "KB", "MB", "GB", "TB"] as const;

/** An amount as a person reads it: `48.2 MB`, `1,000`. */
export function formatAmount(value: number, unit: LimitFigures["unit"]): string {
  if (unit === "count") return Math.round(value).toLocaleString("en-US");
  let scaled = value;
  let index = 0;
  while (scaled >= 1000 && index < BYTE_UNITS.length - 1) {
    scaled /= 1000;
    index += 1;
  }
  const digits = index === 0 || scaled >= 100 ? 0 : 1;
  return `${scaled.toFixed(digits).replace(/\.0$/, "")} ${BYTE_UNITS[index]}`;
}

/**
 * The sentence that names a limit's numbers: "The storage limit is 50 MB; 48.2 MB is used, and
 * this needs 3.1 MB more."
 */
export function describeLimit(figures: LimitFigures): string {
  const amount = (value: number): string => formatAmount(value, figures.unit);
  return `The ${figures.name} limit is ${amount(figures.limit)}; ${amount(figures.used)} is used, and this needs ${amount(figures.requested)} more.`;
}
