import type { z } from "zod";

type ZodIssue = z.core.$ZodIssue;

/** `["spec","collectors",0,"config"]` becomes `spec.collectors[0].config`. */
export function formatIssuePath(path: ReadonlyArray<PropertyKey>): string {
  let result = "";
  for (const segment of path) {
    if (typeof segment === "number") {
      result += `[${segment}]`;
    } else {
      const text = String(segment);
      result += result === "" ? text : `.${text}`;
    }
  }
  return result;
}

function quoteList(values: readonly unknown[]): string {
  return values.map((value) => JSON.stringify(value)).join(", ");
}

/** A short, human message. Zod's own wording for "missing" is replaced. */
export function describeIssue(issue: ZodIssue): string {
  if (issue.code === "invalid_type" && /received undefined/.test(issue.message)) {
    return "Required field is missing.";
  }
  if (issue.code === "invalid_union") {
    return "Does not match any of the allowed shapes.";
  }
  return issue.message;
}

/** How to fix the issue, when zod's detail makes that possible. */
export function fixForIssue(issue: ZodIssue): string | undefined {
  switch (issue.code) {
    case "invalid_type": {
      if (/received undefined/.test(issue.message)) {
        return `Add this field (a ${issue.expected}).`;
      }
      return `Use a ${issue.expected} here.`;
    }
    case "invalid_value": {
      return `Use one of: ${quoteList(issue.values)}.`;
    }
    case "too_small": {
      const minimum = String(issue.minimum);
      if (issue.origin === "string") {
        return `Use at least ${minimum} character(s).`;
      }
      if (issue.origin === "array" || issue.origin === "set") {
        return `Provide at least ${minimum} item(s).`;
      }
      return `Use a value ${issue.inclusive ? "of at least" : "greater than"} ${minimum}.`;
    }
    case "too_big": {
      const maximum = String(issue.maximum);
      if (issue.origin === "string") {
        return `Use at most ${maximum} character(s).`;
      }
      if (issue.origin === "array" || issue.origin === "set") {
        return `Provide at most ${maximum} item(s).`;
      }
      return `Use a value ${issue.inclusive ? "of at most" : "less than"} ${maximum}.`;
    }
    case "invalid_format": {
      return `Match the expected ${issue.format} format.`;
    }
    case "unrecognized_keys": {
      return `Remove or rename: ${issue.keys.join(", ")}.`;
    }
    case "invalid_union": {
      const branches = issue.errors
        .map((branch) => branch[0])
        .filter((first): first is ZodIssue => first !== undefined)
        .slice(0, 3)
        .map((first) => first.message);
      return branches.length > 0
        ? `Make it match one of the allowed shapes (${branches.join(" | ")}).`
        : undefined;
    }
    default: {
      return undefined;
    }
  }
}
