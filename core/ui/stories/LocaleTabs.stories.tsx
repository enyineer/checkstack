import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react";
import { LocaleTabs, type LocaleTabItem } from "../src/components/LocaleTabs";

const meta: Meta<typeof LocaleTabs> = {
  title: "Components/Forms/LocaleTabs",
  component: LocaleTabs,
  tags: ["autodocs"],
};
export default meta;
type Story = StoryObj<typeof LocaleTabs>;

function Demo({ locales }: { locales: LocaleTabItem[] }) {
  const [active, setActive] = useState(locales[0]?.code ?? "en");
  return <LocaleTabs locales={locales} value={active} onValueChange={setActive} />;
}

export const SingleLanguage: Story = {
  render: () => <Demo locales={[{ code: "en", label: "English" }]} />,
};

export const SeveralLanguages: Story = {
  render: () => (
    <Demo
      locales={[
        { code: "en", label: "English" },
        { code: "de", label: "Deutsch", incomplete: true },
        { code: "fr", label: "Francais" },
      ]}
    />
  ),
};
