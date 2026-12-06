// node examples/new-vault.mjs
// A brand-new vault, offline: phrase -> tree -> address -> a signed batch -> the relay request. Nothing is sent.
// The phrase is printed only so you can see the flow: for a real vault, write it on paper and never print it.
import { vault } from "@everleaf/quantum-kit";

const phrase = vault.newPhrase();
console.log("phrase (demo only, do not fund this vault):", phrase.split(" ").slice(0, 3).join(" "), "...");
const seed = vault.phraseToSeed(phrase);

const t0 = Date.now();
const tree = vault.growTree(seed, { onProgress: (n) => n % 1024 === 0 && console.log(`  ${n} / 4096 leaves`) });
console.log(`tree grown in ${((Date.now() - t0) / 1000).toFixed(1)} s, root ${tree.root}`);

const salt = tree.ctx.pubSeed;
const address = vault.predictVaultAddress(tree.root, salt);
console.log("vault address on every factory chain:", address);

const ledger = new vault.MemoryLedger(); // use FileLedger or your own durable ledger for real keys
const signed = await vault.signExecute(
  tree,
  {
    chainId: 8453,
    vault: address,
    calls: [vault.sendNative("0x000000000000000000000000000000000000dEaD", 10n ** 15n)],
    maxRelayFee: 10n ** 13n,
    deadline: Math.floor(Date.now() / 1000) + 3600,
  },
  ledger,
);
console.log(`signed with leaf ${signed.leafIndex}; digest ${signed.digest}`);

const body = vault.toRelayRequest(signed, { firstRoot: tree.root, salt }); // first spend: the factory deploys it
console.log("relay request:", JSON.stringify({ ...body, sig: body.sig.slice(0, 20) + "…", authPath: `[${body.authPath.length} hashes]` }, null, 2));
console.log("factory calldata bytes:", (vault.encodeDeployAndExecute({ ...signed, firstRoot: tree.root, salt }).length - 2) / 2);
