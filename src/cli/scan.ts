import { parseArgs } from "node:util";
import { EVM_CHAINS, formatUnits, reportToJson, scan, type ScanOptions, type FetchLike } from "../exposure/index.js";
import { toJson, UsageError, type Io } from "./util.js";

export const SCAN_HELP = `quantum-kit scan <address> [options]

  Is this wallet's public key already on-chain, and how much sits under it?
  EVM (0x + 40 hex): every chain below. Starknet (0x + 41 to 64 hex). Bitcoin (1..., 3..., bc1...) or a raw
  public key. Solana (base58).

  --json               machine-readable output
  --chains a,b         EVM chains to read (default: all): ${EVM_CHAINS.map((c) => c.id).join(", ")}
  --rpc id=url         use your own endpoint for a chain (repeatable; id may be solana, bitcoin or starknet)
  --timeout ms         per-request timeout (default 10000)
  --no-tokens          Solana: skip SPL Token and Token-2022 accounts (read by default)

  Environment: QK_RPC_<ID>=url (for example QK_RPC_BSC, QK_RPC_SOLANA, QK_RPC_BITCOIN, QK_RPC_STARKNET).`;

const MARK: Record<string, string> = { exposed: "EXPOSED", hidden: "hidden", contract: "contract", vault: "vault", empty: "empty", unread: "unread" };

export async function scanCommand(argv: string[], io: Io): Promise<number> {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: { json: { type: "boolean" }, chains: { type: "string" }, rpc: { type: "string", multiple: true }, timeout: { type: "string" }, "no-tokens": { type: "boolean" }, help: { type: "boolean", short: "h" } },
  });
  if (values.help) return io.out(SCAN_HELP), 0;
  if (positionals.length !== 1) throw new UsageError("scan takes exactly one address\n\n" + SCAN_HELP);

  const rpcs: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(io.env)) {
    const m = /^QK_RPC_([A-Z0-9]+)$/.exec(k);
    if (m && v) rpcs[m[1].toLowerCase()] = v.split(",").map((s) => s.trim());
  }
  for (const r of values.rpc ?? []) {
    const i = r.indexOf("=");
    if (i < 1 || !/^https?:\/\//.test(r.slice(i + 1))) throw new UsageError(`--rpc wants id=https://..., got ${r}`);
    (rpcs[r.slice(0, i)] ??= []).unshift(r.slice(i + 1));
  }
  let chains = EVM_CHAINS;
  if (values.chains) {
    const want = values.chains.split(",").map((s) => s.trim());
    chains = EVM_CHAINS.filter((c) => want.includes(c.id));
    const unknown = want.filter((w) => !EVM_CHAINS.some((c) => c.id === w));
    if (unknown.length) throw new UsageError(`unknown chain: ${unknown.join(", ")}`);
  }
  const o: ScanOptions = { chains, rpcs, solanaRpcs: rpcs.solana, bitcoinApis: rpcs.bitcoin, starknetRpcs: rpcs.starknet, timeoutMs: values.timeout ? Number(values.timeout) : undefined, fetch: io.fetch as FetchLike | undefined, solanaTokens: !values["no-tokens"] };
  const r = await scan(positionals[0], o);

  if (values.json) {
    io.out(toJson(reportToJson(r)));
  } else {
    io.out(`${r.address}  (${r.family})`);
    io.out(`Verdict: ${r.exposure.toUpperCase()}. ${r.reason}`);
    io.out("");
    for (const c of r.chains) {
      const bal = c.balance === null ? "?" : `${formatUnits(c.balance, c.decimals)} ${c.symbol}`;
      const risk = c.atRisk > 0n ? `  at risk: ${formatUnits(c.atRisk, c.decimals)} ${c.symbol}` : "";
      io.out(`  ${c.name.padEnd(18)} ${MARK[c.status].padEnd(9)} ${bal.padEnd(26)}${risk}`);
      io.out(`  ${"".padEnd(18)} ${c.reason}${c.error ? ` (${c.error})` : ""}`);
      if (c.tokensError) io.out(`  ${"".padEnd(18)} Token accounts could not be read (${c.tokensError}).`);
      for (const t of c.tokens ?? []) {
        const amt = t.decimals === null ? `${t.amount} base units` : formatUnits(t.amount, t.decimals);
        const flags = t.warnings.map((w) => w.code).join(", ");
        io.out(`  ${"".padEnd(18)} ${t.program === "token-2022" ? "Token-2022" : "SPL token "} ${t.mint}  ${amt}${t.movable ? "" : "  NOT MOVABLE"}${flags ? `  [${flags}]` : ""}`);
      }
    }
  }
  return r.exposure === "exposed" ? 2 : 0;
}
