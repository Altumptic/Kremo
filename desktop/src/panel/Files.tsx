import React, { useEffect, useRef, useState } from "react";
import { AtSign, ArrowLeft, FileText, Folder } from "lucide-react";
import { EmptyState, Loading } from "../components/common";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { tr } from "../lib/i18n";
import { mention } from "../lib/mention";
import { within } from "../lib/places";
import type { FileContent } from "../lib/types";
import { useKremo } from "../state/KremoStore";

const Viewer: React.FC<{ dir: string; path: string; onClose: () => void }> = ({ dir, path, onClose }) => {
  const { workspaceId } = useKremo();
  const [file, setFile] = useState<FileContent | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let over = false;
    setFile(null);
    setError("");
    api.readFile(workspaceId, dir, path).then(
      (f) => !over && setFile(f),
      (e) => !over && setError(errorMessage(e)),
    );
    return () => {
      over = true;
    };
  }, [workspaceId, dir, path]);

  const lines = file ? file.content.replace(/\n$/, "").split("\n").length : 0;
  return (
    <>
      <div className="panel-bar">
        <button className="icon-btn icon-btn-sm" title={tr("Back to files", "До файлів")} aria-label={tr("Back to files", "До файлів")} onClick={onClose}>
          <ArrowLeft size={14} />
        </button>
        <span className="bar-path" title={path}>
          <bdi>{path}</bdi>
        </span>
        <button className="icon-btn icon-btn-sm" title={tr("Mention in the chat", "Згадати в чаті")} aria-label={tr("Mention in the chat", "Згадати в чаті")} onClick={() => mention(within(dir, path))}>
          <AtSign size={13} />
        </button>
      </div>
      {error ? (
        <EmptyState title={tr("Could not open the file", "Не вдалося відкрити файл")}>{error}</EmptyState>
      ) : !file ? (
        <Loading />
      ) : file.binary ? (
        <EmptyState title={tr("Not a text file", "Це не текстовий файл")} />
      ) : (
        <div className="source" tabIndex={0}>
          <pre className="source-numbers" aria-hidden="true">
            {Array.from({ length: lines }, (_, i) => i + 1).join("\n")}
          </pre>
          <pre>{file.content}</pre>
          {file.truncated && <p className="muted small">{tr("The file goes on. This is its first megabyte.", "Це лише перший мегабайт файлу.")}</p>}
        </div>
      )}
    </>
  );
};

export const Files: React.FC<{
  active: boolean;
  /** Another folder of the project, or "" for its main one. */
  dir: string;
  query: string;
  onQuery: (q: string) => void;
  path: string;
  onOpen: (path: string) => void;
}> = ({ active, dir, query, onQuery, path, onOpen }) => {
  const { workspaceId } = useKremo();
  const [found, setFound] = useState<string[] | null>(null);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (active && !path) input.current?.focus();
  }, [active, path]);

  useEffect(() => {
    if (!active || path || !workspaceId) return;
    let over = false;
    const timer = setTimeout(() => {
      api.findFiles(workspaceId, dir, query.trim()).then(
        (files) => {
          if (over) return;
          setFound(files ?? []);
          setError("");
        },
        (e) => !over && setError(errorMessage(e)),
      );
    }, 120);
    return () => {
      over = true;
      clearTimeout(timer);
    };
  }, [active, dir, path, query, workspaceId]);

  if (path) return <Viewer dir={dir} path={path} onClose={() => onOpen("")} />;
  return (
    <>
      <div className="panel-bar">
        <input
          ref={input}
          className="input"
          type="search"
          aria-label={tr("Find a file", "Знайти файл")}
          placeholder={tr("Find a file", "Знайти файл")}
          value={query}
          onChange={(e) => onQuery(e.target.value)}
          onKeyDown={(e) => {
            const first = found?.find((f) => !f.endsWith("/"));
            if (e.key === "Enter" && first) onOpen(first);
          }}
        />
      </div>
      {error ? (
        <EmptyState title={tr("Could not list the files", "Не вдалося отримати список файлів")}>{error}</EmptyState>
      ) : !found ? (
        <Loading />
      ) : found.length === 0 ? (
        <EmptyState title={tr("Nothing found", "Нічого не знайдено")} />
      ) : (
        <ul className="files">
          {found.map((f) => {
            const folder = f.endsWith("/");
            const cut = f.slice(0, -1).lastIndexOf("/") + 1;
            return (
              <li key={f}>
                <button title={f} onClick={() => (folder ? onQuery(f) : onOpen(f))}>
                  {folder ? <Folder size={14} /> : <FileText size={14} />}
                  <span className="path">
                    <strong>{f.slice(cut)}</strong>
                    <span>{f.slice(0, cut)}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
};
