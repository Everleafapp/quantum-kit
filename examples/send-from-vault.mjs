// node examples/send-from-vault.mjs --dir ./my-vault --chain 56 --to 0x... --wei 1000000000000000 [--send]
// Reads the vault's on-chain state, signs a native transfer with the next unused leaf (recorded in <dir>/ledger.json
// first), and relays it. Without --send it stops after signing and prints the relay request: the leaf is still spent.
import { parseArgs } from "node:util";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { vault, exposure } from "@everleaf/quantum-kit";

const { values } = parseArgs({ options: { dir: { type: "string" }, chain: { type: "string" }, to: { type: "string" }, wei: { type: "string" }, send: { type: "boolean" } } });
if (!values.dir || !values.chain || !values.to || !values.wei) {
  console.error("usage: --dir <vault dir from quantum-kit keygen> --chain <id> --to <addr> --wei <amount> [--send]");
  process.exit(64);
}
const chainId = Number(values.chain);
const chain = exposure.evmChain(chainId);
if (!chain?.leafVault) throw new Error(`no Leaf Vault factory on chain ${chainId}`);

const seed = vault.phraseToSeed(readFileSync(join(values.dir, "phrase.txt"), "utf8"));
const treeFile = JSON.parse(readFileSync(join(values.dir, "tree-0-0.json"), "utf8"));
const info = JSON.parse(readFileSync(join(values.dir, "vault.json"), "utf8"));

const state = await vault.readVault(chain.rpcs, info.address);
if (state.epoch !== 0) throw new Error("this example only handles a vault that has never regrown (epoch 0)");
const tree = vault.growTree(seed, { leaves: treeFile.leaves });
if (tree.root !== info.firstRoot) throw new Error("tree file does not match vault.json");

const signed = await vault.signExecute(
  tree,
  {
    chainId,
    vault: info.address,
    calls: [vault.sendNative(values.to, BigInt(values.wei))],
    maxRelayFee: 5n * 10n ** 14n,
    deadline: Math.floor(Date.now() / 1000) + 900,
    minLeaf: state.nextLeaf,
  },
  new vault.FileLedger(join(values.dir, "ledger.json")),
);
const body = vault.toRelayRequest(signed, state.deployed ? undefined : { firstRoot: info.firstRoot, salt: info.salt });
if (!values.send) {
  console.log(JSON.stringify(body, null, 2));
  console.log(`dry run: leaf ${signed.leafIndex} is spent; pass --send to relay it.`);
} else {
  const { txHash } = await vault.submitRelay(chainId, body);
  console.log("relayed:", txHash);
}
