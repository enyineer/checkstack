import { toJsonSchema } from "@checkstack/common";
import type { RpcClient } from "@checkstack/backend-api";
import { AuthApi } from "@checkstack/auth-common";
import {
  buildChangeRows,
  buildPreviewDetails,
  collectDiffResourceIds,
  collectResourceIds,
  type AiChangeRow,
  type AiPreviewDetail,
  type AiProposalPreview,
  type JsonSchemaNode,
} from "@checkstack/ai-common";
import type { z } from "zod";

/**
 * Resolve every resource id the payload names (from the input schema's
 * `x-resource` hints) to a display name, AS THE CALLER: the same
 * `auth.resolveResourceNames` the Teams page uses, so a caller never learns
 * the name of a resource they cannot see (it stays an id). A failing resolver
 * leaves the ids as they are: a readable card is a nicety, never a blocker.
 */
async function resolveNames({
  ids,
  rpcClient,
}: {
  ids: Map<string, Set<string>>;
  rpcClient: RpcClient;
}): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  const auth = rpcClient.forPlugin(AuthApi);
  await Promise.all(
    [...ids].map(async ([resourceType, set]) => {
      try {
        const result = await auth.resolveResourceNames({
          resourceType,
          resourceIds: [...set].slice(0, 500),
        });
        for (const [id, name] of Object.entries(result.names)) {
          names.set(id, name);
        }
      } catch {
        // Unresolvable: the id is shown as is.
      }
    }),
  );
  return names;
}

/** The names the tool resolved itself, plus those of the other hinted ids. */
async function namesFor({
  preview,
  ids,
  rpcClient,
}: {
  preview: AiProposalPreview;
  ids: Map<string, Set<string>>;
  rpcClient: RpcClient;
}): Promise<Map<string, string>> {
  const own = new Map(Object.entries(preview.names ?? {}));
  const open = new Map(
    [...ids]
      .map(([type, set]) => [type, new Set([...set].filter((id) => !own.has(id)))] as const)
      .filter(([, set]) => set.size > 0),
  );
  const resolved = open.size > 0 ? await resolveNames({ ids: open, rpcClient }) : [];
  return new Map([...resolved, ...own]);
}

function inputJsonSchema(
  input: z.ZodType<unknown>,
): JsonSchemaNode | undefined {
  try {
    return toJsonSchema(input as z.ZodTypeAny, { io: "input" }) as JsonSchemaNode;
  } catch {
    return undefined;
  }
}

/**
 * The readable rows of a proposal for its confirm / applied card. A tool that
 * supplies its own `details` (with names and collector descriptions it already
 * resolved) wins; every other mutate tool gets rows derived from its payload
 * and input schema, so NO card falls back to raw JSON.
 */
export async function previewDetailsFor({
  preview,
  input,
  rpcClient,
}: {
  preview: AiProposalPreview;
  input: z.ZodType<unknown>;
  rpcClient: RpcClient;
}): Promise<AiPreviewDetail[]> {
  if (preview.details && preview.details.length > 0) return preview.details;
  const schema = inputJsonSchema(input);
  const ids = collectResourceIds({ value: preview.payload, schema });
  const names = await namesFor({ preview, ids, rpcClient });
  return buildPreviewDetails({ value: preview.payload, schema, names });
}

/**
 * The changes of an update for its confirm / applied card, in the words of the
 * form: labels, durations and choices from the input schema, names instead of
 * ids (resolved AS THE CALLER), secrets hidden.
 */
export async function changeRowsFor({
  preview,
  input,
  rpcClient,
}: {
  preview: AiProposalPreview;
  input: z.ZodType<unknown>;
  rpcClient: RpcClient;
}): Promise<AiChangeRow[] | undefined> {
  if (!preview.diff || preview.diff.length === 0) return undefined;
  const { diff } = preview;
  const schema = inputJsonSchema(input);
  const ids = collectDiffResourceIds({ diff, schema });
  const names = await namesFor({ preview, ids, rpcClient });
  return buildChangeRows({ diff, schema, names });
}
