import React, { useCallback, useEffect, useRef, useState } from "react";
import { AtSign, ChevronRight, GitBranch, RefreshCw } from "lucide-react";
import { EmptyState, ErrorNotice, Loading } from "../components/common";
import { api } from "../lib/api";
import { busySessionIds } from "../lib/chatState";
import { parseDiff } from "../lib/diff";
import { errorMessage } from "../lib/errors";
import { tr } from "../lib/i18n";
import { mention } from "../lib/mention";
import { within } from "../lib/places";
import type { GitChange, GitChanges } from "../lib/types";
import { useKremo } from "../state/KremoStore";

const MARK: Record<string, string> = { added: "A", modified: "M", deleted: "D", renamed: "R" };

export const Counts: React.FC<{ added: number; removed: number }> = ({ added, removed }) => (
  <span className="counts">
    {added > 0 && <ins>+{added}</ins>}
    {removed > 0 && <del>−{removed}</del>}
  </span>
);

export const Diff: React.FC<{ text: string }> = ({ text }) => {
  // A file of one change needs no line that says where it is.
  const all = parseDiff(text);
  const lines = all.filter((l) => l.kind === "hunk").length > 1 ? all : all.filter((l) => l.kind !== "hunk");
  return (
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
};

const ChangedFile: React.FC<{ dir: string; change: GitChange; onOpen: (path: string) => void }> = ({ dir, change, onOpen }) => {
  const { workspaceId } = useKremo();
  const [open, setOpen] = useState(false);
  const [diff, setDiff] = useState<string | null>(null);
  const [error, setError] = useState("");
  const { path, added, removed, status, old_path: old } = change;
  const cut = path.lastIndexOf("/") + 1;

  // Counts change with every edit, so an open diff follows the file.
  useEffect(() => {
    if (!open) return;
    let over = false;
    api.gitDiff(workspaceId, dir, path).then(
      (d) => {
        if (over) return;
        setError("");
        setDiff(d.diff + (d.truncated ? "\n\\ …" : ""));
      },
      (e) => !over && setError(errorMessage(e)),
    );
    return () => {
      over = true;
    };
  }, [open, workspaceId, dir, path, added, removed, status]);

  return (
    <li className={`change ${open ? "is-open" : ""}`}>
      <div className="change-row">
        <button className="change-open" aria-expanded={open} title={old ? `${old} → ${path}` : path} onClick={() => setOpen((v) => !v)}>
          <ChevronRight size={14} />
          <b className={`mark mark-${status}`}>{MARK[status] ?? "?"}</b>
          <span className="path">
            <strong>{path.slice(cut)}</strong>
            <span>{path.slice(0, cut)}</span>
          </span>
          <Counts added={added} removed={removed} />
        </button>
        <button className="icon-btn icon-btn-sm" title={tr("Mention in the chat", "Згадати в чаті")} aria-label={`${tr("Mention in the chat", "Згадати в чаті")}: ${path}`} onClick={() => mention(within(dir, path))}>
          <AtSign size={13} />
        </button>
      </div>
      {open && (
        <div className="change-body">
          {error ? (
            <p className="error-text">{error}</p>
          ) : diff === null ? (
            <Loading />
          ) : change.binary ? (
            <p className="muted small">{tr("Not a text file.", "Це не текстовий файл.")}</p>
          ) : (
            <Diff text={diff} />
          )}
          {status !== "deleted" && !change.binary && (
            <button className="link small" onClick={() => onOpen(path)}>
              {tr("Open the whole file", "Відкрити весь файл")}
            </button>
          )}
        </div>
      )}
    </li>
  );
};

/** The project's changes, read anew while someone looks at them. */
export function useChanges(active: boolean, dir: string) {
  const { workspaceId, chat } = useKremo();
  const [changes, setChanges] = useState<GitChanges | null>(null);
  const [error, setError] = useState("");
  const busy = busySessionIds(chat).length > 0;
  /** The folder being asked about. */
  const asking = useRef<string | null>(null);

  useEffect(() => {
    setChanges(null);
    setError("");
  }, [workspaceId, dir]);

  const load = useCallback(async () => {
    if (!workspaceId || asking.current === dir) return;
    asking.current = dir;
    try {
      const next = await api.gitChanges(workspaceId, dir);
      if (asking.current !== dir) return;
      // The same answer keeps its identity, so nothing is drawn again.
      setChanges((old) => (JSON.stringify(old) === JSON.stringify(next) ? old : next));
      setError("");
    } catch (e) {
      if (asking.current === dir) setError(errorMessage(e));
    } finally {
      if (asking.current === dir) asking.current = null;
    }
  }, [workspaceId, dir]);

  // Once more when a run ends, then only while the agent works.
  useEffect(() => {
    if (!active) return;
    void load();
    const onFocus = () => void load();
    window.addEventListener("focus", onFocus);
    const timer = busy ? setInterval(() => document.hidden || void load(), 4000) : undefined;
    return () => {
      window.removeEventListener("focus", onFocus);
      clearInterval(timer);
    };
  }, [active, busy, load]);

  return { changes, error, load, dir };
}

export const Review: React.FC<ReturnType<typeof useChanges> & { onOpen: (path: string) => void }> = ({
  changes,
  error,
  load,
  dir,
  onOpen,
}) => {
  if (error && !changes) return <ErrorNotice message={error} onRetry={() => void load()} />;
  if (!changes) return <Loading />;
  if (!changes.repository) {
    return (
      <EmptyState title={tr("No Git here", "Тут немає Git")}>
        {tr("Changes show up in folders under Git. Ask Kemchyk to run git init.", "Зміни видно в теках під Git. Попросіть Кемчика запустити git init.")}
      </EmptyState>
    );
  }
  const total = changes.files.reduce((n, f) => ({ a: n.a + f.added, r: n.r + f.removed }), { a: 0, r: 0 });
  return (
    <>
      <div className="panel-bar">
        <span className="branch" title={changes.branch}>
          <GitBranch size={13} /> {changes.branch || tr("no branch", "без гілки")}
        </span>
        <Counts added={total.a} removed={total.r} />
        <button className="icon-btn icon-btn-sm" title={tr("Refresh", "Оновити")} aria-label={tr("Refresh", "Оновити")} onClick={() => void load()}>
          <RefreshCw size={13} />
        </button>
      </div>
      {changes.files.length === 0 ? (
        <EmptyState title={tr("No changes", "Змін немає")}>
          {tr("Everything matches the last commit.", "Усе так, як в останньому коміті.")}
        </EmptyState>
      ) : (
        <ul className="changes">
          {changes.files.map((f) => (
            <ChangedFile key={f.path} dir={dir} change={f} onOpen={onOpen} />
          ))}
        </ul>
      )}
    </>
  );
};
