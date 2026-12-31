#!/usr/bin/env bun
import path from "node:path";
import { runDoctor } from "../doctor/doctor";
import {
  DOCTOR_CHECK_DESCRIPTIONS,
  formatReport,
  type DoctorCheck,
} from "../doctor/report";

/**
 * `checkstack-scripts doctor [dir] [--json]`
 *
 * Runs the platform's auditors against a plugin package (or a workspace of
 * them) and reports every finding at once. Exit 0 = clean, 1 = findings,
 * 2 = doctor could not run (not a plugin directory).
 */

interface Args {
  dir: string;
  json: boolean;
  help: boolean;
}

export function parseDoctorArgs({ raw }: { raw: readonly string[] }): Args {
  const args: Args = { dir: process.cwd(), json: false, help: false };
  for (let i = 0; i < raw.length; i++) {
    const arg = raw[i]!;
    switch (arg) {
      case "--json": {
        args.json = true;
        break;
      }
      case "--help":
      case "-h": {
        args.help = true;
        break;
      }
      case "--cwd": {
        args.dir = path.resolve(raw[++i] ?? ".");
        break;
      }
      default: {
        if (arg.startsWith("-")) throw new Error(`Unknown option: ${arg}`);
        args.dir = path.resolve(arg);
      }
    }
  }
  return args;
}

export function doctorHelp(): string {
  const checks = (Object.keys(DOCTOR_CHECK_DESCRIPTIONS) as DoctorCheck[])
    .map((check) => `  ${check.padEnd(20)} ${DOCTOR_CHECK_DESCRIPTIONS[check]}`)
    .join("\n");
  return `Usage: checkstack-scripts doctor [dir] [options]

Audits a Checkstack plugin the way the platform's own CI guards do, and
reports every finding at once. Run it from a plugin package (it also covers the
siblings listed in checkstack.bundle) or from a workspace root (it covers every
plugin package in the workspace). \`plugin-pack\` runs it before packing.

Options:
  --json         Print the report as JSON.
  --cwd <dir>    Run as if invoked from <dir> (a positional <dir> works too).
  --help, -h     Show this message.

Exit code: 0 clean, 1 findings, 2 doctor could not run.

Checks:
${checks}
`;
}

export async function runDoctorCommand({
  raw,
}: {
  raw: readonly string[];
}): Promise<number> {
  let args: Args;
  try {
    args = parseDoctorArgs({ raw });
  } catch (error) {
    console.error((error as Error).message);
    return 2;
  }
  if (args.help) {
    console.log(doctorHelp());
    return 0;
  }
  try {
    const report = await runDoctor({ dir: args.dir });
    if (args.json) console.log(JSON.stringify(report, undefined, 2));
    else console.log(formatReport({ report }));
    return report.findings.length === 0 ? 0 : 1;
  } catch (error) {
    console.error(`doctor could not run: ${(error as Error).message}`);
    return 2;
  }
}

if (import.meta.main) {
  process.exit(await runDoctorCommand({ raw: process.argv.slice(2) }));
}
