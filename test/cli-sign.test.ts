import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { hexToBytes } from "../src/bytes.js";
import { keygenCommand } from "../src/cli/keygen.js";
import { signCommand } from "../src/cli/sign.js";
import { growTree } from "../src/vault/signer.js";
import { seedToPhrase } from "../src/vault/seed.js";
import { executeDigest } from "../src/vault/digest.js";
import { verify } from "../src/wots/proof.js";
import { cachedLeaves, capture, vector } from "./helpers.js";

const kit = vector("kit/wots.json");
const v = vector("kit/vault.json");
const fastGrow = (seed: Uint8Array, o: any) => growTree(seed, { ...o, leaves: cachedLeaves(o.kind ?? 0, o.epoch ?? 0) });

async function vaultDir() {
  const dir = mkdtempSync(join(tmpdir(), "qk-sign-"));
  writeFileSync(join(dir, "phrase.txt"), seedToPhrase(kit.seed) + "\n");
  await keygenCommand(["--dir", dir], capture(), { grow: fastGrow });
  await keygenCommand(["--dir", dir, "--kind", "guardian", "--epoch", "1"], capture(), { grow: fastGrow });
  return dir;
}

test("sign a native transfer: verifiable bundle, relay body and calldata", async () => {
  const dir = await vaultDir();
  try {
    const io = capture();
    assert.equal(await signCommand(["--dir", dir, "--chain", "56", "--to", "0x" + "22".repeat(20), "--value", "1000", "--max-relay-fee", "5", "--deadline", "2000000000", "--min-leaf", "7"], io), 0);
    const b = JSON.parse(io.stdout.join("\n"));
    assert.equal(b.type, "execute");
    assert.equal(b.vault, v.vault);
    assert.equal(b.leafIndex, 7);
    const d = executeDigest({ chainId: 56, vault: v.vault, epoch: 0, leafIndex: 7, calls: [{ target: "0x" + "22".repeat(20), value: 1000n }], maxRelayFee: 5n, deadline: 2000000000 });
    assert.deepEqual(hexToBytes(b.digest), d);
    const t = growTree(kit.seed, { leaves: cachedLeaves(0, 0) });
    assert.ok(verify({ sig: b.sig, leafIndex: 7, authPath: b.authPath }, b.digest, t.root, t.ctx));
    assert.equal(b.relay.calls[0].value, "1000");
    assert.match(b.calldata, /^0x[0-9a-f]+$/);
    assert.match(io.stderr.join("\n"), /leaf 7 is now spent/);
    // the ledger moved on
    const io2 = capture();
    await signCommand(["--dir", dir, "--chain", "56", "--to", "0x" + "22".repeat(20), "--value", "1", "--deadline", "2000000000"], io2);
    assert.equal(JSON.parse(io2.stdout.join("\n")).leafIndex, 8);
    assert.deepEqual(JSON.parse(readFileSync(join(dir, "ledger.json"), "utf8")).trees[Object.keys(JSON.parse(readFileSync(join(dir, "ledger.json"), "utf8")).trees)[0]], [7, 8]);
    await assert.rejects(signCommand(["--dir", dir, "--chain", "56", "--to", "0x" + "22".repeat(20), "--leaf", "7", "--deadline", "1"], capture()), /already used/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("first spend with --deploy reproduces the vault vector calldata", async () => {
  const dir = await vaultDir();
  try {
    const io = capture();
    const out = join(dir, "batch.json");
    await signCommand(["--dir", dir, "--chain", "56", "--to", v.to, "--value", String(10n ** 16n), "--deadline", String(v.deadline), "--leaf", "0", "--deploy", "--out", out], io);
    const b = JSON.parse(readFileSync(out, "utf8"));
    assert.equal(b.calldata, v.chains[0].deployAndExecute);
    assert.equal(b.relay.deployRoot, v.firstRoot);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("calls file, raw digests with the guardian tree, and refusals", async () => {
  const dir = await vaultDir();
  try {
    const cf = join(dir, "calls.json");
    writeFileSync(cf, JSON.stringify([{ target: "0x" + "33".repeat(20), value: "0", data: "0xa9059cbb" + "00".repeat(64) }]));
    const io = capture();
    await signCommand(["--dir", dir, "--chain", "8453", "--calls", cf, "--ttl", "60"], io, () => 1000);
    const b = JSON.parse(io.stdout.join("\n"));
    assert.equal(b.deadline, 1060);
    assert.equal(b.calls[0].data.slice(0, 10), "0xa9059cbb");

    const io2 = capture();
    await signCommand(["--dir", dir, "--digest", "0x" + "ab".repeat(32), "--kind", "guardian", "--epoch", "1"], io2);
    const g = JSON.parse(io2.stdout.join("\n"));
    assert.equal(g.kind, "guardian");
    assert.equal(g.root, kit.trees[1].root);
    assert.equal(g.leafIndex, 0);

    await assert.rejects(signCommand(["--dir", dir, "--chain", "56", "--to", "0x" + "22".repeat(20), "--leaf", "4080"], capture()), /reserved/);
    await assert.rejects(signCommand(["--dir", dir, "--chain", "56"], capture()), /needs --to/);
    await assert.rejects(signCommand(["--dir", dir, "--digest", "0x12"], capture()), /32 bytes/);
    await assert.rejects(signCommand(["--dir", dir, "--digest", "0x" + "ab".repeat(32), "--epoch", "5"], capture()), /no main tree for epoch 5/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
