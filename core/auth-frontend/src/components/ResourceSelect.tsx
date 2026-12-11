import React from "react";
import { AuthApi } from "@checkstack/auth-common";
import type { ResourceType } from "@checkstack/common";
import { usePluginClient } from "@checkstack/frontend-api";
import { ResourcePicker } from "@checkstack/ui";

import { resourceNoun } from "./ResourceField.logic";

interface ResourceSelectBaseProps {
  /** The branded resource type (`fooResource.type`). */
  resourceType: ResourceType;
  /** What the signed-in user must be able to do with an offered resource. */
  action: "read" | "manage";
  id?: string;
  /** Singular noun for the placeholder and empty state; derived from the type by default. */
  noun?: string;
  placeholder?: string;
  disabled?: boolean;
  invalid?: boolean;
  "aria-describedby"?: string;
  onBlur?: () => void;
}

export interface ResourceSelectSingleProps extends ResourceSelectBaseProps {
  multiple?: false;
  value: string | undefined;
  onChange: (next: string | undefined) => void;
}

export interface ResourceSelectMultipleProps extends ResourceSelectBaseProps {
  multiple: true;
  value: readonly string[];
  onChange: (next: string[]) => void;
}

export type ResourceSelectProps = ResourceSelectSingleProps | ResourceSelectMultipleProps;

/**
 * A searchable picker over the resources of one type that the signed-in user
 * may `read` or `manage`, served by `auth.pickResources` (caller-scoped,
 * server-side search, paged). An existing selection the user can no longer
 * see stays visible as "No longer accessible". It is the hand-built-form twin
 * of a `field.resource` field in a `SchemaForm`.
 */
export const ResourceSelect: React.FC<ResourceSelectProps> = (props) => {
  const { resourceType, action, noun, ...rest } = props;
  const client = usePluginClient(AuthApi);
  // The picker re-runs its lookups when these callbacks change, so they are
  // keyed on the type and action only; the client is read through a ref.
  const clientRef = React.useRef(client);
  clientRef.current = client;

  const search = React.useCallback(
    async ({ query, offset }: { query: string; offset: number }) => {
      const page = await clientRef.current.pickResources.call({
        resourceType,
        action,
        query,
        offset,
        limit: 20,
      });
      return { items: page.items, hasMore: page.hasMore };
    },
    [resourceType, action],
  );
  const resolveSelected = React.useCallback(
    async (ids: string[]) => {
      const page = await clientRef.current.pickResources.call({
        resourceType,
        action,
        limit: 1,
        selectedIds: ids,
      });
      return page.selected;
    },
    [resourceType, action],
  );

  const shared = {
    id: rest.id,
    noun: noun ?? resourceNoun(resourceType),
    placeholder: rest.placeholder,
    disabled: rest.disabled,
    invalid: rest.invalid,
    "aria-describedby": rest["aria-describedby"],
    onBlur: rest.onBlur,
    search,
    resolveSelected,
  };

  if (props.multiple) {
    const { onChange } = props;
    return (
      <ResourcePicker
        {...shared}
        multiple
        value={props.value}
        onChange={(next) => onChange(Array.isArray(next) ? next : [])}
      />
    );
  }
  const { onChange } = props;
  return (
    <ResourcePicker
      {...shared}
      value={props.value ?? ""}
      onChange={(next) =>
        onChange(typeof next === "string" && next.length > 0 ? next : undefined)
      }
    />
  );
};
