import { corePlugin } from "@checkstack/common";
import type React from "react";
import type { FieldKind, OptionsResolverRef, Text } from "@checkstack/common";

import type { RpcApi } from "./core-apis";
import { createSlot } from "./slots";

// ============================================================================
// Field renderers
// ============================================================================

/**
 * One validation problem inside a field's value. `path` is relative to the
 * field: `[2, "url"]` on a `steps` field means "the url of the third step".
 * An empty path is a problem of the whole field. It is what zod reports
 * (`ZodIssue.path`), so a renderer can show the message on the right card.
 */
export interface FieldIssue {
  path: ReadonlyArray<string | number>;
  message: string;
}

/** One row of a template completion list (see {@link FieldCompletionProvider}). */
export interface FieldCompletionItem {
  label: string;
  detail?: string;
  description?: string;
  /** Text spliced into the value, replacing `[replaceStart, replaceEnd]`. */
  insertText: string;
  /** Caret position after the insertion, relative to the END of `insertText`. */
  caretOffset?: number;
}

/**
 * The completion the host form offers for template text (`{{ environment.x }}`
 * and whatever else the page knows). Given the value and the caret, it returns
 * the rows and the range they replace, or `null` for nothing to offer. A
 * renderer with its own template input passes it through, so its fields
 * complete like the rest of the form.
 */
export type FieldCompletionProvider = (args: {
  value: string;
  cursor: number;
}) => {
  heading?: string;
  replaceStart: number;
  replaceEnd: number;
  items: FieldCompletionItem[];
} | null;

/**
 * What a contributed field renderer receives. `value` is typed from the field
 * kind's `valueSchema` when the renderer is declared with
 * {@link defineFieldRenderer}.
 */
export interface FieldRendererProps<T = unknown> {
  /** DOM id of the control (the label points at it). */
  id: string;
  label: string;
  /** Short helper text under the label. */
  description?: string;
  value: T | undefined;
  /** Emit the next value; `undefined` clears the field. */
  onChange: (next: T | undefined) => void;
  /**
   * Change this field AND its siblings in ONE update: each key of `patch` is
   * a top-level field of the form and replaces that field's value. A renderer
   * that owns derived state in a sibling (the HTTP flow editor keeps its
   * secret mapping in step with the steps) must use this instead of calling
   * `onChange` and then writing the sibling, which would read stale values
   * and drop one of the two edits. Absent in a host that cannot patch siblings.
   */
  onFormChange?: (args: { patch: Readonly<Record<string, unknown>> }) => void;
  /**
   * Report problems the renderer finds that the form's own validation cannot
   * (checks across list items, say). While the list is not empty the form is
   * INVALID: the page's `onValidChange` reports false and Save is blocked, like
   * any other field error. Paths are relative to the field. Pass `[]` to clear.
   * Call it whenever your own list of problems changes (it ignores a repeat),
   * and `[]` when the renderer unmounts. Absent in a host without validation.
   */
  reportIssues?: (issues: readonly FieldIssue[]) => void;
  /**
   * The host form's template completion (`environment.*`, ...), when the page
   * has one. Offer it in your template inputs, next to your own fields.
   */
  completionProvider?: FieldCompletionProvider;
  required: boolean;
  /** The field currently shows an error. */
  invalid: boolean;
  /**
   * Every validation problem inside the field's value, with paths relative
   * to the field (from the server's zod issues or the client checks). Empty
   * when the field is valid. Show each where it belongs, a list
   * editor on its own item (the step card at `path[0]`): the form itself only
   * shows a problem of the whole field.
   */
  issues: readonly FieldIssue[];
  /** DOM id of the error message, for `aria-describedby`. */
  errorId?: string;
  disabled?: boolean;
  /** The field's JSON Schema node, with every `x-*` hint. */
  schema: Readonly<Record<string, unknown>>;
  /** The field's `x-field-options`. */
  options: Readonly<Record<string, unknown>>;
  /** Current values of the form the field is in. */
  formValues: Readonly<Record<string, unknown>>;
  /**
   * Values the page hosting the form supplies (`FormHostProvider`), e.g. the
   * sibling strategy config a collector field depends on.
   */
  hostValues: Readonly<Record<string, unknown>>;
  /**
   * Names of the stored secrets the user may reference, when the host knows
   * them (empty when none exist or the caller may not list them). A field that
   * lets the user pick a secret offers these.
   */
  secretNames: readonly string[];
  /**
   * Set when the form accepts `{{ ... }}` templates for this field (the
   * automation editor). A picker should then offer "pick or write a template",
   * using `renderTemplateInput` for the template side.
   */
  templating?: {
    renderTemplateInput: (props: {
      value: string;
      onChange: (next: string) => void;
    }) => React.ReactNode;
  };
}

/** Metadata of a {@link FieldRendererSlot} contribution. */
export interface FieldRendererMetadata {
  /** The kind id the renderer draws (a `FieldKind` id). */
  kind: string;
  /**
   * OVERRIDE strength, not a position: the renderer with the HIGHER
   * `precedence` wins when several claim the same kind (default 0). A plugin
   * overrides a built-in kind by declaring a higher one. On a tie the slot's
   * deterministic order decides (`order`, plugin id, extension id).
   */
  precedence?: number;
}

/**
 * Plugins contribute renderers for field kinds the built-in set cannot
 * express (and may override a built-in kind with a higher `precedence`). Every form in
 * the product (`SchemaForm`, `DynamicForm`) looks a field's kind up here first,
 * so a contributed kind renders the same on every page. Contribute with
 * {@link defineFieldRenderer}.
 */
export const FieldRendererSlot = createSlot<
  FieldRendererProps<unknown>,
  FieldRendererMetadata
>({ plugin: corePlugin, id: "forms.field-renderer" });

/**
 * Declare a renderer for one field kind. The component's `value` is typed from
 * the kind, so a renderer cannot disagree with the value the backend and AI
 * validate. Spread the result into `ext.slot(FieldRendererSlot, { id, ... })`.
 *
 * @example
 * ```ts
 * const scopeTreeKind = defineFieldKind({
 *   plugin: pluginMetadata,
 *   id: "scope-tree",
 *   valueSchema: z.array(z.string()),
 * });
 * ext.slot(FieldRendererSlot, {
 *   id: "field-renderer.scope-tree",
 *   ...defineFieldRenderer({ kind: scopeTreeKind, component: ScopeTreeField }),
 * });
 * ```
 */
export function defineFieldRenderer<T>({
  kind,
  precedence,
  component,
}: {
  kind: FieldKind<T>;
  precedence?: number;
  component: React.ComponentType<FieldRendererProps<T>>;
}): {
  metadata: FieldRendererMetadata;
  component: React.ComponentType<FieldRendererProps<unknown>>;
} {
  return {
    metadata: {
      kind: kind.id,
      ...(precedence === undefined ? {} : { precedence }),
    },
    // Erased at the registry boundary: the slot holds renderers of every kind,
    // and a form mounts a renderer only for a field of the renderer's own kind.
    component: component as React.ComponentType<FieldRendererProps<unknown>>,
  };
}

/**
 * Pick the renderer for a kind among the contributions: the highest
 * `precedence`, the first in the slot's deterministic order on a tie. `undefined` when none claims the kind.
 */
export function selectFieldRenderer<E extends { metadata?: FieldRendererMetadata }>({
  extensions,
  kind,
}: {
  extensions: readonly E[];
  kind: string;
}): E | undefined {
  let best: E | undefined;
  let bestPrecedence = Number.NEGATIVE_INFINITY;
  for (const extension of extensions) {
    if (extension.metadata?.kind !== kind) continue;
    const precedence = extension.metadata.precedence ?? 0;
    if (precedence > bestPrecedence) {
      best = extension;
      bestPrecedence = precedence;
    }
  }
  return best;
}

// ============================================================================
// Options resolvers
// ============================================================================

/** One option of a contributed options list. */
export interface ContributedOption {
  value: string;
  label: Text;
  description?: Text;
}

/** What a contributed options resolver receives. */
export interface OptionsResolverArgs {
  /** Current values of the form the field is in (for `x-depends-on` cascades). */
  formValues: Readonly<Record<string, unknown>>;
  /** Values the hosting page supplies (`FormHostProvider`). */
  hostValues: Readonly<Record<string, unknown>>;
  /** The RPC api; scope it with `rpcApi.forPlugin(MyApi)` (calls run as the signed-in user). */
  rpcApi: RpcApi;
  /**
   * What the user typed into the picker. A resolver over a large set (secrets,
   * streams) filters by it server-side; a resolver over a small fixed set may
   * ignore it and return everything.
   */
  query?: string;
  /** Opaque cursor of the page to return, as given by the previous page's `nextCursor`. */
  cursor?: string;
  /** Page size the picker wants; a resolver may return fewer (default: its own). */
  limit?: number;
  /** Aborted when the picker no longer needs the result (the user kept typing). */
  signal?: AbortSignal;
}

/** One page of options. */
export interface OptionsPage {
  items: ContributedOption[];
  /** Present when more options exist: pass it back as `cursor`. */
  nextCursor?: string;
  /**
   * Set when the list is cut at `limit` but the resolver cannot page (it
   * filters by `query` only): the picker then searches on the server as the
   * user types instead of filtering the first page locally.
   */
  truncated?: boolean;
}

/** Metadata of an {@link OptionsResolverSlot} contribution. */
export interface OptionsResolverMetadata {
  /** Id of the resolver (an `OptionsResolverRef` id). */
  resolver: string;
  resolve: (args: OptionsResolverArgs) => Promise<OptionsPage>;
}

/**
 * The ONE place a plugin supplies the options of a `field.options(ref)` field,
 * whatever page the form is on (automation editor, health-check editor,
 * settings). The platform form looks the field's resolver up here; the owning
 * plugin contributes it with {@link defineOptionsResolverExtension}. Entity ids
 * (systems, health checks, streams, ...) use `field.resource` instead.
 */
export const OptionsResolverSlot = createSlot<undefined, OptionsResolverMetadata>({ plugin: corePlugin, id: "forms.options-resolver" });

/**
 * Declare the resolver of an options list, typed by its reference.
 *
 * @example
 * ```ts
 * const spanNames = defineOptionsResolver({ plugin: pluginMetadata, id: "span-names" });
 * ext.metadata(OptionsResolverSlot, {
 *   id: "options.span-names",
 *   metadata: defineOptionsResolverExtension({
 *     resolver: spanNames,
 *     resolve: async ({ query, rpcApi }) => ({ items: [] }),
 *   }),
 * });
 * ```
 */
export function defineOptionsResolverExtension({
  resolver,
  resolve,
}: {
  resolver: OptionsResolverRef;
  resolve: OptionsResolverMetadata["resolve"];
}): OptionsResolverMetadata {
  return { resolver: resolver.id, resolve };
}
