// A change to a file, shown line by line.
import React from "react";
import { parseDiff, type DiffLine } from "../lib/diff";

export const Counts: React.FC<{ added: number; removed: number }> = ({ added, removed }) => (
  <span className="counts">
    {added > 0 && <ins>+{added}</ins>}
    {removed > 0 && <del>−{removed}</del>}
  </span>
);

export const DiffLines: React.FC<{ lines: DiffLine[] }> = ({ lines }) => (
  <div className="diff" tabIndex={0}>
    <div className="diff-lines">
      {lines.map((l, i) => (
        <div key={i} className={`diff-line is-${l.kind}`}>
          <i>{l.after ?? l.before ?? ""}</i>
          <code>{l.kind === "hunk" ? l.text || " " : l.text}</code>
        </div>
      ))}
    </div>
  </div>
);

export const Diff: React.FC<{ text: string }> = ({ text }) => {
  // A file of one change needs no line that says where it is.
  const all = parseDiff(text);
  const lines = all.filter((l) => l.kind === "hunk").length > 1 ? all : all.filter((l) => l.kind !== "hunk");
  return <DiffLines lines={lines} />;
};
