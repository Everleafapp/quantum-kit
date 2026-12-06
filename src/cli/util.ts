import { readFileSync } from "node:fs";

export class UsageError extends Error {}

/** JSON with bigints as decimal strings. */
export const toJson = (x: unknown): string => JSON.stringify(x, (_k, v) => (typeof v === "bigint" ? v.toString() : v), 2);

export interface Io {
  out: (s: string) => void;
  err: (s: string) => void;
  env: Record<string, string | undefined>;
  fetch?: typeof globalThis.fetch;
}

export const defaultIo: Io = {
  out: (s) => process.stdout.write(s + "\n"),
  err: (s) => process.stderr.write(s + "\n"),
  env: process.env,
};

export function readText(path: string): string {
  return path === "-" ? readFileSync(0, "utf8") : readFileSync(path, "utf8");
}

export function readJson<T = any>(path: string): T {
  try {
    return JSON.parse(readText(path)) as T;
  } catch (e) {
    throw new UsageError(`could not read JSON from ${path}: ${(e as Error).message}`);
  }
}

export function intArg(v: string | undefined, name: string, dflt?: number): number {
  if (v === undefined) {
    if (dflt === undefined) throw new UsageError(`--${name} is required`);
    return dflt;
  }
  const n = Number(v);
  if (!Number.isSafeInteger(n) || n < 0) throw new UsageError(`--${name} must be a non-negative integer`);
  return n;
}
