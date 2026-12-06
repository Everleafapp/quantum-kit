import { parseArgs } from "node:util";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { bytesToHex } from "../bytes.js";
import { LEAF_VAULT_CHAINS, LEAF_VAULT_FACTORY, LEAF_VAULT_IMPLEMENTATION, predictVaultAddress } from "../vault/address.js";
import { newPhrase, phraseToSeed } from "../vault/seed.js";
import { growTree, type GrowOptions, type Tree } from "../vault/signer.js";
import { intArg, toJson, UsageError, type Io } from "./util.js";
import { kindName, parseKind, readSeed, writeTreeFile } from "./files.js";

export const KEYGEN_HELP = `quantum-kit keygen --dir <dir> [options]

  Make a Leaf Vault key: a new 24-word phrase, its first tree (4,096 one-time keys, about 30 s) and the vault address
  (the same on every chain where the factory is deployed). Or grow another tree from an existing phrase.

  --dir <dir>            where to write phrase.txt, tree-<kind>-<epoch>.json and vault.json (required)
  --phrase-file <file>   use an existing phrase instead of making one (default for later trees: <dir>/phrase.txt)
  --kind main|guardian   which tree (default main)
  --epoch <n>            tree number (default 0). Regrow: the vault's epoch + 1. Guardian: guardianEpoch + 1.
  --json                 machine-readable output

  The phrase is written to <dir>/phrase.txt with mode 0600. Write it on paper, keep it offline, then delete the file.
  Anyone with the phrase controls the vault. One phrase belongs to one vault.`;

export interface KeygenDeps {
  grow?: (seed: Uint8Array, o: GrowOptions) => Tree;
}

export async function keygenCommand(argv: string[], io: Io, deps: KeygenDeps = {}): Promise<number> {
  const { values, positionals } = parseArgs({
    args: argv,
    options: { dir: { type: "string" }, "phrase-file": { type: "string" }, kind: { type: "string" }, epoch: { type: "string" }, json: { type: "boolean" }, help: { type: "boolean", short: "h" } },
  });
  if (values.help) return io.out(KEYGEN_HELP), 0;
  if (positionals.length) throw new UsageError("keygen takes no positional arguments\n\n" + KEYGEN_HELP);
  if (!values.dir) throw new UsageError("--dir is required\n\n" + KEYGEN_HELP);
  const dir = values.dir;
  const kind = parseKind(values.kind);
  const epoch = intArg(values.epoch, "epoch", 0);
  mkdirSync(dir, { recursive: true });

  const own = join(dir, "phrase.txt");
  let phraseFile = values["phrase-file"];
  let made = false;
  let seed: Uint8Array;
  if (phraseFile) {
    seed = readSeed(phraseFile);
  } else if (existsSync(own)) {
    phraseFile = own;
    seed = readSeed(own);
  } else {
    if (kind !== 0 || epoch !== 0) throw new UsageError(`no phrase in ${dir}: a new phrase starts with the main tree, epoch 0`);
    const phrase = newPhrase();
    writeFileSync(own, phrase + "\n", { mode: 0o600, flag: "wx" });
    phraseFile = own;
    seed = phraseToSeed(phrase);
    made = true;
  }

  const grow = deps.grow ?? growTree;
  let last = 0;
  const t = grow(seed, {
    kind,
    epoch,
    onProgress: (done) => {
      if (done - last >= 512 || done === 4096) {
        last = done;
        io.err(`  growing ${kindName(kind)} tree ${epoch}: ${done}/4096 leaves`);
      }
    },
  });
  const tf = writeTreeFile(dir, t);

  const pubSeed = bytesToHex(t.ctx.pubSeed);
  const vf = join(dir, "vault.json");
  let info: Record<string, unknown> = existsSync(vf) ? JSON.parse(readFileSync(vf, "utf8")) : {};
  if (info.pubSeed && info.pubSeed !== pubSeed) throw new UsageError(`${vf} belongs to another phrase`);
  if (kind === 0 && epoch === 0) {
    info = {
      ...info,
      pubSeed,
      salt: pubSeed,
      firstRoot: t.root,
      address: predictVaultAddress(t.root, pubSeed),
      factory: LEAF_VAULT_FACTORY,
      implementation: LEAF_VAULT_IMPLEMENTATION,
      chains: LEAF_VAULT_CHAINS,
    };
  }
  info = { ...info, pubSeed, trees: { ...((info.trees as object) ?? {}), [`${kind}-${epoch}`]: t.root } };
  writeFileSync(vf, JSON.stringify(info, null, 2) + "\n");

  const result = { kind: kindName(kind), epoch, root: t.root, pubSeed, vault: info.address ?? null, phraseFile, newPhrase: made, treeFile: tf, vaultFile: vf };
  if (values.json) io.out(toJson(result));
  else {
    io.out(`${kindName(kind)} tree ${epoch}: root ${t.root}`);
    if (info.address) io.out(`Vault address (every factory chain): ${info.address}`);
    if (made) {
      io.out(`New 24-word phrase written to ${own} (mode 0600).`);
      io.out("Write it on paper and keep it offline, then delete the file. Anyone with it controls the vault.");
    }
    if (kind === 0 && epoch > 0) io.out(`To regrow, sign a regrow (setRoot) batch with a reserved leaf of the current tree using this root.`);
    if (kind === 1) io.out(`To set this guardian, sign a setGuardian batch with this root (built for guardianEpoch ${epoch}).`);
    io.out("The Leaf Vault is beta and not audited: keep small amounts only.");
  }
  return 0;
}
