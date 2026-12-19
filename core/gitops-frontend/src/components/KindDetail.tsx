import { useMemo, useState } from "react";
import { Link } from "react-router";
import { AlertTriangle, Puzzle } from "lucide-react";
import { countLabel } from "@checkstack/common";
import {
  Badge,
  MarkdownBlock,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SchemaViewer,
  SegmentedControl,
} from "@checkstack/ui";
import {
  DEFAULT_APPLY_DOCS,
  gitopsSchemaModeline,
  type KindDescription,
  type KindVariant,
} from "@checkstack/gitops-common";
import { YamlBlock } from "./YamlBlock";
import { buildKindDisplaySchema } from "../pages/kindDocumentSchema.logic";
import {
  KIND_TABS,
  exampleFileName,
  type KindTab,
} from "../pages/kindRegistry.logic";

const TAB_LABEL: Record<KindTab, string> = {
  about: "About",
  fields: "Fields",
  examples: "Examples",
  extensions: "Extensions",
  variants: "Variants",
  editor: "Editor",
};

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <h4 className="text-sm font-semibold text-foreground">{title}</h4>
      {children}
    </section>
  );
}

function About({
  kind,
  hrefForKind,
}: {
  kind: KindDescription;
  hrefForKind: (name: string) => string;
}) {
  const docs = kind.docs;
  if (!docs) {
    return (
      <p className="text-sm text-muted-foreground">
        The plugin that owns this kind ships no description yet. The Fields tab shows its schema.
      </p>
    );
  }
  const apply = { ...DEFAULT_APPLY_DOCS, ...docs.onApply };
  return (
    <div className="space-y-6">
      {docs.deprecated && (
        <div className="flex gap-2 rounded-md border border-border bg-card p-3 text-sm" role="note">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-status-degraded-text" aria-hidden />
          <p className="text-foreground">
            Deprecated since {docs.deprecated.since}.
            {docs.deprecated.use ? ` Use ${docs.deprecated.use} instead.` : ""}
            {docs.deprecated.message ? ` ${docs.deprecated.message}` : ""}
          </p>
        </div>
      )}
      <MarkdownBlock>{docs.description}</MarkdownBlock>
      {docs.whenToUse && (
        <Section title="When to use it">
          <MarkdownBlock>{docs.whenToUse}</MarkdownBlock>
        </Section>
      )}
      {(docs.references?.length ?? 0) > 0 && (
        <Section title="References to other kinds">
          <ul className="space-y-1.5 text-sm">
            {docs.references?.map((reference) => (
              <li key={reference.field}>
                <code className="font-mono text-xs">{reference.field}</code> refers to{" "}
                <Link to={hrefForKind(reference.kind)} className="text-link underline underline-offset-2">
                  {reference.kind}
                </Link>
                . <span className="text-muted-foreground">{reference.description}</span>
              </li>
            ))}
          </ul>
        </Section>
      )}
      {(docs.dependsOn?.length ?? 0) > 0 && (
        <Section title="Apply order">
          <p className="text-sm text-muted-foreground">
            A sync applies these first:{" "}
            {docs.dependsOn?.map((name, index) => (
              <span key={name}>
                {index > 0 && ", "}
                <Link to={hrefForKind(name)} className="text-link underline underline-offset-2">
                  {name}
                </Link>
              </span>
            ))}
            . Documents are ordered for you; a reference to a kind that does not exist yet is retried
            on the next sync.
          </p>
        </Section>
      )}
      {docs.secrets && (
        <Section title="Secrets">
          <MarkdownBlock>{docs.secrets}</MarkdownBlock>
        </Section>
      )}
      <Section title="What a sync does">
        <dl className="space-y-2 text-sm">
          {(["create", "update", "delete"] as const).map((step) => (
            <div key={step}>
              <dt className="font-medium capitalize text-foreground">{step}</dt>
              <dd className="text-muted-foreground">
                <MarkdownBlock>{apply[step]}</MarkdownBlock>
              </dd>
            </div>
          ))}
        </dl>
      </Section>
      {(docs.notes?.length ?? 0) > 0 && (
        <Section title="Good to know">
          <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
            {docs.notes?.map((note) => (
              <li key={note}>
                <MarkdownBlock>{note}</MarkdownBlock>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
}

function Fields({ kind }: { kind: KindDescription }) {
  const schema = useMemo(() => buildKindDisplaySchema({ kind }), [kind]);
  return (
    <div className="space-y-2">
      <p className="text-sm text-muted-foreground">
        The whole manifest: <code className="font-mono">metadata</code> is common to every kind,{" "}
        <code className="font-mono">spec</code> is this kind
        {kind.extensions.length > 0 ? ", with fields other plugins add marked \"added by\"" : ""}.
      </p>
      <SchemaViewer
        label={`${kind.kind} fields`}
        schema={schema}
        showExample={false}
      />
    </div>
  );
}

function Examples({ kind }: { kind: KindDescription }) {
  const docs = kind.docs;
  if (!docs) {
    return <p className="text-sm text-muted-foreground">No example is documented for this kind.</p>;
  }
  return (
    <div className="space-y-6">
      {docs.examples.map((example) => (
        <Section key={example.title} title={example.title}>
          {example.description && <MarkdownBlock>{example.description}</MarkdownBlock>}
          <YamlBlock
            value={example.yaml}
            label={`${example.title} example`}
            fileName={exampleFileName({ kind: kind.kind })}
          />
        </Section>
      ))}
      <Section title="Minimal">
        <YamlBlock
          value={docs.minimalExample}
          label={`Minimal ${kind.kind} example`}
          fileName={exampleFileName({ kind: kind.kind })}
        />
      </Section>
    </div>
  );
}

function Extensions({ kind }: { kind: KindDescription }) {
  if (kind.extensions.length === 0) {
    return <p className="text-sm text-muted-foreground">No plugin extends this kind.</p>;
  }
  return (
    <div className="space-y-6">
      <p className="text-sm text-muted-foreground">
        Other plugins add these namespaces under <code className="font-mono">spec</code>.
      </p>
      {kind.extensions.map((extension) => (
        <section
          key={extension.namespace}
          className="space-y-3 rounded-md border border-border bg-card p-4"
          aria-label={`Extension ${extension.namespace}`}
        >
          <div className="flex flex-wrap items-center gap-2">
            <Puzzle className="size-4 text-muted-foreground" aria-hidden />
            <code className="font-mono text-sm font-medium">spec.{extension.namespace}</code>
            {extension.plugin && (
              <Badge variant="secondary" className="text-xs">
                {extension.plugin.title}
              </Badge>
            )}
          </div>
          {extension.docs ? (
            <>
              <p className="text-sm font-medium text-foreground">{extension.docs.summary}</p>
              <MarkdownBlock>{extension.docs.description}</MarkdownBlock>
              <YamlBlock
                value={extension.docs.example}
                label={`${extension.namespace} extension example`}
                fileName={exampleFileName({ kind: `${kind.kind}-${extension.namespace}` })}
              />
              {extension.docs.notes?.map((note) => (
                <MarkdownBlock key={note}>{note}</MarkdownBlock>
              ))}
            </>
          ) : null}
          <SchemaViewer
            label={`${extension.namespace} fields`}
            schema={extension.specSchema}
            showExample={false}
          />
        </section>
      ))}
    </div>
  );
}

function variantKey(variant: KindVariant): string {
  return variant.variantId ?? variant.label;
}

function Variants({ kind }: { kind: KindDescription }) {
  const byField = useMemo(() => {
    const groups = new Map<string, KindVariant[]>();
    for (const variant of kind.specSchemaDocumentation) {
      groups.set(variant.fieldPath, [...(groups.get(variant.fieldPath) ?? []), variant]);
    }
    return [...groups.entries()];
  }, [kind.specSchemaDocumentation]);
  const [selection, setSelection] = useState<Record<string, string>>({});

  if (byField.length === 0) {
    return <p className="text-sm text-muted-foreground">This kind has no polymorphic fields.</p>;
  }
  return (
    <div className="space-y-6">
      <p className="text-sm text-muted-foreground">
        These fields take a different shape depending on another field, for example the strategy or
        the action. Pick a variant to see its fields.
      </p>
      {byField.map(([fieldPath, variants]) => {
        const sorted = variants.toSorted((a, b) => a.label.localeCompare(b.label));
        const chosen = sorted.find((variant) => variantKey(variant) === selection[fieldPath]);
        return (
          <section key={fieldPath} className="space-y-3 rounded-md border border-border bg-card p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <code className="font-mono text-sm font-medium">{fieldPath}</code>
              <div className="w-64">
                <Select
                  value={chosen ? variantKey(chosen) : ""}
                  onValueChange={(value) => setSelection((prev) => ({ ...prev, [fieldPath]: value }))}
                >
                  <SelectTrigger aria-label={`Variant of ${fieldPath}`}>
                    <SelectValue placeholder={countLabel({ count: sorted.length, singular: "variant" })} />
                  </SelectTrigger>
                  <SelectContent>
                    {sorted.map((variant) => (
                      <SelectItem key={variantKey(variant)} value={variantKey(variant)}>
                        {variant.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            {chosen ? (
              <div className="space-y-3">
                {chosen.description && <MarkdownBlock>{chosen.description}</MarkdownBlock>}
                <SchemaViewer label={`${chosen.label} fields`} schema={chosen.specSchema} showExample={false} />
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">Choose a variant to see its fields.</p>
            )}
          </section>
        );
      })}
    </div>
  );
}

function EditorSetup({ kind }: { kind: KindDescription }) {
  const origin = globalThis.location === undefined ? "" : globalThis.location.origin;
  const modeline = gitopsSchemaModeline({ origin, kind: kind.kind });
  return (
    <div className="space-y-4">
      <MarkdownBlock>
        {`Put this line at the top of a file and the YAML extension of VS Code validates and completes \`${kind.kind}\` while you type. Use the any-kind schema for files with several kinds (see the overview).`}
      </MarkdownBlock>
      <YamlBlock value={modeline} label="Editor modeline" />
      <p className="text-sm text-muted-foreground">
        Schema URL: <code className="font-mono">{origin}{kind.schemaPath}</code>
      </p>
    </div>
  );
}

export interface KindDetailProps {
  kind: KindDescription;
  tab: KindTab;
  onTabChange: (tab: KindTab) => void;
  /** Where the page of another kind lives (a deep link). */
  hrefForKind: (name: string) => string;
}

/** Everything about one kind, in tabs. */
export function KindDetail({ kind, tab, onTabChange, hrefForKind }: KindDetailProps) {
  const tabs = KIND_TABS.filter(
    (id) =>
      (id !== "extensions" || kind.extensions.length > 0) &&
      (id !== "variants" || kind.specSchemaDocumentation.length > 0),
  );
  const active = tabs.includes(tab) ? tab : "about";
  return (
    <div className="space-y-4">
      <header className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-lg font-semibold text-foreground">{kind.kind}</h3>
          <Badge variant="secondary" className="font-mono text-xs">
            {kind.apiVersion}
          </Badge>
          {kind.plugin && (
            <Badge variant="outline" className="text-xs">
              {kind.plugin.title}
            </Badge>
          )}
          {kind.docs?.deprecated && (
            <Badge variant="destructive" className="text-xs">
              deprecated
            </Badge>
          )}
        </div>
        {kind.docs && <p className="text-sm text-muted-foreground">{kind.docs.summary}</p>}
      </header>
      <div className="overflow-x-auto">
        <div className="min-w-max">
          {/* A segmented control, not tabs: Developer tools already has its
              section tabs above this page. */}
          <SegmentedControl
            ariaLabel="Kind details"
            options={tabs.map((id) => ({ value: id, label: TAB_LABEL[id] }))}
            value={active}
            onValueChange={onTabChange}
          />
        </div>
      </div>
      <div className="pt-2">
        {active === "about" && <About kind={kind} hrefForKind={hrefForKind} />}
        {active === "fields" && <Fields kind={kind} />}
        {active === "examples" && <Examples kind={kind} />}
        {active === "extensions" && <Extensions kind={kind} />}
        {active === "variants" && <Variants kind={kind} />}
        {active === "editor" && <EditorSetup kind={kind} />}
      </div>
    </div>
  );
}
