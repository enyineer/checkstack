import React, { useState } from "react";
import { Link, useParams } from "react-router";
import { ShieldExclamationPoint, LogIn } from "lucide-react";
import {
  AuthApi,
  authRoutes,
  profileSettingsPage,
  signInPathReturningTo,
} from "@checkstack/auth-common";
import { resolveRoute } from "@checkstack/common";
import { readyData, useApi, usePluginClient } from "@checkstack/frontend-api";
import {
  Alert,
  AlertDescription,
  Button,
  CardContent,
  CardFooter,
  QueryErrorState,
  SettingsLink,
} from "@checkstack/ui";
import { authApiRef } from "../api";
import { notMeOutcomeText } from "./link-by-code.logic";
import { AuthCardHeader } from "./AuthCardHeader";
import { AuthLandingCard } from "./AuthLandingCard";

type NotMeOutcome = Parameters<typeof notMeOutcomeText>[0]["outcome"];

/** What happened to the request, and where to look when it was approved. */
const NotMeOutcomeText: React.FC<{ outcome: NotMeOutcome }> = ({ outcome }) => {
  const { text, checkMethods } = notMeOutcomeText({ outcome });
  return (
    <>
      {text}
      {checkMethods && (
        <>
          {" "}
          If that was not you, tell an administrator. You see what is connected
          to your account in{" "}
          <SettingsLink page={profileSettingsPage} section="sign-in-methods" />.
        </>
      )}
    </>
  );
};

/**
 * "This wasn't me": a link code message links here. The owner of the existing
 * account signs in with the method they already use and denies the request,
 * which also invalidates the code. Only the account the request targets can
 * see or report it.
 */
export const LinkRequestNotMePage: React.FC = () => {
  const { requestId = "" } = useParams();
  const authApi = useApi(authApiRef);
  const { data: session, isPending: sessionLoading } = authApi.useSession();
  const signedIn = !!session?.user;

  const authClient = usePluginClient(AuthApi);
  const requestRead = authClient.getMyLinkRequest.useGatedQuery(
    { requestId },
    { enabled: signedIn && requestId !== "" },
  );
  const request = readyData(requestRead);
  const reportMutation = authClient.reportLinkRequestNotMe.useMutation();
  const [result, setResult] = useState<NotMeOutcome | undefined>();

  const here = resolveRoute(authRoutes.routes.linkRequestNotMe, { requestId });

  const body = (): React.ReactNode => {
    if (sessionLoading || (signedIn && requestRead.state === "loading")) {
      return null;
    }
    if (!signedIn) {
      return (
        <p className="text-center text-sm text-muted-foreground">
          To block this request, sign in with the method you already use.
        </p>
      );
    }
    if (requestRead.state === "error") {
      // A failed read is not "this request does not exist".
      return (
        <QueryErrorState
          error={requestRead.error}
          onRetry={() => void requestRead.refetch()}
          resource="the link request"
        />
      );
    }
    if (!request) {
      return (
        <Alert tone="danger">
          <AlertDescription>
            This request does not exist or belongs to a different account.
            Make sure you are signed in as the account the message was sent to.
          </AlertDescription>
        </Alert>
      );
    }
    if (result) {
      return (
        <Alert tone="success">
          <AlertDescription>
            <NotMeOutcomeText outcome={result} />
          </AlertDescription>
        </Alert>
      );
    }
    return (
      <div className="space-y-2 text-sm">
        <p>
          Someone signing in with <strong>{request.providerName}</strong> as{" "}
          <strong>{request.assertedIdentity}</strong> asked to connect to your
          account.
        </p>
        {request.status === "pending" ? (
          <p className="text-muted-foreground">
            Blocking denies the request, makes any code that was sent useless
            and tells your administrators.
          </p>
        ) : (
          <p className="text-muted-foreground">
            <NotMeOutcomeText outcome={request.status === "denied" ? "already-denied" : "not-pending"} />
          </p>
        )}
      </div>
    );
  };

  const canReport =
    signedIn && !!request && request.status === "pending" && !result;

  return (
      <AuthLandingCard>
        <AuthCardHeader
          icon={<ShieldExclamationPoint className="h-5 w-5 text-warning" />}
          title="This wasn't me"
          description="Block a sign-in that tried to connect to your account."
        />
        <CardContent>{body()}</CardContent>
        <CardFooter className="flex gap-2 justify-center">
          {!signedIn && !sessionLoading && (
            <Button variant="primary" asChild>
              <Link to={signInPathReturningTo({ returnPath: here })}>
                <LogIn className="mr-2 h-4 w-4" />
                Sign in
              </Link>
            </Button>
          )}
          {signedIn && !canReport && requestRead.state !== "loading" && (
            <Button variant="secondary" asChild>
              <Link to="/">Go to Checkstack</Link>
            </Button>
          )}
          {canReport && (
            <Button
              variant="destructive"
              disabled={reportMutation.isPending}
              onClick={() =>
                reportMutation.mutate(
                  { requestId },
                  {
                    onSuccess: ({ outcome }) =>
                      setResult(outcome),
                  },
                )
              }
            >
              Block this sign-in
            </Button>
          )}
        </CardFooter>
      </AuthLandingCard>
  );
};
