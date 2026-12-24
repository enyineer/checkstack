import React, { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { CircleAlert, CircleCheck } from "lucide-react";
import { AuthApi, authRoutes } from "@checkstack/auth-common";
import { resolveRoute, userFacingErrorText } from "@checkstack/common";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import {
  BackLink,
  Button,
  CardContent,
  CardFooter,
  useFormErrors,
} from "@checkstack/ui";
import { getAuthClientLazy } from "../lib/auth-client";
import { AuthCardHeader } from "./AuthCardHeader";
import {
  AuthCardLoading,
  AuthFailure,
  AuthLandingCard,
  AuthMessageCard,
} from "./AuthLandingCard";
import { NewPasswordFields, useNewPassword } from "./NewPasswordFields";
import { isDeadResetLink } from "./auth-failure.logic";

export const ResetPasswordPage = () => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const tokenInAddress = searchParams.get("token");
  // The token is as good as a password until it is used. Keep it in memory and
  // take it out of the address, so it is not in the history, in a screenshot
  // or in a link somebody copies.
  const [token, setToken] = useState(tokenInAddress);
  useEffect(() => {
    if (tokenInAddress === null) return;
    setToken(tokenInAddress);
    navigate(resolveRoute(authRoutes.routes.resetPassword), { replace: true });
  }, [tokenInAddress, navigate]);

  const password = useNewPassword({ confirmId: "confirmPassword" });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();
  const [linkUsedUp, setLinkUsedUp] = useState(false);
  const [success, setSuccess] = useState(false);
  const authClient = getAuthClientLazy();
  const authApiClient = usePluginClient(AuthApi);

  // Pre-validate token on load so users see invalid/expired errors before
  // entering a password. Token entropy is high enough that exposing validity
  // does not enable enumeration.
  // A failed pre-check falls back to the form: the reset call itself
  // validates the token again and reports an invalid one.
  const tokenRead = authApiClient.validateResetToken.useGatedQuery(
    { token: token ?? "" },
    { enabled: Boolean(token) && !success },
  );
  const tokenValidation = readyData(tokenRead);

  const formErrors = useFormErrors();
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || !password.check()) return;
    setError(undefined);
    setLoading(true);
    try {
      const response = await authClient.resetPassword({
        newPassword: password.password,
        token,
      });
      if (!response.error) {
        setSuccess(true);
      } else if (isDeadResetLink({ error: response.error })) {
        setLinkUsedUp(true);
      } else {
        setError(
          userFacingErrorText({ error: response.error, fallback: "Could not reset the password." }),
        );
      }
    } catch (error_) {
      setError(
        userFacingErrorText({ error: error_, fallback: "Could not reset the password." }),
      );
    } finally {
      setLoading(false);
    }
  };

  const backToSignIn = (
    <BackLink asChild className="self-center">
      <Link to={resolveRoute(authRoutes.routes.login)}>Back to sign in</Link>
    </BackLink>
  );

  if (success) {
    return (
      <AuthMessageCard
        icon={<CircleCheck className="h-5 w-5 text-success" />}
        title="Password reset"
        description="Sign in with your new password to continue."
        action={
          <Button className="w-full" asChild>
            <Link to={resolveRoute(authRoutes.routes.login)}>Go to sign in</Link>
          </Button>
        }
      />
    );
  }

  // No token, expired, or invalid - show error before user types a password.
  if (!token || linkUsedUp || tokenValidation?.valid === false) {
    const expired = tokenValidation?.valid === false && tokenValidation.reason === "expired";
    return (
      <AuthMessageCard
        icon={<CircleAlert className="h-5 w-5 text-destructive" />}
        title={expired ? "This link has expired" : "This link does not work"}
        description={
          expired
            ? "A reset link works for one hour. Request a new one."
            : "It was already used or is not complete. Open it from the email again, or request a new one."
        }
        action={
          <Button className="w-full" asChild>
            <Link to={resolveRoute(authRoutes.routes.forgotPassword)}>
              Request a new link
            </Link>
          </Button>
        }
        secondaryAction={backToSignIn}
      />
    );
  }

  // Not the form yet: it would flash before a dead link is known.
  if (tokenRead.state === "loading") return <AuthCardLoading />;

  return (
    <AuthLandingCard>
      <AuthCardHeader
        title="Reset password"
        description="Choose a new password for your account."
      />
      <form
        onSubmitCapture={password.attempt}
        {...formErrors.formProps({ onSubmit: (e) => void handleSubmit(e) })}
      >
        <CardContent className="grid gap-4">
          {error && <AuthFailure>{error}</AuthFailure>}
          <NewPasswordFields
            field={password}
            label="New password"
            confirmLabel="Confirm new password"
            errorOf={formErrors.errorOf}
            autoFocus
          />
        </CardContent>
        <CardFooter className="flex flex-col gap-4">
          <Button type="submit" className="w-full" disabled={loading}>
            {loading ? "Resetting..." : "Reset password"}
          </Button>
          {backToSignIn}
        </CardFooter>
      </form>
    </AuthLandingCard>
  );
};
