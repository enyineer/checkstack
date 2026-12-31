import React from "react";
import type { ExplanationText as Text } from "@checkstack/automation-common";
import { DateTimeText } from "@checkstack/ui";

/** Text of an explanation, with its moments in the reader's time zone. */
export const ExplanationText: React.FC<{ text: Text }> = ({ text }) =>
  typeof text === "string" ? (
    <>{text}</>
  ) : (
    <>
      {text.map((part, index) =>
        typeof part === "string" ? (
          <React.Fragment key={index}>{part}</React.Fragment>
        ) : (
          <DateTimeText key={index} value={part.time} mode="datetime" />
        ),
      )}
    </>
  );
