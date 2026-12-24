import { Sparkles, X } from "lucide-react";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  IconButton,
  OptionCard,
  OptionCardGroup,
  Panel,
} from "@checkstack/ui";
import type { AiSkill } from "@checkstack/ai-common";

/** Every skill for the chat WITH its description, before one is chosen. */
export function SkillPicker({
  open,
  onOpenChange,
  skills,
  skillId,
  onChoose,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  skills: ReadonlyArray<AiSkill>;
  skillId: string | undefined;
  /** No id: stop using a skill. */
  onChoose: (skillId?: string) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Choose a skill</DialogTitle>
          <DialogDescription>
            A skill tells the assistant how to work in this chat. You can stop using it at any time.
          </DialogDescription>
        </DialogHeader>
        <div className="max-h-[60dvh] space-y-2 overflow-y-auto">
          {skillId ? (
            <Button
              variant="secondary"
              className="w-full justify-start"
              onClick={() => onChoose()}
            >
              <X className="mr-2 h-4 w-4" aria-hidden />
              Stop using the skill
            </Button>
          ) : null}
          <OptionCardGroup
            ariaLabel="Skills"
            value={skillId ?? null}
            onValueChange={(next) => onChoose(next)}
          >
            {skills.map((skill) => (
              <OptionCard
                key={skill.id}
                value={skill.id}
                icon={<Sparkles className="text-link" />}
                title={skill.name}
                description={skill.description}
              />
            ))}
          </OptionCardGroup>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Names the skill in use above the message box, so its effect is never hidden. */
export function SkillInUse({ skill, onStop }: { skill: AiSkill; onStop: () => void }) {
  return (
    <Panel surface="inset" padding="none" className="flex items-start gap-2 p-2 text-sm">
      <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-link" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="font-medium">Skill: {skill.name}</p>
        <p className="text-muted-foreground max-lg:hidden">{skill.description}</p>
      </div>
      <IconButton label="Stop using the skill" icon={<X />} size="sm" onClick={onStop} />
    </Panel>
  );
}
