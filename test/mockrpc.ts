import type { FetchLike } from "../src/exposure/rpc.js";

/** A fake JSON-RPC network: handler(url, method, params) returns the result (or throws to fail that URL). */
export function mockRpc(handler: (url: string, method: string, params: any[]) => unknown): FetchLike & { calls: string[] } {
  const calls: string[] = [];
  const f = (async (url: string, init?: { body?: string }) => {
    let result: unknown;
    if (init?.body) {
      const { method, params } = JSON.parse(init.body);
      calls.push(`${url} ${method}`);
      result = handler(url, method, params);
      return { ok: true, status: 200, json: async () => ({ jsonrpc: "2.0", id: 1, result }) };
    }
    calls.push(`${url} GET`);
    result = handler(url, "GET", []);
    if (result === undefined) return { ok: false, status: 404, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => result };
  }) as FetchLike & { calls: string[] };
  f.calls = calls;
  return f;
}
