import React from "react";
import { doneText, userFacingErrorText } from "@checkstack/common";
import { usePluginClient } from "@checkstack/frontend-api";
import { SecretsApi } from "@checkstack/secrets-common";
import { useConfirm } from "@checkstack/ui";
import { ReferenceLink } from "./ReferenceLink";
import {
  hiddenUsageLabel,
  isDeleteConflict,
  isUnused,
  type SecretUsageEntry,
} from "./secrets.logic";

const STILL_USED = "It is still in use, and what uses it stops working.";

/** Everything that still uses the secret; what the reader may not see is counted. */
const UsedByList: React.FC<{ entry: SecretUsageEntry }> = ({ entry }) => {
  const hidden = hiddenUsageLabel({ hidden: entry.hidden });
  return (
    <>
      {entry.references.length > 0 && (
        <ul className="max-h-56 space-y-1 overflow-auto rounded-md border border-border bg-inset p-2 text-sm">
          {entry.references.map((reference) => (
            <li
              key={`${reference.objectType}:${reference.objectId}:${reference.fieldPath ?? ""}`}
              className="flex items-center justify-between gap-2"
            >
              <span className="truncate">
                <ReferenceLink reference={reference} />
              </span>
              <span className="shrink-0 text-xs text-muted-foreground">
                {reference.kindLabel}
              </span>
            </li>
          ))}
        </ul>
      )}
      {hidden && <p>{entry.references.length > 0 ? `Also ${hidden}.` : `It is ${hidden}.`}</p>}
    </>
  );
};

/**
 * Asks before a secret is deleted and names what still uses it, the same way
 * from the list and from the secret's own page. Resolves `true` once it is gone.
 *
 * The reader who confirms has seen the usage, so the delete then goes through.
 * When something started to use the secret in the meantime, the server refuses,
 * and the question comes again with its reason.
 */
export function useDeleteSecret(): (props: {
  name: string;
  usage: SecretUsageEntry;
  /** Sources whose usage could not be read: "not used" is then never claimed. */
  inaccessibleSources: readonly string[];
}) => Promise<boolean> {
  const { confirmDelete } = useConfirm();
  const { mutateAsync } = usePluginClient(SecretsApi).deleteSecret.useMutation({
    toast: { ok: (_result, { name }) => doneText({ thing: name, done: "deleted" }) },
  });

  return async ({ name, usage, inaccessibleSources }) => {
    const unused = isUnused({ entry: usage, inaccessibleSources });
    const known = usage.references.length > 0 || usage.hidden > 0;
    let refusal: string | undefined;
    const confirmed = await confirmDelete({
      type: "secret",
      name,
      loses: known
        ? STILL_USED
        : unused
          ? "Nothing uses it."
          : "Checkstack could not find out everywhere it is used, so something may stop working.",
      ...(known ? { details: <UsedByList entry={usage} /> } : {}),
      run: async () => {
        try {
          await mutateAsync({ name, force: !unused });
        } catch (error) {
          if (unused && isDeleteConflict({ error })) {
            refusal = userFacingErrorText({ error, fallback: STILL_USED });
            return;
          }
          throw error;
        }
      },
    });
    if (!confirmed || refusal === undefined) return confirmed;
    return confirmDelete({
      type: "secret",
      name,
      loses: STILL_USED,
      details: <p>{refusal}</p>,
      run: () => mutateAsync({ name, force: true }),
    });
  };
}
