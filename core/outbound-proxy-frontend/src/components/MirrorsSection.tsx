import React, { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import {
  Badge,
  Button,
  FormRow,
  Input,
  SegmentedControl,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SettingsSection,
  Toggle,
  useConfirm,
  useShellBottomBar,
  FormGrid,
  Panel,
} from "@checkstack/ui";
import type {
  MirrorRule,
  TestDownloadResult,
} from "@checkstack/outbound-proxy-common";
import {
  MIRROR_PRESETS,
  mirrorRuleIssues,
  newMirrorRule,
  sameRules,
  shadowedRuleIds,
} from "../outbound-network.logic";
import { PlanSummary, ProbeList } from "./ProbeList";

const NO_SECRET = "__none__";

/**
 * The ordered mirror rules. The first enabled rule whose prefix matches a
 * download URL wins. Credentials name a platform secret (a secret picker, never
 * a typed value). Each saved rule has a Test button that rewrites a sample URL
 * and sends a HEAD request through the proxy and trusted certificates.
 */
export function MirrorsSection({
  saved,
  secretNames,
  saving,
  onSave,
  onTest,
}: {
  saved: readonly MirrorRule[];
  secretNames: readonly string[];
  saving: boolean;
  onSave: (rules: MirrorRule[]) => Promise<unknown>;
  onTest: (input: {
    ruleId: string;
    sampleUrl?: string;
  }) => Promise<TestDownloadResult>;
}): React.ReactElement {
  const confirm = useConfirm();
  const barRef = useShellBottomBar();
  const [rules, setRules] = useState<MirrorRule[]>(() => [...saved]);
  const [baseline, setBaseline] = useState<readonly MirrorRule[]>(saved);
  const [results, setResults] = useState<
    Record<string, TestDownloadResult | "running">
  >({});
  const [samples, setSamples] = useState<Record<string, string>>({});
  const dirty = !sameRules({ a: rules, b: baseline });
  const shadowed = useMemo(() => shadowedRuleIds({ rules }), [rules]);
  const anyInvalid = rules.some(
    (rule) => Object.keys(mirrorRuleIssues({ rule })).length > 0,
  );
  const savedIds = new Set(baseline.map((rule) => rule.id));

  const update = (id: string, patch: Partial<MirrorRule>) =>
    setRules((current) =>
      current.map((rule) => (rule.id === id ? { ...rule, ...patch } : rule)),
    );
  const move = (index: number, delta: -1 | 1) =>
    setRules((current) => {
      const next = [...current];
      const [item] = next.splice(index, 1);
      if (item === undefined) return current;
      next.splice(index + delta, 0, item);
      return next;
    });

  const save = async () => {
    const cleaned = rules.map((rule) => ({
      ...rule,
      name: rule.name.trim(),
      match: rule.match.trim(),
      replaceWith: rule.replaceWith.trim(),
    }));
    await onSave(cleaned);
    setBaseline(cleaned);
    setRules(cleaned);
  };

  const test = async (rule: MirrorRule) => {
    setResults((current) => ({ ...current, [rule.id]: "running" }));
    try {
      const sample = samples[rule.id]?.trim();
      const result = await onTest({
        ruleId: rule.id,
        ...(sample ? { sampleUrl: sample } : {}),
      });
      setResults((current) => ({ ...current, [rule.id]: result }));
    } catch (error) {
      setResults((current) => {
        const { [rule.id]: _removed, ...rest } = current;
        return rest;
      });
      throw error;
    }
  };

  const remove = async (rule: MirrorRule) => {
    const ok = await confirm.confirmAction({
      action: "remove",
      type: "rule",
      name: rule.name || rule.match || "the rule without a name",
      effect: "Downloads it covered go to their original URL (if direct fallback is allowed).",
    });
    if (ok)
      setRules((current) => current.filter((entry) => entry.id !== rule.id));
  };

  return (
    <SettingsSection
      id="mirrors"
      title="Mirrors"
      description="Send downloads for a URL prefix to your own mirror, such as Artifactory or Nexus. Rules are checked in order; the first enabled match wins."
      actions={
        <Button
          variant="secondary"
          onClick={() => setRules((current) => [...current, newMirrorRule()])}
        >
          <Plus className="mr-1 h-4 w-4" aria-hidden />
          Add rule
        </Button>
      }
    >
      <div className="space-y-4">
        {rules.length === 0 && (
          <p className="text-sm text-muted-foreground">
            No mirror rules. Downloads go to their original URL. Add a rule to
            send, for example, github.com or huggingface.co downloads to your
            Artifactory or Nexus.
          </p>
        )}
        {rules.map((rule, index) => {
          const issues = mirrorRuleIssues({ rule });
          const result = results[rule.id];
          const isSaved = savedIds.has(rule.id);
          const baselineRule = baseline.find((entry) => entry.id === rule.id);
          const ruleDirty =
            baselineRule === undefined ||
            !sameRules({ a: [rule], b: [baselineRule] });
          const missingSecret =
            rule.credentialsSecretName !== undefined &&
            !secretNames.includes(rule.credentialsSecretName);
          return (
            <Panel key={rule.id} className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="secondary">Rule {index + 1}</Badge>
                {!rule.enabled && <Badge variant="outline">Disabled</Badge>}
                {shadowed.has(rule.id) && (
                  <Badge variant="destructive">
                    Never applies: an earlier rule covers it
                  </Badge>
                )}
                <div className="ml-auto flex items-center gap-1">
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`Move rule ${index + 1} up`}
                    disabled={index === 0}
                    onClick={() => move(index, -1)}
                  >
                    <ArrowUp className="h-4 w-4" aria-hidden />
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`Move rule ${index + 1} down`}
                    disabled={index === rules.length - 1}
                    onClick={() => move(index, 1)}
                  >
                    <ArrowDown className="h-4 w-4" aria-hidden />
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`Remove rule ${index + 1}`}
                    onClick={() => void remove(rule)}
                  >
                    <Trash2 className="h-4 w-4" aria-hidden />
                  </Button>
                </div>
              </div>

              <FormGrid>
                <FormRow label="Name" htmlFor={`rule-name-${rule.id}`}>
                  <Input
                    id={`rule-name-${rule.id}`}
                    value={rule.name}
                    maxLength={100}
                    placeholder="Artifactory GitHub remote"
                    onChange={(event) =>
                      update(rule.id, { name: event.target.value })
                    }
                  />
                </FormRow>
                <FormRow label="Enabled" htmlFor={`rule-enabled-${rule.id}`}>
                  <Toggle
                    id={`rule-enabled-${rule.id}`}
                    checked={rule.enabled}
                    onCheckedChange={(enabled) => update(rule.id, { enabled })}
                  />
                </FormRow>
                <FormRow
                  label="When the URL starts with"
                  htmlFor={`rule-match-${rule.id}`}
                  error={
                    rule.match === "" && !ruleDirty ? undefined : issues.match
                  }
                >
                  <Input
                    id={`rule-match-${rule.id}`}
                    value={rule.match}
                    inputMode="url"
                    placeholder="https://github.com"
                    onChange={(event) =>
                      update(rule.id, { match: event.target.value })
                    }
                  />
                </FormRow>
                <FormRow
                  label="Use this mirror prefix instead"
                  htmlFor={`rule-replace-${rule.id}`}
                  error={issues.replaceWith}
                >
                  <Input
                    id={`rule-replace-${rule.id}`}
                    value={rule.replaceWith}
                    inputMode="url"
                    placeholder="https://artifactory.example.com/artifactory/github-remote"
                    onChange={(event) =>
                      update(rule.id, { replaceWith: event.target.value })
                    }
                  />
                </FormRow>
                <FormRow
                  label="Credentials (a secret)"
                  htmlFor={`rule-secret-${rule.id}`}
                  hint={
                    rule.credentialsScheme === "basic"
                      ? "The secret's value is user:password."
                      : "The secret's value is the token."
                  }
                  error={
                    missingSecret ? "That secret no longer exists." : undefined
                  }
                >
                  <Select
                    value={rule.credentialsSecretName ?? NO_SECRET}
                    onValueChange={(value) =>
                      update(rule.id, {
                        credentialsSecretName:
                          value === NO_SECRET ? undefined : value,
                      })
                    }
                  >
                    <SelectTrigger id={`rule-secret-${rule.id}`}>
                      <SelectValue placeholder="No credentials" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NO_SECRET}>No credentials</SelectItem>
                      {rule.credentialsSecretName !== undefined &&
                        !secretNames.includes(rule.credentialsSecretName) && (
                          <SelectItem value={rule.credentialsSecretName}>
                            {rule.credentialsSecretName}
                          </SelectItem>
                        )}
                      {secretNames.map((name) => (
                        <SelectItem key={name} value={name}>
                          {name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </FormRow>
                {rule.credentialsSecretName !== undefined && (
                  <FormRow label="Sent as">
                    <SegmentedControl
                      ariaLabel={`Credential type of rule ${index + 1}`}
                      value={rule.credentialsScheme}
                      onValueChange={(credentialsScheme) =>
                        update(rule.id, { credentialsScheme })
                      }
                      options={[
                        { value: "basic", label: "Basic" },
                        { value: "bearer", label: "Bearer token" },
                      ]}
                    />
                  </FormRow>
                )}
              </FormGrid>

              <div className="space-y-2 border-t border-border pt-3">
                <FormRow
                  label="Sample URL to test"
                  htmlFor={`rule-sample-${rule.id}`}
                  optional
                  hint="A URL under the match prefix; the test sends a HEAD request to its mirror URL."
                >
                  <Input
                    id={`rule-sample-${rule.id}`}
                    value={samples[rule.id] ?? ""}
                    inputMode="url"
                    placeholder={
                      rule.match ||
                      "https://github.com/org/repo/releases/download/v1/file.bin"
                    }
                    onChange={(event) =>
                      setSamples((current) => ({
                        ...current,
                        [rule.id]: event.target.value,
                      }))
                    }
                  />
                </FormRow>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="secondary"
                    disabled={!isSaved || ruleDirty || result === "running"}
                    onClick={() => void test(rule)}
                  >
                    {result === "running" ? "Testing" : "Test this rule"}
                  </Button>
                  {(!isSaved || ruleDirty) && (
                    <span className="text-sm text-muted-foreground">
                      Save the rules to test this one.
                    </span>
                  )}
                </div>
                {result !== undefined && result !== "running" && (
                  <div className="space-y-2">
                    <ProbeList plan={result.plan} probes={result.probes} />
                    <PlanSummary plan={result.plan} />
                  </div>
                )}
              </div>
            </Panel>
          );
        })}
        <div className="space-y-2">
          <p className="text-sm font-medium">Start from an example</p>
          <div className="flex flex-wrap gap-2">
            {MIRROR_PRESETS.map((preset) => (
              <Button
                key={preset.id}
                variant="secondary"
                size="sm"
                title={preset.description}
                onClick={() =>
                  setRules((current) => [...current, newMirrorRule({ preset })])
                }
              >
                {preset.title}
              </Button>
            ))}
          </div>
        </div>
        <div ref={barRef} className="sticky bottom-0 z-10 flex flex-wrap items-center gap-3 border-t border-border bg-card py-3">
          <Button
            disabled={!dirty || anyInvalid || saving}
            onClick={() => void save()}
          >
            Save mirror rules
          </Button>
          {dirty && (
            <>
              <span className="text-sm text-muted-foreground">
                Unsaved changes
              </span>
              <Button variant="ghost" onClick={() => setRules([...baseline])}>
                Discard changes
              </Button>
            </>
          )}
        </div>
      </div>
    </SettingsSection>
  );
}
