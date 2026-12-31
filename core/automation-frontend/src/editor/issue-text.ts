import { humanizeKey } from "@checkstack/ui";

/**
 * Turn a raw definition-validation issue (zod paths + messages such as
 * `triggers: Too small: expected array to have >=1 items`) into a sentence an
 * operator can act on: name the field in words and say what to do.
 *
 * `tail` is the path BELOW the card the issue is shown on (empty for an issue
 * about the card itself); `path` is the full definition path (used only to
 * recognize top-level issues like "no triggers").
 */
export function describeIssue({
  tail,
  path,
  message,
  field: named,
}: {
  tail: ReadonlyArray<string | number>;
  path: ReadonlyArray<string | number>;
  message: string;
  /** What the form calls the field; without it the name comes from the path. */
  field?: string;
}): string {
  if (path.length === 1 && path[0] === "triggers" && /too small/i.test(message)) {
    return "Add at least one trigger.";
  }
  // The message says it already ("Pick the systems this is about").
  if (tail.at(-1) === "target") return message;
  const field = named ?? fieldName(tail);
  if (
    /^required$/i.test(message.trim()) ||
    /expected string to have >=\s*1 character/i.test(message) ||
    /received undefined/i.test(message)
  ) {
    return field ? `${field}: enter a value.` : "Enter the missing value.";
  }
  if (/expected array to have >=\s*1 item/i.test(message)) {
    return field ? `${field}: add at least one.` : "Add at least one item.";
  }
  if (/^Invalid option: expected one of /i.test(message)) {
    const choices = message.replace(/^Invalid option: expected one of /i, "").replaceAll("|", ", ");
    return field ? `${field}: choose one of ${choices}.` : `Choose one of ${choices}.`;
  }
  return field ? `${field}: ${message}` : message;
}

const TOP_LEVEL_ITEM: Record<string, string> = {
  actions: "Step",
  triggers: "Trigger",
  conditions: "Condition",
};

/**
 * An issue shown away from its card (the warnings above the editor): the
 * sentence of {@link describeIssue} after the item it is about, "Step 2: ...".
 */
export function describeIssueWithPlace({
  path,
  message,
}: {
  path: ReadonlyArray<string | number>;
  message: string;
}): string {
  const [list, index, ...tail] = path;
  const item = typeof list === "string" ? TOP_LEVEL_ITEM[list] : undefined;
  if (item === undefined || typeof index !== "number") {
    return describeIssue({ tail: path, path, message });
  }
  return `${item} ${index + 1}, ${describeIssue({ tail, path, message })}`;
}

/** The human name of the innermost NAMED field in a path (indices skipped). */
function fieldName(tail: ReadonlyArray<string | number>): string | undefined {
  // A choose branch's condition: `choose.<n>.when` -> "Branch <n+1> condition".
  const last = tail.length - 1;
  if (tail[last] === "when" && typeof tail[last - 1] === "number" && tail[last - 2] === "choose") {
    return `Branch ${(tail[last - 1] as number) + 1} condition`;
  }
  for (let i = tail.length - 1; i >= 0; i--) {
    const segment = tail[i];
    if (typeof segment === "string" && segment !== "config") return humanizeKey(segment);
  }
  return undefined;
}
