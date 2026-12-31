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

const CONTEXT = 3;
/** Above this many compared pairs a change is shown as removed and added. */
const MAX_PAIRS = 4_000_000;

/** Compares two texts line by line, keeping a few lines around each change. */
export function compareTexts(before: string, after: string): DiffLine[] {
  const a = before === "" ? [] : before.replace(/\n$/, "").split("\n");
  const b = after === "" ? [] : after.replace(/\n$/, "").split("\n");
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const n = a.length - head - tail;
  const m = b.length - head - tail;

  // Longest common run of lines in the part that differs.
  const width = m + 1;
  const small = n * m <= MAX_PAIRS;
  const common = new Uint32Array(small ? (n + 1) * width : 0);
  if (small) {
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        common[i * width + j] =
          a[head + i] === b[head + j]
            ? common[(i + 1) * width + j + 1] + 1
            : Math.max(common[(i + 1) * width + j], common[i * width + j + 1]);
      }
    }
  }

  const all: DiffLine[] = [];
  const same = (i: number, j: number) => all.push({ kind: "same", text: a[i], before: i + 1, after: j + 1 });
  for (let i = 0; i < head; i++) same(i, i);
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (small && i < n && j < m && a[head + i] === b[head + j]) {
      same(head + i++, head + j++);
    } else if (i < n && (j >= m || !small || common[(i + 1) * width + j] >= common[i * width + j + 1])) {
      all.push({ kind: "del", text: a[head + i], before: head + ++i });
    } else {
      all.push({ kind: "add", text: b[head + j], after: head + ++j });
    }
  }
  for (let k = tail; k > 0; k--) same(a.length - k, b.length - k);

  const near = new Uint8Array(all.length);
  all.forEach((l, at) => {
    if (l.kind !== "same") near.fill(1, Math.max(0, at - CONTEXT), at + CONTEXT + 1);
  });
  const out: DiffLine[] = [];
  let changes = 0;
  all.forEach((l, at) => {
    if (!near[at]) return;
    if (!near[at - 1] && changes++ > 0) out.push({ kind: "hunk", text: "" });
    out.push(l);
  });
  return out;
}
