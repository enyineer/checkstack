import { createRegisteredContext } from "./registered-context";
import { useCallback, useContext, type ReactNode } from "react";
import {
  resolveText,
  type MessageRef,
  type StoredText,
  type Text,
} from "@checkstack/common";
import { fillTextParams } from "@checkstack/common/host";

/** Turns a `Text` (plain string or message ref) into the string to show. */
export type TextResolver = (text: Text) => string;

const TextResolverContext = createRegisteredContext<TextResolver>(
  "frontend-api.TextResolverContext",
  resolveText);

/**
 * Supplies the resolver every `useText()` call uses. The host needs no
 * provider in 1.0 (the default is the English-only `resolveText`); a
 * translation layer wraps the app in one after 1.0 without any type change.
 */
export function TextResolverProvider({
  resolver,
  children,
}: {
  resolver: TextResolver;
  children: ReactNode;
}): ReactNode {
  return (
    <TextResolverContext.Provider value={resolver}>
      {children}
    </TextResolverContext.Provider>
  );
}

/**
 * The resolver for definition labels and stored texts (`ia.label`, capability titles, strategy
 * names, ...). Call it wherever a `Text` is rendered, sorted or searched:
 *
 * ```tsx
 * const t = useText();
 * return <span>{t(messages.stations)}</span>;
 * ```
 */
export function useText(): (text: Text | StoredText) => string {
  const resolver = useContext(TextResolverContext);
  return useCallback(
    (text: Text | StoredText): string => {
      if (typeof text === "string") return resolver(text);
      const params = (text as StoredText).params;
      if (params === undefined) return resolver(text as MessageRef);
      // A stored text: the key goes through the translation provider, then
      // the stored parameters are filled into whatever it returned.
      return fillTextParams({
        template: resolver({ key: text.key, default: text.default } as MessageRef),
        params,
      });
    },
    [resolver],
  );
}
