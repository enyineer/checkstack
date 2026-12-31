import React from "react";
import { Lightbulb, Plus } from "lucide-react";
import { Link } from "react-router";
import { doneText, resolveRoute } from "@checkstack/common";
import {
  usePluginClient,
  accessApiRef,
  useApi,
  wrapInSuspense,
} from "@checkstack/frontend-api";
import {
  AiApi,
  aiAccess,
  aiRoutes,
  type AiSkill,
} from "@checkstack/ai-common";
import {
  PageLayout,
  ActionIcon,
  Button,
  Badge,
  Label,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  EmptyState,
  useConfirm,
  cn,
  QueryBoundary,
  ClickableCard,
  CodeBlock,
  Panel,
} from "@checkstack/ui";
import { skillTargetLabel } from "../lib/skill-editor.logic";

const SkillsContent: React.FC = () => {
  const client = usePluginClient(AiApi);
  const accessApi = useApi(accessApiRef);

  const { allowed: canRead, loading: accessLoading } = accessApi.useAccess(
    aiAccess.skillRead,
  );
  // One rule covers create, edit and delete (the handler still limits edit and
  // delete to the skill's author).
  const { allowed: canManage } = accessApi.useAccess(aiAccess.skillManage);

  const query = client.listSkills.useGatedQuery();

  const confirm = useConfirm();
  // The skill whose full details (prompts, output fields) are open in a modal.
  const [viewing, setViewing] = React.useState<AiSkill | undefined>();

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

  return (
    <PageLayout
      title="Assistant skills"
      subtitle="Ready-made texts for the assistant and for the AI analysis step of an automation. Some come with Checkstack; you can add your own for everyone."
      loading={accessLoading}
      allowed={canRead}
      createAction={
        canManage ? (
          <Button asChild>
            <Link to={resolveRoute(aiRoutes.routes.createSkill)}>
              <Plus className="mr-1 h-4 w-4" />
              New skill
            </Link>
          </Button>
        ) : undefined
      }
    >
      <div className="space-y-4">
        <QueryBoundary
          query={query}
          kind="cards"
          empty={<EmptyState
            icon={<Lightbulb className="h-8 w-8 text-muted-foreground" />}
            title="No skills yet"
            description="Write a text once, and everyone can start from it in the assistant or in an automation."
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
                      {builtin ? "Built-in" : "Custom"}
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
                        {skillTargetLabel({ target: t })}
                      </Badge>
                    ))}
                  </div>
                </ClickableCard>
              );
            })}
          </div>)}
        </QueryBoundary>
      </div>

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
                    {viewing.source === "builtin" ? "Built-in" : "Custom"}
                  </Badge>
                </div>
                <DialogDescription>{viewing.description}</DialogDescription>
              </DialogHeader>
              <div className="max-h-[60dvh] space-y-4 overflow-y-auto text-sm">
                <div className="space-y-1">
                  <Label>Offered in</Label>
                  <div className="flex gap-1">
                    {viewing.targets.map((t) => (
                      <Badge key={t} variant="outline" className="font-normal">
                        {skillTargetLabel({ target: t })}
                      </Badge>
                    ))}
                  </div>
                </div>
                {viewing.systemPrompt && (
                  <div className="space-y-1">
                    <Label>Instructions for the AI</Label>
                    <CodeBlock
                      code={viewing.systemPrompt}
                      ariaLabel="Instructions for the AI"
                      maxHeight="none"
                      wrap
                    />
                  </div>
                )}
                {viewing.promptTemplate && (
                  <div className="space-y-1">
                    <Label>Starter message</Label>
                    <CodeBlock
                      code={viewing.promptTemplate}
                      ariaLabel="Starter message"
                      maxHeight="none"
                      wrap
                    />
                  </div>
                )}
                {viewing.suggestedOutputFields &&
                  viewing.suggestedOutputFields.length > 0 && (
                    <div className="space-y-1">
                      <Label>Suggested results (AI analysis step)</Label>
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
                  <Button asChild variant="secondary">
                    <Link
                      to={resolveRoute(aiRoutes.routes.editSkill, { skillId: viewing.id })}
                    >
                      <ActionIcon kind="edit" className="mr-1 h-4 w-4" />
                      Edit
                    </Link>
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
