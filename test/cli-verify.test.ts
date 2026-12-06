import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { main } from "../src/cli/main.js";
import { capture, vector } from "./helpers.js";

const kit = vector("kit/wots.json");
const s = kit.trees[1].signatures[1]; // guardian tree, epoch 1
const digestBundle = { type: "digest", kind: "guardian", epoch: 1, pubSeed: kit.pubSeed, root: kit.trees[1].root, leafIndex: s.leafIndex, digest: s.digest, sig: s.sig, authPath: s.authPath };

function withFile(obj: unknown, fn: (path: string) => Promise<void>) {
  const dir = mkdtempSync(join(tmpdir(), "qk-verify-"));
  const p = join(dir, "b.json");
  writeFileSync(p, JSON.stringify(obj));
  return fn(p).finally(() => rmSync(dir, { recursive: true, force: true }));
}

test("a kit vector signature verifies", async () => {
  await withFile(digestBundle, async (p) => {
    const io = capture();
    assert.equal(await main(["verify", p], io), 0);
    assert.match(io.stdout[0], /^VALID: leaf 5 of the guardian tree, epoch 1/);
    const io2 = capture();
    assert.equal(await main(["verify", p, "--json", "--root", kit.trees[1].root], io2), 0);
    assert.equal(JSON.parse(io2.stdout.join("")).valid, true);
  });
});

test("a wrong root, digest or kind is invalid", async () => {
  await withFile(digestBundle, async (p) => {
    assert.equal(await main(["verify", p, "--root", kit.trees[0].root], capture()), 1);
  });
  await withFile({ ...digestBundle, digest: kit.trees[1].signatures[0].digest }, async (p) => {
    assert.equal(await main(["verify", p], capture()), 1);
  });
  await withFile({ ...digestBundle, kind: "main" }, async (p) => {
    assert.equal(await main(["verify", p], capture()), 1);
  });
  await withFile({ ...digestBundle, sig: ["0x12"] }, async (p) => {
    const io = capture();
    assert.equal(await main(["verify", p], io), 1);
    assert.match(io.stdout[0], /malformed/);
  });
  assert.equal(await main(["verify"], capture()), 64);
});

test("an execute bundle is checked against its own calls", async () => {
  // Built from the vault vectors: re-sign path is covered in cli-sign; here we tamper with a signed batch.
  const v = vector("kit/vault.json");
  const { growTree, signExecute, MemoryLedger, sendNative } = await import("../src/vault/index.js");
  const { cachedLeaves } = await import("./helpers.js");
  const t = growTree(kit.seed, { leaves: cachedLeaves(0, 0) });
  const b = await signExecute(t, { chainId: 56, vault: v.vault, calls: [sendNative(v.to, 5n)], maxRelayFee: 0n, deadline: 2_000_000_000, leafIndex: 9 }, new MemoryLedger());
  const bundle = JSON.parse(JSON.stringify({ type: "execute", kind: "main", pubSeed: kit.pubSeed, root: t.root, ...b }, (_k, x) => (typeof x === "bigint" ? x.toString() : x)));
  await withFile(bundle, async (p) => assert.equal(await main(["verify", p], capture()), 0));
  bundle.calls[0].value = "6";
  await withFile(bundle, async (p) => {
    const io = capture();
    assert.equal(await main(["verify", p], io), 1);
    assert.match(io.stdout[0], /digest does not match/);
  });
});
