import React from "react";
import { StatusPill } from "@checkstack/ui";
import { emailVerificationState } from "./sign-in-methods.logic";

const LABEL = {
  verified: "Verified",
  unverified: "Not verified",
  placeholder: "No email from directory",
} as const;

const STATUS = {
  verified: "up",
  unverified: "degraded",
  placeholder: "neutral",
} as const;

/** Whether an email address is verified, as a compact status chip. */
export const EmailVerifiedPill: React.FC<{
  emailVerified: boolean;
  emailIsPlaceholder: boolean;
}> = ({ emailVerified, emailIsPlaceholder }) => {
  const state = emailVerificationState({ emailVerified, emailIsPlaceholder });
  return (
    <StatusPill status={STATUS[state]} size="sm">
      {LABEL[state]}
    </StatusPill>
  );
};
