import type { ActionInput } from "@checkstack/automation-common";

/** A step that runs a registered action, with where it stands. */
export interface ProviderStep {
  actionId: string;
  path: Array<string | number>;
}

/** Every provider step of an action list, however deeply nested. */
export function providerStepsOf({
  actions,
  path = ["actions"],
}: {
  actions: ActionInput[];
  path?: Array<string | number>;
}): ProviderStep[] {
  return actions.flatMap((action, i): ProviderStep[] => {
    const here = [...path, i];
    const inner = (list: ActionInput[], ...more: Array<string | number>) =>
      providerStepsOf({ actions: list, path: [...here, ...more] });
    if ("action" in action) return [{ actionId: action.action, path: here }];
    if ("choose" in action) {
      return [
        ...action.choose.flatMap((branch, b) =>
          inner(branch.sequence, "choose", b, "sequence"),
        ),
        ...inner(action.else ?? [], "else"),
      ];
    }
    if ("repeat" in action) return inner(action.repeat.sequence, "repeat", "sequence");
    if ("parallel" in action) return inner(action.parallel, "parallel");
    if ("sequence" in action) return inner(action.sequence, "sequence");
    return [];
  });
}
