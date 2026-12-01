import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const entry = fileURLToPath(new URL("../bin/locale-check.js", import.meta.url));
const reference = "English source.json";
const translation = "Japanese target.json";

function run(cwd, ...args) {
  const result = spawnSync(process.execPath, [entry, ...args], {
    cwd, encoding: "utf8", timeout: 10_000,
  });
  assert.ifError(result.error);
  return result;
}

async function fixture(t, source, target) {
  const dir = await mkdtemp(join(tmpdir(), "locale-check-cli-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await Promise.all([
    writeFile(join(dir, reference), source),
    writeFile(join(dir, translation), target),
  ]);
  return dir;
}

test("help explains how scripts can distinguish translation issues from input errors", () => {
  const result = run(undefined, "--help");
  assert.equal(result.status, 0);
  assert.match(result.stdout, /0 clean, 1 translation issues, 2 invalid input/);
  assert.equal(result.stderr, "");
});

test("reads UTF-8 BOM and non-ASCII text in filenames with spaces", async t => {
  const dir = await fixture(t, '\uFEFF{"hello":"Hi, {name}"}', '{"hello":"こんにちは、{name}"}');
  const result = run(dir, reference, translation);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /No translation issues/);
  assert.equal(result.stderr, "");
});

test("JSON reports use stdout and return exit code one for translation issues", async t => {
  const dir = await fixture(t, '{"hello":"Hi, {name}","bye":"Bye"}', '{"hello":"こんにちは"}');
  const result = run(dir, reference, translation, "--json");
  assert.equal(result.status, 1);
  assert.equal(result.stderr, "");
  const report = JSON.parse(result.stdout);
  assert.equal(report.referenceKeys, 2);
  assert.equal(report.translationKeys, 1);
  assert.deepEqual(report.issues.map(issue => [issue.kind, issue.path]).sort(),
    [["missing", "/bye"], ["placeholders", "/hello"]]);
});

test("prints paths safely and keeps message text out of the default report", async t => {
  const dir = await fixture(t, JSON.stringify({ ["bad\n\u001b[2J"]: "private editorial draft" }), "{}");
  const result = run(dir, reference, translation);
  assert.equal(result.status, 1);
  assert.ok(result.stdout.includes('"/bad\\n\\u001b[2J"'));
  assert.doesNotMatch(result.stdout, /private editorial draft/);
});

test("rejects malformed JSON, directories, and missing files with useful role-based errors", async t => {
  const dir = await fixture(t, "{}", '{"private editorial draft":}');
  for (const [target, message] of [
    [translation, /Translation must contain valid UTF-8 JSON/],
    [".", /Translation (must be a regular file|file could not be opened)/],
    ["missing.json", /Translation file could not be opened/],
  ]) {
    const result = run(dir, reference, target, "--json");
    assert.equal(result.status, 2);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, message);
    assert.doesNotMatch(result.stderr, /private editorial draft|\n\s+at /);
  }
});

test("rejects invalid UTF-8, non-object roots, and files larger than 2 MiB", async t => {
  const dir = await fixture(t, "{}", "[]");
  for (const [data, message] of [
    ["[]", /JSON object at the root/],
    [Buffer.from([0x7b, 0x22, 0xff, 0x22, 0x3a, 0x31, 0x7d]), /valid UTF-8 JSON/],
    [Buffer.alloc(2 * 1024 * 1024 + 1, 32), /exceeds 2 MiB/],
  ]) {
    await writeFile(join(dir, translation), data);
    const result = run(dir, reference, translation);
    assert.equal(result.status, 2);
    assert.match(result.stderr, message);
  }
});

test("rejects unexpected options and missing filenames", () => {
  for (const args of [["--typo"], ["one.json"], ["--json", "--json", "a", "b"]]) {
    const result = run(undefined, ...args);
    assert.equal(result.status, 2);
    assert.match(result.stderr, /Usage:/);
    assert.equal(result.stdout, "");
  }
});

test("supports a filename beginning with a dash after the option terminator", async t => {
  const dir = await fixture(t, "{}", "{}");
  await writeFile(join(dir, "-ja.json"), "{}");
  const result = run(dir, "--json", "--", reference, "-ja.json");
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout).issues, []);
});
