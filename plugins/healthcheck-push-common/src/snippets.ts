import { buildPushUrl, PUSH_TOKEN_PLACEHOLDER } from "./token";

export type PushSnippetId = "curl" | "cron" | "systemd" | "powershell";

export interface PushSnippet {
  id: PushSnippetId;
  label: string;
  description: string;
  code: string;
}

/**
 * Copy-paste setup snippets for a push endpoint. `token` is the freshly minted
 * secret at creation/rotation time; omit it afterwards and a visible
 * placeholder is rendered instead (the real token is never retrievable again).
 *
 * Every snippet uses a hard timeout plus retries so a Checkstack outage never
 * hangs or fails the job being monitored, and none contains an em-dash.
 */
export function buildPushSnippets({
  origin,
  token,
  expectStartPing = false,
}: {
  origin: string;
  token?: string;
  expectStartPing?: boolean;
}): PushSnippet[] {
  const secret = token ?? PUSH_TOKEN_PLACEHOLDER;
  const url = buildPushUrl({ origin, token: secret });
  const startUrl = buildPushUrl({ origin, token: secret, action: "start" });
  const failUrl = buildPushUrl({ origin, token: secret, action: "fail" });

  const curlBase = "curl -fsS -m 10 --retry 3 -o /dev/null";

  const curl = expectStartPing
    ? [
        `# Tell Checkstack the job started (measures its duration)`,
        `${curlBase} ${startUrl}`,
        ``,
        `/path/to/your-job.sh`,
        `# The exit code decides ok or fail: 0 = ok, anything else = fail`,
        `${curlBase} ${url}/$?`,
      ].join("\n")
    : [
        `# Report success`,
        `${curlBase} ${url}`,
        ``,
        `# Report failure, with an optional message`,
        `${curlBase} --data-urlencode "message=backup failed" ${failUrl}`,
        ``,
        `# Report the exit code of the last command (0 = ok, anything else = fail)`,
        `${curlBase} ${url}/$?`,
      ].join("\n");

  const cron = expectStartPing
    ? `0 2 * * * ${curlBase} ${startUrl}; /usr/local/bin/backup.sh; ${curlBase} ${url}/$?`
    : `0 2 * * * /usr/local/bin/backup.sh; ${curlBase} ${url}/$?`;

  const systemd = [
    `[Unit]`,
    `Description=Nightly backup`,
    ``,
    `[Service]`,
    `Type=oneshot`,
    ...(expectStartPing ? [`ExecStartPre=/usr/bin/curl -fsS -m 10 --retry 3 -o /dev/null ${startUrl}`] : []),
    `ExecStart=/usr/local/bin/backup.sh`,
    `# ExecStopPost runs on success and failure; SERVICE_RESULT tells them apart`,
    `# ($$ keeps systemd from expanding the variable before the shell sees it)`,
    `ExecStopPost=/bin/sh -c 'if [ "$$SERVICE_RESULT" = success ]; then /usr/bin/curl -fsS -m 10 --retry 3 -o /dev/null ${url}; else /usr/bin/curl -fsS -m 10 --retry 3 -o /dev/null ${failUrl}; fi'`,
  ].join("\n");

  const powershell = [
    `try {`,
    ...(expectStartPing
      ? [`  Invoke-RestMethod -Uri '${startUrl}' -Method Post -TimeoutSec 10 | Out-Null`]
      : []),
    String.raw`  & 'C:\jobs\backup.ps1'`,
    `  if ($LASTEXITCODE -ne 0) { throw "job exited with $LASTEXITCODE" }`,
    `  Invoke-RestMethod -Uri '${url}' -Method Post -TimeoutSec 10 | Out-Null`,
    `} catch {`,
    `  Invoke-RestMethod -Uri '${failUrl}' -Method Post -Body @{ message = $_.Exception.Message } -TimeoutSec 10 | Out-Null`,
    `}`,
  ].join("\n");

  return [
    {
      id: "curl",
      label: "curl",
      description:
        "Call the URL from any shell. The path accepts an exit code, so $? reports ok or fail in one call.",
      code: curl,
    },
    {
      id: "cron",
      label: "crontab",
      description: "One crontab line that runs the job and then reports its exit code.",
      code: cron,
    },
    {
      id: "systemd",
      label: "systemd",
      description: "A oneshot service unit that reports success or failure when the run ends.",
      code: systemd,
    },
    {
      id: "powershell",
      label: "PowerShell",
      description: "A Windows Task Scheduler script that reports success or failure.",
      code: powershell,
    },
  ];
}
