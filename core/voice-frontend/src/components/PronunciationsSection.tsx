import React from "react";
import { usePluginClient } from "@checkstack/frontend-api";
import { CHANGES_SAVED, doneText, userFacingErrorText } from "@checkstack/common";
import {
  PRONUNCIATION_KINDS,
  PronunciationInputSchema,
  VoiceApi,
  type Pronunciation,
  type BuiltInPronunciation,
  type PronunciationInput,
} from "@checkstack/voice-common";
import {
  ActionIcon,
  Badge,
  Button,
  CancelButton,
  DeleteIconButton,
  IconButton,
  EmptyState,
  Input,
  LoadingSpinner,
  QueryErrorState,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  useConfirm,
  FormGrid,
  FormRow,
  Disclosure,
  FormError,
  Panel,
  SaveChangesButton,
  Subheading,
} from "@checkstack/ui";
import {
  SpeechPreviewButton,
  type PreviewOutcome,
} from "./SpeechPreviewButton";

const fail = (error: unknown) => ({
  ok: false as const,
  message: userFacingErrorText({
    error,
    fallback: "The pronunciation could not be saved.",
  }),
});

export const KIND_LABEL: Record<PronunciationInput["kind"], string> = {
  respelling: "Sounds like (plain spelling)",
  ipa: "Phonetic spelling (for experts)",
};

const KIND_HELP: Record<
  PronunciationInput["kind"],
  { placeholder: string; help: string }
> = {
  respelling: {
    placeholder: "koo ber net eez",
    help: "Spell it the way it sounds, in ordinary words. The voice reads your spelling.",
  },
  ipa: {
    placeholder: "kˌubɚnˈɛtiz",
    help: "Uses the symbols of the International Phonetic Alphabet, with ˈ before the stressed part. Unknown symbols are skipped.",
  },
};

export interface PronunciationsViewProps {
  custom: Pronunciation[];
  builtIn: BuiltInPronunciation[];
  canManage: boolean;
  busy: boolean;
  onAdd: (
    input: PronunciationInput,
  ) => Promise<{ ok: true } | { ok: false; message: string }>;
  onUpdate: (args: {
    id: string;
    input: PronunciationInput;
  }) => Promise<{ ok: true } | { ok: false; message: string }>;
  onDelete: (args: { id: string }) => void;
  /** Speak a word with the saved pronunciations (what a call would say). */
  onHear: (args: { text: string }) => Promise<PreviewOutcome>;
  /** Whether a voice is installed, so a word can be heard. */
  canHear: boolean;
}

/** Add, change and remove the words of your own that voice calls pronounce. */
export function PronunciationsView({
  custom,
  builtIn,
  canManage,
  busy,
  onAdd,
  onUpdate,
  onDelete,
  onHear,
  canHear,
}: PronunciationsViewProps): React.ReactElement {
  const [editing, setEditing] = React.useState<Pronunciation | undefined>();
  const [word, setWord] = React.useState("");
  const [kind, setKind] =
    React.useState<PronunciationInput["kind"]>("respelling");
  const [value, setValue] = React.useState("");
  const [error, setError] = React.useState<string | undefined>();

  const reset = () => {
    setEditing(undefined);
    setWord("");
    setValue("");
    setKind("respelling");
    setError(undefined);
  };
  const startEdit = (entry: Pronunciation) => {
    setEditing(entry);
    setWord(entry.word);
    setKind(entry.kind);
    setValue(entry.value);
    setError(undefined);
  };
  const submit = async () => {
    const parsed = PronunciationInputSchema.safeParse({ word, kind, value });
    if (!parsed.success) {
      setError(
        parsed.error.issues[0]?.message ??
          "Check the word and its pronunciation.",
      );
      return;
    }
    const outcome = editing
      ? await onUpdate({ id: editing.id, input: parsed.data })
      : await onAdd(parsed.data);
    if (outcome.ok) reset();
    else setError(outcome.message);
  };

  return (
    <div className="space-y-4" data-testid="pronunciations">
      <p className="text-sm text-muted-foreground">
        Teach calls how to say a word, such as a product name. It applies to
        every text a call speaks, on every server. Checkstack already knows
        common technical words; a word you add replaces the built-in one.
      </p>

      {custom.length === 0 ? (
        <div data-testid="pronunciations-empty">
          <EmptyState
            embedded
            title="No pronunciations yet"
            description="Add a word that calls should say differently, such as a product name."
          />
        </div>
      ) : (
        <ul
          className="divide-y divide-border rounded-md border border-border bg-card"
          data-testid="pronunciations-list"
        >
          {custom.map((entry) => (
            <li
              key={entry.id}
              className="flex flex-wrap items-center gap-x-3 gap-y-2 p-3"
              data-testid={`pronunciation-${entry.word.toLowerCase()}`}
            >
              <span className="min-w-0 [overflow-wrap:anywhere] font-medium">
                {entry.word}
              </span>
              <Badge variant="outline">{KIND_LABEL[entry.kind]}</Badge>
              <span className="min-w-0 flex-1 [overflow-wrap:anywhere] text-sm text-muted-foreground">
                {entry.value}
              </span>
              <div className="flex flex-wrap items-start gap-2">
                <SpeechPreviewButton
                  size="sm"
                  label="Hear"
                  disabled={!canHear}
                  testId={`hear-${entry.word.toLowerCase()}`}
                  onPreview={() => onHear({ text: entry.word })}
                />
                {canManage && (
                  <>
                    <IconButton
                      size="sm"
                      label={`Edit ${entry.word}`}
                      icon={<ActionIcon kind="edit" className="" />}
                      disabled={busy}
                      onClick={() => startEdit(entry)}
                    />
                    <DeleteIconButton
                      size="sm"
                      label={`Delete ${entry.word}`}
                      disabled={busy}
                      onClick={() => onDelete({ id: entry.id })}
                    />
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {canManage && (
        <form noValidate
          className="space-y-3 rounded-md border border-border bg-card p-3"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
          aria-label={
            editing
              ? `Edit the pronunciation of ${editing.word}`
              : "New pronunciation"
          }
        >
          <Subheading headingLevel={4}>
            {editing ? `Edit "${editing.word}"` : "New pronunciation"}
          </Subheading>
          <FormGrid columns={3} className="sm:grid-cols-[1fr_9rem_2fr] lg:grid-cols-[1fr_9rem_2fr]">
            <FormRow label="Word" htmlFor="vc-pron-word">
              <Input
                id="vc-pron-word"
                value={word}
                onChange={(event) => setWord(event.target.value)}
                placeholder="Kubernetes"
                autoComplete="off"
              />
            </FormRow>
            <FormRow label="Type" labelId="vc-pron-kind-label">
              <Select
                value={kind}
                onValueChange={(next) =>
                  setKind(next as PronunciationInput["kind"])
                }
              >
                <SelectTrigger
                  aria-labelledby="vc-pron-kind-label"
                  data-testid="pronunciation-kind"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PRONUNCIATION_KINDS.map((option) => (
                    <SelectItem key={option} value={option}>
                      {KIND_LABEL[option]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormRow>
            <FormRow label="How it sounds" htmlFor="vc-pron-value">
              <Input
                id="vc-pron-value"
                value={value}
                onChange={(event) => setValue(event.target.value)}
                placeholder={KIND_HELP[kind].placeholder}
                autoComplete="off"
              />
            </FormRow>
          </FormGrid>
          <p className="text-xs text-muted-foreground">
            {KIND_HELP[kind].help}
          </p>
          {error && (
            <FormError className="break-words" data-testid="pronunciation-error">
              {error}
            </FormError>
          )}
          <div className="flex flex-wrap gap-2">
            {editing ? (
              <SaveChangesButton
                dirty={word !== editing.word || kind !== editing.kind || value !== editing.value}
                pending={busy}
                onSave={() => void submit()}
              />
            ) : (
              <Button
                type="button"
                onClick={() => void submit()}
                disabled={busy || word.trim() === "" || value.trim() === ""}
              >
                Create pronunciation
              </Button>
            )}
            {editing && (
              <CancelButton onClick={reset} />
            )}
          </div>
        </form>
      )}

      <Panel surface="inset">
        <Disclosure
          label={`Built-in pronunciations (${builtIn.length})`}
          keepMounted
        >
        <ul
          className="mt-2 flex flex-wrap gap-1.5"
          data-testid="pronunciations-builtin"
        >
          {builtIn.map((entry) => (
            <li key={entry.word}>
              <Badge variant="outline">{entry.word}</Badge>
            </li>
          ))}
        </ul>
        </Disclosure>
      </Panel>
    </div>
  );
}

/** Settings section: the pronunciations editor wired to the voice API. */
export function PronunciationsSection(): React.ReactElement {
  const client = usePluginClient(VoiceApi);
  const confirm = useConfirm();
  const list = client.listPronunciations.useGatedQuery({}, { gcTime: 0, keepOnError: true });
  const library = client.getSpeechLibrary.useGatedQuery({}, { gcTime: 0, keepOnError: true });
  const add = client.addPronunciation.useGatedMutation({
    toast: {
      ok: doneText({ thing: "Pronunciation", done: "created" }),
      fail: "Could not create the pronunciation",
    },
  });
  const update = client.updatePronunciation.useGatedMutation({
    toast: {
      ok: CHANGES_SAVED,
      fail: "Could not save the pronunciation",
    },
  });
  const remove = client.deletePronunciation.useGatedMutation({
    toast: {
      ok: doneText({ thing: "Pronunciation", done: "deleted" }),
      fail: "Could not delete the pronunciation",
    },
  });
  const preview = client.previewSpeech.useGatedMutation({});

  if (list.state === "loading") return <LoadingSpinner />;
  if (list.state === "error") {
    return (
      <QueryErrorState
        error={list.error}
        resource="the pronunciations"
        onRetry={() => void list.refetch()}
      />
    );
  }
  if (list.state === "denied")
    return (
      <p className="text-sm text-muted-foreground">
        You may not manage the pronunciations.
      </p>
    );
  if (list.state !== "ready") return <LoadingSpinner />;
  if (library.state === "error") {
    return (
      <QueryErrorState
        error={library.error}
        resource="the voices"
        onRetry={() => void library.refetch()}
      />
    );
  }
  const canHear =
    library.state === "ready" &&
    library.data.entries.some(
      (entry) =>
        entry.installed &&
        entry.meta.setup === "install" &&
        entry.meta.kind !== "stt",
    );
  return (
    <PronunciationsView
      custom={list.data.custom}
      builtIn={list.data.builtIn}
      canManage={add.allowed}
      busy={add.isPending || update.isPending || remove.isPending}
      canHear={canHear}
      onAdd={(input) =>
        add.mutateAsync(input).then(() => ({ ok: true as const }), fail)
      }
      onUpdate={({ id, input }) =>
        update
          .mutateAsync({ id, ...input })
          .then(() => ({ ok: true as const }), fail)
      }
      onDelete={async ({ id }) => {
        const word =
          list.data.custom.find((entry) => entry.id === id)?.word ??
          "this word";
        const ok = await confirm.confirmDelete({
          type: "pronunciation",
          name: `the pronunciation of ${word}`,
          loses: "Calls go back to the built-in reading.",
        });
        if (ok) remove.mutate({ id });
      }}
      onHear={async ({ text }) => {
        try {
          return {
            ok: true as const,
            result: await preview.mutateAsync({ text }),
          };
        } catch (error) {
          return { ok: false as const, message: userFacingErrorText({
              error,
              fallback: "The voice could not be played.",
            }),
          };
        }
      }}
    />
  );
}
