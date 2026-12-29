import { execFile } from "child_process";
import { promises as fs } from "fs";
import * as http from "http";
import { promisify } from "util";

export type Endpoint = { port: number; path: string };
export type Check = Endpoint & { ms: number; status: string; ok: boolean; time: number };

export function endpoints(text: string): Endpoint[] {
  if (!text.trim()) return [];
  const lines = [...new Set(text.split(",").map((s) => s.trim()))];
  if (lines.length > 12) throw new Error("Choose up to 12 endpoints.");
  return lines.map((s) => {
    const match = /^(\d{1,5})(\/[\w./~-]*)?$/.exec(s);
    if (!match || !+match[1] || +match[1] > 65535 || s.includes("//") || s.includes("..") || s.length > 256) {
      throw new Error("Use a loopback port and an optional path, e.g. 3000/health, 8000/ready.");
    }
    return { port: Number(match[1]), path: match[2] || "/" };
  });
}

/** Read only the HTTP status line. Never follow a redirect or keep a body. */
export function checkHealth(endpoint: Endpoint, timeout = 3000): Promise<Check> {
  return new Promise((resolve) => {
    const start = Date.now();
    const request = http.get({ hostname: "127.0.0.1", port: endpoint.port, path: endpoint.path, agent: false });
    const timer = setTimeout(() => finish("Timed out"), timeout);
    function finish(status: string, ok = false) {
      clearTimeout(timer);
      resolve({ ...endpoint, ms: Date.now() - start, time: Date.now(), status, ok });
      request.destroy();
    }
    request.once("response", (res) => {
      const code = res.statusCode ?? 0;
      finish("HTTP " + code, code >= 200 && code < 300);
      res.destroy();
    });
    request.once("error", (e: NodeJS.ErrnoException) =>
      finish(e.code === "ECONNREFUSED" ? "Connection refused" : "Unavailable"),
    );
  });
}

export function commandPorts(command: string): number[] {
  const matches = command.matchAll(
    /(?:\bPORT\s*=\s*|(?:^|\s)(?:--port|-p)(?:=|\s+)|(?:localhost|127\.0\.0\.1):)["']?(\d{1,5})\b/gi,
  );
  return [...new Set(Array.from(matches, (m) => +m[1]).filter((n) => n > 0 && n <= 65535))];
}

// Query the host's listening table, without sending network probes.
export async function listeningPorts(): Promise<number[]> {
  const ports = new Set<number>();
  if (process.platform === "linux") {
    for (const family of ["tcp", "tcp6"]) {
      const data = await fs.readFile("/proc/net/" + family, "utf8").catch((e) => {
        if (family === "tcp6" && e.code === "ENOENT") return "";
        throw e;
      });
      for (const line of data.split("\n")) {
        const cols = line.trim().split(/\s+/);
        if (cols[3] === "0A") ports.add(parseInt(cols[1].split(":")[1], 16));
      }
    }
  } else {
    const win = process.platform === "win32";
    const { stdout } = await promisify(execFile)("netstat", ["-an", "-p", "tcp"], { timeout: 4000, windowsHide: true });
    for (const line of stdout.split("\n")) {
      if (!/\bLISTEN(?:ING)?\b/i.test(line)) continue;
      const local = line.trim().split(/\s+/)[win ? 1 : 3];
      const port = local?.match(/[.:](\d+)$/)?.[1];
      if (port) ports.add(+port);
    }
  }
  return [...ports].sort((a, b) => a - b);
}
