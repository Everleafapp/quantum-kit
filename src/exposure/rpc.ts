/**
 * A tiny JSON-RPC / HTTP client with fallback: each URL is tried in turn until one answers. No API keys needed; pass
 * your own URLs (and your own fetch) to use a private node.
 */

export type FetchLike = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal }) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}>;

export interface RpcOptions {
  /** Defaults to globalThis.fetch. */
  fetch?: FetchLike;
  /** Per-request timeout. Default 10 s. */
  timeoutMs?: number;
}

export class RpcError extends Error {
  constructor(message: string, readonly url?: string) {
    super(message);
    this.name = "RpcError";
  }
}

function getFetch(o: RpcOptions): FetchLike {
  const f = o.fetch ?? (globalThis.fetch as unknown as FetchLike | undefined);
  if (!f) throw new RpcError("no fetch available: pass one in the options");
  return f;
}

async function once(f: FetchLike, url: string, init: Parameters<FetchLike>[1], timeoutMs: number): Promise<unknown> {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const r = await f(url, { ...init, signal: ac.signal });
    if (!r.ok) throw new RpcError(`HTTP ${r.status}`, url);
    return await r.json();
  } catch (e) {
    if (e instanceof RpcError) throw e;
    throw new RpcError((e as Error)?.name === "AbortError" ? "timed out" : String((e as Error)?.message ?? e), url);
  } finally {
    clearTimeout(t);
  }
}

/** Host only, so error messages never echo a URL's path or query (which may hold a key). */
function host(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return "rpc";
  }
}

/** Call a JSON-RPC method, trying each URL in order. Throws the last error if none answers. */
export async function jsonRpc<T>(urls: readonly string[], method: string, params: unknown[], o: RpcOptions = {}): Promise<T> {
  if (!urls.length) throw new RpcError("no RPC URL given");
  const f = getFetch(o);
  let last: unknown;
  for (const url of urls) {
    try {
      const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method, params });
      const j = (await once(f, url, { method: "POST", headers: { "content-type": "application/json" }, body }, o.timeoutMs ?? 10_000)) as {
        result?: T;
        error?: { message?: string };
      };
      if (j && typeof j === "object" && "error" in j && j.error) throw new RpcError(String(j.error.message ?? "RPC error"), url);
      if (!j || typeof j !== "object" || !("result" in j)) throw new RpcError("malformed RPC answer", url);
      return j.result as T;
    } catch (e) {
      last = e;
    }
  }
  const e = last as RpcError;
  throw new RpcError(`${method} failed on every RPC (last: ${e?.url ? host(e.url) + ": " : ""}${e?.message ?? e})`);
}

/** GET a JSON document from the first base URL that answers (for REST APIs such as Esplora). */
export async function getJson<T>(bases: readonly string[], path: string, o: RpcOptions = {}): Promise<T> {
  if (!bases.length) throw new RpcError("no API URL given");
  const f = getFetch(o);
  let last: unknown;
  for (const base of bases) {
    try {
      return (await once(f, base.replace(/\/+$/, "") + path, { method: "GET", headers: { accept: "application/json" } }, o.timeoutMs ?? 10_000)) as T;
    } catch (e) {
      last = e;
    }
  }
  const e = last as RpcError;
  throw new RpcError(`GET ${path} failed on every API (last: ${e?.url ? host(e.url) + ": " : ""}${e?.message ?? e})`);
}
