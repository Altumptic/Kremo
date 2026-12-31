// Reads a unified diff into lines with their numbers.
export interface DiffLine {
  kind: "add" | "del" | "same" | "hunk" | "note";
  text: string;
  before?: number;
  after?: number;
}

const HUNK = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@ ?(.*)$/;

export function parseDiff(diff: string): DiffLine[] {
  const out: DiffLine[] = [];
  let before = 0;
  let after = 0;
  /** Lines the current hunk still has. Outside of one there are only headers. */
  let left = 0;
  let right = 0;
  for (const line of diff.split("\n")) {
    if (left <= 0 && right <= 0) {
      const m = HUNK.exec(line);
      if (m) {
        before = Number(m[1]);
        left = Number(m[2] ?? 1);
        after = Number(m[3]);
        right = Number(m[4] ?? 1);
        out.push({ kind: "hunk", text: m[5] });
      } else if (line.startsWith("Binary files ") || line.startsWith("rename ") || line.startsWith("\\")) {
        out.push({ kind: "note", text: line });
      }
      continue;
    }
    const text = line.slice(1);
    if (line[0] === "+") {
      out.push({ kind: "add", text, after: after++ });
      right--;
    } else if (line[0] === "-") {
      out.push({ kind: "del", text, before: before++ });
      left--;
    } else if (line[0] === "\\") {
      out.push({ kind: "note", text: line });
    } else {
      out.push({ kind: "same", text, before: before++, after: after++ });
      left--;
      right--;
    }
  }
  return out;
}
