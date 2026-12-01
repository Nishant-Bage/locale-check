import { compareLocales } from "./compare.js";

const byId = (id) => document.getElementById(id);
const titles = {
  missing: "Missing key", extra: "Extra key", type: "Type difference",
  placeholders: "Placeholder difference", empty: "Empty translation",
};
const sample = {
  reference: {
    account: { title: "Your account", greeting: "Hello, {name}", signOut: "Sign out" },
    inbox: { unread: "{count} unread", empty: "You're all caught up" },
  },
  translation: {
    account: { title: "アカウント", greeting: "こんにちは、{user}", signOut: "" },
    inbox: { unread: "未読 {count} 件", archive: "アーカイブ" },
  },
};
const maxBytes = 2 * 1024 * 1024;
const pageSize = 50;
const inputs = ["reference", "translation"].map((id) => ({
  id, editor: byId(id), file: byId(id + "-file"), info: byId(id + "-info"),
  error: byId(id + "-error"), revision: 0, loading: false,
}));
let report = null;
let limit = pageSize;
let filteredIssues = [];

function setError(input, message = "") {
  input.error.textContent = message;
  input.error.hidden = !message;
  input.editor.setAttribute("aria-invalid", String(Boolean(message)));
}

function clearReport(message) {
  report = null;
  filteredIssues = [];
  byId("issues").replaceChildren();
  byId("report-body").hidden = true;
  byId("download").disabled = true;
  byId("report-status").textContent = message;
}

function updateRunButton() {
  byId("run").disabled = inputs.some((input) => input.loading);
}

function createNode(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

function issueRow(issue) {
  const row = createNode("li", "issue", "");
  const heading = createNode("div", "issue-heading", "");
  heading.append(createNode("span", "badge " + issue.kind, titles[issue.kind]));
  heading.append(createNode("code", "path", issue.path || "(root)"));
  row.append(heading);
  const details = createNode("dl", "values", "");
  for (const [label, value] of [["Expected", issue.expected], ["Actual", issue.actual]]) {
    const pair = createNode("div", "", "");
    pair.append(createNode("dt", "", label), createNode("dd", "", value || "—"));
    details.append(pair);
  }
  row.append(details);
  return row;
}

function refreshList() {
  const filter = byId("kind").value;
  filteredIssues = filter === "all" ? report.issues : report.issues.filter((item) => item.kind === filter);
  limit = pageSize;
  byId("issues").replaceChildren(...filteredIssues.slice(0, limit).map(issueRow));
  const empty = byId("no-issues");
  empty.hidden = filteredIssues.length > 0;
  empty.textContent = report.issues.length ? "No issues match this filter." : "All checks passed.";
  updateCount();
}

function updateCount() {
  const count = filteredIssues.length;
  byId("show-more").hidden = limit >= count;
  byId("filter-count").textContent = count ? "Showing " + Math.min(limit, count) + " of " + count : "";
}

function runComparison() {
  if (inputs.some((input) => input.loading)) return;
  const parsed = [];
  let invalid = null;
  for (const input of inputs) {
    setError(input);
    try {
      const raw = input.editor.value;
      if (raw.length > maxBytes || new Blob([raw]).size > maxBytes) throw Error("Use JSON of 2 MiB or smaller.");
      const text = raw.replace(/^\uFEFF/, "");
      if (!text.trim()) throw Error("Paste a JSON object or choose a file.");
      const value = JSON.parse(text);
      if (value === null || typeof value !== "object" || Array.isArray(value)) throw Error("The root must be a JSON object.");
      parsed.push(value);
    } catch (error) {
      setError(input, error.message);
      invalid ??= input;
    }
  }
  if (invalid) {
    clearReport("Check the highlighted editor and compare again.");
    invalid.editor.focus();
    return;
  }
  try {
    report = compareLocales(parsed[0], parsed[1]);
  } catch (error) {
    clearReport("Could not compare these files. " + error.message);
    return;
  }
  const count = report.issues.length;
  const keyCount = (n) => n + (n === 1 ? " key" : " keys");
  byId("report-status").textContent = count + (count === 1 ? " issue" : " issues") + " · Reference " +
    keyCount(report.referenceKeys) + " · Translation " + keyCount(report.translationKeys);
  byId("report-body").hidden = false;
  byId("download").disabled = false;
  byId("kind").value = "all";
  byId("filter-bar").hidden = count === 0;
  refreshList();
}

for (const input of inputs) {
  input.editor.addEventListener("input", () => {
    input.revision++;
    input.loading = false;
    input.info.textContent = "Edited JSON";
    setError(input);
    updateRunButton();
    clearReport("Inputs changed. Compare again to update the report.");
  });
  input.file.addEventListener("change", async () => {
    const file = input.file.files[0];
    if (!file) return;
    input.file.value = "";
    const revision = ++input.revision;
    const previousInfo = input.info.textContent;
    input.loading = true;
    updateRunButton();
    setError(input);
    clearReport("Loading a local file…");
    try {
      if (file.size > maxBytes) throw Error("Choose a JSON file of 2 MiB or smaller.");
      const buffer = await file.arrayBuffer();
      if (revision !== input.revision) return;
      try {
        input.editor.value = new TextDecoder("utf-8", { fatal: true }).decode(buffer);
      } catch {
        throw Error("This file contains invalid UTF-8. Save it as UTF-8 and try again.");
      }
      input.info.textContent = file.name;
      clearReport("File loaded. Compare again to review it.");
    } catch (error) {
      if (revision !== input.revision) return;
      setError(input, error.message);
      input.info.textContent = previousInfo;
      clearReport("File could not be loaded. The editor still contains its previous text.");
    } finally {
      if (revision === input.revision) {
        input.loading = false;
        updateRunButton();
      }
    }
  });
}

function loadExample() {
  for (const input of inputs) {
    input.revision++;
    input.loading = false;
    input.editor.value = JSON.stringify(sample[input.id], null, 2);
    input.info.textContent = input.id === "reference" ? "Example · en.json" : "Example · ja.json";
  }
  updateRunButton();
  runComparison();
}

byId("comparison").addEventListener("submit", (event) => {
  event.preventDefault();
  runComparison();
});
byId("example").addEventListener("click", loadExample);
byId("kind").addEventListener("change", refreshList);
byId("show-more").addEventListener("click", () => {
  const begin = limit;
  limit += pageSize;
  byId("issues").append(...filteredIssues.slice(begin, limit).map(issueRow));
  updateCount();
});
byId("download").addEventListener("click", () => {
  if (!report) return;
  const url = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "locale-check-report.json";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

loadExample();
