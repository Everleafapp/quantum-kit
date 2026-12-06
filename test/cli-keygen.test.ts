import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { keygenCommand } from "../src/cli/keygen.js";
import { loadTree } from "../src/cli/files.js";
import { growTree } from "../src/vault/signer.js";
import { isPhrase, phraseToSeed, seedToPhrase } from "../src/vault/seed.js";
import { predictVaultAddress } from "../src/vault/address.js";
import { cachedLeaves, capture, vector } from "./helpers.js";

const kit = vector("kit/wots.json");
// Grow from the cached kit leaves (the real build takes about 30 s); used with the kit's public test phrase.
const fastGrow = (seed: Uint8Array, o: any) => growTree(seed, { ...o, leaves: cachedLeaves(o.kind ?? 0, o.epoch ?? 0) });

function tmp() {
  return mkdtempSync(join(tmpdir(), "qk-keygen-"));
}

test("keygen from an existing phrase writes the tree and the vault address", async () => {
  const dir = tmp();
  try {
    const pf = join(dir, "test.phrase");
    writeFileSync(pf, seedToPhrase(kit.seed) + "\n");
    const io = capture();
    assert.equal(await keygenCommand(["--dir", dir, "--phrase-file", pf, "--json"], io, { grow: fastGrow }), 0);
    const r = JSON.parse(io.stdout.join("\n"));
    assert.equal(r.root, kit.trees[0].root);
    assert.equal(r.vault, predictVaultAddress(kit.trees[0].root, kit.pubSeed));
    assert.equal(r.newPhrase, false);
    const info = JSON.parse(readFileSync(join(dir, "vault.json"), "utf8"));
    assert.equal(info.address, r.vault);
    // the tree file loads back and passes the spot check
    assert.equal(loadTree(dir, phraseToSeed(seedToPhrase(kit.seed)), 0, 0).root, kit.trees[0].root);
    // a guardian tree from the same phrase
    assert.equal(await keygenCommand(["--dir", dir, "--phrase-file", pf, "--kind", "guardian", "--epoch", "1"], capture(), { grow: fastGrow }), 0);
    assert.equal(JSON.parse(readFileSync(join(dir, "vault.json"), "utf8")).trees["1-1"], kit.trees[1].root);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a tree file from another phrase is refused", async () => {
  const dir = tmp();
  try {
    const pf = join(dir, "test.phrase");
    writeFileSync(pf, seedToPhrase(kit.seed) + "\n");
    await keygenCommand(["--dir", dir, "--phrase-file", pf], capture(), { grow: fastGrow });
    assert.throws(() => loadTree(dir, phraseToSeed("abandon ".repeat(23) + "art"), 0, 0), /another phrase/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a new phrase is written once, with mode 0600", async () => {
  const dir = tmp();
  try {
    // Stand-in tree (no 30 s build): this test is about the phrase file, not the tree.
    const stub = (seed: Uint8Array, o: any) => growTree(seed, { ...o, leaves: cachedLeaves(0, 0) });
    const io = capture();
    assert.equal(await keygenCommand(["--dir", dir], io, { grow: stub }), 0);
    const phrase = readFileSync(join(dir, "phrase.txt"), "utf8").trim();
    assert.ok(isPhrase(phrase));
    assert.equal(statSync(join(dir, "phrase.txt")).mode & 0o777, 0o600);
    assert.match(io.stdout.join("\n"), /Write it on paper/);
    assert.doesNotMatch(io.stdout.join("\n") + io.stderr.join("\n"), new RegExp(phrase.split(" ").slice(0, 3).join(" ")));
    // running again reuses the phrase instead of overwriting it
    assert.equal(await keygenCommand(["--dir", dir, "--json"], capture(), { grow: stub }), 0);
    assert.equal(readFileSync(join(dir, "phrase.txt"), "utf8").trim(), phrase);
    await assert.rejects(keygenCommand([], capture()), /--dir is required/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
