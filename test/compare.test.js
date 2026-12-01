import test from "node:test";
import assert from "node:assert/strict";
import { compareLocales } from "../src/compare.js";

test("accepts translated content and counts only scalar leaves", () => {
  const source = { home: { name: "Welcome", steps: ["Book", "Pay"] }, version: 1, live: false, note: null, empty: {}, list: [] };
  const target = { live: true, version: 2, note: null, home: { steps: ["Réserver", "Payer"], name: "Bienvenue" }, empty: {}, list: [] };
  assert.deepEqual(compareLocales(source, target), { referenceKeys: 6, translationKeys: 6, issues: [] });
});

test("a missing or extra branch produces one issue and counts all its leaves", () => {
  const source = { menu: { links: ["Help", "Contact"], icon: "?" }, untouched: {}, same: "Hi" };
  const target = { archives: [], same: "やあ", misc: { id: "42" } };
  assert.deepEqual(compareLocales(source, target), {
    referenceKeys: 4,
    translationKeys: 2,
    issues: [
      { kind: "extra", path: "/archives", expected: "", actual: "array (0 items)" },
      { kind: "missing", path: "/menu", expected: "object (2 keys)", actual: "" },
      { kind: "extra", path: "/misc", expected: "", actual: "object (1 key)" },
      { kind: "missing", path: "/untouched", expected: "object (0 keys)", actual: "" },
    ],
  });
});

test("reports incompatible types once at the first incompatible node", () => {
  const source = { a: ["x"], b: null, c: { nested: "x" }, d: false, e: 0 };
  const target = { a: {}, b: "null", c: ["x"], d: 0, e: false };
  assert.deepEqual(compareLocales(source, target).issues, [
    { kind: "type", path: "/a", expected: "array", actual: "object" },
    { kind: "type", path: "/b", expected: "null", actual: "string" },
    { kind: "type", path: "/c", expected: "object", actual: "array" },
    { kind: "type", path: "/d", expected: "boolean", actual: "number" },
    { kind: "type", path: "/e", expected: "number", actual: "boolean" },
  ]);
});

test("matches ordered arrays by numeric index, including index 10", () => {
  const source = { labels: ["a", "b", ...Array(9).fill("x")], stages: [{ name: "First" }] };
  const target = { labels: ["a", "b"], stages: [{ name: 2 }, { name: "Last" }] };
  const { issues } = compareLocales(source, target);
  assert.deepEqual(issues.map(issue => issue.path), [
    ...Array.from({ length: 9 }, (_, i) => "/labels/" + (i + 2)), "/stages/0/name", "/stages/1",
  ]);
  assert.equal(issues[0].kind, "missing");
  assert.equal(issues.at(-1).kind, "extra");
});

test("escapes JSON Pointer tokens and handles special own keys and empty names", () => {
  const source = JSON.parse('{"":{"a/b~c":"yes"},"__proto__":"ok","toString":"go","constructor":"new"}');
  const target = JSON.parse('{"":{},"__proto__":"bien","toString":"ir"}');
  assert.deepEqual(compareLocales(source, target).issues.map(issue => issue.path), ["//a~1b~0c", "/constructor"]);
  assert.deepEqual(compareLocales({}, JSON.parse('{"__proto__":"own"}')).issues, [
    { kind: "extra", path: "/__proto__", expected: "", actual: "own" },
  ]);
});

test("compares placeholder sets even when translations reorder, space, or repeat tokens", () => {
  const source = { banner: "{user.name} has {{count}} for {user.name}" };
  const target = { banner: "{{ count }} עבור { user.name }" };
  assert.deepEqual(compareLocales(source, target).issues, []);
});

test("reports lost, renamed, case-changed, and mismatched brace dialects", () => {
  const source = { a: "Hi {User}", b: "{{ code }}", c: "{a}", d: "Finish", e: "{{first}} {last}" };
  const target = { a: "{user}", b: "{code}", c: "Fin", d: "Fin {x}", e: "{last} {{new}}" };
  assert.deepEqual(compareLocales(source, target).issues, [
    { kind: "placeholders", path: "/a", expected: "{User}", actual: "{user}" },
    { kind: "placeholders", path: "/b", expected: "{{code}}", actual: "{code}" },
    { kind: "placeholders", path: "/c", expected: "{a}", actual: "" },
    { kind: "placeholders", path: "/d", expected: "", actual: "{x}" },
    { kind: "placeholders", path: "/e", expected: "{last}, {{first}}", actual: "{last}, {{new}}" },
  ]);
});

test("ignores complex ICU blocks while still checking adjacent simple placeholders", () => {
  const source = { message: "{count, plural, one {cat} other {{count} cats}} by {name}" };
  const target = { message: "{count, plural, other {ねこ}} {author}" };
  assert.deepEqual(compareLocales(source, target).issues, [
    { kind: "placeholders", path: "/message", expected: "{name}", actual: "{author}" },
  ]);
});

test("reports a blank translation only when the reference has content", () => {
  const source = { empty: "", heading: "Hello {user}", optional: "   " };
  const target = { empty: " ", heading: "\t", optional: "" };
  assert.deepEqual(compareLocales(source, target).issues, [
    { kind: "empty", path: "/heading", expected: "Hello {user}", actual: "\t" },
  ]);
});

test("keeps frozen inputs intact and accepts null-prototype objects", () => {
  const leaf = Object.freeze(Object.assign(Object.create(null), { name: "Hi", rate: 0 }));
  const source = Object.freeze({ nested: Object.freeze([leaf, leaf]) });
  const target = Object.freeze({ nested: Object.freeze([leaf]) });
  assert.equal(compareLocales(source, target).referenceKeys, 4);
  assert.deepEqual(source.nested, [leaf, leaf]);
});

test("rejects invalid roots, cycles and non-JSON values with useful errors", () => {
  for (const invalid of [null, [], "hello", new Date(), 1, true]) {
    assert.throws(() => compareLocales(invalid, {}), /Reference must be a JSON object/);
    assert.throws(() => compareLocales({}, invalid), /Translation must be a JSON object/);
  }
  const cyclic = {};
  cyclic.child = cyclic;
  assert.throws(() => compareLocales(cyclic, {}), /cycle/);
  assert.throws(() => compareLocales({}, { child: NaN }), /non-JSON/);
  assert.throws(() => compareLocales({}, { child: new Map() }), /non-JSON/);
});

test("deeply nested parsed JSON does not exhaust the JavaScript call stack", () => {
  const sample = '{"next":'.repeat(6000) + '"yes"' + '}'.repeat(6000);
  const tree = JSON.parse(sample);
  assert.deepEqual(compareLocales(tree, tree), { issues: [], referenceKeys: 1, translationKeys: 1 });
});

test("charges repeated parent pointers against the report text limit", () => {
  const prefix = "x".repeat(8_000);
  const reference = { [prefix]: Array(1_000).fill("value") };
  const translation = { [prefix]: [] };
  assert.throws(() => compareLocales(reference, translation), /8,000,000 characters of issue text/);
});

test("accepts exactly 25,000 issues and rejects a larger report", () => {
  const reference = { list: Array(25_000).fill("a") };
  const translation = { list: [] };
  assert.equal(compareLocales(reference, translation).issues.length, 25_000);
  reference.list.push("b");
  assert.throws(() => compareLocales(reference, translation), /25,000 issues/);
});
