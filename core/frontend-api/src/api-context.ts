import { sharedState } from "@checkstack/common";
import { createRegisteredContext } from "./registered-context";
import React, { useContext, ReactNode } from "react";
import { ApiRef } from "./api-ref";

export type ApiRegistry = Map<string, unknown>;

const ApiContext = createRegisteredContext<ApiRegistry | undefined>(
  "frontend-api.ApiContext",
  undefined);

export class ApiRegistryBuilder {
  private registry: ApiRegistry = new Map();

  register<T>(ref: ApiRef<T>, impl: T) {
    this.registry.set(ref.id, impl);
    return this;
  }

  registerFactory<T>(ref: ApiRef<T>, factory: (registry: ApiRegistry) => T) {
    const impl = factory(this.registry);
    this.registry.set(ref.id, impl);
    return this;
  }

  build() {
    return this.registry;
  }
}

const placeholderApis = sharedState({
  key: "frontend-api.placeholderApis",
  create: () => new WeakSet<object>(),
});

/**
 * Marks a host default as a PLACEHOLDER: a hook-free stand-in the shell
 * registers before the plugin that provides the real implementation loads.
 * The real implementation calls hooks the placeholder does not, so a
 * component that calls `useApi(ref).useX()` across the swap would see a
 * different hook count and crash ("change in the order of Hooks").
 * {@link PlaceholderApiBoundary} remounts everything below it when a
 * placeholder is replaced, so no component ever renders across the swap.
 */
export function placeholderApi<T extends object>(impl: T): T {
  placeholderApis.add(impl);
  return impl;
}

/** Whether `impl` was registered through {@link placeholderApi}. */
export function isPlaceholderApi(impl: unknown): boolean {
  return typeof impl === "object" && impl !== null && placeholderApis.has(impl);
}

/**
 * The ids of the APIs that are still placeholders, as one stable string. It
 * changes exactly when a placeholder is replaced by (or falls back to) a real
 * implementation, and NOT when the registry is merely rebuilt with another
 * instance of the same implementation.
 */
export function placeholderApiKey({
  registry,
}: {
  registry: ApiRegistry;
}): string {
  const ids: string[] = [];
  for (const [id, impl] of registry) {
    if (isPlaceholderApi(impl)) ids.push(id);
  }
  return ids.toSorted().join("|");
}

/**
 * Remounts its children when a placeholder API is swapped for its real
 * implementation (see {@link placeholderApi}). The app shell wraps every
 * route in it, so `useApi(accessApiRef).useGatePrincipal()` and friends are
 * safe anywhere below without a per-component `key`.
 */
export const PlaceholderApiBoundary = ({
  children,
}: {
  children: ReactNode;
}) => {
  const registry = useContext(ApiContext);
  const key = registry ? placeholderApiKey({ registry }) : "";
  return React.createElement(React.Fragment, { key }, children);
};

export const ApiProvider = ({
  registry,
  children,
}: {
  registry: ApiRegistry;
  children: ReactNode;
}) => {
  return React.createElement(
    ApiContext.Provider,
    { value: registry },
    children
  );
};

/**
 * Like {@link useApi}, but `undefined` outside an `ApiProvider` or when the
 * API is not registered. For shared components (a form in `@checkstack/ui`)
 * that use an API when the app provides one and degrade without it (stories,
 * isolated tests).
 */
export function useOptionalApi<T>(ref: ApiRef<T>): T | undefined {
  const registry = useContext(ApiContext);
  return registry?.get(ref.id) as T | undefined;
}

export function useApi<T>(ref: ApiRef<T>): T {
  const registry = useContext(ApiContext);
  if (!registry) {
    throw new Error("useApi must be used within an ApiProvider");
  }

  const output = registry.get(ref.id);
  if (!output) {
    throw new Error(`No implementation found for API '${ref.id}'`);
  }

  return output as T;
}
