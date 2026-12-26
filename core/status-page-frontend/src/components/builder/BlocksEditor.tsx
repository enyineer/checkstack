import React, { useState } from "react";
import { Link } from "react-router";
import { ArrowDown, ArrowUp, Plus } from "lucide-react";
import {
  Button,
  Card,
  DeleteIconButton,
  Disclosure,
  EmptyHint,
  FormRow,
  IconButton,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  cn,
  standaloneLinkClass,
} from "@checkstack/ui";
import { useSlotExtensions, useText } from "@checkstack/frontend-api";
import {
  StatusWidgetRendererSlot,
  type StatusPageBlock,
  type StatusPageScopeGroup,
  type StatusPageScopeSystem,
  type WidgetTypeDescriptor,
} from "@checkstack/status-page-common";
import { blockAnchor } from "../../pages/status-page-builder.logic";
import { blockSummary } from "../block-summary.logic";
import { WidgetConfigEditor } from "../WidgetConfigEditor";
import { configOf } from "../widget-config.logic";

/**
 * The blocks of the page, in order: each one a line that opens into its
 * settings, and a picker that adds one at the end.
 */
export const BlocksEditor: React.FC<{
  blocks: StatusPageBlock[];
  onChange: (blocks: StatusPageBlock[]) => void;
  widgetTypes: readonly WidgetTypeDescriptor[];
  /** Systems and groups the caller may put on the page. */
  scope: { systems: StatusPageScopeSystem[]; groups: StatusPageScopeGroup[] };
  /** Problems by config path; a block that has any is always open. */
  errorsOf: (blockId: string) => Record<string, string>;
}> = ({ blocks, onChange, widgetTypes, scope, errorsOf }) => {
  const [addType, setAddType] = useState("");
  // Blocks collapse to one line; the ones the author opened (or just added)
  // stay open.
  const [openIds, setOpenIds] = useState<ReadonlySet<string>>(() => new Set());
  const t = useText();
  // Where a widget's content is managed (announcements link to their page).
  const manageLinks = new Map(
    useSlotExtensions(StatusWidgetRendererSlot).flatMap(({ metadata }) =>
      metadata?.manageLink ? [[metadata.widgetTypeId, metadata.manageLink] as const] : [],
    ),
  );
  const descriptorOf = (type: string) => widgetTypes.find((w) => w.id === type);

  const toggle = (id: string) =>
    setOpenIds((previous) => {
      const next = new Set(previous);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const patch = (id: string, change: Partial<StatusPageBlock>) =>
    onChange(blocks.map((block) => (block.id === id ? { ...block, ...change } : block)));

  const move = ({ index, by }: { index: number; by: -1 | 1 }) => {
    const next = [...blocks];
    const [block] = next.splice(index, 1);
    if (!block) return;
    next.splice(index + by, 0, block);
    onChange(next);
  };

  const add = () => {
    if (!addType) return;
    const id = crypto.randomUUID();
    setOpenIds((previous) => new Set(previous).add(id));
    // The widget's own schema defaults, served with its type.
    onChange([
      ...blocks,
      { id, type: addType, config: { ...descriptorOf(addType)?.defaultConfig } },
    ]);
    setAddType("");
  };

  return (
    <div className="space-y-3">
      {blocks.length === 0 && (
        <EmptyHint>No blocks yet. Add the first one below.</EmptyHint>
      )}
      {blocks.map((block, index) => {
        const descriptor = descriptorOf(block.type);
        const errors = errorsOf(block.id);
        const open = openIds.has(block.id) || Object.keys(errors).length > 0;
        const displayName = descriptor?.displayName ?? "Unknown block";
        const manageLink = manageLinks.get(block.type);
        const headingId = `${blockAnchor({ blockId: block.id })}-heading`;
        return (
          <Card
            key={block.id}
            id={blockAnchor({ blockId: block.id })}
            className="scroll-mt-20 overflow-hidden"
          >
            <Disclosure
              variant="row"
              stackTrailing
              open={open}
              onOpenChange={() => toggle(block.id)}
              label={
                /* Wraps on a phone: a truncated heading hides which block it is. */
                <span className="min-w-0 text-left [overflow-wrap:anywhere] sm:truncate">
                  {open
                    ? displayName
                    : blockSummary({
                        label: block.label,
                        displayName,
                        config: configOf(block),
                      })}
                </span>
              }
              trailing={
                <>
                  <IconButton
                    onClick={() => move({ index, by: -1 })}
                    disabled={index === 0}
                    label="Move up"
                    icon={<ArrowUp />}
                  />
                  <IconButton
                    onClick={() => move({ index, by: 1 })}
                    disabled={index === blocks.length - 1}
                    label="Move down"
                    icon={<ArrowDown />}
                  />
                  <DeleteIconButton
                    onClick={() => onChange(blocks.filter(({ id }) => id !== block.id))}
                    label="Remove block"
                  />
                </>
              }
            >
              <div className="space-y-4 p-3">
                <FormRow
                  label="Block heading"
                  htmlFor={headingId}
                  optional
                  hint="Shown above the block instead of its usual heading."
                >
                  <Input
                    id={headingId}
                    value={block.label ?? ""}
                    onChange={(event) =>
                      patch(block.id, { label: event.target.value || undefined })
                    }
                  />
                </FormRow>
                <WidgetConfigEditor
                  descriptor={descriptor}
                  config={configOf(block)}
                  scope={scope}
                  errors={errors}
                  idPrefix={`block-${block.id}`}
                  onChange={(config) => patch(block.id, { config })}
                  hasManageLink={manageLink !== undefined}
                />
                {manageLink && (
                  <Link to={manageLink.href} className={cn(standaloneLinkClass, "inline-flex text-sm")}>
                    {t(manageLink.label)}
                  </Link>
                )}
              </div>
            </Disclosure>
          </Card>
        );
      })}
      <div className="flex items-center gap-2">
        <Select value={addType} onValueChange={setAddType}>
          {/* A combobox derives its accessible name from aria-label, NOT its
              placeholder child text, so label it explicitly. */}
          <SelectTrigger className="min-w-0 flex-1" aria-label="Add a block">
            <SelectValue placeholder="Add a block" />
          </SelectTrigger>
          <SelectContent>
            {widgetTypes.map((widget) => (
              <SelectItem key={widget.id} value={widget.id}>
                {widget.displayName}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button variant="secondary" onClick={add} disabled={!addType}>
          <Plus aria-hidden className="mr-1.5 size-4" /> Add
        </Button>
      </div>
    </div>
  );
};
