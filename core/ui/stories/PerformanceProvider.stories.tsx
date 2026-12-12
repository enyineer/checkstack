import type { Meta, StoryObj } from "@storybook/react";
import { Button } from "../src/components/Button";
import { usePerformance } from "../src/components/PerformanceProvider";

const meta: Meta = {
  title: "Foundations/PerformanceProvider",
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj;

const Demo = () => {
  const { isLowPower, reduceMotion, prefersReducedMotion, setReduceMotion } =
    usePerformance();
  return (
    <div className="space-y-3 max-w-md">
      <p className="text-sm">
        <code>isLowPower</code>: <strong>{String(isLowPower)}</strong>
      </p>
      <p className="text-sm">
        <code>reduceMotion</code> (user preference):{" "}
        <strong>{String(reduceMotion)}</strong>
      </p>
      <p className="text-sm">
        <code>prefersReducedMotion</code> (OS setting):{" "}
        <strong>{String(prefersReducedMotion)}</strong>
      </p>
      <Button onClick={() => setReduceMotion(!reduceMotion)}>
        Toggle reduce motion
      </Button>
      <p className="text-xs text-muted-foreground">
        Plugins should consume <code>usePerformance().isLowPower</code> to
        disable expensive animations and blurs. It is true when the user turned
        on Reduce motion or the OS asks for reduced motion.
      </p>
    </div>
  );
};

export const Toggle: Story = { render: () => <Demo /> };
