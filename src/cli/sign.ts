import { parseArgs } from "node:util";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { bytes32, bytesToHex } from "../bytes.js";
import { HEIGHT, KIND_MAIN, LEAVES } from "../wots/params.js";
import { authPath, verify } from "../wots/proof.js";
import { wotsSign } from "../wots/sign.js";
import { encodeDeployAndExecute, encodeExecute } from "../vault/abi.js";
import { sendNative, contractCall } from "../vault/actions.js";
import type { VaultCall } from "../vault/digest.js";
import { FileLedger } from "../vault/ledger.js";
import { toRelayRequest } from "../vault/relay.js";
import { ledgerKey, nextLeaf, signExecute } from "../vault/signer.js";
import { intArg, readJson, toJson, UsageError, type Io } from "./util.js";
import { kindName, loadTree, parseKind, readSeed } from "./files.js";

export const SIGN_HELP = `quantum-kit sign --dir <dir> [options]

  Sign with the next unused one-time key. The leaf is written to the ledger BEFORE the signature exists, and is never
  offered again, even if the transaction fails or is never sent.

  A vault batch (main tree):
    --chain <id>             EVM chain id (56, 8453, 99901, ...)
    --to <addr> --value <wei>    one native transfer, or
    --calls <file.json>      [{ "target": "0x..", "value": "wei", "data": "0x.." }, ...]
    --max-relay-fee <wei>    most a relayer may be repaid (default 0: you submit and pay gas yourself)
    --deadline <unix> | --ttl <seconds>   (default: 1 hour from now)
    --min-leaf <n>           the vault's on-chain nextLeaf (always pass it after a restore)
    --leaf <n>               a specific leaf
    --reserved               use the next reserved leaf (4080..4095): only regrow / guardian calls
    --epoch <n>              the vault's current epoch (default 0)
    --vault <addr>           default: the address in <dir>/vault.json
    --deploy                 first spend of a vault not deployed yet (deployAndExecute calldata)

  A raw 32-byte digest:
    --digest 0x..  [--kind main|guardian] [--epoch <n>] [--leaf <n>]

  --dir <dir>              vault directory from keygen (phrase.txt, tree files, vault.json)
  --phrase-file <file>     default <dir>/phrase.txt
  --ledger <file>          default <dir>/ledger.json
  --out <file>             write the signed bundle here (default: stdout)`;

function parseCalls(path: string): VaultCall[] {
  const raw = readJson(path);
  if (!Array.isArray(raw) || !raw.length) throw new UsageError(`${path}: expected a non-empty array of calls`);
  return raw.map((c: { target?: string; to?: string; value?: string | number; data?: string }, i: number) => {
    const target = c.target ?? c.to;
    if (!target) throw new UsageError(`${path}: call ${i} has no target`);
    return contractCall(target, c.data ?? "0x", BigInt(c.value ?? 0));
  });
}

export async function signCommand(argv: string[], io: Io, now: () => number = () => Math.floor(Date.now() / 1000)): Promise<number> {
  const { values, positionals } = parseArgs({
    args: argv,
    options: {
      dir: { type: "string" },
      "phrase-file": { type: "string" },
      ledger: { type: "string" },
      out: { type: "string" },
      chain: { type: "string" },
      to: { type: "string" },
      value: { type: "string" },
      calls: { type: "string" },
      "max-relay-fee": { type: "string" },
      deadline: { type: "string" },
      ttl: { type: "string" },
      "min-leaf": { type: "string" },
      leaf: { type: "string" },
      epoch: { type: "string" },
      vault: { type: "string" },
      deploy: { type: "boolean" },
      reserved: { type: "boolean" },
      digest: { type: "string" },
      kind: { type: "string" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help) return io.out(SIGN_HELP), 0;
  if (positionals.length) throw new UsageError("sign takes no positional arguments\n\n" + SIGN_HELP);
  if (!values.dir) throw new UsageError("--dir is required\n\n" + SIGN_HELP);
  const dir = values.dir;
  const seed = readSeed(values["phrase-file"] ?? join(dir, "phrase.txt"));
  const ledger = new FileLedger(values.ledger ?? join(dir, "ledger.json"));
  const epoch = intArg(values.epoch, "epoch", 0);
  const leafArg = values.leaf === undefined ? undefined : intArg(values.leaf, "leaf");
  if (leafArg !== undefined && leafArg >= LEAVES) throw new UsageError("--leaf must be below 4096");

  let bundle: Record<string, unknown>;
  if (values.digest) {
    if (values.chain || values.calls || values.to) throw new UsageError("--digest signs a raw digest: do not combine it with batch options");
    const kind = parseKind(values.kind);
    const digest = bytes32(values.digest);
    const t = loadTree(dir, seed, kind, epoch);
    const leaf = leafArg ?? (await nextLeaf(t, ledger, { reserved: !!values.reserved && kind === KIND_MAIN, minLeaf: values["min-leaf"] ? intArg(values["min-leaf"], "min-leaf") : 0 }));
    if (leaf >= LEAVES) throw new UsageError("no leaves left in this tree");
    await ledger.claim(ledgerKey(t, leaf), leaf);
    const sig = wotsSign(seed, t.ctx, leaf, digest);
    const path = authPath(t.levels, leaf);
    if (!verify({ sig, leafIndex: leaf, authPath: path }, digest, t.root, t.ctx)) throw new Error("self-check failed");
    bundle = { type: "digest", kind: kindName(kind), epoch, pubSeed: bytesToHex(t.ctx.pubSeed), root: t.root, leafIndex: leaf, digest: bytesToHex(digest), sig: sig.map(bytesToHex), authPath: path.map(bytesToHex) };
  } else {
    if (values.kind && parseKind(values.kind) !== KIND_MAIN) throw new UsageError("vault batches are signed with the main tree");
    const chainId = intArg(values.chain, "chain");
    let calls: VaultCall[];
    if (values.calls) {
      if (values.to) throw new UsageError("use --calls or --to/--value, not both");
      calls = parseCalls(values.calls);
    } else if (values.to) {
      calls = [sendNative(values.to, BigInt(values.value ?? "0"))];
    } else throw new UsageError("a batch needs --to/--value or --calls (or use --digest)");
    const vf = join(dir, "vault.json");
    const info = existsSync(vf) ? JSON.parse(readFileSync(vf, "utf8")) : {};
    const vault: string | undefined = values.vault ?? info.address;
    if (!vault) throw new UsageError("--vault is required (no address in vault.json)");
    const deadline = values.deadline ? intArg(values.deadline, "deadline") : now() + (values.ttl ? intArg(values.ttl, "ttl") : 3600);
    const t = loadTree(dir, seed, KIND_MAIN, epoch);
    const s = await signExecute(
      t,
      {
        chainId,
        vault,
        calls,
        maxRelayFee: BigInt(values["max-relay-fee"] ?? "0"),
        deadline,
        leafIndex: leafArg,
        reserved: !!values.reserved,
        minLeaf: values["min-leaf"] ? intArg(values["min-leaf"], "min-leaf") : 0,
      },
      ledger,
    );
    const deploy = values.deploy ? { firstRoot: info.firstRoot as string, salt: info.salt as string } : undefined;
    if (deploy && (!deploy.firstRoot || !deploy.salt)) throw new UsageError("--deploy needs firstRoot and salt in vault.json");
    bundle = {
      type: "execute",
      kind: "main",
      pubSeed: bytesToHex(t.ctx.pubSeed),
      root: t.root,
      ...s,
      relay: toRelayRequest(s, deploy),
      calldata: deploy ? encodeDeployAndExecute({ ...s, ...deploy }) : encodeExecute(s),
      submitTo: deploy ? "LeafVaultFactory 0x8a59Bf08A900Cc93e2df97A2Ed43490f5aB96DaF" : s.vault,
    };
  }
  if ((bundle.authPath as string[]).length !== HEIGHT) throw new Error("internal: path length");
  const text = toJson(bundle);
  if (values.out) {
    writeFileSync(values.out, text + "\n");
    io.err(`signed with leaf ${bundle.leafIndex}; bundle written to ${values.out}`);
  } else io.out(text);
  io.err(`leaf ${bundle.leafIndex} is now spent (recorded in the ledger). Never sign with it again.`);
  return 0;
}
