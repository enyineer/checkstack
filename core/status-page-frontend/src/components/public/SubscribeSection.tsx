import React, { useState } from "react";
import { CheckCircle2, CircleAlert } from "lucide-react";
import {
  Alert,
  AlertContent,
  AlertDescription,
  AlertIcon,
  AlertTitle,
  Button,
  Checkbox,
  FormRow,
  Input,
  Label,
  RadioGroup,
  RadioGroupItem,
  SectionCard,
  useFormErrors,
} from "@checkstack/ui";
import { usePluginClient } from "@checkstack/frontend-api";
import {
  StatusPageApi,
  defaultSubscriptionCategories,
  type SubscribableSystem,
  type SubscriptionCategoryDescriptor,
} from "@checkstack/status-page-common";

const EMAIL_ID = "subscribe-email";

/** What the last attempt to subscribe came to. */
type Outcome = "done" | "tryLater" | "failed";

const toggled = ({ list, id, on }: { list: string[]; id: string; on: boolean }) =>
  on ? [...new Set([...list, id])] : list.filter((entry) => entry !== id);

/**
 * The anonymous email form of a public page. The server never says whether an
 * address was already subscribed, so neither does the answer here; a request
 * that did not get through is an error, never a thank-you.
 */
export const SubscribeSection: React.FC<{
  slug: string;
  /** The systems the page shows, so a visitor can pick some of them. */
  systems: SubscribableSystem[];
  /** The kinds of update the page's blocks have (declared by their plugins). */
  availableCategories: SubscriptionCategoryDescriptor[];
  /** A new address has to be confirmed with a link we mail to it. */
  confirmationRequired: boolean;
}> = ({ slug, systems, availableCategories, confirmationRequired }) => {
  const client = usePluginClient(StatusPageApi);
  const subscribe = client.subscribeToStatusPage.useMutation();
  const errors = useFormErrors();
  const [email, setEmail] = useState("");
  const [categories, setCategories] = useState<string[]>(() => {
    const usual = defaultSubscriptionCategories({ available: availableCategories });
    // A page may offer only kinds that are off by default. With nothing ticked
    // the first try to subscribe would be refused.
    return usual.length > 0 ? usual : availableCategories.map(({ id }) => id);
  });
  const [systemsMode, setSystemsMode] = useState<"all" | "selected">("all");
  const [selectedSystems, setSelectedSystems] = useState<string[]>([]);
  const [outcome, setOutcome] = useState<Outcome>();
  const [attempted, setAttempted] = useState(false);

  const noCategory = availableCategories.length > 0 && categories.length === 0;
  const noSystem = systemsMode === "selected" && selectedSystems.length === 0;

  const onSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    // An empty choice would mean "the usual ones" to the server, which is not
    // what somebody who took every tick out wants.
    if (noCategory || noSystem) return;
    setOutcome(undefined);
    try {
      const result = await subscribe.mutateAsync({
        slug,
        email: email.trim(),
        categories,
        ...(systemsMode === "selected" ? { systemIds: selectedSystems } : {}),
      });
      setOutcome(result.ok ? "done" : result.reason);
    } catch {
      setOutcome("failed");
    }
  };

  return (
    <SectionCard title="Get updates by email" headingLevel={2} className="mt-10">
      <div className="p-4 sm:p-5">
        {outcome === "done" ? (
          <div className="space-y-3">
            <Alert role="status" tone="success">
              <AlertIcon>
                <CheckCircle2 aria-hidden className="size-4" />
              </AlertIcon>
              <AlertContent>
                <AlertTitle>
                  {confirmationRequired ? "Check your inbox" : "You are subscribed."}
                </AlertTitle>
                <AlertDescription className="[overflow-wrap:anywhere]">
                  {confirmationRequired
                    ? `If ${email.trim()} or a new choice still has to be confirmed, you will find a link there.`
                    : `Updates go to ${email.trim()}. If you got them before, confirm the new choice with the link we sent you.`}
                </AlertDescription>
              </AlertContent>
            </Alert>
            <Button variant="link" size="inline" onClick={() => setOutcome(undefined)}>
              Use another address
            </Button>
          </div>
        ) : (
          <form
            {...errors.formProps({ onSubmit: (event) => void onSubmit(event) })}
            // Also when a field already stopped the submit, so everything that is
            // wrong shows at once.
            onSubmitCapture={() => setAttempted(true)}
            className="space-y-5"
          >
            <FormRow
              label="Email"
              htmlFor={EMAIL_ID}
              required
              error={errors.errorOf(EMAIL_ID)}
              errorId={`${EMAIL_ID}-error`}
            >
              <Input
                id={EMAIL_ID}
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                aria-invalid={errors.errorOf(EMAIL_ID) !== undefined}
                aria-describedby={`${EMAIL_ID}-error`}
              />
            </FormRow>

            {availableCategories.length > 0 && (
              <FormRow
                group
                label="Tell me about"
                error={attempted && noCategory ? "Select at least one kind of update." : undefined}
              >
                <div>
                  {availableCategories.map(({ id, label }) => (
                    <Choice
                      key={id}
                      id={`subscribe-category-${id}`}
                      label={label}
                      checked={categories.includes(id)}
                      onChange={(on) => setCategories((list) => toggled({ list, id, on }))}
                    />
                  ))}
                </div>
              </FormRow>
            )}

            {systems.length > 0 && (
              <FormRow
                group
                label="Systems"
                error={attempted && noSystem ? "Select at least one system." : undefined}
              >
                <RadioGroup
                  ariaLabel="Systems to get updates about"
                  value={systemsMode}
                  onValueChange={(next) => setSystemsMode(next === "selected" ? "selected" : "all")}
                >
                  <RadioGroupItem value="all" label="All systems on this page" />
                  <RadioGroupItem value="selected" label="Only some systems" />
                </RadioGroup>
                {systemsMode === "selected" && (
                  <div className="ml-2 mt-1 border-l border-border pl-4">
                    {systems.map(({ id, name }) => (
                      <Choice
                        key={id}
                        id={`subscribe-system-${id}`}
                        label={name}
                        checked={selectedSystems.includes(id)}
                        onChange={(on) => setSelectedSystems((list) => toggled({ list, id, on }))}
                      />
                    ))}
                  </div>
                )}
              </FormRow>
            )}

            {outcome && (
              <Alert tone="danger">
                <AlertIcon>
                  <CircleAlert aria-hidden className="size-4" />
                </AlertIcon>
                <AlertContent>
                  <AlertTitle>You are not subscribed yet.</AlertTitle>
                  <AlertDescription>
                    {outcome === "tryLater"
                      ? "There were too many requests. Try again later."
                      : "We could not reach the server. Try again."}
                  </AlertDescription>
                </AlertContent>
              </Alert>
            )}

            <Button type="submit" disabled={subscribe.isPending} className="w-full sm:w-auto">
              {subscribe.isPending ? "Subscribing..." : "Subscribe"}
            </Button>
          </form>
        )}
      </div>
    </SectionCard>
  );
};

/** One checkbox with its label; the whole line is the target. */
const Choice: React.FC<{
  id: string;
  label: string;
  checked: boolean;
  onChange: (on: boolean) => void;
}> = ({ id, label, checked, onChange }) => (
  <div className="flex items-start gap-2 py-1">
    <Checkbox id={id} checked={checked} onCheckedChange={onChange} />
    <Label
      htmlFor={id}
      className="min-w-0 grow cursor-pointer font-normal [overflow-wrap:anywhere]"
    >
      {label}
    </Label>
  </div>
);
