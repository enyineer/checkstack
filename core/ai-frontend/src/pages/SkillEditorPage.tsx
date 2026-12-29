import React, { useState } from "react";
import { useNavigate, useParams } from "react-router";
import {
  EditorBody,
  EditorSaveBar,
  EditorSection,
  FormError,
  FormRow,
  Input,
  NotFound,
  OptionCard,
  OptionCardGroup,
  PageLayout,
  QueryErrorState,
  Textarea,
  isDeepEqual,
  useEditorSections,
  useSaveShortcut,
  useUnsavedChangesGuard,
  type EditorSaveResult,
} from "@checkstack/ui";
import {
  isObjectMissing,
  readyData,
  useBreadcrumbLabel,
  usePluginClient,
} from "@checkstack/frontend-api";
import {
  CHANGES_SAVED,
  doneText,
  editorTitle,
  resolveRoute,
  userFacingErrorText,
} from "@checkstack/common";
import { AiApi, aiRoutes, type AiSkill } from "@checkstack/ai-common";
import {
  EMPTY_SKILL_DRAFT,
  SKILL_ANCHORS,
  SKILL_TARGETS,
  skillDraftFrom,
  skillDraftIssues,
  skillInput,
  skillTargetLabel,
  type SkillDraft,
  type SkillSectionId,
} from "../lib/skill-editor.logic";

const LIST_HREF = resolveRoute(aiRoutes.routes.skills);
const SECTIONS: ReadonlyArray<{ id: SkillSectionId; title: string }> = [
  { id: "basics", title: "Basics" },
  { id: "texts", title: "Texts" },
];

/**
 * The full-page skill editor: `/automations/assistant/skills/new` creates a
 * skill, `/automations/assistant/skills/:skillId/edit` edits one. Saving
 * returns to the list, which shows the skill.
 */
export const SkillEditorPage: React.FC = () => {
  const { skillId } = useParams<{ skillId?: string }>();
  const client = usePluginClient(AiApi);
  // Seeds the form once: never served stale from cache (gcTime 0).
  const skillsRead = client.listSkills.useGatedQuery(undefined, {
    enabled: skillId !== undefined,
    gcTime: 0,
    keepOnError: true,
  });
  const skills = readyData(skillsRead)?.skills;
  // A built-in skill ships with Checkstack; there is nothing to edit.
  const skill = skills?.find((entry) => entry.id === skillId && entry.source === "user");
  useBreadcrumbLabel({ routeId: aiRoutes.routes.editSkill.id, label: skill?.name });

  if (!skillId) return <SkillForm key="new" />;
  const title = editorTitle({ kind: "skill", mode: "edit", name: skill?.name });
  if (isObjectMissing(skillsRead) || (skills && !skill)) {
    return <NotFound subject="skill" backTo={{ label: "assistant skills", to: LIST_HREF }} />;
  }
  if (skillsRead.state === "error") {
    return (
      <PageLayout title={title}>
        <QueryErrorState
          error={skillsRead.error}
          resource="the skill"
          onRetry={() => void skillsRead.refetch()}
        />
      </PageLayout>
    );
  }
  if (!skill) {
    return (
      <PageLayout title={title} loading loadingKind="form">
        {null}
      </PageLayout>
    );
  }
  return <SkillForm key={skill.id} skill={skill} />;
};

const SkillForm: React.FC<{ skill?: AiSkill }> = ({ skill }) => {
  const navigate = useNavigate();
  const client = usePluginClient(AiApi);
  const mode = skill ? "edit" : "create";

  const [baseline, setBaseline] = useState<SkillDraft>(() =>
    skill ? skillDraftFrom({ skill }) : EMPTY_SKILL_DRAFT,
  );
  const [draft, setDraft] = useState<SkillDraft>(baseline);
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [results, setResults] = useState<EditorSaveResult[]>([]);

  const createSkill = client.createSkill.useGatedMutation({
    toast: { ok: doneText({ thing: "Skill", done: "created" }) },
  });
  const updateSkill = client.updateSkill.useGatedMutation({
    toast: { ok: CHANGES_SAVED },
  });
  const gate = skill ? updateSkill : createSkill;
  const saving = createSkill.isPending || updateSkill.isPending;

  const issues = skillDraftIssues({ draft });
  const editor = useEditorSections<SkillSectionId>({
    prefix: "skill",
    sections: SECTIONS,
    issues,
  });
  const dirty = !isDeepEqual(draft, baseline);
  const guard = useUnsavedChangesGuard({ dirty: dirty && !saving });

  const patch = (next: Partial<SkillDraft>) =>
    setDraft((current) => ({ ...current, ...next }));
  const errorOf = (anchor: string) =>
    submitAttempted ? issues.find((issue) => issue.anchor === anchor)?.message : undefined;

  const save = async () => {
    if (saving) return;
    setSubmitAttempted(true);
    if (issues[0]) {
      editor.jumpTo(issues[0].anchor);
      return;
    }
    setResults([]);
    const input = skillInput({ draft, mode });
    try {
      await (skill
        ? updateSkill.mutateAsync({ id: skill.id, ...input })
        : createSkill.mutateAsync(input));
      setBaseline(draft);
      guard.markSaved();
      void navigate(LIST_HREF);
    } catch (error) {
      setResults([
        {
          key: "skill",
          label: "Skill",
          ok: false,
          message: userFacingErrorText({ error, fallback: "Could not save the skill." }),
        },
      ]);
    }
  };
  useSaveShortcut({ onSave: () => void save(), pending: saving, enabled: true });

  const cancel = async () => {
    if (await guard.confirmDiscard()) {
      guard.markSaved();
      void navigate(LIST_HREF);
    }
  };

  const nameError = errorOf(SKILL_ANCHORS.name);
  const descriptionError = errorOf(SKILL_ANCHORS.description);
  const places = draft.targets.map((target) => skillTargetLabel({ target })).join(", ");
  const name = draft.name.trim() || "this skill";

  return (
    <PageLayout
      title={editorTitle({ kind: "skill", mode, name: skill?.name })}
      subtitle="A text that you and your colleagues can start from in the assistant or in an automation."
      maxWidth="full"
      loading={gate.accessLoading}
      loadingKind="form"
      allowed={gate.allowed}
    >
      <EditorBody index={editor.indexProps}>
        <EditorSection
          {...editor.sectionProps("basics")}
          summary={draft.name.trim() || "No name yet"}
          description="What the skill is called and where it is offered."
        >
          <FormRow label="Name" htmlFor={SKILL_ANCHORS.name} required error={nameError}>
            <Input
              id={SKILL_ANCHORS.name}
              value={draft.name}
              maxLength={120}
              onChange={(event) => patch({ name: event.target.value })}
              placeholder="e.g. Incident commander"
              aria-invalid={nameError ? true : undefined}
            />
          </FormRow>
          <FormRow
            label="Description"
            htmlFor={SKILL_ANCHORS.description}
            required
            hint="Shown on the skill, so others know when to use it."
            error={descriptionError}
          >
            <Input
              id={SKILL_ANCHORS.description}
              value={draft.description}
              maxLength={500}
              onChange={(event) => patch({ description: event.target.value })}
              placeholder="e.g. Leads a calm, short incident triage"
              aria-invalid={descriptionError ? true : undefined}
            />
          </FormRow>
          <div className="space-y-2">
            <p className="text-sm font-medium">Offered in</p>
            <OptionCardGroup
              id={SKILL_ANCHORS.targets}
              ariaLabel="Offered in"
              mode="multiple"
              columns={2}
              value={draft.targets}
              onValueChange={(targets) => patch({ targets })}
            >
              {SKILL_TARGETS.map((target) => (
                <OptionCard
                  key={target.value}
                  value={target.value}
                  title={target.label}
                  description={target.description}
                />
              ))}
            </OptionCardGroup>
            <FormError>{errorOf(SKILL_ANCHORS.targets)}</FormError>
          </div>
        </EditorSection>

        <EditorSection
          {...editor.sectionProps("texts")}
          summary={
            draft.systemPrompt.trim() || draft.promptTemplate.trim() ? "Written" : "No texts yet"
          }
          description="What the AI is told while the skill is in use, and what people start from."
        >
          <FormRow
            label="Instructions for the AI"
            htmlFor="skill-instructions"
            optional
            hint="The AI follows them in every answer while the skill is in use."
          >
            <Textarea
              id="skill-instructions"
              rows={6}
              maxLength={8000}
              value={draft.systemPrompt}
              onChange={(event) => patch({ systemPrompt: event.target.value })}
              placeholder="e.g. You lead the incident. Keep updates short."
            />
          </FormRow>
          <FormRow
            label="Starter message"
            htmlFor="skill-starter-message"
            optional
            hint="The text this skill puts in the message box. People can change it before they send it."
          >
            <Textarea
              id="skill-starter-message"
              rows={4}
              maxLength={8000}
              value={draft.promptTemplate}
              onChange={(event) => patch({ promptTemplate: event.target.value })}
              placeholder="e.g. Summarize the current incident for our customers."
            />
          </FormRow>
        </EditorSection>

        <EditorSaveBar
          mode={mode}
          createLabel="Create skill"
          summary={[
            places ? `Offers ${name} in: ${places}.` : `${name} is not offered anywhere yet.`,
            "Everyone who can use skills sees it.",
          ]}
          issues={issues}
          dirty={dirty}
          pending={saving}
          results={results}
          onSave={() => void save()}
          onDiscard={skill ? () => setDraft(baseline) : undefined}
          onCancel={() => void cancel()}
          onJump={editor.jumpTo}
        />
      </EditorBody>
    </PageLayout>
  );
};
