import type { Meta, StoryObj } from "@storybook/react";
import { useState } from "react";
import { Button } from "../src/components/Button";
import { Disclosure } from "../src/components/Disclosure";
import { Label } from "../src/components/Label";
import { SegmentedControl } from "../src/components/SegmentedControl";
import { ShownOnceDialog, type ShownOnceDialogProps } from "../src/components/ShownOnceDialog";

/**
 * The one dialog for a value that is shown once. Closing it with X, Escape or a
 * click outside asks first while nothing was copied.
 */
const meta: Meta<typeof ShownOnceDialog> = {
  title: "Components/Overlays/ShownOnceDialog",
  component: ShownOnceDialog,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof ShownOnceDialog>;

const Demo = (props: Omit<ShownOnceDialogProps, "open" | "onOpenChange">) => {
  const [open, setOpen] = useState(true);
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        Create {props.noun}
      </Button>
      <ShownOnceDialog {...props} open={open} onOpenChange={setOpen} />
    </>
  );
};

export const Token: Story = {
  render: () => (
    <Demo
      noun="token"
      value="example_token_0000_not_a_real_secret_0000000000000000"
      hint="Use it like a password in scripts and AI tools."
    />
  ),
};

const SatelliteDemo = () => {
  const [image, setImage] = useState<"standard" | "browser">("standard");
  const tag = image === "browser" ? "browser" : "latest";
  return (
    <Demo
      noun="satellite token"
      value="example_satellite_0000_not_a_real_secret"
      hint="Set it on the satellite, then start it."
      details={[{ label: "Client ID", value: "3f0c2a4e-7b1d-4f7e-9a51-1f2f6f0f8d11" }]}
      command={{
        label: "Command",
        code: [
          "docker run -d --name checkstack-satellite --restart unless-stopped \\",
          "  -e CHECKSTACK_CORE_URL=https://checkstack.example.com \\",
          "  -e CHECKSTACK_SATELLITE_TOKEN=example_satellite_0000_not_a_real_secret \\",
          `  ghcr.io/enyineer/checkstack-satellite:${tag}`,
        ].join("\n"),
        note: (
          <Disclosure label="Why these options?" className="text-sm text-muted-foreground">
            <p className="pt-1">The satellite starts again by itself after a restart of the machine.</p>
          </Disclosure>
        ),
      }}
    >
      <div className="grid gap-1.5">
        <Label>Image</Label>
        <SegmentedControl
          ariaLabel="Image"
          size="sm"
          value={image}
          onValueChange={setImage}
          options={[
            { value: "standard", label: "Standard" },
            { value: "browser", label: "With browser" },
          ]}
        />
      </div>
    </Demo>
  );
};

/** A second value, a choice and a ready-made command that holds the token. */
export const WithCommand: Story = { render: () => <SatelliteDemo /> };
