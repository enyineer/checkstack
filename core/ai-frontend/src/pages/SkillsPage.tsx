import React from "react";
import { Lightbulb, Plus } from "lucide-react";
import { extractErrorMessage, doneText, CHANGES_SAVED, requiredMessage } from "@checkstack/common";
import {
  usePluginClient,
  accessApiRef,
  useApi,
  wrapInSuspense,
} from "@checkstack/frontend-api";
import {
  AiApi,
  aiAccess,
  type AiSkill,
  type AiSkillTarget,
  type CreateSkillInput,
} from "@checkstack/ai-common";
import {
  PageLayout,
  ActionIcon,
  Button,
  Badge,
  Input,
  Label,
  Textarea,
  Checkbox,
  FormRow,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  LoadingSpinner,
  EmptyState,
  useConfirm,
  FormError,
  cn,
  QueryBoundary,
  DialogCancel,
  ClickableCard,
  CodeBlock,
  Panel,
} from "@checkstack/ui";

const TARGETS: { value: AiSkillTarget; label: string }[] = [
  { value: "chat", label: "Chat assistant" },
  { value: "ai_analyze", label: "AI analyze step" },
];

interface SkillFormState {
  name: string;
  description: string;
  targets: AiSkillTarget[];
  systemPrompt: string;
  promptTemplate: string;
}

const EMPTY_FORM: SkillFormState = {
  name: "",
  description: "",
  targets: ["chat"],
  systemPrompt: "",
  promptTemplate: "",
};

function toInput(form: SkillFormState): CreateSkillInput {
  return {
    name: form.name.trim(),
    description: form.description.trim(),
    targets: form.targets,
    systemPrompt: form.systemPrompt.trim() || undefined,
    promptTemplate: form.promptTemplate.trim() || undefined,
  };
}

const SkillsContent: React.FC = () => {
  const client = usePluginClient(AiApi);
  const accessApi = useApi(accessApiRef);

  const { allowed: canRead, loading: accessLoading } = accessApi.useAccess(
    aiAccess.skillRead,
  );
  // One rule covers create, edit and delete (the handler still limits edit and
  // delete to the skill's author).
  const { allowed: canManage } = accessApi.useAccess(aiAccess.skillManage);
  const canCreate = canManage;

  const query = client.listSkills.useGatedQuery();

  const [form, setForm] = React.useState<SkillFormState | undefined>();
  const [editingId, setEditingId] = React.useState<string | undefined>();
  // Inline errors of the skill form (never toast-only): shown after a submit.
  const [submitAttempted, setSubmitAttempted] = React.useState(false);
  const confirm = useConfirm();
  // The skill whose full details (prompts, output fields) are open in a modal.
  const [viewing, setViewing] = React.useState<AiSkill | undefined>();

  // A failed save is shown inline in the dialog, not as a toast.
  const createMutation = client.createSkill.useMutation({
    toast: { ok: doneText({ thing: "Skill", done: "created" }) },
    onSuccess: () => {
      setForm(undefined);
    },
  });
  const updateMutation = client.updateSkill.useMutation({
    toast: { ok: CHANGES_SAVED },
    onSuccess: () => {
      setForm(undefined);
      setEditingId(undefined);
    },
  });
  const deleteMutation = client.deleteSkill.useMutation({
    toast: { ok: doneText({ thing: "Skill", done: "deleted" }), fail: "Could not delete the skill" },
  });
  const requestDelete = async (skill: AiSkill) => {
    const confirmed = await confirm.confirmDelete({
      type: "skill",
      name: skill.name,
      loses: "The assistant can no longer use it.",
    });
    if (confirmed) deleteMutation.mutate({ id: skill.id });
  };

  const closeForm = () => {
    setForm(undefined);
    setEditingId(undefined);
    createMutation.reset();
    updateMutation.reset();
  };

  const startCreate = () => {
    setEditingId(undefined);
    setSubmitAttempted(false);
    setForm({ ...EMPTY_FORM });
  };
  const startEdit = (skill: AiSkill) => {
    setEditingId(skill.id);
    setSubmitAttempted(false);
    setForm({
      name: skill.name,
      description: skill.description,
      targets: skill.targets,
      systemPrompt: skill.systemPrompt ?? "",
      promptTemplate: skill.promptTemplate ?? "",
    });
  };
  const toggleTarget = (target: AiSkillTarget) => {
    setForm((f) =>
      f
        ? {
            ...f,
            targets: f.targets.includes(target)
              ? f.targets.filter((t) => t !== target)
              : [...f.targets, target],
          }
        : f,
    );
  };
  const submit = () => {
    if (!form || saving) return;
    setSubmitAttempted(true);
    if (!form.name.trim() || !form.description.trim() || form.targets.length === 0) {
      return;
    }
    if (editingId) {
      updateMutation.mutate({ id: editingId, ...toInput(form) });
    } else {
      createMutation.mutate(toInput(form));
    }
  };

  const saving = createMutation.isPending || updateMutation.isPending;
  const failed = editingId ? updateMutation.error : createMutation.error;
  const saveError = failed
    ? extractErrorMessage(
        failed,
        editingId ? "Could not save the skill." : "Could not create the skill.",
      )
    : undefined;
  const nameError =
    submitAttempted && form && !form.name.trim() ? requiredMessage({ field: "name" }) : undefined;
  const descriptionError =
    submitAttempted && form && !form.description.trim()
      ? "Describe what this skill is for."
      : undefined;
  const targetsError =
    submitAttempted && form && form.targets.length === 0
      ? requiredMessage({ field: "at least one target", verb: "choose" })
      : undefined;

  return (
    <PageLayout
      title="Assistant skills"
      subtitle="Reusable prompt templates for the chat assistant and the AI analyze step. Built-in skills ship with the platform; you can publish your own for everyone to use."
      loading={accessLoading}
      allowed={canRead}
      createAction={
        canCreate ? (
          <Button onClick={startCreate}>
            <Plus className="mr-1 h-4 w-4" />
            New skill
          </Button>
        ) : undefined
      }
    >
      <div className="space-y-4">
        <QueryBoundary
          query={query}
          loading={<div className="p-6">
            <LoadingSpinner />
          </div>}
          empty={<EmptyState
            icon={<Lightbulb className="h-8 w-8 text-muted-foreground" />}
            title="No skills yet"
            description="Publish a reusable prompt so you and your teammates can start from it in chat or the AI analyze step."
          />}
          isEmpty={(data) => data.skills.length === 0}
        >
          {(data) => (<div className="grid gap-3 sm:grid-cols-2">
            {data.skills.map((skill) => {
              const builtin = skill.source === "builtin";
              return (
                <ClickableCard
                  key={skill.id}
                  ariaLabel={`Open ${skill.name}`}
                  onActivate={() => setViewing(skill)}
                  className="flex h-full min-w-0 flex-col gap-3 rounded-lg border border-border bg-card p-4 hover:border-border-strong"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="flex size-8 shrink-0 items-center justify-center rounded border border-border bg-surface-inset text-foreground">
                        <Lightbulb className="h-4 w-4" />
                      </span>
                      <span className="truncate text-base font-semibold leading-snug">
                        {skill.name}
                      </span>
                    </div>
                    <Badge
                      variant={builtin ? "secondary" : "outline"}
                      className={cn("shrink-0", builtin && "text-muted-foreground")}
                    >
                      {builtin ? "Built-in" : "Yours"}
                    </Badge>
                  </div>
                  <p className="line-clamp-2 text-sm text-muted-foreground">
                    {skill.description}
                  </p>
                  <div className="mt-auto flex flex-wrap gap-1.5">
                    {skill.targets.map((t) => (
                      <Badge
                        key={t}
                        variant="secondary"
                        className="font-normal text-muted-foreground"
                      >
                        {t === "chat" ? "Used in chat" : "Used by the AI analyze step"}
                      </Badge>
                    ))}
                  </div>
                </ClickableCard>
              );
            })}
          </div>)}
        </QueryBoundary>
      </div>

      {/* Create / edit a user skill. */}
      <Dialog
        open={form !== undefined}
        onOpenChange={(open) => {
          if (!open) closeForm();
        }}
      >
        {/* Top-anchored: inline errors appear while the dialog is open. */}
        <DialogContent size="lg" anchor="top">
          {form && (
            <>
              <DialogHeader>
                <DialogTitle>{editingId ? "Edit skill" : "New skill"}</DialogTitle>
                <DialogDescription>
                  A reusable prompt that you and your teammates can start from in
                  chat or the AI analyze step.
                </DialogDescription>
              </DialogHeader>
              <form
                noValidate
                onSubmit={(event) => {
                  event.preventDefault();
                  submit();
                }}
              >
                <div className="space-y-4">
                  <FormRow label="Name" htmlFor="skill-name" required error={nameError}>
                    <Input
                      id="skill-name"
                      value={form.name}
                      onChange={(e) => setForm({ ...form, name: e.target.value })}
                      placeholder="Incident commander"
                      aria-invalid={nameError ? true : undefined}
                      autoFocus
                    />
                  </FormRow>
                  <FormRow
                    label="Description"
                    htmlFor="skill-description"
                    required
                    hint="Shown on the skill's card, so others know when to use it."
                    error={descriptionError}
                  >
                    <Input
                      id="skill-description"
                      value={form.description}
                      onChange={(e) =>
                        setForm({ ...form, description: e.target.value })
                      }
                      placeholder="What this skill is for and when to use it"
                      aria-invalid={descriptionError ? true : undefined}
                    />
                  </FormRow>
                  <fieldset className="space-y-2">
                    <legend className="text-sm font-medium leading-none">
                      Targets
                      <span className="ml-0.5 text-destructive" aria-hidden="true">
                        *
                      </span>
                      <span className="sr-only"> (required)</span>
                    </legend>
                    <p className="text-xs text-muted-foreground">
                      Where the skill is offered.
                    </p>
                    <div className="flex flex-wrap gap-4">
                      {TARGETS.map((t) => (
                        <div key={t.value} className="flex items-center gap-2">
                          <Checkbox
                            id={`skill-target-${t.value}`}
                            checked={form.targets.includes(t.value)}
                            onCheckedChange={() => toggleTarget(t.value)}
                          />
                          <Label
                            htmlFor={`skill-target-${t.value}`}
                            className="font-normal"
                          >
                            {t.label}
                          </Label>
                        </div>
                      ))}
                    </div>
                    <FormError>{targetsError}</FormError>
                  </fieldset>
                  <FormRow
                    label="System prompt"
                    htmlFor="skill-system-prompt"
                    optional
                    hint="Guidance added to the system prompt while this skill is active."
                  >
                    <Textarea
                      id="skill-system-prompt"
                      rows={4}
                      value={form.systemPrompt}
                      onChange={(e) =>
                        setForm({ ...form, systemPrompt: e.target.value })
                      }
                      placeholder="You are the incident commander. Keep updates short..."
                    />
                  </FormRow>
                  <FormRow
                    label="Starter prompt"
                    htmlFor="skill-starter-prompt"
                    optional
                    hint="Seeded into the chat composer or the analyze prompt to help you start."
                  >
                    <Textarea
                      id="skill-starter-prompt"
                      rows={3}
                      value={form.promptTemplate}
                      onChange={(e) =>
                        setForm({ ...form, promptTemplate: e.target.value })
                      }
                      placeholder="Summarize the current incident for stakeholders."
                    />
                  </FormRow>
                  <FormError>{saveError}</FormError>
                </div>
                <DialogFooter>
                  <DialogCancel
                    onClick={closeForm}
                    disabled={saving}
                  >Cancel</DialogCancel>
                  <Button type="submit" disabled={saving}>
                    {saving
                      ? "Saving..."
                      : editingId
                        ? "Save changes"
                        : "Create skill"}
                  </Button>
                </DialogFooter>
              </form>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Skill details: full prompts + output fields. Edit/Delete (user skills)
          live here so the cards stay clean and the whole card is clickable. */}
      <Dialog
        open={Boolean(viewing)}
        onOpenChange={(open) => !open && setViewing(undefined)}
      >
        <DialogContent className="max-w-2xl">
          {viewing && (
            <>
              <DialogHeader>
                <div className="flex items-center gap-2">
                  <DialogTitle>{viewing.name}</DialogTitle>
                  <Badge
                    variant={viewing.source === "builtin" ? "outline" : "secondary"}
                  >
                    {viewing.source === "builtin" ? "Built-in" : "Yours"}
                  </Badge>
                </div>
                <DialogDescription>{viewing.description}</DialogDescription>
              </DialogHeader>
              <div className="max-h-[60dvh] space-y-4 overflow-y-auto text-sm">
                <div className="space-y-1">
                  <Label>Targets</Label>
                  <div className="flex gap-1">
                    {viewing.targets.map((t) => (
                      <Badge key={t} variant="outline" className="font-normal">
                        {t === "chat" ? "Chat assistant" : "AI analyze step"}
                      </Badge>
                    ))}
                  </div>
                </div>
                {viewing.systemPrompt && (
                  <div className="space-y-1">
                    <Label>System prompt</Label>
                    <CodeBlock
                      code={viewing.systemPrompt}
                      ariaLabel="System prompt"
                      maxHeight="none"
                      wrap
                    />
                  </div>
                )}
                {viewing.promptTemplate && (
                  <div className="space-y-1">
                    <Label>Starter prompt</Label>
                    <CodeBlock
                      code={viewing.promptTemplate}
                      ariaLabel="Starter prompt"
                      maxHeight="none"
                      wrap
                    />
                  </div>
                )}
                {viewing.suggestedOutputFields &&
                  viewing.suggestedOutputFields.length > 0 && (
                    <div className="space-y-1">
                      <Label>Suggested output fields (AI analyze step)</Label>
                      <ul className="space-y-1">
                        {viewing.suggestedOutputFields.map((f) => (
                          <Panel
                            as="li"
                            key={f.key}
                            surface="inset"
                            padding="none"
                            className="px-3 py-2"
                          >
                            <span className="font-mono">{f.key}</span>{" "}
                            <Badge variant="outline" className="font-normal">
                              {f.type}
                            </Badge>
                            <p className="text-muted-foreground">
                              {f.description}
                            </p>
                          </Panel>
                        ))}
                      </ul>
                    </div>
                  )}
              </div>
              {viewing.source === "user" && canManage && (
                <DialogFooter>
                  <Button
                    variant="secondary"
                    onClick={() => {
                      const target = viewing;
                      setViewing(undefined);
                      startEdit(target);
                    }}
                  >
                    <ActionIcon kind="edit" className="mr-1 h-4 w-4" />
                    Edit
                  </Button>
                  <Button
                    variant="destructive"
                    onClick={() => {
                      void requestDelete(viewing);
                      setViewing(undefined);
                    }}
                  >
                    <ActionIcon kind="delete" className="mr-1 h-4 w-4" />
                    Delete
                  </Button>
                </DialogFooter>
              )}
            </>
          )}
        </DialogContent>
      </Dialog>
    </PageLayout>
  );
};

export const SkillsPage = wrapInSuspense(SkillsContent);
