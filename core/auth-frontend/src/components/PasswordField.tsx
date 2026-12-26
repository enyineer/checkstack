import React from "react";
import { Eye, EyeOff } from "lucide-react";
import { IconButton, Input, cn } from "@checkstack/ui";

type PasswordFieldProps = Omit<React.ComponentProps<typeof Input>, "type">;

/**
 * A password input with a show/hide toggle. A drop-in for
 * `<Input type="password">`, `leadingIcon` included. The toggle is centered on the input's own height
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
      <IconButton
        data-password-toggle
        label={visible ? "Hide password" : "Show password"}
        aria-pressed={visible}
        size="sm"
        onClick={() => setVisible((shown) => !shown)}
        className="absolute right-2 top-1/2 -translate-y-1/2"
        icon={visible ? <EyeOff /> : <Eye />}
      />
    </div>
  );
};
