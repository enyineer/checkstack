import "./setup";
import { useState } from "react";
import { MemoryRouter } from "react-router";
import { Disclosure, SectionCard } from "@checkstack/ui";
import { disclosureContract } from "./disclosure-contract";

disclosureContract({
  name: "Disclosure",
  render: ({ revision }) => (
    <Disclosure label="More options">revision {revision}</Disclosure>
  ),
});

const Host = ({ revision }: { revision: number }) => {
  const [collapsed, setCollapsed] = useState(true);
  return (
    <MemoryRouter>
      <SectionCard
        title="Reliability"
        collapsible
        collapsed={collapsed}
        onCollapsedChange={setCollapsed}
      >
        revision {revision}
      </SectionCard>
    </MemoryRouter>
  );
};

disclosureContract({
  name: "SectionCard collapsible (controlled by its host)",
  render: ({ revision }) => <Host revision={revision} />,
});
