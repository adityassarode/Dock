export type PersonalEntry = { name: string; value?: string };

export const keyName = /^[A-Za-z_][A-Za-z0-9_]*$/;
export const oneLine = (s: string): boolean => !/[\r\n\0]/.test(s) && !!s.trim();

// Only normalize the package, extras and version specifiers. Leave direct
// references, marker expressions, comments and pip options alone.
export function normalizeRequirement(raw: string): string {
  const line = raw.trim();
  const head = line.split(/[;#]|\s--/, 1)[0].trimEnd();
  const parts = /^([a-zA-Z0-9][\w.-]*)(\s*\[[\w.,\s-]+\])?(.*)$/.exec(head);
  if (!parts) return line;
  const [, name, extras = "", versions] = parts;
  if (versions && !/^\s*\(?\s*(?:===|==|!=|~=|<=|>=|<|>)/.test(versions)) return line;
  const compact = versions.replace(/\s*(===|==|!=|~=|<=|>=|[<>,()])\s*/g, "$1");
  return name + extras.replace(/\s/g, "") + compact + line.slice(head.length);
}

export const isAssignment = (line: string): boolean => /^(?:export\s+)?[A-Za-z_][A-Za-z0-9_]*\s*=(?!=)/.test(line.trim());

type Batch = { entries: PersonalEntry[]; skipped: number } | { error: string };

/** Parse clipboard lines. Never include their contents in diagnostics. */
export function parsePersonalLines(text: string, keys: boolean, saved: ReadonlySet<string>): Batch {
  const pending = new Map<string, PersonalEntry>();
  let skipped = 0;
  for (const [index, raw] of text.split(/\r\n?|\n/).entries()) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    let entry: PersonalEntry;
    if (keys) {
      const at = line.indexOf("=");
      const name = line.slice(0, at).trim().replace(/^export\s+/, "");
      // Split once: padding and other '=' characters belong to the value.
      const value = line.slice(at + 1).trim();
      if (at < 1 || !keyName.test(name) || !oneLine(value)) {
        return { error: `Line ${index + 1} needs a variable name and a value, like NAME=value.` };
      }
      entry = { name, value };
    } else {
      // Catch a .env block pasted into the non-secret list. Allow package==version.
      if (!oneLine(line) || isAssignment(line)) {
        return { error: `Line ${index + 1} needs a package line, like fastapi==0.115.0. Use My API Keys for variables.` };
      }
      entry = { name: normalizeRequirement(line) };
    }
    if (saved.has(entry.name)) {
      skipped++;
      continue;
    }
    const earlier = pending.get(entry.name);
    if (earlier) {
      if (earlier.value !== entry.value) return { error: `Line ${index + 1} repeats a variable with a different value. Keep one value per variable.` };
      skipped++;
      continue;
    }
    pending.set(entry.name, entry);
  }
  return { entries: [...pending.values()], skipped };
}
