import { parseArgs } from "node:util";
import { bytesToHex, hexToBytes } from "../bytes.js";
import { verify } from "../wots/proof.js";
import { executeDigest } from "../vault/digest.js";
import { readJson, toJson, UsageError, type Io } from "./util.js";
import { parseKind } from "./files.js";

export const VERIFY_HELP = `quantum-kit verify <bundle.json> [options]

  Check a signed bundle from "quantum-kit sign" the way the Leaf Vault contract does: recover the one-time key's leaf
  from the signature, hash it up the 12-step path, compare with the root. For a vault batch, the digest is first
  recomputed from the calls, chain, vault, epoch, leaf, fee and deadline.

  --root 0x..       the root to check against (default: the bundle's own root; pass the vault's on-chain root()
                    to check against the real vault)
  --pub-seed 0x..   the vault's public seed (default: the bundle's)
  --json            machine-readable output

  Exit code 0 when valid, 1 when not.`;

export async function verifyCommand(argv: string[], io: Io): Promise<number> {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: { root: { type: "string" }, "pub-seed": { type: "string" }, json: { type: "boolean" }, help: { type: "boolean", short: "h" } },
  });
  if (values.help) return io.out(VERIFY_HELP), 0;
  if (positionals.length !== 1) throw new UsageError("verify takes one bundle file (or - for stdin)\n\n" + VERIFY_HELP);
  const b = readJson(positionals[0]);
  for (const k of ["sig", "authPath", "leafIndex", "pubSeed"]) if (b[k] === undefined) throw new UsageError(`the bundle has no ${k}`);

  const problems: string[] = [];
  const kind = parseKind(b.kind ?? "main");
  const epoch = Number(b.type === "execute" ? (b.epoch ?? 0) : (b.epoch ?? 0));
  let digest: string = b.digest;
  if (b.type === "execute") {
    const recomputed = bytesToHex(
      executeDigest({ chainId: b.chainId, vault: b.vault, epoch, leafIndex: b.leafIndex, calls: b.calls, maxRelayFee: BigInt(b.maxRelayFee), deadline: b.deadline }),
    );
    if (digest && recomputed !== String(digest).toLowerCase()) problems.push("the digest does not match the batch");
    digest = recomputed;
  }
  if (!digest) throw new UsageError("the bundle has no digest");
  const root = values.root ?? b.root;
  if (!root) throw new UsageError("no root: pass --root");
  const pubSeed = values["pub-seed"] ?? b.pubSeed;
  let ok = false;
  try {
    ok = verify({ sig: b.sig, leafIndex: b.leafIndex, authPath: b.authPath }, digest, root, { pubSeed: hexToBytes(pubSeed), kind, epoch });
  } catch (e) {
    problems.push(`malformed bundle: ${(e as Error).message}`);
  }
  if (!ok && !problems.length) problems.push("the signature does not lead to the root");
  const valid = ok && !problems.length;
  const trustNote = values.root ? "" : " (against the bundle's own root: pass --root with the vault's on-chain root to check the real vault)";
  if (values.json) io.out(toJson({ valid, leafIndex: b.leafIndex, kind: kind === 0 ? "main" : "guardian", epoch, digest, root, problems }));
  else io.out(valid ? `VALID: leaf ${b.leafIndex} of the ${kind === 0 ? "main" : "guardian"} tree, epoch ${epoch}, signs ${digest}${trustNote}` : `INVALID: ${problems.join("; ")}`);
  return valid ? 0 : 1;
}
