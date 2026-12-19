/**
 * Breadcrumb hint for a nested action from its path slot, using the same words
 * as the composite editors ("When (branch 2)", "Else (optional)").
 */
export function viaLabelFor({
  slot,
  whenIndex,
}: {
  slot: string;
  whenIndex?: number;
}): string | undefined {
  switch (slot) {
    case "choose-when": {
      return `Branch ${(whenIndex ?? 0) + 1}`;
    }
    case "choose-else": {
      return "Else";
    }
    default: {
      return undefined;
    }
  }
}
