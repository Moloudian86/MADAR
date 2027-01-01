import { execFile } from "child_process";

/**
 * The ONLY place provisioning talks to Docker: the `docker` CLI with an argument array.
 * Never a shell string, so owner input (school name, slug, admin name) can never become a command.
 * Local mode only: Central reaches the host Docker through the mounted socket (root-equivalent — see docs/PROVISIONING.md).
 */
export interface DockerResult { code: number; stdout: string; stderr: string }

export function docker(args: string[], timeoutMs = 120_000): Promise<DockerResult> {
  return new Promise((resolve) => {
    execFile("docker", args, { timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024, windowsHide: true }, (err, stdout, stderr) => {
      const code = err && typeof (err as { code?: unknown }).code === "number" ? ((err as { code: number }).code) : err ? 1 : 0;
      resolve({ code, stdout: String(stdout ?? ""), stderr: String(stderr ?? (err && code !== 0 ? err.message : "")) });
    });
  });
}

/** Runs a docker command that must succeed; the error carries the last lines of stderr (callers sanitise secrets out). */
export async function dockerOk(args: string[], what: string, timeoutMs?: number): Promise<string> {
  const r = await docker(args, timeoutMs);
  if (r.code !== 0) throw new Error(`${what} failed: ${(r.stderr || r.stdout).trim().split(/\r?\n/).slice(-3).join(" ")}`);
  return r.stdout.trim();
}

export interface ContainerInfo { exists: boolean; running: boolean; labels: Record<string, string>; env: Record<string, string> }

export async function inspectContainer(name: string): Promise<ContainerInfo> {
  const r = await docker(["inspect", "--format", "{{json .}}", name], 30_000);
  if (r.code !== 0) return { exists: false, running: false, labels: {}, env: {} };
  try {
    const j = JSON.parse(r.stdout) as { State?: { Running?: boolean }; Config?: { Labels?: Record<string, string>; Env?: string[] } };
    const env: Record<string, string> = {};
    for (const line of j.Config?.Env ?? []) {
      const i = line.indexOf("=");
      if (i > 0) env[line.slice(0, i)] = line.slice(i + 1);
    }
    return { exists: true, running: !!j.State?.Running, labels: j.Config?.Labels ?? {}, env };
  } catch {
    return { exists: true, running: false, labels: {}, env: {} };
  }
}

export async function containerLogsTail(name: string, lines = 20): Promise<string> {
  const r = await docker(["logs", "--tail", String(lines), name], 30_000);
  return `${r.stdout}\n${r.stderr}`.trim().split(/\r?\n/).slice(-lines).join(" | ");
}
