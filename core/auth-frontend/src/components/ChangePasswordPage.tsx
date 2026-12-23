import React, { useState, useEffect } from "react";
import { useNavigate } from "react-router";
import { Lock, CheckCircle, AlertCircle, Key } from "lucide-react";
import { passwordSchema } from "@checkstack/auth-common";
import {
  Button,
  Label,
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
  Alert,
  AlertIcon,
  AlertContent,
  AlertTitle,
  AlertDescription,
  Checkbox,
  FormError,
  BackLink,
  useFormErrors,
} from "@checkstack/ui";
import { getAuthClientLazy } from "../lib/auth-client";
import { userFacingErrorText } from "@checkstack/common";
import { PasswordField } from "./PasswordField";

export const ChangePasswordPage = () => {
  const navigate = useNavigate();

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [revokeOtherSessions, setRevokeOtherSessions] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();
  const [success, setSuccess] = useState(false);
  const [validationErrors, setValidationErrors] = useState<string[]>([]);
  const authClient = getAuthClientLazy();

  // Validate new password on change
  useEffect(() => {
    if (newPassword) {
      const result = passwordSchema.safeParse(newPassword);
      if (result.success) {
        setValidationErrors([]);
      } else {
        setValidationErrors(result.error.issues.map((issue) => issue.message));
      }
    } else {
      setValidationErrors([]);
    }
  }, [newPassword]);

  const formErrors = useFormErrors();
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(undefined);

    // Frontend validation
    if (newPassword !== confirmPassword) {
      setError("New passwords do not match");
      return;
    }

    const result = passwordSchema.safeParse(newPassword);
    if (!result.success) {
      setError(result.error.issues[0].message);
      return;
    }

    setLoading(true);
    try {
      const response = await authClient.changePassword({
        currentPassword,
        newPassword,
        revokeOtherSessions,
      });

      if (response.error) {
        setError(
          userFacingErrorText({ error: response.error, fallback: "Could not change the password." }),
        );
      } else {
        setSuccess(true);
      }
    } catch (error_) {
      setError(
        userFacingErrorText({ error: error_, fallback: "Could not change the password." })
      );
    } finally {
      setLoading(false);
    }
  };

  // Success state
  if (success) {
    return (
      <div className="min-h-[80dvh] flex items-center justify-center">
        <Card className="w-full max-w-md">
          <CardHeader className="space-y-1 text-center">
            <div className="mx-auto w-12 h-12 rounded-lg bg-surface-inset flex items-center justify-center mb-2">
              <CheckCircle className="h-6 w-6 text-primary" />
            </div>
            <CardTitle className="text-2xl font-bold">
              Password changed
            </CardTitle>
            <CardDescription>
              Your password has been updated.
              {revokeOtherSessions &&
                " All other sessions have been signed out."}
            </CardDescription>
          </CardHeader>
          <CardFooter>
            <Button className="w-full" onClick={() => navigate("/")}>
              Go to Home
            </Button>
          </CardFooter>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-[80dvh] flex items-center justify-center">
      <Card className="w-full max-w-md">
        <CardHeader className="space-y-1">
          <CardTitle className="text-2xl font-bold">Change password</CardTitle>
          <CardDescription>
            Enter your current password and choose a new password.
          </CardDescription>
        </CardHeader>
        <form {...formErrors.formProps({ onSubmit: handleSubmit })}>
          <CardContent className="space-y-4">
            {error && (
              <Alert tone="danger">
                <AlertIcon>
                  <AlertCircle className="h-4 w-4" />
                </AlertIcon>
                <AlertContent>
                  <AlertTitle>Error</AlertTitle>
                  <AlertDescription>{error}</AlertDescription>
                </AlertContent>
              </Alert>
            )}

            <div className="space-y-2">
              <Label htmlFor="currentPassword">Current password</Label>
              <PasswordField
                leadingIcon={<Key />}
                id="currentPassword"
                placeholder="Enter current password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                required
                autoFocus
              />
              <FormError>{formErrors.errorOf("currentPassword")}</FormError>
            </div>

            <div className="space-y-2">
              <Label htmlFor="newPassword">New password</Label>
              <PasswordField
                leadingIcon={<Lock />}
                id="newPassword"
                placeholder="Enter new password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
              />
              <FormError>{formErrors.errorOf("newPassword")}</FormError>
              {validationErrors.length > 0 && (
                <ul className="text-sm text-muted-foreground list-disc pl-5 space-y-1">
                  {validationErrors.map((validationError, i) => (
                    <li key={i} className="text-destructive">
                      {validationError}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="confirmPassword">Confirm new password</Label>
              <PasswordField
                leadingIcon={<Lock />}
                id="confirmPassword"
                placeholder="Confirm new password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
              />
              <FormError>{formErrors.errorOf("confirmPassword")}</FormError>
              {confirmPassword && newPassword !== confirmPassword && (
                <FormError>The passwords do not match.</FormError>
              )}
            </div>

            <div className="text-xs text-muted-foreground">
              Password must be at least 8 characters and contain:
              <ul className="list-disc pl-5 mt-1">
                <li>At least one uppercase letter</li>
                <li>At least one lowercase letter</li>
                <li>At least one number</li>
              </ul>
            </div>

            <div className="flex items-center space-x-2">
              <Checkbox
                id="revokeOtherSessions"
                checked={revokeOtherSessions}
                onCheckedChange={(checked) =>
                  setRevokeOtherSessions(checked === true)
                }
              />
              <Label
                htmlFor="revokeOtherSessions"
                className="text-sm font-normal"
              >
                Sign out of all other sessions
              </Label>
            </div>
          </CardContent>
          <CardFooter className="flex flex-col gap-4">
            <Button
              type="submit"
              className="w-full"
              disabled={
                loading ||
                validationErrors.length > 0 ||
                newPassword !== confirmPassword ||
                !currentPassword
              }
            >
              {loading ? "Changing..." : "Change password"}
            </Button>
            <BackLink onClick={() => navigate(-1)} className="self-center">
              Go back
            </BackLink>
          </CardFooter>
        </form>
      </Card>
    </div>
  );
};
