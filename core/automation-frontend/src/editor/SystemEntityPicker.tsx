import React from "react";
import { Pencil, List } from "lucide-react";
import { AUTOMATION_STATE_ENTITY_OPTIONS_RESOLVER } from "@checkstack/automation-common";
import {
  Button,
  Input,
  normalizeOptionsResult,
  ResourcePicker,
  useFormOptionsResolvers,
  useLocalResourceSource,
} from "@checkstack/ui";
import {
  shouldStartManual,
  toEntityPickerItems,
  type EntityPickerItem,
} from "./system-entity-picker.logic";

export interface SystemEntityPickerProps {
  /** Current entity value — a catalog system id, or a free-form id / template. */
  value: string;
  onChange: (next: string) => void;
  disabled?: boolean;
}

/**
 * Live system picker for a `state` condition's `entity`, so an operator picks
 * from the registered systems instead of typing a raw id. The options come from
 * the resolver contributed under the platform-owned
 * {@link AUTOMATION_STATE_ENTITY_OPTIONS_RESOLVER} name (the catalog contributes
 * it), so the automation editor never imports the catalog domain.
 *
 * Keeps a manual-entry fallback: an id not present in the catalog (e.g. a
 * system that will exist at run time, or a `{{ … }}` template) must still
 * round-trip losslessly, so the picker switches to a plain text input when
 * the current value isn't a known system id, and an explicit toggle lets the
 * operator force manual entry. The value is always a bare string either way,
 * so the saved `definition` is unchanged.
 */
export const SystemEntityPicker: React.FC<SystemEntityPickerProps> = ({
  value,
  onChange,
  disabled,
}) => {
  const items = useStateEntityItems();
  const pickable = React.useMemo(
    () => items.map((item) => ({ id: item.id, name: item.label })),
    [items],
  );
  const source = useLocalResourceSource({ items: pickable });

  // Drop to manual entry for templates or ids that aren't (yet) in the
  // catalog so the value still round-trips; an explicit toggle also forces
  // it. A blank value defaults to the picker (the common case).
  const [manual, setManual] = React.useState(() =>
    shouldStartManual({
      value,
      knownSystemIds: new Set(items.map((item) => item.id)),
    }),
  );

  if (manual) {
    return (
      <div className="flex items-center gap-2">
        <Input
          className="font-mono text-xs"
          value={value}
          placeholder="e.g. payments-api or {{ trigger.payload.system }}"
          onChange={(event) => onChange(event.target.value)}
          disabled={disabled}
        />
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-8 w-8 shrink-0"
          onClick={() => setManual(false)}
          disabled={disabled}
          aria-label="Pick from catalog systems"
          title="Pick from catalog systems"
        >
          <List className="h-3.5 w-3.5" />
        </Button>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2">
      <div className="flex-1">
        <ResourcePicker
          value={value || undefined}
          onChange={(next) => onChange(typeof next === "string" ? next : "")}
          search={source.search}
          resolveSelected={source.resolveSelected}
          noun="system"
          placeholder="Pick a system"
          disabled={disabled}
          aria-label="System"
        />
      </div>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-8 w-8 shrink-0"
        onClick={() => setManual(true)}
        disabled={disabled}
        aria-label="Enter a system id or template manually"
        title="Enter a system id or template manually"
      >
        <Pencil className="h-3.5 w-3.5" />
      </Button>
    </div>
  );
};

/**
 * Loads the `state`-entity options from the contributed resolver. With no
 * contribution (no plugin owns state entities) the list stays empty and the
 * picker offers manual entry.
 */
function useStateEntityItems(): EntityPickerItem[] {
  // The form resolver proxy is stable; it waits briefly for the owning
  // plugin's contribution and rejects (-> manual entry) when there is none.
  const resolvers = useFormOptionsResolvers();
  const resolver = resolvers[AUTOMATION_STATE_ENTITY_OPTIONS_RESOLVER.id];
  const [items, setItems] = React.useState<EntityPickerItem[]>([]);

  React.useEffect(() => {
    let cancelled = false;
    resolver({})
      .then((result) => {
        if (!cancelled) {
          setItems(
            toEntityPickerItems({
              options: normalizeOptionsResult({ result }).items,
            }),
          );
        }
      })
      .catch(() => {
        if (!cancelled) setItems([]);
      });
    return () => {
      cancelled = true;
    };
  }, [resolver]);

  return items;
}
