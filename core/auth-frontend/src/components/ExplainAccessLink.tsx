import React, { useState } from "react";
import { HelpCircle } from "lucide-react";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  QueryErrorState,
  Spinner,
} from "@checkstack/ui";
import { useApi, usePluginClient } from "@checkstack/frontend-api";
import {
  AuthApi,
  type ExplainAccessInput,
  type ExplainPrincipal,
  type ExplainTarget,
} from "@checkstack/auth-common";
import { authApiRef } from "../api";
import { ExplainResultView } from "./access/ExplainResultView";
import {
  buildCheckerResultModel,
  describeTarget,
} from "./access/access-checker.logic";

export interface ExplainAccessLinkProps {
  /**
   * What to explain: a capability id, a procedure (`<plugin>.<procedure>` and
   * its input), or an object (`{ objectType, objectId, action }`).
   */
  target: ExplainTarget;
  /**
   * Whose access to explain. Defaults to the signed-in caller ("Why can't I?"),
   * which anyone may ask. Explaining someone else needs `auth.roles.read`.
   */
  principal?: ExplainPrincipal;
  /** Link text. Defaults to "Why can't I?". */
  children?: React.ReactNode;
  /** Name of the permission or thing, shown in the dialog title. */
  subject?: string;
  className?: string;
}

/**
 * A small "Why can't I?" link for missing-access states. It opens a dialog that
 * runs `auth.explainAccess` and shows whether the access is allowed or denied,
 * what grants or blocks it, and the cheapest fix. Renders nothing for visitors
 * who are not signed in (they have nothing to explain; the sign-in card is the
 * answer).
 *
 * ```tsx
 * <ExplainAccessLink target={{ capabilityId: "incident.respond" }} />
 * <ExplainAccessLink
 *   target={{ objectType: "catalog.system", objectId: system.id, action: "manage" }}
 *   subject={system.name}
 * />
 * ```
 */
export const ExplainAccessLink: React.FC<ExplainAccessLinkProps> = ({
  target,
  principal,
  children,
  subject,
  className,
}) => {
  const authApi = useApi(authApiRef);
  const session = authApi.useSession();
  const [open, setOpen] = useState(false);
  const userId = session.data?.user?.id;
  const resolved: ExplainPrincipal | undefined =
    principal ?? (userId ? { type: "user", id: userId } : undefined);
  if (!resolved) return null;
  return (
    <>
      <Button
        type="button"
        variant="link"
        size="sm"
        className={className ?? "h-auto p-0 text-xs"}
        onClick={() => setOpen(true)}
      >
        <HelpCircle className="mr-1 h-3 w-3" aria-hidden />
        {children ?? "Why can't I?"}
      </Button>
      <ExplainAccessDialog
        open={open}
        onOpenChange={setOpen}
        input={{ principal: resolved, target }}
        subject={subject}
        self={principal === undefined}
      />
    </>
  );
};

export interface ExplainAccessDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  input: ExplainAccessInput;
  subject?: string;
  /** The principal is the signed-in caller ("you"). */
  self?: boolean;
}

/** The dialog behind {@link ExplainAccessLink}; usable on its own. */
export const ExplainAccessDialog: React.FC<ExplainAccessDialogProps> = ({
  open,
  onOpenChange,
  input,
  subject,
  self = false,
}) => {
  const authClient = usePluginClient(AuthApi);
  const query = authClient.explainAccess.useGatedQuery(input, { enabled: open });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {self ? "Why can't I do this?" : "Why this access?"}
          </DialogTitle>
          <DialogDescription>
            {describeTarget({
              target: input.target,
              capabilityTitle: subject,
              objectName: subject,
            })}
          </DialogDescription>
        </DialogHeader>
        {query.state === "error" ? (
          <QueryErrorState
            compact
            error={query.error}
            resource="the answer"
            onRetry={() => void query.refetch()}
          />
        ) : query.state === "denied" ? (
          <p className="text-sm text-muted-foreground">
            You cannot check this access.
          </p>
        ) : query.state === "ready" ? (
          <ExplainResultView
            model={buildCheckerResultModel({ output: query.data })}
          />
        ) : (
          <Spinner label="Checking..." />
        )}
      </DialogContent>
    </Dialog>
  );
};
