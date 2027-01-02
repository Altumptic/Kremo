// Pictures, videos and sound, as they are on the disk: nothing is scaled down
// or packed again on the way to the screen.
import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { FolderOpen, Image as ImageIcon, Maximize, Minimize, PanelRight, X } from "lucide-react";
import * as bridge from "../lib/bridge";
import { errorMessage } from "../lib/errors";
import { tr } from "../lib/i18n";
import { openFile, openLink } from "../lib/links";
import { sizeOf, type FileRef } from "../lib/media";
import { useSettings } from "../lib/settings";
import { useIskro } from "../state/IskroStore";
import { useUi } from "../state/ui";

/** Opens what a text refers to: a file in the side panel, a folder outside. */
export async function openRef({ path, line }: FileRef, base: string): Promise<void> {
  const info = await bridge.fileInfo(path, base);
  if (!info) throw new Error(`${tr("There is no such file", "Такого файлу немає")}: ${path}`);
  if (info.kind === "folder") await bridge.revealFile(info.path);
  else await openFile(info.path, line);
}

/** Answers of a moment ago, as one chat names a file many times. */
const asked = new Map<string, { at: number; info: Promise<bridge.FileInfo | null> }>();
function fileInfo(path: string, base: string) {
  const key = `${base}\n${path}`;
  const now = Date.now();
  let known = asked.get(key);
  if (!known || now - known.at > 3000) {
    if (asked.size > 500) asked.clear();
    known = { at: now, info: bridge.fileInfo(path, base).catch(() => null) };
    asked.set(key, known);
  }
  return known.info;
}

/** What a path stands for: undefined while asking, null for nothing. */
export function useFileInfo(path: string, base: string): bridge.FileInfo | null | undefined {
  const [info, setInfo] = useState<bridge.FileInfo | null | undefined>(path ? undefined : null);
  useEffect(() => {
    if (!path) {
      setInfo(null);
      return;
    }
    let over = false;
    let timer = 0;
    // An answer may name a file moments before it is there.
    const look = (left: number) =>
      void fileInfo(path, base).then((found) => {
        if (over) return;
        setInfo(found);
        if (!found && left > 0) timer = window.setTimeout(() => look(left - 1), 3100);
      });
    look(2);
    return () => {
      over = true;
      clearTimeout(timer);
    };
  }, [path, base]);
  return info;
}

const Reveal: React.FC<{ path: string }> = ({ path }) => {
  const { notify } = useUi();
  const label = tr("Show in the folder", "Показати в теці");
  return (
    <button
      type="button"
      className="icon-btn icon-btn-sm"
      title={label}
      aria-label={label}
      onClick={() => void bridge.revealFile(path).catch((e) => notify("error", errorMessage(e)))}
    >
      <FolderOpen size={14} />
    </button>
  );
};

/** A picture over the whole window. A click switches to its real size. */
const Lightbox: React.FC<{ src: string; name: string; tools?: React.ReactNode; onClose: () => void }> = ({
  src,
  name,
  tools,
  onClose,
}) => {
  const ref = useRef<HTMLDialogElement>(null);
  const [full, setFull] = useState(false);
  useEffect(() => {
    if (ref.current && !ref.current.open) ref.current.showModal();
  }, []);
  const label = full ? tr("Fit the window", "Вмістити у вікно") : tr("Real size", "Справжній розмір");
  // Out of the chat, where a transform would hold it.
  return createPortal(
    <dialog
      ref={ref}
      className="lightbox"
      aria-label={name || tr("Picture", "Зображення")}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => e.target === ref.current && onClose()}
    >
      <div className="lightbox-bar">
        <span className="one-line">{name}</span>
        <button type="button" className="icon-btn icon-btn-sm" title={label} aria-label={label} onClick={() => setFull((v) => !v)}>
          {full ? <Minimize size={14} /> : <Maximize size={14} />}
        </button>
        {tools}
        <button type="button" className="icon-btn icon-btn-sm" title={tr("Close", "Закрити")} aria-label={tr("Close", "Закрити")} onClick={onClose}>
          <X size={15} />
        </button>
      </div>
      <div className={`lightbox-body ${full ? "is-full" : ""}`} onClick={(e) => e.target === e.currentTarget && onClose()}>
        <img src={src} alt={name} onClick={() => setFull((v) => !v)} />
      </div>
    </dialog>,
    document.body,
  );
};

/** A picture in the chat that opens large. */
export const Picture: React.FC<{ src: string; name: string; tools?: React.ReactNode; onError?: () => void }> = ({
  src,
  name,
  tools,
  onError,
}) => {
  const [large, setLarge] = useState(false);
  return (
    <>
      <button type="button" className="media-open" title={tr("Open large", "Відкрити на весь екран")} onClick={() => setLarge(true)}>
        <img className="msg-image" src={src} alt={name} decoding="async" referrerPolicy="no-referrer" onError={onError} />
      </button>
      {large && <Lightbox src={src} name={name} tools={tools} onClose={() => setLarge(false)} />}
    </>
  );
};

/** Plays or shows a file, without anything around it. */
export const MediaBody: React.FC<{ file: bridge.FileInfo; tools?: React.ReactNode }> = ({ file, tools }) => {
  const [broken, setBroken] = useState(false);
  const src = bridge.mediaUrl(file);
  useEffect(() => setBroken(false), [src]);
  if (broken) {
    return (
      <span className="media-broken muted small">
        {file.kind === "image"
          ? tr("This picture is damaged or of a kind that can't be shown.", "Це зображення пошкоджене або такого типу, який не можна показати.")
          : tr("The player does not know this format. Open it in a program of yours.", "Програвач не знає цього формату. Відкрийте файл у своїй програмі.")}
      </span>
    );
  }
  const fail = () => setBroken(true);
  if (file.kind === "video") return <video key={src} className="msg-image" src={src} controls playsInline preload="metadata" onError={fail} />;
  if (file.kind === "audio") return <audio key={src} src={src} controls preload="metadata" onError={fail} />;
  return <Picture src={src} name={file.name} tools={tools} onError={fail} />;
};

/** A file of this computer in the chat. missing tells when it is not there. */
export const LocalMedia: React.FC<{ path: string; alt: string; missing?: boolean }> = ({ path, alt, missing = false }) => {
  const { place } = useIskro();
  const { notify } = useUi();
  const info = useFileInfo(path, place.path);
  if (!info) {
    return missing && info === null ? (
      <span className="pill" title={path}>
        <ImageIcon size={12} /> {alt || path.split(/[\\/]/).pop()} {tr("(no such file)", "(файлу немає)")}
      </span>
    ) : null;
  }
  const open = (
    <button
      type="button"
      className="icon-btn icon-btn-sm"
      title={tr("Open on the right", "Відкрити справа")}
      aria-label={tr("Open on the right", "Відкрити справа")}
      onClick={() => void openFile(info.path).catch((e) => notify("error", errorMessage(e)))}
    >
      <PanelRight size={14} />
    </button>
  );
  const bar = (
    <>
      {open}
      <Reveal path={info.path} />
    </>
  );
  return (
    <span className="media">
      {info.kind !== "file" && info.kind !== "folder" && <MediaBody file={info} tools={<Reveal path={info.path} />} />}
      <span className="media-bar">
        <span className="one-line" title={info.path}>
          {info.name}
        </span>
        {info.kind !== "folder" && <small>{sizeOf(info.size)}</small>}
        {bar}
      </span>
    </span>
  );
};

/** A picture of the web, which loads when the person wants it. */
export const WebImage: React.FC<{ src: string; alt: string }> = ({ src, alt }) => {
  const always = useSettings().webImages === "always";
  const { notify } = useUi();
  const [wanted, setWanted] = useState(false);
  const [broken, setBroken] = useState(false);
  const host = URL.canParse(src) ? new URL(src).host : src;
  if (broken) {
    return (
      <a
        href={src}
        title={src}
        onClick={(e) => {
          e.preventDefault();
          openLink(src).catch((err) => notify("error", errorMessage(err)));
        }}
      >
        {alt || host}
      </a>
    );
  }
  if (always || wanted) return <Picture src={src} name={alt || host} onError={() => setBroken(true)} />;
  return (
    <button type="button" className="btn btn-sm media-ask" title={src} onClick={() => setWanted(true)}>
      <ImageIcon size={14} />
      <span className="one-line">{alt ? `${alt} (${host})` : `${tr("Show the picture from", "Показати картинку з")} ${host}`}</span>
    </button>
  );
};
