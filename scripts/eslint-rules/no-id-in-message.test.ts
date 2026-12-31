import { describe, it } from "bun:test";
import { RuleTester } from "eslint";

import { noIdInMessage } from "./no-id-in-message.mjs";

RuleTester.describe = (text, fn) => describe(text, fn);
RuleTester.it = (text, fn) => it(text, fn);
RuleTester.itOnly = (text, fn) => it(text, fn);

const ruleTester = new RuleTester({
  languageOptions: { ecmaVersion: 2022, sourceType: "module" },
});

const error = { messageId: "idInMessage" };

ruleTester.run("no-id-in-message", noIdInMessage, {
  valid: [
    // Structured data and log lines keep the id.
    { code: `throw new ORPCError("NOT_FOUND", { message: noLongerExistsText({ thing: "system" }), data: { systemId } });` },
    { code: "logger.info(`Created system ${systemId}`);" },
    { code: "this.deps.logger.error(`Run failed`, { error: `run ${runId} failed` });" },
    // Keys, routes and SQL are not sentences.
    { code: "const key = `system:${systemId}`;" },
    { code: "const jobId = () => `run-${configurationId}-${systemId}`;" },
    { code: "const q = { message: sql`select the system ${systemId} now` };" },
    // Slugs and definition ids are not record ids.
    { code: "throw new Error(`Plugin ${pluginId} is not installed`);" },
    { code: "throw new Error(`The strategy ${strategyId} is not installed`);" },
    { code: "throw new Error(`Invalid arguments for ${tool.id}.`);" },
    { code: "throw new Error(`Capability ${capability.id} is defined more than once.`);" },
    { code: "const d = { description: `Secret backend ${id} is read-only` };" },
    { code: "problems.push(`Unknown check item ${collectorId}.`);" },
    // A name says it.
    { code: "throw new Error(`The system \"${system.name}\" already exists`);" },
    // Not a text a person reads.
    { code: "const what = { what: `core.resource.updated for system ${systemId}` };" },
  ],
  invalid: [
    { code: "throw new ORPCError(\"NOT_FOUND\", { message: `System ${systemId} not found` });", errors: [error] },
    { code: "throw new Error(`Incident ${incidentId} not found`);", errors: [error] },
    { code: "throw new ConflictError(`Already linked to ${config.sourceSystemId} and ${config.targetSystemId}`);", errors: [error, error] },
    { code: "class TeamNotFoundError extends Error { constructor(teamId) { super(`Team ${teamId} does not exist`); } }", errors: [error] },
    { code: "throw new Error(\"Unknown environment \" + environmentId);", errors: [error] },
    { code: "const x = { summary: `Would resolve incident \"${incident.title}\" (${incidentId}).` };", errors: [error] },
    { code: "const x = { title: config.title ?? `Automation maintenance (${config.systemId})` };", errors: [error] },
    { code: "const x = { description: `Team channel ${id} is off` };", errors: [error] },
    { code: "const x = { message: `Automation ${input.id} has no triggers` };", errors: [error] },
    { code: "const x = { body: `It was opened for ${incident.id} today` };", errors: [error] },
    { code: "const x = { subject: `Access denied to resource ${rule.resource}:${resourceId}` };", errors: [error] },
    { code: "const x = { message: `No health check found with id \"${input.id}\".` };", errors: [error] },
    { code: "const x = { message: `These dashboards no longer exist: ${missingIds.join(\", \")}.` };", errors: [error] },
    { code: "const x = `${what} ${id} not found`; const message = `${what} ${id} not found`;", errors: [error] },
    { code: "dryRunProblems(`Problem ${config.problemId} was not found.`);", errors: [error] },
    { code: "problems.push(`System ${systemId} was not found.`);", errors: [error] },
    { code: "function describeChange() { return `Mute the pattern on stream ${input.streamId} now`; }", errors: [error] },
  ],
});
