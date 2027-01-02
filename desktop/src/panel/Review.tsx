import React, { useCallback, useEffect, useRef, useState } from "react";
import { AtSign, ChevronRight, GitBranch, RefreshCw } from "lucide-react";
import { EmptyState, ErrorNotice, Loading, Segmented } from "../components/common";
import { Counts, Diff } from "../components/Diff";
import { LocalMedia } from "../components/Media";
import { api } from "../lib/api";
import { busySessionIds } from "../lib/chatState";
import { errorMessage } from "../lib/errors";
import { tr } from "../lib/i18n";
import { isMedia } from "../lib/media";
import { mention } from "../lib/mention";
import { within } from "../lib/places";
import type { GitChange, GitChanges } from "../lib/types";
import { useKremo } from "../state/KremoStore";

const MARK: Record<string, string> = { added: "A", modified: "M", deleted: "D", renamed: "R", written: "+" };

/** Against the last commit, or what Kemchyk did in the open chat. */
type Against = "git" | "chat";

const ChangedFile: React.FC<{
  dir: string;
  /** The chat that made the change, or "" for one that Git tells of. */
  chat: string;
  change: GitChange;
  onOpen: (path: string) => void;
}> = ({ dir, chat, change, onOpen }) => {
  const { workspaceId } = useKremo();
  const [open, setOpen] = useState(false);
  const [diff, setDiff] = useState<string | null>(null);
  const [error, setError] = useState("");
  const { path, added, removed, status, old_path: old } = change;
  const cut = path.lastIndexOf("/") + 1;

  // Counts change with every edit, so an open diff follows the file.
  useEffect(() => {
    if (!open || change.binary) return;
    let over = false;
    (chat ? api.sessionDiff(workspaceId, chat, path) : api.gitDiff(workspaceId, dir, path)).then(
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
  }, [open, workspaceId, dir, chat, path, added, removed, status, change.binary]);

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
          ) : change.binary ? (
            isMedia(path) && status !== "deleted" ? (
              <LocalMedia path={within(dir, path)} alt="" />
            ) : (
              <p className="muted small">
                {status === "written"
                  ? tr("A command wrote this file, so there are no lines to compare.", "Цей файл записала команда, тож рядки порівняти немає з чим.")
                  : tr("Not a text file.", "Це не текстовий файл.")}
              </p>
            )
          ) : diff === null ? (
            <Loading />
          ) : (
            <Diff text={diff} />
          )}
          {status !== "deleted" && !isMedia(path) && (
            <button className="link small" onClick={() => onOpen(path)}>
              {tr("Open the file", "Відкрити файл")}
            </button>
          )}
        </div>
      )}
    </li>
  );
};

/** The project's changes, read anew while someone looks at them. */
export function useChanges(active: boolean, dir: string) {
  const { workspaceId, chat, sessionId } = useKremo();
  const [wanted, setAgainst] = useState<Against>("git");
  const [git, setGit] = useState(true);
  const against: Against = git ? wanted : "chat";
  const [changes, setChanges] = useState<GitChanges | null>(null);
  const [error, setError] = useState("");
  const busy = busySessionIds(chat).length > 0;
  /** What is being asked about. */
  const asking = useRef<string | null>(null);

  useEffect(() => {
    setChanges(null);
    setError("");
    setGit(true);
  }, [workspaceId, dir]);
  const asked = against === "chat" ? sessionId : null;
  useEffect(() => {
    setChanges(null);
  }, [asked]);

  const load = useCallback(async () => {
    const question = [dir, against, against === "chat" ? sessionId : ""].join("\n");
    if (!workspaceId || asking.current === question) return;
    asking.current = question;
    try {
      let next: GitChanges;
      if (against === "git") {
        next = await api.gitChanges(workspaceId, dir);
        // Without Git, the chat still knows what it changed.
        if (!next.repository && asking.current === question) {
          setGit(false);
          return;
        }
      } else {
        next = sessionId ? await api.sessionChanges(workspaceId, sessionId) : { repository: false, branch: "", files: [] };
      }
      if (asking.current !== question) return;
      // The same answer keeps its identity, so nothing is drawn again.
      setChanges((old) => (JSON.stringify(old) === JSON.stringify(next) ? old : next));
      setError("");
    } catch (e) {
      if (asking.current === question) setError(errorMessage(e));
    } finally {
      if (asking.current === question) asking.current = null;
    }
  }, [workspaceId, dir, against, sessionId]);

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

    /** Also looks whether the folder is under Git by now. */
  const refresh = () => {
    setGit(true);
    void load();
  };
  return { changes, error, refresh, dir, git, against, setAgainst, session: sessionId };
}

export const Review: React.FC<ReturnType<typeof useChanges> & { onOpen: (path: string) => void }> = ({
  changes,
  error,
  refresh,
  dir,
  git,
  against,
  setAgainst,
  session,
  onOpen,
}) => {
  const files = changes?.files ?? [];
  const total = files.reduce((n, f) => ({ a: n.a + f.added, r: n.r + f.removed }), { a: 0, r: 0 });
  const chat = against === "chat";
  return (
    <>
      <div className="panel-bar">
        {git ? (
          <Segmented
            label={tr("Compare with", "З чим порівняти")}
            value={against}
            options={[
              ["git", "Git"],
              ["chat", tr("This chat", "Цей чат")],
            ]}
            onChange={setAgainst}
          />
        ) : (
          <span className="branch">{tr("Changed in this chat", "Змінено в цьому чаті")}</span>
        )}
        <span className="branch" title={changes?.branch}>
          {!chat && changes && (
            <>
              <GitBranch size={13} /> {changes.branch || tr("no branch", "без гілки")}
            </>
          )}
        </span>
        <Counts added={total.a} removed={total.r} />
        <button className="icon-btn icon-btn-sm" title={tr("Refresh", "Оновити")} aria-label={tr("Refresh", "Оновити")} onClick={refresh}>
          <RefreshCw size={13} />
        </button>
      </div>
      {error && !changes ? (
        <ErrorNotice message={error} onRetry={refresh} />
      ) : !changes ? (
        <Loading />
      ) : files.length === 0 ? (
        <EmptyState title={tr("No changes", "Змін немає")}>
          {chat
            ? tr("Here you will see which files Kemchyk changed in this chat, and how. It needs no Git.", "Тут буде видно, які файли й як саме Кемчик змінив у цьому чаті. Git для цього не потрібен.")
            : tr("Everything matches the last commit.", "Усе так само, як в останньому коміті.")}
        </EmptyState>
      ) : (
        <>
          <ul className="changes">
            {files.map((f) => (
              <ChangedFile key={f.path} dir={chat ? "" : dir} chat={chat ? session : ""} change={f} onOpen={onOpen} />
            ))}
          </ul>
          {chat && (
            <p className="muted small panel-note">
              {tr("Files that commands change without naming them are not listed.", "Файлів, які команди змінили, не назвавши, тут немає.")}
            </p>
          )}
        </>
      )}
    </>
  );
};
