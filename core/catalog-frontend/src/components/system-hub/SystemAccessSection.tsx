import React from "react";
import { MissingAccessNotice, TeamAccessEditor } from "@checkstack/auth-frontend";
import { catalogResourceTypes, type System } from "@checkstack/catalog-common";

export interface SystemAccessSectionProps {
  system: System;
  /** The caller may change this system (global rule or a team role on it). */
  canManageSystem: boolean;
  /**
   * Where the access checker's "Why?" link goes. Rendered by the roles and
   * access checker UI; undefined until it is wired.
   */
  explainLink?: React.ReactNode;
}

/**
 * The system's Access section: which teams look after it and with which role
 * (Viewer, Responder, Editor, Owner), whether it is private, and that
 * everything attached to it follows those teams. An Owner (or an administrator)
 * adds and removes teams and toggles private here; everyone else sees the grants
 * read-only with who to ask. A viewer who cannot edit the system at all gets the
 * same short "ask an Owner of team X" sentence at the top of the tab.
 */
export const SystemAccessSection: React.FC<SystemAccessSectionProps> = ({
  system,
  canManageSystem,
  explainLink,
}) => (
  <div className="space-y-3">
    {!canManageSystem && (
      <MissingAccessNotice
        subject="this system"
        action="edit"
        resourceType={catalogResourceTypes.system}
        resourceId={system.id}
        explainLink={explainLink}
      />
    )}
    <TeamAccessEditor
      resourceType={catalogResourceTypes.system}
      resourceId={system.id}
      embedded
      attachedThingsFollow
      subject="this system"
      explainLink={explainLink}
    />
  </div>
);
