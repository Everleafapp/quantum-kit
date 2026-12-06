import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";

const root = new URL("../../", import.meta.url);

// The examples import the built package by name; run only when dist/ exists (npm run build).
test("examples/verify-vector.mjs runs and accepts the vector", { skip: !existsSync(new URL("dist/index.js", root)) }, () => {
  const out = execFileSync(process.execPath, ["examples/verify-vector.mjs"], { cwd: root, encoding: "utf8" });
  assert.match(out, /valid/);
  assert.match(out, /tampered copy: rejected/);
});
