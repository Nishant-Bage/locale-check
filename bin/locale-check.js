#!/usr/bin/env node
import { open } from "node:fs/promises";
import { compareLocales } from "../src/compare.js";

const MAX_BYTES = 2 * 1024 * 1024;
const usage = "Usage: locale-check <reference.json> <translation.json> [--json]";
const help = [
  usage,
  "",
  "Compare two UTF-8 translation files locally (up to 2 MiB each).",
  "  --json      Write the full comparison report as JSON.",
  "  -h, --help  Show this help.",
  "  --          Treat the remaining arguments as filenames.",
  "",
  "Exit codes: 0 clean, 1 translation issues, 2 invalid input.",
].join("\n");

function parseArguments(args) {
  const paths = [];
  let json = false;
  let options = true;
  for (const arg of args) {
    if (options && arg === "--") {
      options = false;
    } else if (options && arg === "--json" && !json) {
      json = true;
    } else if (options && arg.startsWith("-")) {
      throw new Error("Unknown or repeated option.\n" + usage);
    } else {
      paths.push(arg);
    }
  }
  if (paths.length !== 2 || paths.some(path => path.length === 0)) throw new Error(usage);
  return { paths, json };
}

async function readLocale(path, label) {
  const file = await open(path, "r").catch(() => {
    throw new Error(label + " file could not be opened.");
  });
  try {
    const stat = await file.stat();
    if (!stat.isFile()) throw new Error(label + " must be a regular file.");
    if (stat.size > MAX_BYTES) throw new Error(label + " file exceeds 2 MiB.");

    // Enforce the same bound during reading in case the file grows after stat.
    const chunks = [];
    let size = 0;
    for await (const chunk of file.createReadStream({ autoClose: false })) {
      size += chunk.length;
      if (size > MAX_BYTES) throw new Error(label + " file exceeds 2 MiB.");
      chunks.push(chunk);
    }

    let value;
    try {
      const text = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks));
      value = JSON.parse(text);
    } catch {
      throw new Error(label + " must contain valid UTF-8 JSON.");
    }
    if (value === null || Array.isArray(value) || typeof value !== "object") {
      throw new Error(label + " must contain a JSON object at the root.");
    }
    return value;
  } finally {
    await file.close();
  }
}

function displayPath(path) {
  // Quoting keeps newlines and escape sequences in keys from changing the terminal.
  return JSON.stringify(path).replace(/[\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g,
    char => "\\u" + char.charCodeAt(0).toString(16).padStart(4, "0"));
}

async function main(args) {
  if (args.length === 1 && (args[0] === "--help" || args[0] === "-h")) {
    console.log(help);
    return 0;
  }
  const { paths, json } = parseArguments(args);
  const reference = await readLocale(paths[0], "Reference");
  const translation = await readLocale(paths[1], "Translation");
  let report;
  try {
    report = compareLocales(reference, translation);
  } catch (error) {
    if (error instanceof RangeError) throw error;
    throw new Error("Comparison failed. Check the structure and nesting of the locale files.");
  }
  if (json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    const total = report.issues.length;
    console.log(total === 0 ? "No translation issues." : total + " translation issue" + (total === 1 ? "." : "s."));
    console.log("Reference keys: " + report.referenceKeys + " | Translation keys: " + report.translationKeys);
    for (const issue of report.issues) console.log(issue.kind + "  " + displayPath(issue.path));
  }
  return report.issues.length ? 1 : 0;
}

try {
  process.exitCode = await main(process.argv.slice(2));
} catch (error) {
  // Native I/O errors can include a full local path. Keep diagnostics role-based.
  console.error(error.code ? "Could not read a locale file." : error.message);
  process.exitCode = 2;
}
