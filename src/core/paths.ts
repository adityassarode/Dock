import * as fs from "fs";
import * as path from "path";

/** Windows and macOS file systems are normally case-insensitive, Linux is not. */
export const CASE_INSENSITIVE_FS = process.platform === "win32" || process.platform === "darwin";

const stripExtendedPrefix = (p: string): string => (p.startsWith("\\\\?\\") && !p.startsWith("\\\\?\\UNC\\") ? p.slice(4) : p);

/** Resolves the nearest existing ancestor, so a path that does not exist yet still gets its symlinked parents resolved. */
function resolveViaAncestor(abs: string, real: (p: string) => string): string {
  const tail: string[] = [];
  let cur = abs;
  for (;;) {
    try {
      return path.join(real(cur), ...tail.reverse());
    } catch {
      const parent = path.dirname(cur);
      if (parent === cur) return abs;
      tail.push(path.basename(cur));
      cur = parent;
    }
  }
}

/** The real location of a path: absolute, `.` and `..` removed, symbolic links followed (when it exists). */
export function canonicalPath(p: string): string {
  const abs = path.resolve(p);
  const real = (x: string): string => stripExtendedPrefix(fs.realpathSync.native(x));
  try {
    return real(abs);
  } catch {
    return resolveViaAncestor(abs, real);
  }
}

export async function canonicalPathAsync(p: string): Promise<string> {
  const abs = path.resolve(p);
  try {
    return stripExtendedPrefix(await fs.promises.realpath(abs, { encoding: "utf8" }));
  } catch {
    return canonicalPath(abs);
  }
}

/** A string that is equal for two paths that point at the same place. Use it as a Map or Set key. */
export function keyOfCanonical(canonical: string): string {
  let c = canonical.normalize("NFC");
  const root = path.parse(c).root;
  if (c.length > root.length) c = c.replace(/[\\/]+$/, "");
  return CASE_INSENSITIVE_FS ? c.toLowerCase() : c;
}

export const pathKey = (p: string): string => keyOfCanonical(canonicalPath(p));
export const pathKeyAsync = async (p: string): Promise<string> => keyOfCanonical(await canonicalPathAsync(p));

/** True when `childKey` is strictly inside `parentKey` (both from `pathKey`). */
export function keyIsInside(childKey: string, parentKey: string): boolean {
  if (childKey === parentKey) return false;
  const withSep = parentKey.endsWith(path.sep) ? parentKey : parentKey + path.sep;
  return childKey.startsWith(withSep);
}

/** A short, honest reason for a file system error. */
export function describeFsError(err: unknown): { code?: string; reason: string } {
  const e = err as NodeJS.ErrnoException;
  switch (e?.code) {
    case "EACCES":
      return { code: e.code, reason: "Permission denied. Your account is not allowed to read this folder." };
    case "EPERM":
      return { code: e.code, reason: "The operating system blocked access to this folder." };
    case "ENOENT":
      return { code: e.code, reason: "The folder was removed or renamed while Dock was scanning." };
    case "ENOTDIR":
      return { code: e.code, reason: "This path is not a folder." };
    case "ELOOP":
      return { code: e.code, reason: "A symbolic link loops back on itself." };
    case "EMFILE":
    case "ENFILE":
      return { code: e.code, reason: "Too many files are open on this computer right now. Try again in a moment." };
    case "EIO":
      return { code: e.code, reason: "The disk reported a read error." };
    case "ETIMEDOUT":
    case "EBUSY":
      return { code: e.code, reason: "The folder is busy or on a drive that did not answer (for example a network drive)." };
    default:
      return { code: e?.code, reason: e?.message ? `Could not read this folder: ${e.message}` : "Could not read this folder." };
  }
}
