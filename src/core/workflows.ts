export type Pause = { step: string; at: string; branch?: string; revision?: string; file?: string; line?: number };
export function pauseFor(pauses: Pause[], branch?: string): Pause | undefined {
  return pauses.find((p) => p.branch === branch) ?? pauses[0];
}

export function handoff(
  name: string,
  pause: Pause | undefined,
  branch: string | undefined,
  revision: string | undefined,
  files: string[],
) {
  const refs = new Set([...(pause?.file ? [pause.file] : []), ...files]);
  return [
    "# " + name,
    "",
    "## Next step",
    pause?.step || "Describe the next step here.",
    "",
    "## Git",
    "Current branch: " + (branch || "Unknown"),
    "Current revision: " + (revision || "Unavailable"),
    ...(pause?.revision ? ["Paused at: " + (pause.branch || "HEAD") + " (" + pause.revision + ")"] : []),
    "",
    "## References",
    ...[...refs].map((f) => "- " + f + (f === pause?.file && pause.line ? ":" + pause.line : "")),
    "",
  ].join("\n");
}

export function agentName(command: string): string | undefined {
  // Match only the executable. Arguments can contain private prompts.
  const match =
    /^\s*(?:(?:npx|bunx|pnpm\s+dlx)\s+(?:-y\s+)?)?(?:[^\s]*[\\/])?(codex|claude|gemini|copilot|opencode|aider)(?:\.(?:exe|cmd|ps1))?(?:@[^\s]+)?(?:\s|$)/i.exec(
      command,
    );
  return match?.[1].toLowerCase();
}

export const filters = ["@paused", "@dirty", "@unpushed", "@missing", "@terminal"];
export function matchesProject(query: string, flags: string[], fields: (string | undefined)[]): boolean {
  const text = fields.join(" ").toLowerCase();
  return query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .every((term) => (filters.includes(term) ? flags.includes(term) : text.includes(term)));
}
