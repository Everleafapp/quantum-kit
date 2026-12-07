import { parseArgs } from "node:util";
import { checkDestination, checkDestinationStatic, type DestinationFamily, type DestinationKind, type GuardOptions } from "../guard/index.js";
import { detectFamily, type FetchLike } from "../exposure/index.js";
import { toJson, UsageError, type Io } from "./util.js";

export const GUARD_HELP = `quantum-kit check-destination <address> --chain <chain> [options]

  May funds go to this address as a safe place? A Leaf Vault is only accepted on a chain where its factory
  (EVM) or program (Solana) is deployed; a Starknet leaf account must answer as one.

  --chain c        EVM chain id or name (bsc, base, 1, 56, ...), solana, solana-devnet, starknet
  --kind k         leaf-vault (EVM, Solana default), leaf-account (Starknet default), or address (a plain wallet)
  --root hex       the vault's first root, with --salt, to prove an undeployed vault address
  --salt hex       the vault's salt (its WOTS+ public seed)
  --offline        only the checks that need no network
  --rpc id=url     your own endpoint for a chain (repeatable)
  --json           machine-readable output

  Exit codes: 0 allowed, 3 refused.`;

export async function guardCommand(argv: string[], io: Io): Promise<number> {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      chain: { type: "string" },
      kind: { type: "string" },
      root: { type: "string" },
      salt: { type: "string" },
      offline: { type: "boolean" },
      rpc: { type: "string", multiple: true },
      json: { type: "boolean" },
      timeout: { type: "string" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help) return io.out(GUARD_HELP), 0;
  if (positionals.length !== 1) throw new UsageError("check-destination takes exactly one address\n\n" + GUARD_HELP);
  if (!values.chain) throw new UsageError("--chain is required\n\n" + GUARD_HELP);
  const address = positionals[0];
  const chain = values.chain;
  const family: DestinationFamily | null = /^solana/.test(chain) || /^(devnet|testnet|localnet|mainnet-beta)$/.test(chain) ? "solana" : chain === "starknet" ? "starknet" : (() => {
    const f = detectFamily(address);
    return f === "starknet" ? "starknet" : f === "solana" ? "solana" : "evm";
  })();
  if (values.kind && !["leaf-vault", "leaf-account", "address"].includes(values.kind)) throw new UsageError("--kind is leaf-vault, leaf-account or address");
  if (!!values.root !== !!values.salt) throw new UsageError("--root and --salt go together");
  const rpcs: Record<string, string[]> = {};
  for (const r of values.rpc ?? []) {
    const i = r.indexOf("=");
    if (i < 1 || !/^https?:\/\//.test(r.slice(i + 1))) throw new UsageError(`--rpc wants id=https://..., got ${r}`);
    (rpcs[r.slice(0, i)] ??= []).push(r.slice(i + 1));
  }
  const input = { family, chain, address, kind: values.kind as DestinationKind | undefined, firstRoot: values.root, salt: values.salt };
  const o: GuardOptions = { rpcs, fetch: io.fetch as FetchLike | undefined, timeoutMs: values.timeout ? Number(values.timeout) : undefined };
  const r = values.offline ? checkDestinationStatic(input) : await checkDestination(input, o);
  if (values.json) io.out(toJson(r));
  else io.out(`${r.level.toUpperCase()} ${r.code}: ${r.message}`);
  return r.allowed ? 0 : 3;
}
