import React from "react";
import { Disclosure, Panel, findFieldElement } from "@checkstack/ui";

/**
 * The editor's ONE "More options": the check's and its items' optional
 * fields. Collapsed, it names the changed values so nothing set there is
 * hidden; it starts open when something in it differs from its default.
 * No animation, so nothing to gate on `usePerformance`.
 */
export function MoreOptionsDisclosure({
  id,
  changed,
  jump,
  children,
}: {
  id: string;
  changed: ReadonlyArray<string>;
  /** Where the page is about to jump: a field in here opens the section first. */
  jump?: { anchor: string; seq: number };
  children: React.ReactNode;
}): React.ReactElement {
  const [open, setOpen] = React.useState(() => changed.length > 0);
  React.useLayoutEffect(() => {
    if (!jump) return;
    const field = findFieldElement({ id: jump.anchor });
    if (field && document.querySelector(`#${CSS.escape(id)}`)?.contains(field)) setOpen(true);
  }, [jump, id]);
  return (
    <Panel id={id} padding="none" className="scroll-mt-20 overflow-hidden">
      <Disclosure
        variant="row"
        label="More options"
        summary={!open && changed.length > 0 ? `Changed: ${changed.join(", ")}` : undefined}
        open={open}
        onOpenChange={setOpen}
        keepMounted
      >
        {/* Kept mounted while collapsed so the forms keep their touched state. */}
        <div className="space-y-6 border-t border-border px-3 py-4">{children}</div>
      </Disclosure>
    </Panel>
  );
}
