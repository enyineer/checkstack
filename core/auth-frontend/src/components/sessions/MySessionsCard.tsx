import React, { useState } from "react";
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ConfirmationModal,
  toastError,
  useToast,
} from "@checkstack/ui";
import { LogOut, ShieldCheck } from "lucide-react";
import { usePluginClient } from "@checkstack/frontend-api";
import {
  AuthApi,
  authRoutes,
  type AccountSession,
} from "@checkstack/auth-common";
import { resolveRoute } from "@checkstack/common";
import { SessionList } from "./SessionList";
import { revokeConfirmationMessage } from "./sessions.logic";

/**
 * "Sessions & connected apps" on the profile page: every browser session and
 * OAuth / MCP client of the signed-in user, each revocable, plus "sign out of
 * all other sessions". Self-service procedures only (always scoped to the
 * caller), so no access gate beyond being signed in.
 */
export const MySessionsCard: React.FC = () => {
  const authClient = usePluginClient(AuthApi);
  const toast = useToast();
  const [pending, setPending] = useState<AccountSession>();
  const [confirmAll, setConfirmAll] = useState(false);

  const { data, isLoading } = authClient.listMySessions.useQuery({});

  const revokeMutation = authClient.revokeMySession.useMutation({
    onSuccess: (result, input) => {
      if (input.kind === "browser" && pending?.current) {
        // This browser's own session is gone: leave via a full reload so no
        // cached signed-in state survives.
        globalThis.location.assign(resolveRoute(authRoutes.routes.login));
        return;
      }
      toast.success(
        result.revoked ? "Access revoked" : "That sign-in had already ended",
      );
      setPending(undefined);
    },
    onError: (error) => {
      toastError(toast, "Failed to revoke access", error);
      setPending(undefined);
    },
  });

  const revokeAllMutation = authClient.revokeAllMyOtherSessions.useMutation({
    onSuccess: ({ revokedBrowserSessions, revokedOAuthClients }) => {
      toast.success(
        `Signed out of ${revokedBrowserSessions} other session(s) and ${revokedOAuthClients} app(s)`,
      );
      setConfirmAll(false);
    },
    onError: (error) => {
      toastError(toast, "Failed to sign out other sessions", error);
      setConfirmAll(false);
    },
  });

  const others = (data?.sessions ?? []).filter((s) => !s.current);

  return (
    <Card className="w-full max-w-2xl bg-card">
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <CardTitle className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5" />
              Sessions & connected apps
            </CardTitle>
            <CardDescription>
              Everywhere your account is signed in. Revoke anything you don't
              recognize.
            </CardDescription>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setConfirmAll(true)}
            disabled={others.length === 0 || revokeAllMutation.isPending}
          >
            <LogOut className="mr-2 h-4 w-4" />
            Sign out of all other sessions
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        <SessionList
          sessions={data?.sessions}
          isLoading={isLoading}
          onRevoke={setPending}
          revokingId={revokeMutation.isPending ? pending?.id : undefined}
        />
      </CardContent>

      <ConfirmationModal
        isOpen={!!pending && !revokeMutation.isPending}
        onClose={() => setPending(undefined)}
        onConfirm={() =>
          pending &&
          revokeMutation.mutate({ kind: pending.kind, id: pending.id })
        }
        title={
          pending?.current
            ? "Sign out of this browser?"
            : `Revoke ${pending?.label ?? "access"}?`
        }
        message={pending ? revokeConfirmationMessage({ session: pending }) : ""}
        confirmText={pending?.current ? "Sign out" : "Revoke"}
        variant="danger"
      />

      <ConfirmationModal
        isOpen={confirmAll}
        onClose={() => setConfirmAll(false)}
        onConfirm={() =>
          revokeAllMutation.mutate({ includeOAuthClients: true })
        }
        title="Sign out of all other sessions?"
        message="Every other browser session and every connected OAuth / MCP app is signed out immediately, including apps with offline access. This browser stays signed in."
        confirmText="Sign out everywhere else"
        variant="danger"
        isLoading={revokeAllMutation.isPending}
      />
    </Card>
  );
};
