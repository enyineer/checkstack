import * as React from "react";
import { useConfirm, type ConfirmOptions } from "./ConfirmProvider";
import type { ConfirmDeleteOptions } from "./confirmActions.logic";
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
   * The question the action opens. For a delete pass the facts
   * (`type`, `name`, `loses`; `typeToConfirm` to make the user type the name):
   * the texts then come from `confirmDelete`.
   */
  confirm:
    | Omit<ConfirmDeleteOptions, "run">
    | Pick<
        ConfirmOptions,
        "title" | "description" | "confirmLabel" | "confirmPhrase" | "confirmPhraseLabel"
      >;
  /**
   * Runs after the user confirms. With delete facts, a returned promise keeps
   * the dialog open ("Deleting...") until it settles.
   */
  onConfirm: () => void | Promise<unknown>;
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
    if ("loses" in confirm) {
      await requestConfirm.confirmDelete({ ...confirm, run: async () => onConfirm() });
      return;
    }
    const confirmed = await requestConfirm({ variant: "danger", ...confirm });
    if (confirmed) void onConfirm();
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
          aria-busy={pending || undefined}
        >
          {actionIcon}
          {actionLabel}
        </Button>
      </div>
    </SettingsSection>
  );
}
