import * as React from "react";
import { useConfirm, type ConfirmOptions } from "./ConfirmProvider";
import { Button } from "./Button";
import { SettingsSection } from "./SettingsPageLayout";

export interface DangerZoneProps {
  /** DOM id suffix of the section (deep-link target). Default `danger-zone`. */
  id?: string;
  /** Heading. Default "Danger zone". */
  title?: string;
  /** What the action destroys and who is affected. */
  description: React.ReactNode;
  /** The action button's text ("Delete stream"). */
  actionLabel: string;
  /** A small icon before the action text. */
  actionIcon?: React.ReactNode;
  /**
   * The confirmation the action opens. Pass `phrase` to make the user type the
   * resource's name (a typed confirmation) for an irreversible delete.
   */
  confirm: Pick<
    ConfirmOptions,
    "title" | "description" | "confirmLabel" | "confirmPhrase" | "confirmPhraseLabel"
  >;
  /** Runs after the user confirms. */
  onConfirm: () => void;
  /** The action is in flight: the button is disabled. */
  pending?: boolean;
  disabled?: boolean;
}

/**
 * The "Danger zone" section of a settings page: one destructive action behind
 * a confirmation. A destructive-bordered {@link SettingsSection} with an
 * outlined destructive button; the filled red button only appears inside the
 * confirmation dialog. Hide the whole section from anyone who cannot perform
 * the action (render it only when the gated mutation says `allowed`).
 */
export function DangerZone({
  id = "danger-zone",
  title = "Danger zone",
  description,
  actionLabel,
  actionIcon,
  confirm,
  onConfirm,
  pending = false,
  disabled = false,
}: DangerZoneProps): React.ReactElement {
  const requestConfirm = useConfirm();
  const run = async () => {
    const confirmed = await requestConfirm({ variant: "danger", ...confirm });
    if (confirmed) onConfirm();
  };
  return (
    <SettingsSection
      id={id}
      title={title}
      description={description}
      className="border-destructive/40"
    >
      <div>
        <Button
          variant="destructive"
          onClick={() => void run()}
          disabled={pending || disabled}
        >
          {actionIcon}
          {actionLabel}
        </Button>
      </div>
    </SettingsSection>
  );
}
