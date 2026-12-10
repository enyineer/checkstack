#!/usr/bin/env bun
import path from "node:path";
import { parseArgs } from "node:util";
import { extractErrorMessage } from "@checkstack/common";
import { formatCompatReport, runCompat } from "../compat/run";

const USAGE = `Usage: checkstack-scripts compat [options]

Checks that the @checkstack/* symbols a plugin imports still exist in the
installed Checkstack host packages (each ships an exports-snapshot.json).

Options:
  --dir <path>      Plugin root (default: current directory)
  --against <dir>   Check against the snapshots found under <dir> (another host
                    version: a checkout, a node_modules folder, or a folder of
                    <package>.json snapshot files) instead of the installed ones
  --strict          Treat a host package without a snapshot as an error
  --json            Print the report as JSON
  -h, --help        Show this help
`;

/** Runs the command and returns the process exit code. */
export function runCompatCommand({ argv }: { argv: string[] }): number {
  const { values } = parseArgs({
    args: argv,
    options: {
      dir: { type: "string" },
      against: { type: "string" },
      strict: { type: "boolean", default: false },
      json: { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
  });
  if (values.help) {
    console.log(USAGE);
    return 0;
  }
  try {
    const report = runCompat({
      rootDir: path.resolve(values.dir ?? process.cwd()),
      against: values.against,
      strict: values.strict,
    });
    console.log(
      values.json
        ? JSON.stringify(report, null, 2)
        : formatCompatReport({ report }),
    );
    return report.errors > 0 ? 1 : 0;
  } catch (error) {
    console.error(extractErrorMessage(error));
    return 2;
  }
}

if (import.meta.main) {
  process.exit(runCompatCommand({ argv: process.argv.slice(2) }));
}
