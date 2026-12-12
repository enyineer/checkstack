import { describe, expect, it, spyOn } from "bun:test";
import os from "node:os";
import { doctorHelp, parseDoctorArgs, runDoctorCommand } from "./doctor";
import { DOCTOR_CHECK_DESCRIPTIONS } from "../doctor/report";

describe("parseDoctorArgs", () => {
  it("takes a positional directory, --json and --cwd", () => {
    expect(parseDoctorArgs({ raw: ["/tmp/plugin", "--json"] })).toMatchObject({
      dir: "/tmp/plugin",
      json: true,
    });
    expect(parseDoctorArgs({ raw: ["--cwd", "/tmp/x"] }).dir).toBe("/tmp/x");
    expect(parseDoctorArgs({ raw: ["-h"] }).help).toBe(true);
  });

  it("rejects an unknown option", () => {
    expect(() => parseDoctorArgs({ raw: ["--fast"] })).toThrow(/Unknown option/);
  });
});

describe("doctorHelp", () => {
  it("lists every check and the exit codes", () => {
    const help = doctorHelp();
    for (const check of Object.keys(DOCTOR_CHECK_DESCRIPTIONS)) {
      expect(help).toContain(check);
    }
    expect(help).toContain("Exit code");
  });
});

describe("runDoctorCommand", () => {
  it("exits 2 when the directory is not a plugin", async () => {
    const error = spyOn(console, "error").mockImplementation(() => {});
    try {
      expect(await runDoctorCommand({ raw: [os.tmpdir()] })).toBe(2);
    } finally {
      error.mockRestore();
    }
  });

  it("exits 2 on a bad option and prints help with exit 0", async () => {
    const error = spyOn(console, "error").mockImplementation(() => {});
    const log = spyOn(console, "log").mockImplementation(() => {});
    try {
      expect(await runDoctorCommand({ raw: ["--nope"] })).toBe(2);
      expect(await runDoctorCommand({ raw: ["--help"] })).toBe(0);
    } finally {
      error.mockRestore();
      log.mockRestore();
    }
  });
});
