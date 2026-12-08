import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const pkg = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8"));

test("bin paths are in the form npm keeps (no leading ./, which npm 11 drops at publish)", () => {
  for (const [name, path] of Object.entries(pkg.bin as Record<string, string>)) {
    assert.doesNotMatch(path, /^\.\//, `bin ${name}`);
    assert.match(path, /^dist\//, `bin ${name} points into dist`);
  }
});

test("publish metadata is complete", () => {
  assert.equal(pkg.name, "@everleaf/quantum-kit");
  assert.equal(pkg.license, "MIT");
  assert.equal(pkg.publishConfig.access, "public");
  assert.equal(pkg.private, undefined);
  assert.match(pkg.repository.url, /github\.com\/Everleafapp\/quantum-kit/);
  assert.ok(pkg.files.includes("dist") && pkg.files.includes("!dist/**/*.map"));
  for (const v of Object.values(pkg.dependencies as Record<string, string>)) assert.match(v, /^\d+\.\d+\.\d+$/, "registry dependencies, pinned");
});
