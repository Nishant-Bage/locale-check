const ABSENT = Symbol("absent");
const MAX_ISSUES = 25_000;
const MAX_REPORT_TEXT = 8_000_000;

function isRecord(value) {
  if (value === null || typeof value !== "object") return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function valueType(value) {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  return typeof value;
}

function displayValue(value) {
  if (Array.isArray(value)) return `array (${value.length} ${value.length === 1 ? "item" : "items"})`;
  if (isRecord(value)) {
    const size = Object.keys(value).length;
    return `object (${size} ${size === 1 ? "key" : "keys"})`;
  }
  return String(value);
}

// Count scalar entries, including those inside branches represented by a single
// missing/extra issue. Keep traversal iterative for deeply nested JSON files.
function countLeaves(root, label) {
  if (!isRecord(root)) throw new TypeError(label + " must be a JSON object.");
  const pending = [{ value: root }];
  const ancestors = new Set();
  let count = 0;
  while (pending.length) {
    const { value, leaving } = pending.pop();
    if (leaving) {
      ancestors.delete(value);
      continue;
    }
    const type = valueType(value);
    if (type === "object" || type === "array") {
      if (type === "object" && !isRecord(value)) throw new TypeError(label + " contains a non-JSON object.");
      if (ancestors.has(value)) throw new TypeError(label + " contains a cycle.");
      ancestors.add(value);
      pending.push({ value, leaving: true });
      const children = type === "array" ? value : Object.values(value);
      for (const child of children) pending.push({ value: child });
    } else {
      if (!(type === "string" || type === "boolean" || type === "null" || Number.isFinite(value))) {
        throw new TypeError(label + " contains a non-JSON value.");
      }
      count++;
    }
  }
  return count;
}

function childPath(parent, key) {
  return parent + "/" + String(key).replaceAll("~", "~0").replaceAll("/", "~1");
}

// Match entire balanced brace groups so nested ICU plurals/selects aren't
// mistaken for simple placeholders. Preserve the brace dialect in the token.
function placeholderList(message) {
  const tokens = new Set();
  let depth = 0;
  let start = 0;
  for (let i = 0; i < message.length; i++) {
    if (message[i] === "{") {
      if (depth === 0) start = i;
      depth++;
    } else if (message[i] === "}" && depth > 0) {
      depth--;
      if (depth === 0) {
        const group = message.slice(start, i + 1);
        const match = /^(\{\{?)\s*([A-Za-z_][A-Za-z0-9_.-]*)\s*(\}\}?)$/.exec(group);
        if (match && match[1].length === match[3].length) tokens.add(match[1] + match[2] + match[3]);
      }
    }
  }
  return [...tokens].sort().join(", ");
}

/** Compare two parsed locale objects without changing either input. */
export function compareLocales(reference, translation) {
  const referenceKeys = countLeaves(reference, "Reference");
  const translationKeys = countLeaves(translation, "Translation");
  const issues = [];
  const pending = [{ left: reference, right: translation, path: "" }];
  let reportText = 0;

  function addIssue(kind, path, expected, actual) {
    // A long parent path repeats in every child issue, even if it appeared
    // only once in the source file. Charge its full length on each row.
    if (issues.length >= MAX_ISSUES) {
      throw new RangeError("Report exceeds 25,000 issues. Compare a smaller section of each locale.");
    }
    reportText += path.length + expected.length + actual.length;
    if (reportText > MAX_REPORT_TEXT) {
      throw new RangeError("Report exceeds 8,000,000 characters of issue text. Compare a smaller section of each locale.");
    }
    issues.push({ kind, path, expected, actual });
  }

  while (pending.length) {
    const { left, right, path } = pending.pop();
    if (left === ABSENT) {
      addIssue("extra", path, "", displayValue(right));
      continue;
    }
    if (right === ABSENT) {
      addIssue("missing", path, displayValue(left), "");
      continue;
    }
    const leftType = valueType(left);
    const rightType = valueType(right);
    if (leftType !== rightType) {
      addIssue("type", path, leftType, rightType);
    } else if (leftType === "array") {
      for (let i = Math.max(left.length, right.length) - 1; i >= 0; i--) {
        pending.push({
          left: i < left.length ? left[i] : ABSENT,
          right: i < right.length ? right[i] : ABSENT,
          path: childPath(path, i),
        });
      }
    } else if (leftType === "object") {
      const keys = [...new Set([...Object.keys(left), ...Object.keys(right)])].sort();
      for (let i = keys.length - 1; i >= 0; i--) {
        const key = keys[i];
        pending.push({
          left: Object.hasOwn(left, key) ? left[key] : ABSENT,
          right: Object.hasOwn(right, key) ? right[key] : ABSENT,
          path: childPath(path, key),
        });
      }
    } else if (leftType === "string") {
      if (left.trim() && !right.trim()) {
        addIssue("empty", path, left, right);
      } else {
        const expected = placeholderList(left);
        const actual = placeholderList(right);
        if (expected !== actual) addIssue("placeholders", path, expected, actual);
      }
    }
  }
  return { issues, referenceKeys, translationKeys };
}
