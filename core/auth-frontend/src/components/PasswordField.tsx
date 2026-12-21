import React from "react";
import { Eye, EyeOff } from "lucide-react";
import { Input, cn } from "@checkstack/ui";

type PasswordFieldProps = Omit<React.ComponentProps<typeof Input>, "type">;

/**
 * A password input with a show/hide toggle. A drop-in for
 * `<Input type="password">`. The toggle is centered on the input's own height
 * (`top-1/2 -translate-y-1/2`), never a fixed offset, so it stays centered at
 * any input height.
 */
export const PasswordField: React.FC<PasswordFieldProps> = ({
  className,
  ...props
}) => {
  const [visible, setVisible] = React.useState(false);
  return (
    <div className="relative">
      <Input
        {...props}
        type={visible ? "text" : "password"}
        className={cn("pr-10", className)}
      />
      <button
        type="button"
        data-password-toggle
        aria-label={visible ? "Hide password" : "Show password"}
        aria-pressed={visible}
        onClick={() => setVisible((shown) => !shown)}
        className="absolute right-2 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {visible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
      </button>
    </div>
  );
};
