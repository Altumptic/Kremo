import React, { useEffect, useRef, useState } from "react";
import { AtSign, ArrowLeft, ArrowUp, FileText, Film, Folder, FolderOpen, Image as ImageIcon, Maximize, Minimize, Music, X } from "lucide-react";
import { EmptyState, Loading } from "../components/common";
import { CopyButton } from "../components/Markdown";
import { MediaBody } from "../components/Media";
import { api } from "../lib/api";
import * as bridge from "../lib/bridge";
import { errorMessage } from "../lib/errors";
import { tr } from "../lib/i18n";
import { sizeOf } from "../lib/media";
import { mention } from "../lib/mention";
import { within } from "../lib/places";
import type { FileContent } from "../lib/types";
import { useKremo } from "../state/KremoStore";
import { useUi } from "../state/ui";

/** A file to show: its path from a folder, and a line to begin with. */
export interface Shown {
  /** An absolute folder, or "" for the project's main one. */
  dir: string;
  path: string;
  line: number;
}

/** A picture with all its pixels: fitted to the panel, or in its real size. */
const PictureView: React.FC<{ file: bridge.FileInfo }> = ({ file }) => {
  const [full, setFull] = useState(false);
  const [size, setSize] = useState("");
  const [broken, setBroken] = useState(false);
  const label = full ? tr("Fit the panel", "Вмістити в панель") : tr("Real size", "Справжній розмір");
  if (broken) {
    return <EmptyState title={tr("This picture can't be shown", "Це зображення не вдалося показати")} />;
  }
  return (
    <>
      <div className={`picture ${full ? "is-full" : ""}`} tabIndex={0}>
        <img
          src={bridge.mediaUrl(file)}
          alt={file.name}
          onClick={() => setFull((v) => !v)}
          onLoad={(e) => setSize(`${e.currentTarget.naturalWidth} × ${e.currentTarget.naturalHeight}`)}
          onError={() => setBroken(true)}
        />
      </div>
      <div className="panel-bar picture-bar">
        <span className="muted small">{[size, sizeOf(file.size)].filter(Boolean).join(", ")}</span>
        <button className="icon-btn icon-btn-sm" title={label} aria-label={label} onClick={() => setFull((v) => !v)}>
          {full ? <Minimize size={14} /> : <Maximize size={14} />}
        </button>
      </div>
    </>
  );
};

const Source: React.FC<{ file: FileContent; line: number }> = ({ file, line }) => {
  const box = useRef<HTMLDivElement>(null);
  const lines = file.content.replace(/\n$/, "").split("\n").length;
  const marked = line > 0 && line <= lines;
  useEffect(() => {
    const el = box.current;
    const numbers = el?.querySelector("pre");
    if (!el || !numbers || !marked) return;
    const style = getComputedStyle(numbers);
    const height = (numbers.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom)) / lines;
    el.scrollTop = Math.max(0, height * (line - 1) - el.clientHeight / 3);
  }, [file, line, lines, marked]);
  return (
    <div className="source" tabIndex={0} ref={box}>
      <pre className="source-numbers" aria-hidden="true">
        {Array.from({ length: lines }, (_, i) =>
          i + 1 === line ? <mark key={i}>{`${i + 1}\n`}</mark> : `${i + 1}\n`,
        )}
      </pre>
      <pre>{file.content}</pre>
      {file.truncated && <p className="muted small">{tr("The file goes on. This is its first megabyte.", "Це лише перший мегабайт файлу.")}</p>}
    </div>
  );
};

const Viewer: React.FC<{ shown: Shown; onClose: () => void }> = ({ shown, onClose }) => {
  const { workspaceId, place } = useKremo();
  const { notify } = useUi();
  const { dir, path, line } = shown;
  const [info, setInfo] = useState<bridge.FileInfo | null>(null);
  const [file, setFile] = useState<FileContent | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let over = false;
    setInfo(null);
    setFile(null);
    setError("");
    const look = async () => {
      const found = await bridge.fileInfo(path, dir || place.path);
      if (over) return;
      setInfo(found);
      if (found && found.kind !== "file") return;
      const content = await api.readFile(workspaceId, dir, path);
      if (!over) setFile(content);
    };
    look().catch((e) => !over && setError(errorMessage(e)));
    return () => {
      over = true;
    };
  }, [workspaceId, place.path, dir, path]);

  const full = info?.path ?? within(dir || place.path, path);
  const reveal = tr("Show in the folder", "Показати в теці");
  return (
    <>
      <div className="panel-bar">
        <button className="icon-btn icon-btn-sm" title={tr("Back to files", "До файлів")} aria-label={tr("Back to files", "До файлів")} onClick={onClose}>
          <ArrowLeft size={14} />
        </button>
        <span className="bar-path" title={full}>
          <bdi>{path}</bdi>
        </span>
        <CopyButton label={tr("Copy the path", "Скопіювати шлях")} text={() => full} />
        <button className="icon-btn icon-btn-sm" title={reveal} aria-label={reveal} onClick={() => void bridge.revealFile(full).catch((e) => notify("error", errorMessage(e)))}>
          <FolderOpen size={14} />
        </button>
        <button className="icon-btn icon-btn-sm" title={tr("Mention in the chat", "Згадати в чаті")} aria-label={tr("Mention in the chat", "Згадати в чаті")} onClick={() => mention(within(dir, path))}>
          <AtSign size={13} />
        </button>
      </div>
      {error ? (
        <EmptyState title={tr("Could not open the file", "Не вдалося відкрити файл")}>{error}</EmptyState>
      ) : info?.kind === "image" ? (
        <PictureView key={bridge.mediaUrl(info)} file={info} />
      ) : info?.kind === "video" || info?.kind === "audio" ? (
        <div className="picture">
          <MediaBody file={info} />
        </div>
      ) : !file ? (
        <Loading />
      ) : file.binary ? (
        <EmptyState title={tr("Not a text file", "Це не текстовий файл")}>
          {info && sizeOf(info.size)}
          <br />
          <button className="btn panel-cta" onClick={() => void bridge.revealFile(full).catch((e) => notify("error", errorMessage(e)))}>
            <FolderOpen size={14} /> {reveal}
          </button>
        </EmptyState>
      ) : (
        <Source file={file} line={line} />
      )}
    </>
  );
};

function iconOf(path: string) {
  if (path.endsWith("/")) return <Folder size={14} />;
  if (/\.(png|apng|jpe?g|jfif|gif|webp|avif|bmp|ico|svg)$/i.test(path)) return <ImageIcon size={14} />;
  if (/\.(mp4|m4v|mov|webm|mkv|ogv)$/i.test(path)) return <Film size={14} />;
  if (/\.(mp3|wav|ogg|oga|opus|m4a|aac|flac|weba)$/i.test(path)) return <Music size={14} />;
  return <FileText size={14} />;
}

export const Files: React.FC<{
  active: boolean;
  /** Another folder of the project, or "" for its main one. */
  dir: string;
  query: string;
  onQuery: (q: string) => void;
  shown: Shown | null;
  onShow: (file: Shown | null) => void;
}> = ({ active, dir, query, onQuery, shown, onShow }) => {
  const { workspaceId, place } = useKremo();
  /** The folder that is open, from dir: "" or "src/lib/". */
  const [folder, setFolder] = useState("");
  const [found, setFound] = useState<string[] | null>(null);
  const wanted = query.trim();
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const root = dir || place.path;

  const openFolder = (path: string) => {
    onQuery("");
    setFolder(path);
  };
  useEffect(() => setFolder(""), [dir]);

  useEffect(() => {
    if (active && !shown) input.current?.focus();
  }, [active, shown]);

  useEffect(() => {
    if (!active || shown || !workspaceId) return;
    let over = false;
    // Folders open one by one. Only a search looks into all of them.
    const ask = () =>
      wanted
        ? api.findFiles(workspaceId, folder ? within(root, folder) : dir, wanted).then((files) => files?.map((f) => folder + f))
        : api.listFolder(workspaceId, dir, folder);
    setFound(null);
    const timer = setTimeout(() => {
      ask().then(
        (files) => {
          if (over) return;
          setFound(files ?? []);
          setError("");
        },
        (e) => !over && setError(errorMessage(e)),
      );
    }, wanted ? 180 : 0);
    return () => {
      over = true;
      clearTimeout(timer);
    };
  }, [active, dir, root, folder, shown, wanted, workspaceId]);

  const onOpen = (path: string) => onShow({ dir, path, line: 0 });
  const hint = folder ? tr("Find in this folder", "Знайти в цій теці") : tr("Find a file", "Знайти файл");
  if (shown) return <Viewer shown={shown} onClose={() => onShow(null)} />;
  return (
    <>
      <div className="panel-bar">
        <input
          ref={input}
          className="input"
          type="search"
          aria-label={hint}
          placeholder={hint}
          value={query}
          onChange={(e) => onQuery(e.target.value)}
          onKeyDown={(e) => {
            const first = found?.find((f) => !f.endsWith("/"));
            if (e.key === "Enter" && wanted && first) onOpen(first);
          }}
        />
      </div>
      {folder && (
        <nav className="panel-bar trail" aria-label={tr("Open folder", "Відкрита тека")}>
          <button className="icon-btn icon-btn-sm" title={tr("Up", "Вище")} aria-label={tr("Up", "Вище")} onClick={() => openFolder(folder.slice(0, folder.slice(0, -1).lastIndexOf("/") + 1))}>
            <ArrowUp size={14} />
          </button>
          <span className="bar-path" title={within(root, folder)}>
            <bdi>{folder.slice(0, -1)}</bdi>
          </span>
          <button className="icon-btn icon-btn-sm" title={tr("Top folder", "До початкової теки")} aria-label={tr("Top folder", "До початкової теки")} onClick={() => openFolder("")}>
            <X size={14} />
          </button>
        </nav>
      )}
      {error ? (
        <EmptyState title={tr("Could not list the files", "Не вдалося отримати список файлів")}>{error}</EmptyState>
      ) : !found ? (
        <Loading />
      ) : found.length === 0 ? (
        <EmptyState title={wanted ? tr("Nothing found", "Нічого не знайдено") : tr("This folder is empty", "Тека порожня")}>
          {wanted && place.whole && tr("A search takes a few seconds and may not reach everything. Open a closer folder first.", "Пошук триває кілька секунд і може не дійти до всього. Спершу відкрийте ближчу теку.")}
        </EmptyState>
      ) : (
        <ul className="files">
          {found.map((f) => {
            const isFolder = f.endsWith("/");
            const cut = f.slice(0, -1).lastIndexOf("/") + 1;
            return (
              <li key={f}>
                <button title={f} onClick={() => (isFolder ? openFolder(f) : onOpen(f))}>
                  {iconOf(f)}
                  <span className="path">
                    <strong>{f.slice(cut)}</strong>
                    {wanted && <span>{f.slice(0, cut)}</span>}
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
