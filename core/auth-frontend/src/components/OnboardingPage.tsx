import React, { useState, useEffect } from "react";
import { Link, useNavigate } from "react-router";
import { CircleCheck, Mail, User } from "lucide-react";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import { AuthApi, authRoutes } from "@checkstack/auth-common";
import { resolveRoute, userFacingErrorText } from "@checkstack/common";
import {
  Button,
  CardContent,
  CardFooter,
  FormRow,
  Input,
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

/**
 * Where the first setup is. The read "is a first administrator needed?" turns
 * to "no" as soon as our own request succeeded, so only `form` may take it as
 * "somebody else is done, go to sign in" (that showed a sign-in form for
 * seconds to the person who had just created their account).
 */
type SetupStep = "form" | "creating" | "opening" | "sign-in";

export const OnboardingPage = () => {
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const password = useNewPassword({ confirmId: "confirmPassword" });
  const [step, setStep] = useState<SetupStep>("form");
  const [error, setError] = useState<string>();

  const authClient = usePluginClient(AuthApi);
  const completeOnboardingMutation =
    authClient.completeOnboarding.useMutation();
  const betterAuthClient = getAuthClientLazy();

  const onboardingRead = authClient.getOnboardingStatus.useGatedQuery({});
  const onboardingStatus = readyData(onboardingRead);
  const doneByOthers = onboardingStatus?.needsOnboarding === false;

  const leaving = doneByOthers && step === "form" && error === undefined;

  // Somebody opens this page of an installation that is already set up.
  useEffect(() => {
    if (leaving) navigate(resolveRoute(authRoutes.routes.login), { replace: true });
  }, [leaving, navigate]);

  const formErrors = useFormErrors();
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password.check()) return;
    setError(undefined);
    setStep("creating");
    try {
      await completeOnboardingMutation.mutateAsync({
        name,
        email,
        password: password.password,
      });
    } catch (error_) {
      setError(
        userFacingErrorText({ error: error_, fallback: "Could not finish the setup." }),
      );
      setStep("form");
      // The answer may have got lost after the account was created, or somebody
      // else was faster: ask again, so this does not stay a form that can only fail.
      void onboardingRead.refetch();
      return;
    }
    // The account exists. From here on the form must never come back.
    try {
      const signedIn = await betterAuthClient.signIn.email({
        email,
        password: password.password,
      });
      if (signedIn.error) {
        setStep("sign-in");
        return;
      }
      setStep("opening");
      // A full page load: the whole app starts with the new session. This card
      // stays until the browser shows it.
      globalThis.location.href = "/";
    } catch {
      setStep("sign-in");
    }
  };

  // No form while leaving: it could only be refused.
  if (onboardingRead.state === "loading" || leaving) return <AuthCardLoading />;

  if (step === "opening") {
    return (
      <AuthLandingCard>
        <AuthCardHeader
          icon={<CircleCheck className="h-5 w-5 text-success" />}
          title="Your account is ready"
          description="Opening Checkstack..."
        />
      </AuthLandingCard>
    );
  }

  const signInButton = (
    <Button className="w-full" asChild>
      <Link to={resolveRoute(authRoutes.routes.login)}>Sign in</Link>
    </Button>
  );
  if (step === "sign-in") {
    return (
      <AuthMessageCard
        icon={<CircleCheck className="h-5 w-5 text-success" />}
        title="Your account is ready"
        description="Sign in to continue."
        action={signInButton}
      />
    );
  }
  if (doneByOthers && step === "form" && error !== undefined) {
    return (
      <AuthMessageCard
        title="Checkstack is already set up"
        description="The first administrator account exists. Sign in to continue."
        action={signInButton}
      />
    );
  }

  const creating = step === "creating";
  return (
    <AuthLandingCard>
      <AuthCardHeader
        title="Welcome to Checkstack"
        description="Create your administrator account to get started."
      />
      <form
        onSubmitCapture={password.attempt}
        {...formErrors.formProps({ onSubmit: (e) => void handleSubmit(e) })}
      >
        <CardContent className="grid gap-4">
          {error && <AuthFailure>{error}</AuthFailure>}
          <FormRow label="Name" htmlFor="name" error={formErrors.errorOf("name")}>
            <Input
              leadingIcon={<User />}
              id="name"
              type="text"
              autoComplete="name"
              placeholder="Your name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              autoFocus
            />
          </FormRow>
          <FormRow label="Email" htmlFor="email" error={formErrors.errorOf("email")}>
            <Input
              leadingIcon={<Mail />}
              id="email"
              type="email"
              autoComplete="email"
              placeholder="name@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </FormRow>
          <NewPasswordFields field={password} errorOf={formErrors.errorOf} />
        </CardContent>
        <CardFooter>
          <Button type="submit" className="w-full" disabled={creating}>
            {creating ? "Creating your account..." : "Complete setup"}
          </Button>
        </CardFooter>
      </form>
    </AuthLandingCard>
  );
};
