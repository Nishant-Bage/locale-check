# Locale Check

Catch broken translation files before a release. If an English greeting uses `{name}` and its Japanese translation uses `{user}`, an app can show the placeholder to its users. Locale Check identifies the exact key and shows which token changed.

Review two JSON files side by side in the browser or run the same comparison from the command line. Both run on your device. The files stay in memory, and the original files are untouched.

## Try the browser tool

From the repository root, run the following command with Node.js 24.15 or later in the 24.x series.

```sh
npm start
```

Open the local address printed in your terminal. The English and Japanese example starts with four issues. Choose **Placeholder differences** in the report, change `{user}` to `{name}` in the Japanese greeting, and select **Compare files**. The report now has three issues. To review your own translations, paste JSON or choose **Open file** above each editor. **Download JSON** saves the complete report, including issues hidden by the current filter.

## Run it in a project or CI

The command-line tool uses Node's built-in modules and can run directly from a checkout.

```sh
node bin/locale-check.js examples/en.json examples/ja.json
```

The included files deliberately produce this output and exit with code 1.

```text
4 translation issues.
Reference keys: 5 | Translation keys: 5
placeholders  "/account/greeting"
empty  "/account/signOut"
extra  "/inbox/archive"
missing  "/inbox/empty"
```

Replace the two paths with your project's files to use the check as a CI step. Add `--json` to write a machine-readable report to standard output. The default text report prints issue kinds and paths. The JSON report also includes expected and actual values.

| Exit code | Meaning |
| --- | --- |
| 0 | Both files passed all checks |
| 1 | Translation issues were found |
| 2 | Check the command, input files, or report-size limit |

## What gets checked

- Missing and extra keys, blank translations, and differences between JSON types. A missing or extra branch produces one issue at its parent key. Arrays are compared by position.
- Named placeholders in `{name}` and `{{name}}` form. The check preserves case and brace style and allows reordering or repetition. ICU plurals, selects, and linguistic quality require a separate review.
- Paths use JSON Pointer. For example, `/menu/0/title` points to the first menu item's title. A literal slash in a key becomes `~1`, and a literal tilde becomes `~0`.

Each input must be a UTF-8 JSON object of up to 2 MiB. Key counts include scalar values inside arrays and nested objects. A report can contain up to 25,000 issues and 8,000,000 UTF-16 code units across issue paths and values. For a larger report, compare one section of the locale at a time.

## Test and build

```sh
npm ci
npm test
npm run build
```

The tests cover the comparison engine, real CLI exit codes, and the browser review workflow. The build copies the standalone browser app to `dist/` for static hosting.
