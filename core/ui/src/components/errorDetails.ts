import React from "react";
import { createRegisteredContext } from "../utils/registered-context";

/**
 * Whether the people looking at this part of the app may read the raw text of a
 * failure. Closed by default, so a public page can never leak one: the shell
 * opens it for signed-in people.
 */
const ErrorDetailsContext = createRegisteredContext<boolean>(
  "ui.ErrorDetailsContext",
  false,
);

/**
 * Opens (`show`) or closes the raw error text for everything below. The app
 * shell opens it for signed-in people. A public page that can also be opened
 * inside the app closes it again: `<ErrorDetailsProvider show={false}>`.
 */
export function ErrorDetailsProvider({
  show,
  children,
}: {
  show: boolean;
  children: React.ReactNode;
}): React.ReactElement {
  return React.createElement(ErrorDetailsContext.Provider, { value: show }, children);
}

/** Whether raw error text may be shown here (see {@link ErrorDetailsProvider}). */
export function useShowErrorDetails(): boolean {
  return React.useContext(ErrorDetailsContext);
}
