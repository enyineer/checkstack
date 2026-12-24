import React, { useState } from "react";
import { Link } from "react-router";
import { Mail, User } from "lucide-react";
import { readyData, useApi, usePluginClient } from "@checkstack/frontend-api";
import { authApiRef } from "../api";
import { AuthApi, authRoutes } from "@checkstack/auth-common";
import { resolveRoute, userFacingErrorText } from "@checkstack/common";
import {
  Button,
  CardContent,
  CardFooter,
  FormRow,
  Input,
  QueryErrorState,
  cn,
  linkClass,
  useFormErrors,
} from "@checkstack/ui";
import { useEnabledStrategies } from "../hooks/useEnabledStrategies";
import { SocialProviderButton } from "./SocialProviderButton";
import { getAuthClientLazy } from "../lib/auth-client";
import { oauthStrategies, splitStrategies } from "./sign-in-flow.logic";
import { AuthCardHeader } from "./AuthCardHeader";
import {
  AuthCardLoading,
  AuthFailure,
  AuthLandingCard,
  AuthMessageCard,
} from "./AuthLandingCard";
import { NewPasswordFields, useNewPassword } from "./NewPasswordFields";
import { signUpFailureText } from "./auth-failure.logic";

export const RegisterPage = () => {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const password = useNewPassword();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();

  const authApi = useApi(authApiRef);
  const authClient = usePluginClient(AuthApi);
  const {
    strategies,
    loading: strategiesLoading,
    error: strategiesError,
    retry: retryStrategies,
  } = useEnabledStrategies();
  const authBetterClient = getAuthClientLazy();

  // Query: Registration status
  // A failed read is reported below, never taken as "open" or "closed".
  const registrationRead = authClient.getRegistrationStatus.useGatedQuery({});
  const registrationAllowed =
    readyData(registrationRead)?.allowRegistration ?? true;

  const formErrors = useFormErrors();
  const handleCredentialRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password.check()) return;
    setLoading(true);
    setError(undefined);
    let failure: unknown;
    try {
      const signUp = await authBetterClient.signUp.email({
        name,
        email,
        password: password.password,
      });
      failure = signUp.error ?? undefined;
    } catch (error_) {
      failure = error_;
    }
    if (failure === undefined) {
      // A full page load, so the whole app starts with the new session. The
      // button stays busy until the browser has left this page.
      globalThis.location.href = "/";
      return;
    }
    setError(signUpFailureText({ error: failure }));
    setLoading(false);
  };

  const handleSocialRegister = async (provider: string) => {
    setError(undefined);
    try {
      // Navigation will happen automatically after OAuth redirect
      await authApi.signInWithSocial(provider);
    } catch (error_) {
      setError(
        userFacingErrorText({ error: error_, fallback: "Could not start the sign-up. Try again." }),
      );
    }
  };

  const { password: credentialStrategy } = splitStrategies({ strategies });
  const socialStrategies = oauthStrategies({ strategies });
  const hasCredential = !!credentialStrategy;
  const hasSocial = socialStrategies.length > 0;

  if (strategiesLoading || registrationRead.state === "loading") {
    return <AuthCardLoading />;
  }

  const toSignIn = (
    <Button className="w-full" asChild>
      <Link to={resolveRoute(authRoutes.routes.login)}>Go to sign in</Link>
    </Button>
  );

  if (!registrationAllowed) {
    return (
      <AuthMessageCard
        title="Sign-up is closed"
        description="Only an administrator can create accounts here. Ask one if you need access. If you already have an account, sign in."
        action={toSignIn}
      />
    );
  }

  // The sign-in methods or the registration status could not be read: never
  // claim none are enabled (or that registration is closed).
  const loadError =
    strategiesError ??
    (registrationRead.state === "error" ? registrationRead.error : undefined);
  if (loadError) {
    return (
      <AuthLandingCard>
        <AuthCardHeader title="Sign up" />
        <CardContent>
          <QueryErrorState
            error={loadError}
            onRetry={() => {
              if (strategiesError) retryStrategies();
              if (registrationRead.state === "error") void registrationRead.refetch();
            }}
            resource="the sign-up options"
          />
        </CardContent>
      </AuthLandingCard>
    );
  }

  if (strategies.length === 0) {
    return (
      <AuthMessageCard
        title="Nobody can sign up right now"
        description="Every sign-in method is turned off. Ask an administrator to turn one on."
        action={
          <Button className="w-full" onClick={retryStrategies}>
            Check again
          </Button>
        }
      />
    );
  }

  if (!strategies.some((strategy) => strategy.requiresManualRegistration)) {
    return (
      <AuthMessageCard
        title="You do not need to sign up"
        description="Your account is created when you sign in for the first time."
        action={toSignIn}
      />
    );
  }

  return (
    <AuthLandingCard>
      <AuthCardHeader
        title="Sign up"
        description={
          hasCredential && hasSocial
            ? "Choose how you want to sign up."
            : hasCredential
              ? "Enter your details to create your account."
              : "Continue to create your account."
        }
      />
      <CardContent>
        <div className="space-y-4">
          {error && <AuthFailure>{error}</AuthFailure>}
          {hasCredential && (
            <form
              className="grid gap-4"
              onSubmitCapture={password.attempt}
              {...formErrors.formProps({ onSubmit: (e) => void handleCredentialRegister(e) })}
            >
              <FormRow label="Name" htmlFor="name" error={formErrors.errorOf("name")}>
                <Input
                  leadingIcon={<User />}
                  id="name"
                  placeholder="Your name"
                  type="text"
                  autoComplete="name"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </FormRow>
              <FormRow label="Email" htmlFor="email" error={formErrors.errorOf("email")}>
                <Input
                  leadingIcon={<Mail />}
                  id="email"
                  placeholder="name@example.com"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </FormRow>
              <NewPasswordFields field={password} errorOf={formErrors.errorOf} />
              <Button type="submit" className="w-full" disabled={loading}>
                {loading ? "Creating your account..." : "Create account"}
              </Button>
            </form>
          )}

          {hasCredential && hasSocial && (
            <div className="relative">
              <div className="absolute inset-0 flex items-center">
                <span className="w-full border-t border-border" />
              </div>
              <div className="relative flex justify-center text-xs">
                <span className="bg-card px-2 text-muted-foreground">
                  Or continue with
                </span>
              </div>
            </div>
          )}

          {hasSocial && (
            <div className="space-y-2">
              {socialStrategies.map((strategy) => (
                <SocialProviderButton
                  key={strategy.id}
                  label={strategy.label}
                  icon={strategy.icon}
                  onClick={() => void handleSocialRegister(strategy.id)}
                />
              ))}
            </div>
          )}
        </div>
      </CardContent>
      <CardFooter className="mt-4 flex justify-center border-t border-border pt-4">
        <div className="text-sm">
          Already have an account?{" "}
          <Link
            to={resolveRoute(authRoutes.routes.login)}
            className={cn(linkClass, "font-medium")}
          >
            Sign in
          </Link>
        </div>
      </CardFooter>
    </AuthLandingCard>
  );
};
