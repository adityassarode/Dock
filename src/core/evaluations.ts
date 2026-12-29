import { promises as fs } from "fs";
import * as path from "path";

type Case = { id: string; pass: boolean; latency?: number; cost?: number };
export type Report = { name: string; cases: Case[] };
const metric = (value: unknown) => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined);

export function parseReport(text: string, name: string): Report {
  let doc;
  try {
    doc = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    throw new Error("Invalid JSON. Choose a UTF-8 evaluation report.");
  }
  const rows = Array.isArray(doc) ? doc : (doc?.cases ?? doc?.results?.results ?? doc?.results);
  if (!Array.isArray(rows) || !rows.length) throw new Error("Expected a non-empty array of cases or results.");
  const seen = new Set<string>();
  const cases = rows.map((row, i): Case => {
    const raw = row?.caseId ?? row?.testCase?.id ?? row?.testCase?.metadata?.id ?? row?.vars?.id ?? row?.id;
    const id = typeof raw === "string" || typeof raw === "number" ? String(raw).trim() : "";
    const pass = row?.pass ?? row?.passed ?? row?.success ?? row?.gradingResult?.pass;
    if (!id || id.length > 256 || seen.has(id)) throw new Error(`Case ${i + 1} needs a unique ID (up to 256 characters).`);
    if (typeof pass !== "boolean") throw new Error(`Case ${i + 1} needs a boolean pass or success field.`);
    seen.add(id);
    return {
      id,
      pass,
      latency: metric(row.latencyMs ?? row.latency),
      cost: metric(row.cost ?? row.costUsd ?? row.response?.cost),
    };
  });
  return { name, cases };
}

export async function readReport(filename: string): Promise<Report> {
  const limit = 10 * 1024 * 1024;
  const info = await fs.stat(filename);
  if (!info.isFile() || info.size > limit) throw new Error("Choose a local JSON file up to 10 MB.");
  const file = await fs.open(filename, "r");
  try {
    const data = Buffer.alloc(info.size + 1);
    let size = 0;
    while (size < data.length) {
      const chunk = await file.read(data, size, data.length - size, null);
      if (!chunk.bytesRead) break;
      size += chunk.bytesRead;
    }
    if (size !== info.size) throw new Error("Report changed while reading it. Try again.");
    return parseReport(data.toString("utf8", 0, size), path.basename(filename));
  } finally {
    await file.close();
  }
}

function summary(report: Report) {
  const mean = (key: "latency" | "cost") => {
    const values = report.cases.flatMap((c) => c[key] ?? []);
    return values.length ? values.reduce((a, b) => a + b, 0) / values.length : undefined;
  };
  return {
    name: report.name,
    total: report.cases.length,
    passed: report.cases.filter((c) => c.pass).length,
    latency: mean("latency"),
    cost: mean("cost"),
  };
}

export function compareReports(base: Report, next: Report) {
  const before = new Map(base.cases.map((c) => [c.id, c]));
  const after = new Map(next.cases.map((c) => [c.id, c]));
  const cases = [...new Set([...before.keys(), ...after.keys()])].map((id) => {
    const a = before.get(id),
      b = after.get(id);
    const result = !a
      ? "Added"
      : !b
        ? "Removed"
        : a.pass === b.pass
          ? b.pass
            ? "Passing"
            : "Failing"
          : b.pass
            ? "Recovery"
            : "Regression";
    return { id, result, before: a, after: b };
  });
  return { base: summary(base), next: summary(next), cases };
}
