import { describe, it } from "bun:test";
import { RuleTester } from "eslint";

import { noRawIdDisplay } from "./no-raw-id-display.mjs";

RuleTester.describe = (text, fn) => describe(text, fn);
RuleTester.it = (text, fn) => it(text, fn);
RuleTester.itOnly = (text, fn) => it(text, fn);

const ruleTester = new RuleTester({
  languageOptions: {
    ecmaVersion: 2022,
    sourceType: "module",
    parserOptions: { ecmaFeatures: { jsx: true } },
  },
});

ruleTester.run("no-raw-id-display", noRawIdDisplay, {
  valid: [
    // Names are what users read.
    { code: `const A = () => <span>{team.name}</span>;` },
    // Ids in non-display positions.
    { code: `const A = () => <Row key={item.id} id={item.id} data-id={item.id} />;` },
    { code: `const A = () => <Link to={\`/teams/\${team.id}\`} href={url(team.id)} />;` },
    { code: `const A = () => <Select value={team.id} onValueChange={(v) => setId(v)} />;` },
    { code: `const A = () => <label htmlFor={fieldId}>Name</label>;` },
    { code: `const a = useQuery({ queryKey: ["team", team.id] });` },
    { code: `const same = a.id === b.id;` },
    { code: `const a = load(team.id);` },
    // The escape hatch component: the id goes in a value prop.
    { code: `const A = () => <IdText value={request.id} />;` },
    { code: `const A = () => <CopyableValue label="Request id" value={requestId} />;` },
    // Plugin-defined ids: allowlisted with a reason (element attribute or comment).
    {
      code: `const A = () => <IdText value={row.collectorId} data-id-display="technical details" />;`,
    },
    {
      code: `const A = () => (\n  // id-display: the raw key is the point of this view\n  <IdText value={row.kindId} />\n);`,
    },
    // `split(".")` on a non-id is fine; allowlisted on an id.
    { code: `const parts = path.split(".");` },
    {
      code: `// id-display: parses a stored dotted path, not a name\nconst parts = resourceType.split(".");`,
    },
    // A raw id with an `// id-display:` reason is allowlisted.
    {
      code: `// id-display: error message for developers\nconst label = \`Renderer \${renderer.id}\`;`,
    },
    // A fallback to a constant is fine.
    { code: `const label = person.name ?? "Unknown person";` },
    // Both sides are ids: plain id plumbing, not display.
    { code: `const id = props.id ?? params.id;` },
    { code: `const target = selected ?? fallbackId;` },
    // Picker option with a name label.
    { code: `const o = items.map((s) => ({ value: s.id, label: s.name }));` },
    // A guard on an id is not display.
    { code: `const A = () => <div>{systemId && <Panel />}{ok ? <A /> : null}</div>;` },
    // A form field's validation message is not an id.
    { code: `const A = () => <FormError>{errors.systemId}</FormError>;` },
    // Words that merely end in "id".
    { code: `const A = () => <span>{valid}{paid}{grid}</span>;` },
    // A human-readable key (never a UUID) may sit beside a real title.
    { code: `const A = () => <div><h3>{ns.title}</h3><IdText value={ns.id} kind="key" /></div>;` },
    // A labelled id inline in a sentence is not a row subtitle.
    { code: `const A = () => <p>Request id: <IdText value={request.id} /></p>;` },
    // A labelled trace id under a label is content, not the record's key.
    { code: `const A = () => <div><span>Trace id</span><IdText value={event.traceId} /></div>;` },
    { code: `const A = () => <div><span>Trace id</span><CopyableValue value={event.id} /></div>;` },
    // A quoted id that is the only content of its row (no name above it).
    { code: `const A = () => <div><IdText value={job.id} /></div>;` },
    // A heading with text around the IdText is not "the id is the title".
    { code: `const A = () => <h3>Request <IdText value={req.id} /></h3>;` },
  ],
  invalid: [
    // The satellites list bug: a record's UUID as the subtitle under its name.
    {
      code: `const A = () => <div><p>{sat.name}</p><p className="text-xs"><IdText value={sat.id} /></p></div>;`,
      errors: [{ messageId: "idSubtitle" }],
    },
    {
      code: `const A = () => <div><span>{sat.name}</span><IdText value={sat.id} /></div>;`,
      errors: [{ messageId: "idSubtitle" }],
    },
    // A technical key (the generated system name) shown as text.
    {
      code: `const A = () => <span className="font-mono">{entry.systemKey}</span>;`,
      errors: [{ messageId: "rawId" }],
    },
    // IdText as the entire heading (the Storage page's feature titles).
    {
      code: `const A = () => <h3><IdText value={namespace.id} className="text-base" /></h3>;`,
      errors: [{ messageId: "idAsHeading" }],
    },
    {
      code: `const A = () => <span>{team.id}</span>;`,
      errors: [{ messageId: "rawId" }],
    },
    {
      code: `const A = () => <span>{teamId}</span>;`,
      errors: [{ messageId: "rawId" }],
    },
    {
      code: `const A = () => <Badge label={user.id} />;`,
      errors: [{ messageId: "rawId" }],
    },
    {
      code: `const A = () => <Input placeholder={\`Search \${systemId}\`} aria-label={x.id} />;`,
      errors: [{ messageId: "rawId" }, { messageId: "rawId" }],
    },
    {
      code: `const A = () => <p>{ids.join(", ")}</p>;`,
      errors: [{ messageId: "rawId" }],
    },
    {
      code: `const A = () => <p>{items.map((i) => i.id).join(", ")}</p>;`,
      errors: [{ messageId: "rawId" }],
    },
    {
      code: `const A = () => <p>{\`Team \${team.id}\`}</p>;`,
      errors: [{ messageId: "rawId" }],
    },
    {
      code: `const A = () => <p>{id.slice(0, 8)}</p>;`,
      errors: [{ messageId: "rawId" }],
    },
    {
      code: `const A = () => <p>{cond ? person.name : person.id}</p>;`,
      errors: [{ messageId: "rawId" }],
    },
    // The exact shape of the escalation-policy bug.
    {
      code: `const label = names[target.userId] ?? target.userId;`,
      errors: [{ messageId: "idFallback" }],
    },
    {
      code: `const label = person.name ?? person.id;`,
      errors: [{ messageId: "idFallback" }],
    },
    {
      code: `const label = x.name || x.id;`,
      errors: [{ messageId: "idFallback" }],
    },
    {
      code: `const label = x.title ? x.title : x.id;`,
      errors: [{ messageId: "idFallback" }],
    },
    {
      code: `const label = a.name ?? a.displayName ?? a.id;`,
      errors: [{ messageId: "idFallback" }],
    },
    // Picker options.
    {
      code: `const o = items.map((s) => ({ value: s.id, label: s.id }));`,
      errors: [{ messageId: "rawId" }],
    },
    // A plugin-defined id used as the label of an IdText / CopyableValue.
    {
      code: `const A = () => <IdText value={row.collectorId} />;`,
      errors: [{ messageId: "definitionIdLabel" }],
    },
    {
      code: `const A = () => <IdText value={template.ownerPluginId} />;`,
      errors: [{ messageId: "definitionIdLabel" }],
    },
    {
      code: `const A = () => <CopyableValue value={step.actionId} />;`,
      errors: [{ messageId: "definitionIdLabel" }],
    },
    // An empty reason does not allowlist.
    {
      code: `const A = () => <IdText value={row.kindId} data-id-display="" />;`,
      errors: [{ messageId: "definitionIdLabel" }],
    },
    // A noun guessed from a plugin-defined id.
    {
      code: `const noun = resourceType.split(".").at(-1);`,
      errors: [{ messageId: "splitDefinitionId" }],
    },
    {
      code: `const [pluginId] = qualifiedId.split(".");`,
      errors: [{ messageId: "splitDefinitionId" }],
    },
    // `label ?? <x>Id` fallbacks.
    {
      code: `const label = verdict.label ?? strategyId;`,
      errors: [{ messageId: "idFallback" }],
    },
  ],
});

// Pure `*.logic.ts` view-model code: only plugin-DEFINED ids are flagged.
ruleTester.run("no-raw-id-display (definitionOnly)", noRawIdDisplay, {
  valid: [
    // A record id is a component concern, not flagged in logic code.
    { code: `const label = person.name ?? person.userId;`, options: [{ definitionOnly: true }] },
    { code: "const text = `Team ${teamId}`;", options: [{ definitionOnly: true }] },
    // Allowlisted with a reason.
    {
      code: `// id-display: the id is the point\nconst label = verdict.label ?? strategyId;`,
      options: [{ definitionOnly: true }],
    },
  ],
  invalid: [
    {
      code: `const label = verdict.label ?? strategyId;`,
      options: [{ definitionOnly: true }],
      errors: [{ messageId: "idFallback" }],
    },
    {
      code: `const label = { title: row.collectorId };`,
      options: [{ definitionOnly: true }],
      errors: [{ messageId: "rawId" }],
    },
  ],
});
