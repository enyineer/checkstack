import { afterAll, describe, expect, it } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  buildSatelliteDeployCommand,
  coreUrlProblem,
  isLoopbackUrl,
  satelliteImage,
  SATELLITE_IMAGE_CHOICES,
} from "./deploy-command";

const workDir = mkdtempSync(path.join(tmpdir(), "satellite-command-"));
afterAll(() => rmSync(workDir, { recursive: true, force: true }));

const args = {
  coreUrl: "https://checkstack.example.com",
  clientId: "11111111-1111-4111-8111-111111111111",
  token: "csat_example_token",
  imageTag: "1.0.0-rc.18",
} as const;

/** Whether the shell can read the text at all: nothing runs. */
function shellSyntaxErrors({ command }: { command: string }): string {
  return Bun.spawnSync(["sh", "-n"], { stdin: Buffer.from(command) }).stderr.toString();
}

/** Runs the command with a stand-in `docker` and returns the arguments of each call. */
function dockerCalls({ command }: { command: string }): string[][] {
  const standIn = String.raw`docker() { for a in "$@"; do printf '%s\n' "$a" >&2; done; printf '%s\n' "--end--" >&2; }`;
  const run = Bun.spawnSync(["sh", "-c", `${standIn}\n${command}`], { cwd: workDir });
  expect(run.exitCode).toBe(0);
  return run.stderr
    .toString()
    .split("--end--\n")
    .filter((call) => call !== "")
    .map((call) => call.trimEnd().split("\n"));
}

describe("satelliteImage", () => {
  it("names the standard and the browser image", () => {
    expect(satelliteImage({ variant: "standard", tag: "1.0.0-rc.18" })).toBe(
      "ghcr.io/enyineer/checkstack-satellite:1.0.0-rc.18",
    );
    expect(satelliteImage({ variant: "browser", tag: "1.0.0-rc.18" })).toBe(
      "ghcr.io/enyineer/checkstack-satellite-browser:1.0.0-rc.18",
    );
  });
});

describe("buildSatelliteDeployCommand", () => {
  for (const variant of ["standard", "browser"] as const) {
    for (const replacesContainer of [false, true]) {
      const name = `${variant} image, ${replacesContainer ? "replaced" : "new"} token`;

      it(`can be pasted as it is (${name})`, () => {
        const command = buildSatelliteDeployCommand({ ...args, variant, replacesContainer });
        expect(shellSyntaxErrors({ command })).toBe("");
        // No placeholder to fill in, and no comment: a pasted "#" is a command in zsh.
        expect(command).not.toMatch(/<[^>\s]*>/);
        expect(command).not.toContain("#");

        const calls = dockerCalls({ command });
        const image = satelliteImage({ variant, tag: args.imageTag });
        expect(calls[0]).toEqual(["run", "--rm", image, "print-seccomp"]);
        expect(calls.length).toBe(replacesContainer ? 3 : 2);
        // The old container still holds the name, so it goes first.
        if (replacesContainer) expect(calls[1]).toEqual(["rm", "-fv", "checkstack-satellite"]);
        const start = calls.at(-1) ?? [];
        expect(start).toContain(`CHECKSTACK_CORE_URL=${args.coreUrl}`);
        expect(start).toContain(`CHECKSTACK_SATELLITE_CLIENT_ID=${args.clientId}`);
        expect(start).toContain(`CHECKSTACK_SATELLITE_TOKEN=${args.token}`);
        expect(start).toContain("seccomp=checkstack-userns.json");
        expect(start).toContain("systempaths=unconfined");
        expect(start).toContain("apparmor=unconfined");
        expect(start.at(-1)).toBe(image);
      });
    }
  }

  it("hands any address over unchanged, also one the shell would act on", () => {
    const coreUrl = "https://user:p$(id)'&;`x`@checkstack.example.com:8443/base path";
    const command = buildSatelliteDeployCommand({ ...args, coreUrl, variant: "standard" });
    expect(shellSyntaxErrors({ command })).toBe("");
    expect(dockerCalls({ command }).at(-1)).toContain(`CHECKSTACK_CORE_URL=${coreUrl}`);
  });

  it("drops the slash at the end of the address", () => {
    const command = buildSatelliteDeployCommand({ ...args, coreUrl: `${args.coreUrl}/ `, variant: "standard" });
    expect(command).toContain(`CHECKSTACK_CORE_URL='${args.coreUrl}'`);
  });

  it("offers exactly the two variants, standard first", () => {
    expect(SATELLITE_IMAGE_CHOICES.map((choice) => choice.value)).toEqual(["standard", "browser"]);
  });
});

describe("the address of Checkstack", () => {
  it("must be a web address", () => {
    expect(coreUrlProblem({ url: args.coreUrl })).toBeUndefined();
    expect(coreUrlProblem({ url: " http://10.0.0.5:3000 " })).toBeUndefined();
    for (const url of ["", "checkstack.example.com", "ftp://x.example"]) {
      expect(coreUrlProblem({ url })).toContain("https://");
    }
  });

  it("knows an address that only works on the same machine", () => {
    for (const url of ["http://localhost:3000", "http://127.0.0.1:3000", "http://[::1]:3000"]) {
      expect(isLoopbackUrl({ url })).toBe(true);
    }
    expect(isLoopbackUrl({ url: args.coreUrl })).toBe(false);
    expect(isLoopbackUrl({ url: "" })).toBe(false);
  });
});
