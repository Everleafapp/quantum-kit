import { readFileSync } from "node:fs";
import type { Io } from "../src/cli/util.js";

/** Read a JSON vector file from test/vectors (works from the compiled build/test folder too). */
export function vector<T = any>(rel: string): T {
  return JSON.parse(readFileSync(new URL(`../../test/vectors/${rel}`, import.meta.url), "utf8")) as T;
}

/** Cached public leaves of a kit vector tree (test/vectors/kit/leaves-<kind>-<epoch>.txt). */
export function cachedLeaves(kind: number, epoch: number): string[] {
  return readFileSync(new URL(`../../test/vectors/kit/leaves-${kind}-${epoch}.txt`, import.meta.url), "utf8").trim().split("\n");
}

/** A CLI Io that records what a command prints. */
export function capture(env: Record<string, string> = {}, fetch?: any): Io & { stdout: string[]; stderr: string[] } {
  const stdout: string[] = [];
  const stderr: string[] = [];
  return { stdout, stderr, out: (s) => stdout.push(s), err: (s) => stderr.push(s), env, fetch };
}
