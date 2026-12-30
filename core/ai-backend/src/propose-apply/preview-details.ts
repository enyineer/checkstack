import { toJsonSchema, type AiNameSpec } from "@checkstack/common";
import type { RpcClient } from "@checkstack/backend-api";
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
import { namePreview } from "../preview-names";
import { resourceHints } from "../projection";

const escapeRegExp = (text: string) => text.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);

/** Every whole occurrence of an id in a text, replaced by its name. */
function renameIn({ text, names }: { text: string; names: Record<string, string> }): string {
  let out = text;
  for (const [id, name] of Object.entries(names)) {
    out = out.replaceAll(
      new RegExp(String.raw`(?<![\w-])${escapeRegExp(id)}(?![\w-])`, "g"),
      () => name,
    );
  }
  return out;
}

/**
 * Name the records of a proposal before anything of it is shown. A tool
 * generated from a contract has done so already (`preview.names`); a
 * hand-authored one gets the same treatment here: the ids of its payload and
 * changes are named AS THE CALLER, and its own summary and rows are rewritten,
 * so no card shows a record id.
 */
export async function namedProposal({
  preview,
  tool,
  toolName,
  resourceTypes,
  rpcClient,
}: {
  preview: AiProposalPreview;
  tool: { input: z.ZodType<unknown>; names?: Record<string, AiNameSpec> };
  toolName: string;
  resourceTypes: ReadonlySet<string>;
  rpcClient: RpcClient;
}): Promise<AiProposalPreview> {
  if (preview.names) return preview;
  const schema = inputJsonSchema(tool.input);
  const known = new Map(collectResourceIds({ value: preview.payload, schema }));
  for (const [type, ids] of collectDiffResourceIds({ diff: preview.diff ?? [], schema })) {
    known.set(type, new Set([...(known.get(type) ?? []), ...ids]));
  }
  const [pluginId = "", procedureKey = ""] = toolName.split(/[._]/);
  const { byId } = await namePreview({
    input: preview.payload,
    current: undefined,
    known,
    context: {
      pluginId,
      procedureKey,
      names: tool.names,
      hints: resourceHints({ schema: tool.input }),
      targets: new Map(),
      resourceTypes,
    },
    rpcClient,
  });
  return {
    ...preview,
    names: byId,
    summary: renameIn({ text: preview.summary, names: byId }),
    ...(preview.details
      ? {
          details: preview.details.map((row) => ({
            ...row,
            value: renameIn({ text: row.value, names: byId }),
          })),
        }
      : {}),
  };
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
export function previewDetailsFor({
  preview,
  input,
}: {
  preview: AiProposalPreview;
  input: z.ZodType<unknown>;
}): AiPreviewDetail[] {
  if (preview.details && preview.details.length > 0) return preview.details;
  const schema = inputJsonSchema(input);
  const names = new Map(Object.entries(preview.names ?? {}));
  return buildPreviewDetails({ value: preview.payload, schema, names });
}

/**
 * The changes of an update for its confirm / applied card, in the words of the
 * form: labels, durations and choices from the input schema, names instead of
 * ids (see {@link namedProposal}), secrets hidden.
 */
export function changeRowsFor({
  preview,
  input,
}: {
  preview: AiProposalPreview;
  input: z.ZodType<unknown>;
}): AiChangeRow[] | undefined {
  if (!preview.diff || preview.diff.length === 0) return undefined;
  const { diff } = preview;
  const schema = inputJsonSchema(input);
  const names = new Map(Object.entries(preview.names ?? {}));
  return buildChangeRows({ diff, schema, names });
}
