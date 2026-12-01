import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { JSDOM } from "jsdom";

const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
let run = 0;

async function openWorkspace(t) {
  const dom = new JSDOM(html);
  const { document, Event } = dom.window;
  globalThis.document = document;
  t.after(() => {
    delete globalThis.document;
    dom.window.close();
  });
  // Each case runs the real app module against a fresh document.
  await import("../src/app.js?workspace=" + ++run);
  const element = (id) => document.getElementById(id);
  function setValue(id, value, event = "input") {
    element(id).value = value;
    element(id).dispatchEvent(new Event(event, { bubbles: true }));
  }
  return { element, setValue, document, window: dom.window };
}

test("the paired example files reproduce the browser's four issue report", async (t) => {
  const { document, element } = await openWorkspace(t);
  for (const [id, filename] of [["reference", "en"], ["translation", "ja"]]) {
    const fixture = await readFile(new URL("../examples/" + filename + ".json", import.meta.url), "utf8");
    assert.deepEqual(JSON.parse(element(id).value), JSON.parse(fixture));
  }
  assert.equal(document.querySelectorAll("#issues li").length, 4);
  assert.match(element("report-status").textContent, /4 issues/);
});

test("a filtered view still downloads the full report", async (t) => {
  const { document, element, setValue, window } = await openWorkspace(t);
  setValue("kind", "placeholders", "change");
  assert.equal(document.querySelectorAll("#issues li").length, 1);
  assert.match(element("issues").textContent, /\/account\/greeting/);
  let download;
  t.mock.method(URL, "createObjectURL", (blob) => { download = blob; return "blob:report"; });
  t.mock.method(window.HTMLAnchorElement.prototype, "click", function () {
    assert.equal(this.download, "locale-check-report.json");
  });
  element("download").click();
  const report = JSON.parse(await download.text());
  assert.deepEqual(report.issues.map((row) => row.kind), ["placeholders", "empty", "extra", "missing"]);
});

test("editing disables stale downloads, identifies invalid JSON, and recovers", async (t) => {
  const { document, element, setValue } = await openWorkspace(t);
  setValue("translation", "{");
  assert.equal(element("download").disabled, true);
  assert.equal(element("report-body").hidden, true);
  element("run").click();
  assert.equal(document.activeElement, element("translation"));
  assert.equal(element("translation").getAttribute("aria-invalid"), "true");
  setValue("translation", element("reference").value);
  element("run").click();
  assert.equal(element("download").disabled, false);
  assert.equal(element("reference-error").hidden, true);
  assert.equal(element("no-issues").hidden, false);
  assert.match(element("no-issues").textContent, /passed/i);
});

test("the review pages long lists and renders key names as text", async (t) => {
  const { document, element, setValue } = await openWorkspace(t);
  const entries = Array.from({ length: 52 }, (_, i) => ["name" + i, "Text"]);
  entries.push(["<img src=x>", "Text"]);
  setValue("reference", JSON.stringify(Object.fromEntries(entries)));
  setValue("translation", "{}");
  element("run").click();
  assert.equal(document.querySelectorAll("#issues li").length, 50);
  element("show-more").click();
  assert.equal(document.querySelectorAll("#issues li").length, 53);
  assert.equal(element("issues").querySelector("img"), null);
  assert.match(element("issues").textContent, /<img src=x>/);
});

test("a late file read cannot overwrite edits made while it was loading", async (t) => {
  const { element, setValue, window } = await openWorkspace(t);
  const control = element("translation-file");
  let finish;
  const buffer = new Promise((resolve) => { finish = resolve; });
  const file = { name: "ja.json", size: 2, arrayBuffer: () => buffer };
  Object.defineProperty(control, "files", { value: [file] });
  control.dispatchEvent(new window.Event("change"));
  assert.equal(element("run").disabled, true);
  setValue("translation", '{"key":"新しい"}');
  finish(new TextEncoder().encode("{}").buffer);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(element("translation").value, '{"key":"新しい"}');
  assert.equal(element("download").disabled, true);
  assert.equal(element("run").disabled, false);
});
