// The panel on the right: what changed, files, a terminal and a browser.
import React, { useEffect, useRef, useState } from "react";
import {
  FileDiff,
  FileSearch,
  Globe,
  LayoutGrid,
  MessageCircleQuestion,
  PanelRight,
  SquareTerminal,
} from "lucide-react";
import { asAddress } from "../lib/address";
import { busySessionIds } from "../lib/chatState";
import { tr } from "../lib/i18n";
import { onOpenPage } from "../lib/links";
import { PANEL_MAX, PANEL_MIN, type PanelTab } from "../lib/storage";
import { baseName } from "../lib/time";
import { useKremo } from "../state/KremoStore";
import { Browser } from "./Browser";
import { Files } from "./Files";
import { Counts } from "../components/Diff";
import { Review, useChanges } from "./Review";
import { Terminal } from "./Terminal";

const TABS = (): { id: PanelTab; label: string; icon: React.ReactNode }[] => [
  { id: "review", label: tr("Changes", "Зміни"), icon: <FileDiff size={15} /> },
  { id: "files", label: tr("Files", "Файли"), icon: <FileSearch size={15} /> },
  { id: "terminal", label: tr("Terminal", "Термінал"), icon: <SquareTerminal size={15} /> },
  { id: "browser", label: tr("Browser", "Браузер"), icon: <Globe size={15} /> },
];

interface Props {
  open: boolean;
  tab: PanelTab;
  width: number;
  onTab: (tab: PanelTab) => void;
  /** done is false while the edge is still being dragged. */
  onWidth: (width: number, done: boolean) => void;
  onClose: () => void;
  onWidget: () => void;
  onChat: (id: string) => void;
}

export const SidePanel: React.FC<Props> = ({ open, tab, width, onTab, onWidth, onClose, onWidget, onChat }) => {
  const { chat, phase, place } = useKremo();
  const ready = phase.status === "ready";
  const live = open && ready;
  const folders = place.whole ? [] : place.roots;
  /** Another folder of the project to look into, or "" for its main one. */
  const [chosen, setDir] = useState("");
  const dir = folders.includes(chosen) ? chosen : "";
  const review = useChanges(live && (tab === "review" || tab === "home"), dir);
  const [query, setQuery] = useState("");
  const [path, setPath] = useState("");
  const [target, setTarget] = useState<{ url: string; n: number } | null>(null);
  const [field, setField] = useState("");
  /** Tabs mount on first visit and stay: a page and a shell go on. */
  const [visited, setVisited] = useState<PanelTab[]>([tab]);
  const drag = useRef<{ x: number; width: number } | null>(null);

  useEffect(() => {
    setVisited((v) => (v.includes(tab) ? v : [...v, tab]));
  }, [tab]);

  useEffect(() => {
    setPath("");
  }, [place.path, dir]);

  useEffect(
    () =>
      onOpenPage((url) => {
        setTarget((t) => ({ url, n: (t?.n ?? 0) + 1 }));
        onTab("browser");
      }),
    [onTab],
  );

  const openFile = (file: string) => {
    setPath(file);
    onTab("files");
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const url = asAddress(field);
    if (url) {
      setTarget((t) => ({ url, n: (t?.n ?? 0) + 1 }));
      onTab("browser");
    } else {
      setQuery(field);
      setPath("");
      onTab("files");
    }
    setField("");
  };

  const tabs = TABS();
  const files = review.changes?.files ?? [];
  const waiting = new Set([...chat.permissions, ...chat.questions].map((p) => p.session_id));
  const working = [...new Set([...busySessionIds(chat), ...waiting])].flatMap(
    (id) => chat.sessions.find((s) => s.id === id) ?? [],
  );

  const body: Record<PanelTab, () => React.ReactNode> = {
    home: () => (
      <div className="panel-home">
        <form onSubmit={submit}>
          <input
            className="input"
            aria-label={tr("Site address or file name", "Адреса сайту або назва файлу")}
            placeholder={tr("Site address or file name", "Адреса сайту або назва файлу")}
            spellCheck={false}
            value={field}
            onChange={(e) => setField(e.target.value)}
          />
        </form>
        <nav aria-label={tr("Side panel", "Права панель")}>
          {tabs.map((t) => (
            <button key={t.id} className="side-btn" onClick={() => onTab(t.id)}>
              {t.icon} <span>{t.label}</span>
              {t.id === "review" && files.length > 0 && (
                <Counts
                  added={files.reduce((n, f) => n + f.added, 0)}
                  removed={files.reduce((n, f) => n + f.removed, 0)}
                />
              )}
            </button>
          ))}
          <button className="side-btn" onClick={onWidget}>
            <MessageCircleQuestion size={15} /> <span>{tr("Side question", "Побічне запитання")}</span> <kbd>Alt Space</kbd>
          </button>
        </nav>
        <h2>{tr("Working now", "Зараз у роботі")}</h2>
        {working.length === 0 ? (
          <p className="side-note">{tr("Nothing. Kemchyk is free.", "Нічого. Кемчик вільний.")}</p>
        ) : (
          working.map((s) => (
            <button key={s.id} className="side-btn" title={s.title} onClick={() => onChat(s.id)}>
              <i className={`dot pulse ${waiting.has(s.id) ? "dot-wait" : ""}`} />
              <span className="one-line">{s.title || tr("Untitled chat", "Чат без назви")}</span>
              <kbd>{waiting.has(s.id) ? tr("waiting for you", "чекає на вас") : tr("working", "працює")}</kbd>
            </button>
          ))
        )}
      </div>
    ),
    review: () => <Review {...review} onOpen={openFile} />,
    files: () => (
      <Files active={live && tab === "files"} dir={dir} query={query} onQuery={setQuery} path={path} onOpen={setPath} />
    ),
    terminal: () => <Terminal active={live && tab === "terminal"} />,
    browser: () => <Browser active={live && tab === "browser"} target={target} />,
  };

  const clamp = (w: number) => Math.min(PANEL_MAX, Math.max(PANEL_MIN, w));
  const release = (e: React.PointerEvent) => {
    if (!drag.current) return;
    delete document.documentElement.dataset.resizing;
    onWidth(clamp(drag.current.width + drag.current.x - e.clientX), true);
    drag.current = null;
  };

  return (
    <aside className="panel" aria-label={tr("Side panel", "Права панель")} {...(open ? {} : { inert: true })}>
      <div
        className="panel-edge"
        role="separator"
        aria-orientation="vertical"
        aria-label={tr("Panel width", "Ширина панелі")}
        aria-valuenow={width}
        aria-valuemin={PANEL_MIN}
        aria-valuemax={PANEL_MAX}
        tabIndex={0}
        onPointerDown={(e) => {
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { x: e.clientX, width };
          document.documentElement.dataset.resizing = "";
        }}
        onPointerMove={(e) => {
          if (drag.current) onWidth(clamp(drag.current.width + drag.current.x - e.clientX), false);
        }}
        onPointerUp={release}
        onPointerCancel={release}
        onKeyDown={(e) => {
          const step = { ArrowLeft: 24, ArrowRight: -24 }[e.key];
          if (step) onWidth(clamp(width + step), true);
        }}
      />
      <div className="panel-card">
        <div className="panel-tabs" role="tablist" aria-label={tr("Side panel", "Права панель")}>
          <button role="tab" aria-selected={tab === "home"} title={tr("Overview", "Огляд")} aria-label={tr("Overview", "Огляд")} onClick={() => onTab("home")}>
            <LayoutGrid size={15} />
          </button>
          {tabs.map((t) => (
            <button key={t.id} role="tab" aria-selected={tab === t.id} title={t.label} aria-label={t.label} onClick={() => onTab(t.id)}>
              {t.icon}
              <span>{t.label}</span>
              {t.id === "review" && files.length > 0 && <em>{files.length}</em>}
            </button>
          ))}
          <button className="icon-btn icon-btn-sm" title={`${tr("Hide the panel", "Сховати панель")} (Ctrl+J)`} aria-label={tr("Hide the panel", "Сховати панель")} onClick={onClose}>
            <PanelRight size={15} />
          </button>
        </div>
        {folders.length > 0 && (tab === "review" || tab === "files") && (
          <select className="select panel-folder" aria-label={tr("Folder", "Тека")} title={dir || place.path} value={dir} onChange={(e) => setDir(e.target.value)}>
            <option value="">{baseName(place.path)}</option>
            {folders.map((f) => (
              <option key={f} value={f} title={f}>
                {baseName(f)}
              </option>
            ))}
          </select>
        )}
        {(["home", "review", "files", "terminal", "browser"] as const)
          .filter((id) => id === tab || visited.includes(id))
          .map((id) => (
            <div key={id} className={`panel-body panel-${id}`} role="tabpanel" hidden={id !== tab}>
              {ready && body[id]()}
            </div>
          ))}
      </div>
    </aside>
  );
};
