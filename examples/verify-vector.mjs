// node examples/verify-vector.mjs
// Verifies a signature from the kit's test vectors exactly as LeafVerifier.sol does, then a tampered copy.
import { readFileSync } from "node:fs";
import { wots, hexToBytes } from "@everleaf/quantum-kit";

const v = JSON.parse(readFileSync(new URL("../test/vectors/kit/wots.json", import.meta.url), "utf8"));
const tree = v.trees[0];
const s = tree.signatures[2];
const ctx = { pubSeed: hexToBytes(v.pubSeed), kind: tree.kind, epoch: tree.epoch };

const ok = wots.verify({ sig: s.sig, leafIndex: s.leafIndex, authPath: s.authPath }, s.digest, tree.root, ctx);
console.log(`leaf ${s.leafIndex} signs ${s.digest}: ${ok ? "valid" : "INVALID"}`);

const tampered = s.sig.slice();
tampered[0] = "0x" + "00".repeat(32);
const bad = wots.verify({ sig: tampered, leafIndex: s.leafIndex, authPath: s.authPath }, s.digest, tree.root, ctx);
console.log(`tampered copy: ${bad ? "valid (unexpected!)" : "rejected"}`);
process.exitCode = ok && !bad ? 0 : 1;
