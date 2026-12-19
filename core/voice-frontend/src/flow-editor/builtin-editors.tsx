import { extensionScope } from "@checkstack/frontend-api";
import React from "react";
import { Plus, Trash2 } from "lucide-react";
import {
  DEFAULT_ASSISTANT_BUDGET_SECONDS,
  DEFAULT_COMPOSE_BUDGET_SECONDS,
  DEFAULT_COMPOSE_MAX_WORDS,
  DEFAULT_TRANSCRIBE_BUDGET_SECONDS,
  DTMF_KEYS,
  FALLBACK_LOCALE,
  MAX_ASSISTANT_BUDGET_SECONDS,
  MAX_COMPOSE_BUDGET_SECONDS,
  MAX_COMPOSE_WORDS,
  MAX_TRANSCRIBE_BUDGET_SECONDS,
  defineFlowNodeEditor,
  pluginMetadata,
  type ActionConfig,
  type FlowNode,
  type FlowNodeEditorProps,
  type Intent,
  type KeypressConfig,
  type ListenConfig,
  type PauseConfig,
  type HangupConfig,
  type SayConfig,
} from "@checkstack/voice-common";
import {
  Button,
  Input,
  Label,
  NumberInput,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Toggle,
  cn,
} from "@checkstack/ui";
import { AssistantPreview } from "../components/AssistantPreview";
import { ListenAssistantControls } from "../components/ListenAssistantControls";
import { LocalizedTextField } from "../components/LocalizedTextField";

/**
 * The editors of the six node types the voice plugin contributes. They are
 * registered in `FlowNodeEditorSlot` through `defineFlowNodeEditor`, exactly
 * like the editor of any other plugin's node type: the flow editor looks them
 * up by node type id and knows none of these by name.
 */

/** The dial-pad keys as toggle buttons: pressed = the node offers (and has an output for) that key. */
export function KeyPicker({
  idPrefix,
  keys,
  onChange,
  min,
}: {
  idPrefix: string;
  keys: readonly string[];
  onChange: (next: string[]) => void;
  /** Fewest keys the node must offer. */
  min: number;
}): React.ReactElement {
  return (
    <div
      role="group"
      aria-label="Keys this node offers"
      className="grid grid-cols-6 gap-1.5 sm:grid-cols-12 lg:grid-cols-6"
    >
      {DTMF_KEYS.map((key) => {
        const on = keys.includes(key);
        return (
          <button
            key={key}
            type="button"
            id={`${idPrefix}-key-${key}`}
            aria-pressed={on}
            aria-label={`Key ${key}`}
            disabled={on && keys.length <= min}
            onClick={() =>
              onChange(
                on
                  ? keys.filter((candidate) => candidate !== key)
                  : DTMF_KEYS.filter((k) => k === key || keys.includes(k)),
              )
            }
            className={cn(
              "h-9 rounded border font-mono text-sm",
              on
                ? "border-foreground bg-foreground text-background"
                : "border-border-strong bg-card hover:bg-muted",
              "disabled:cursor-not-allowed disabled:opacity-60",
            )}
          >
            {key}
          </button>
        );
      })}
    </div>
  );
}

function slug({ text }: { text: string }): string {
  return text
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, "-")
    .slice(0, 32)
    .split("-")
    .filter((part) => part !== "")
    .join("-");
}

/** An intent id that is free on the node: `answer`, `answer-2`, ... */
export function uniqueIntentId({
  intents,
  base,
}: {
  intents: readonly Intent[];
  base: string;
}): string {
  const root = slug({ text: base }) || "answer";
  const taken = new Set(intents.map((intent) => intent.id));
  if (!taken.has(root)) return root;
  for (let n = 2; ; n++) {
    if (!taken.has(`${root}-${n}`)) return `${root}-${n}`;
  }
}

function IntentsEditor({
  idPrefix,
  intents,
  locale,
  onChange,
}: {
  idPrefix: string;
  intents: Intent[];
  locale: string;
  onChange: (next: Intent[]) => void;
}): React.ReactElement {
  const set = (index: number, intent: Intent) =>
    onChange(intents.map((existing, i) => (i === index ? intent : existing)));
  return (
    <div className="space-y-3">
      <div>
        <h3 className="text-sm font-medium">Spoken answers</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          Each answer is an output of this node. The phrases are matched first,
          and they also help the speech recognition hear them. Keys keep working
          as a fallback.
        </p>
      </div>
      <ul className="space-y-3">
        {intents.map((intent, index) => (
          <li
            key={intent.id}
            className="grid gap-2 rounded-md border border-border bg-surface-inset p-3"
          >
            <div className="grid gap-1">
              <Label htmlFor={`${idPrefix}-intent-${index}-label`}>
                Answer name
              </Label>
              <Input
                id={`${idPrefix}-intent-${index}-label`}
                value={intent.label}
                onChange={(event) =>
                  set(index, { ...intent, label: event.target.value })
                }
              />
            </div>
            <div className="grid gap-1">
              <Label htmlFor={`${idPrefix}-intent-${index}-phrases`}>
                Phrases (comma separated)
              </Label>
              <Input
                id={`${idPrefix}-intent-${index}-phrases`}
                value={(
                  intent.phrases[locale] ??
                  intent.phrases[FALLBACK_LOCALE] ??
                  []
                ).join(", ")}
                placeholder="yes, acknowledge, I'm on it"
                onChange={(event) =>
                  set(index, {
                    ...intent,
                    phrases: {
                      ...intent.phrases,
                      [locale]: event.target.value
                        .split(",")
                        .map((phrase) => phrase.trim())
                        .filter((phrase) => phrase !== ""),
                    },
                  })
                }
              />
            </div>
            <div>
              <Button
                variant="ghost"
                size="sm"
                aria-label={`Remove spoken answer ${intent.label || index + 1}`}
                onClick={() => onChange(intents.filter((_, i) => i !== index))}
              >
                <Trash2 className="mr-1 h-4 w-4" aria-hidden />
                Remove
              </Button>
            </div>
          </li>
        ))}
      </ul>
      <Button
        variant="secondary"
        size="sm"
        disabled={intents.length >= 10}
        onClick={() =>
          onChange([
            ...intents,
            {
              id: uniqueIntentId({ intents, base: "answer" }),
              label: "New answer",
              phrases: { [locale]: [] },
            },
          ])
        }
      >
        <Plus className="mr-1 h-4 w-4" aria-hidden />
        Add spoken answer
      </Button>
    </div>
  );
}

function SayForm({
  node,
  idPrefix,
  locale,
  onChange,
}: FlowNodeEditorProps<FlowNode & SayConfig>): React.ReactElement {
  return (
    <>
      <div className="flex items-start gap-3">
        <Toggle
          id={`${idPrefix}-assistant`}
          checked={node.source === "assistant"}
          onCheckedChange={(on) =>
            onChange(
              on
                ? {
                    ...node,
                    source: "assistant",
                    instruction: node.instruction ?? { [FALLBACK_LOCALE]: "" },
                    fallback: node.fallback ?? { ...node.text },
                  }
                : {
                    ...node,
                    source: "fixed",
                    text: node.text[FALLBACK_LOCALE]
                      ? node.text
                      : { ...node.fallback },
                  },
            )
          }
        />
        <div>
          <Label htmlFor={`${idPrefix}-assistant`}>
            Written by the assistant
          </Label>
          <p className="mt-1 text-xs text-muted-foreground">
            The assistant writes this sentence from the problem just before the
            call. If it is not available, the fallback text is spoken instead.
          </p>
        </div>
      </div>
      {node.source === "assistant" ? (
        <>
          <LocalizedTextField
            id={`${idPrefix}-instruction`}
            label="Instruction"
            required
            value={node.instruction}
            locale={locale}
            onChange={(instruction) => onChange({ ...node, instruction })}
            placeholder="Briefly describe what happened and what is affected."
          />
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1">
            <div className="grid gap-1">
              <Label htmlFor={`${idPrefix}-max-words`}>Longest (words)</Label>
              <NumberInput
                id={`${idPrefix}-max-words`}
                value={node.maxWords ?? DEFAULT_COMPOSE_MAX_WORDS}
                min={5}
                max={MAX_COMPOSE_WORDS}
                integer
                onChange={(maxWords) =>
                  maxWords !== undefined && onChange({ ...node, maxWords })
                }
              />
            </div>
            <div className="grid gap-1">
              <Label htmlFor={`${idPrefix}-compose-budget`}>
                Time to write (seconds)
              </Label>
              <NumberInput
                id={`${idPrefix}-compose-budget`}
                value={node.budgetSeconds ?? DEFAULT_COMPOSE_BUDGET_SECONDS}
                min={1}
                max={MAX_COMPOSE_BUDGET_SECONDS}
                integer
                onChange={(budgetSeconds) =>
                  budgetSeconds !== undefined &&
                  onChange({ ...node, budgetSeconds })
                }
              />
              <p className="text-xs text-muted-foreground">
                Past this the fallback text is spoken. The call waits at most
                this long before it dials.
              </p>
            </div>
          </div>
          <LocalizedTextField
            id={`${idPrefix}-fallback`}
            label="Fallback text"
            required
            value={node.fallback}
            locale={locale}
            onChange={(fallback) => onChange({ ...node, fallback })}
            hint="Spoken when the assistant is unavailable or too slow. Required."
          />
          <AssistantPreview
            instruction={
              node.instruction?.[locale] ||
              node.instruction?.[FALLBACK_LOCALE] ||
              ""
            }
            fallback={
              node.fallback?.[locale] || node.fallback?.[FALLBACK_LOCALE] || ""
            }
            maxWords={node.maxWords ?? DEFAULT_COMPOSE_MAX_WORDS}
            budgetSeconds={node.budgetSeconds ?? DEFAULT_COMPOSE_BUDGET_SECONDS}
          />
        </>
      ) : (
        <LocalizedTextField
          id={`${idPrefix}-text`}
          label="Text"
          required
          value={node.text}
          locale={locale}
          onChange={(text) => onChange({ ...node, text })}
        />
      )}
    </>
  );
}

function AskingFields<
  TNode extends FlowNode & (KeypressConfig | ListenConfig),
>({
  node,
  idPrefix,
  locale,
  onChange,
  listens = false,
}: Pick<
  FlowNodeEditorProps<TNode>,
  "node" | "idPrefix" | "locale" | "onChange"
> & {
  /** The node listens for a spoken answer too (it has a recording time). */
  listens?: boolean;
}): React.ReactElement {
  return (
    <>
      <LocalizedTextField
        id={`${idPrefix}-prompt`}
        label="Prompt"
        required
        value={node.prompt}
        locale={locale}
        onChange={(prompt) => onChange({ ...node, prompt })}
        hint='Say what the keys do, for example "Press 1 to acknowledge, press 2 to decline."'
      />
      <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-1">
        <div className="grid gap-1">
          <Label htmlFor={`${idPrefix}-timeout`}>Wait (seconds)</Label>
          <NumberInput
            id={`${idPrefix}-timeout`}
            value={node.timeoutSeconds}
            min={1}
            max={60}
            integer
            onChange={(value) =>
              value !== undefined &&
              onChange({ ...node, timeoutSeconds: value })
            }
          />
        </div>
        <div className="grid gap-1">
          <Label htmlFor={`${idPrefix}-retries`}>Ask again at most</Label>
          <NumberInput
            id={`${idPrefix}-retries`}
            value={node.maxRetries}
            min={0}
            max={5}
            integer
            unit="times"
            onChange={(value) =>
              value !== undefined && onChange({ ...node, maxRetries: value })
            }
          />
          <p className="text-xs text-muted-foreground">
            Every path back to this node counts. Past the limit the call ends as
            a timeout.
          </p>
        </div>
        {listens &&
          "maxSeconds" in node &&
          typeof node.maxSeconds === "number" && (
            <div className="grid gap-1">
              <Label htmlFor={`${idPrefix}-max-seconds`}>
                Listen up to (seconds)
              </Label>
              <NumberInput
                id={`${idPrefix}-max-seconds`}
                value={node.maxSeconds}
                min={1}
                max={30}
                integer
                onChange={(value) =>
                  value !== undefined &&
                  onChange({ ...node, maxSeconds: value })
                }
              />
            </div>
          )}
      </div>
    </>
  );
}

function ListenForm({
  node,
  idPrefix,
  locale,
  onChange,
}: FlowNodeEditorProps<FlowNode & ListenConfig>): React.ReactElement {
  return (
    <>
      <ListenAssistantControls
        idPrefix={idPrefix}
        mode={node.mode}
        onModeChange={(mode) => onChange({ ...node, mode })}
      />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1">
        <div className="grid gap-1">
          <Label htmlFor={`${idPrefix}-transcribe-budget`}>
            Time to hear the answer (seconds)
          </Label>
          <NumberInput
            id={`${idPrefix}-transcribe-budget`}
            value={node.transcribeSeconds ?? DEFAULT_TRANSCRIBE_BUDGET_SECONDS}
            min={1}
            max={MAX_TRANSCRIBE_BUDGET_SECONDS}
            integer
            onChange={(transcribeSeconds) =>
              transcribeSeconds !== undefined &&
              onChange({ ...node, transcribeSeconds })
            }
          />
          <p className="text-xs text-muted-foreground">
            How long the caller waits for the speech engine. Raise it on a slow
            server.
          </p>
        </div>
        {node.mode === "assistant" && (
          <div className="grid gap-1">
            <Label htmlFor={`${idPrefix}-assistant-budget`}>
              Time for the assistant (seconds)
            </Label>
            <NumberInput
              id={`${idPrefix}-assistant-budget`}
              value={node.assistantSeconds ?? DEFAULT_ASSISTANT_BUDGET_SECONDS}
              min={1}
              max={MAX_ASSISTANT_BUDGET_SECONDS}
              integer
              onChange={(assistantSeconds) =>
                assistantSeconds !== undefined &&
                onChange({ ...node, assistantSeconds })
              }
            />
            <p className="text-xs text-muted-foreground">
              Past this the node simply asks again.
            </p>
          </div>
        )}
      </div>
      <AskingFields
        listens
        node={node}
        idPrefix={idPrefix}
        locale={locale}
        onChange={onChange}
      />
      <div className="space-y-2">
        <h3 className="text-sm font-medium">Keys (fallback)</h3>
        <KeyPicker
          idPrefix={idPrefix}
          keys={node.keys}
          min={0}
          onChange={(keys) => onChange({ ...node, keys })}
        />
      </div>
      <IntentsEditor
        idPrefix={idPrefix}
        intents={node.intents}
        locale={locale}
        onChange={(intents) => onChange({ ...node, intents })}
      />
    </>
  );
}

const ACTION_SUMMARIES: Record<ActionConfig["action"], string> = {
  acknowledge: "Takes the page and ends the call",
  escalate: "Sends the page to the next level and ends the call",
  decline: "Records the decline and ends the call",
};

export function ActionForm({
  node,
  idPrefix,
  locale,
  onChange,
}: FlowNodeEditorProps<FlowNode & ActionConfig>): React.ReactElement {
  return (
    <>
      <div className="grid gap-1">
        <Label id={`${idPrefix}-action-label`}>Records</Label>
        <Select
          value={node.action}
          onValueChange={(action) =>
            onChange({ ...node, action: action as ActionConfig["action"] })
          }
        >
          <SelectTrigger aria-labelledby={`${idPrefix}-action-label`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="acknowledge">Acknowledge</SelectItem>
            <SelectItem value="escalate">Escalate</SelectItem>
            <SelectItem value="decline">Decline</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <LocalizedTextField
        id={`${idPrefix}-confirm`}
        label="Then says (optional)"
        value={node.confirm}
        locale={locale}
        rows={2}
        onChange={(confirm) => onChange({ ...node, confirm })}
        hint="Spoken right after the decision is recorded. The call ends after it."
      />
    </>
  );
}

function PauseEditor({
  node,
  idPrefix,
  onChange,
}: FlowNodeEditorProps<FlowNode & PauseConfig>): React.ReactElement {
  return (
    <div className="grid gap-1">
      <Label htmlFor={`${idPrefix}-seconds`}>Pause (seconds)</Label>
      <NumberInput
        id={`${idPrefix}-seconds`}
        value={node.seconds}
        min={1}
        max={10}
        integer
        onChange={(seconds) =>
          seconds !== undefined && onChange({ ...node, seconds })
        }
      />
    </div>
  );
}

function HangupEditor({
  node,
  idPrefix,
  locale,
  onChange,
}: FlowNodeEditorProps<FlowNode & HangupConfig>): React.ReactElement {
  return (
    <LocalizedTextField
      id={`${idPrefix}-text`}
      label="Goodbye text (optional)"
      value={node.text}
      locale={locale}
      onChange={(text) => onChange({ ...node, text })}
    />
  );
}

function KeypressEditor({
  node,
  idPrefix,
  locale,
  onChange,
}: FlowNodeEditorProps<FlowNode & KeypressConfig>): React.ReactElement {
  return (
    <>
      <AskingFields
        node={node}
        idPrefix={idPrefix}
        locale={locale}
        onChange={onChange}
      />
      <div className="space-y-2">
        <h3 className="text-sm font-medium">Keys</h3>
        <KeyPicker
          idPrefix={idPrefix}
          keys={node.keys}
          min={1}
          onChange={(keys) => onChange({ ...node, keys })}
        />
      </div>
    </>
  );
}

const pick = ({
  text,
  locale,
}: {
  text: Record<string, string> | undefined;
  locale: string;
}) => (text?.[locale] ?? text?.[FALLBACK_LOCALE] ?? "").trim();

const scope = extensionScope(pluginMetadata);

/** The editors of the voice plugin's node types, to put in its frontend plugin's `extensions`. */
export const builtInFlowNodeEditors = [
  defineFlowNodeEditor<SayConfig>({
    scope,
    id: "say",
    component: SayForm,
    summary: ({ node, locale }) =>
      node.source === "assistant"
        ? `Assistant: ${pick({ text: node.instruction, locale }) || "no instruction yet"}`
        : pick({ text: node.text, locale }) || "No text yet",
  }),
  defineFlowNodeEditor<KeypressConfig>({
    scope,
    id: "keypress",
    component: KeypressEditor,
    summary: ({ node, locale }) =>
      pick({ text: node.prompt, locale }) || "No prompt yet",
  }),
  defineFlowNodeEditor<ListenConfig>({
    scope,
    id: "listen",
    component: ListenForm,
    summary: ({ node, locale }) =>
      pick({ text: node.prompt, locale }) || "No prompt yet",
  }),
  defineFlowNodeEditor<PauseConfig>({
    scope,
    id: "pause",
    component: PauseEditor,
    summary: ({ node }) =>
      `${node.seconds} second${node.seconds === 1 ? "" : "s"}`,
  }),
  defineFlowNodeEditor<ActionConfig>({
    scope,
    id: "action",
    component: ActionForm,
    summary: ({ node, locale }) =>
      pick({ text: node.confirm, locale }) || ACTION_SUMMARIES[node.action],
  }),
  defineFlowNodeEditor<HangupConfig>({
    scope,
    id: "hangup",
    component: HangupEditor,
    summary: ({ node, locale }) =>
      pick({ text: node.text, locale }) || "End the call",
  }),
];
