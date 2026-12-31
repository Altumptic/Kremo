import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  BookOpen,
  Cpu,
  Minus,
  PanelLeft,
  PictureInPicture2,
  Plug,
  Plus,
  QrCode,
  Search,
  Settings as SettingsIcon,
  Square,
  Trash2,
  TriangleAlert,
  X,
} from "lucide-react";
import * as bridge from "./lib/bridge";
import { isBusy } from "./lib/chatState";
import { tr } from "./lib/i18n";
import { settings, setPrefs, stepTextSize, THEME_INFO, useSettings } from "./lib/settings";
import { loadState, updateState, type Tab } from "./lib/storage";
import { ago, baseName } from "./lib/time";
import type { Session } from "./lib/types";
import { useKremo } from "./state/KremoStore";
import { useUi } from "./state/ui";
import { BootScreen } from "./components/BootScreen";
import { CommandPalette, type PaletteAction } from "./components/CommandPalette";
import { KemchykMark } from "./components/Kemchyk";
import { SettingsDialog } from "./components/SettingsDialog";
import type { ViewProps } from "./components/common";
import { ChatView } from "./views/ChatView";
import { McpView } from "./views/McpView";
import { ProvidersView } from "./views/ProvidersView";
import { QrStudioView } from "./views/QrStudioView";
import { SkillsView } from "./views/SkillsView";

const nav = (): { id: Exclude<Tab, "chat">; label: string; icon: React.ReactNode }[] => [
  { id: "providers", label: tr("Providers", "Провайдери"), icon: <Cpu size={16} /> },
  { id: "mcp", label: tr("MCP servers", "MCP-сервери"), icon: <Plug size={16} /> },
  { id: "skills", label: tr("Skills", "Навички"), icon: <BookOpen size={16} /> },
  { id: "qr", label: tr("QR cards", "QR-картки"), icon: <QrCode size={16} /> },
];

const VIEWS: Record<Tab, React.FC<ViewProps>> = {
  chat: ChatView,
  providers: ProvidersView,
  mcp: McpView,
  skills: SkillsView,
  qr: QrStudioView,
};

const CHATS_SHOWN = 12;

const stamp = (s: Session) => s.updated_at || s.created_at || 0;

export default function App() {
  const { phase, daemon, chat, sessionId, streamConnected, retry, selectSession, deleteSession } =
    useKremo();
  const { notify, confirm } = useUi();
  useSettings();
  const [tab, setTab] = useState<Tab>(() =>
    settings().startPage === "new" ? "chat" : loadState().tab,
  );
  /** Views mount on first visit and stay, so drafts and results survive. */
  const [visited, setVisited] = useState<Tab[]>(() => [tab]);
  const [sidebar, setSidebar] = useState(() => loadState().sidebarOpen);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [allChats, setAllChats] = useState(false);

  const open = useCallback((next: Tab) => {
    setTab(next);
    setVisited((v) => (v.includes(next) ? v : [...v, next]));
    updateState(() => ({ tab: next }));
  }, []);

  const newChat = useCallback(() => {
    // The session itself is created with the first message.
    selectSession("");
    open("chat");
  }, [open, selectSession]);

  const toggleSidebar = useCallback(() => {
    setSidebar((v) => {
      updateState(() => ({ sidebarOpen: !v }));
      return !v;
    });
  }, []);

  const widget = useCallback(() => {
    bridge.toggleWidget().catch(() => notify("error", tr("Could not open the quick widget.", "Не вдалося відкрити віджет.")));
  }, [notify]);

  const ready = phase.status === "ready";

  useEffect(() => {
    // e.code keeps the shortcuts working on Cyrillic layouts.
    const keys: Record<string, () => void> = {
      KeyK: () => setPaletteOpen((v) => !v),
      KeyB: toggleSidebar,
      Comma: () => setSettingsOpen((v) => !v),
      Equal: () => stepTextSize(1),
      Minus: () => stepTextSize(-1),
      Digit0: () => stepTextSize(0),
      ...(ready ? { KeyN: newChat } : {}),
    };
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || !keys[e.code]) return;
      e.preventDefault();
      if (!e.repeat) keys[e.code]();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [newChat, toggleSidebar, ready]);

  const sessions = useMemo(
    () => [...chat.sessions].sort((a, b) => stamp(b) - stamp(a)),
    [chat.sessions],
  );
  const current = sessions.find((s) => s.id === sessionId);

  const NAV = nav();
  const actions: PaletteAction[] = [
    { id: "new", label: tr("New chat", "Новий чат"), hint: "Ctrl+N", run: newChat },
    ...NAV.map((n) => ({ id: n.id, label: `${tr("Open", "Відкрити")}: ${n.label}`, run: () => open(n.id) })),
    { id: "settings", label: tr("Settings", "Налаштування"), hint: "Ctrl+,", run: () => setSettingsOpen(true) },
    { id: "sidebar", label: tr("Toggle sidebar", "Показати або сховати бічну панель"), hint: "Ctrl+B", run: toggleSidebar },
    { id: "widget", label: tr("Toggle quick widget", "Швидкий віджет"), hint: "Alt+Space", run: widget },
    ...THEME_INFO.map((t) => ({
      id: `theme-${t.id}`,
      label: `${tr("Theme", "Тема")}: ${t.label()}`,
      run: () => setPrefs({ theme: t.id }),
    })),
    ...sessions.slice(0, 30).map((s) => ({
      id: `chat-${s.id}`,
      label: s.title || tr("Untitled chat", "Чат без назви"),
      hint: ago(stamp(s)),
      run: () => {
        selectSession(s.id);
        open("chat");
      },
    })),
  ];

  const remove = async (s: Session) => {
    const ok = await confirm({
      title: tr("Delete this chat?", "Видалити цей чат?"),
      body: tr(
        `"${s.title || "Untitled chat"}" and its messages will be deleted for good.`,
        `"${s.title || "Чат без назви"}" і всі повідомлення буде видалено назавжди.`,
      ),
      confirmLabel: tr("Delete chat", "Видалити чат"),
    });
    if (ok) await deleteSession(s.id);
  };

  const core = Boolean(daemon?.running);
  const coreDown = ready && daemon?.running === false;
  const live = core && streamConnected;
  const status = live
    ? tr("Core running", "Ядро працює")
    : phase.status === "booting"
      ? tr("Starting core", "Ядро запускається")
      : core
        ? tr("Reconnecting", "Відновлюю з'єднання")
        : tr("Core stopped", "Ядро зупинено");
  const shown = allChats ? sessions : sessions.slice(0, CHATS_SHOWN);
  const place =
    tab === "chat" ? current?.title || tr("New chat", "Новий чат") : NAV.find((n) => n.id === tab)?.label;

  return (
    <div className={`shell ${sidebar ? "" : "is-wide"}`}>
      <header className="titlebar" data-tauri-drag-region>
        <div className="titlebar-tools">
          <KemchykMark />
          <button
            className="icon-btn"
            title={`${tr("Sidebar", "Бічна панель")} (Ctrl+B)`}
            aria-label={tr("Sidebar", "Бічна панель")}
            aria-pressed={sidebar}
            onClick={toggleSidebar}
          >
            <PanelLeft size={16} />
          </button>
          <button
            className="icon-btn"
            title={`${tr("Search and commands", "Пошук і команди")} (Ctrl+K)`}
            aria-label={tr("Search and commands", "Пошук і команди")}
            onClick={() => setPaletteOpen(true)}
          >
            <Search size={16} />
          </button>
        </div>
        <div className="crumbs" data-tauri-drag-region>
          {daemon?.cwd && <span title={daemon.cwd}>{baseName(daemon.cwd)}</span>}
          {ready && <strong>{place}</strong>}
        </div>
        <div className="window-controls">
          <button aria-label={tr("Minimize", "Згорнути")} onClick={() => void bridge.minimizeWindow()}>
            <Minus size={15} />
          </button>
          <button aria-label={tr("Maximize", "Розгорнути")} onClick={() => void bridge.toggleMaximize()}>
            <Square size={12} />
          </button>
          <button className="is-close" aria-label={tr("Close to tray", "Сховати в трей")} onClick={() => void bridge.closeWindow()}>
            <X size={16} />
          </button>
        </div>
      </header>

      <aside className="sidebar" {...(sidebar ? {} : { inert: "" })}>
        <button
          className={`side-btn side-new ${tab === "chat" && !sessionId ? "active" : ""}`}
          disabled={!ready}
          onClick={newChat}
        >
          <Plus size={16} /> <span>{tr("New chat", "Новий чат")}</span> <kbd>Ctrl N</kbd>
        </button>
        <nav aria-label={tr("Main", "Головне меню")}>
          {NAV.map((n) => (
            <button
              key={n.id}
              className={`side-btn ${tab === n.id ? "active" : ""}`}
              aria-current={tab === n.id ? "page" : undefined}
              onClick={() => open(n.id)}
            >
              {n.icon} <span>{n.label}</span>
            </button>
          ))}
        </nav>

        <div className="side-chats">
          <h2>{tr("Chats", "Чати")}</h2>
          {ready && sessions.length === 0 && (
            <p className="side-note">{tr("Your chats in this folder will be listed here.", "Тут будуть ваші чати в цій теці.")}</p>
          )}
          {shown.map((s) => {
            const waiting = [...chat.permissions, ...chat.questions].some(
              (p) => p.session_id === s.id,
            );
            const busy = isBusy(chat, s.id);
            const active = tab === "chat" && s.id === sessionId;
            return (
              <div key={s.id} className={`side-chat ${active ? "active" : ""}`}>
                <button
                  className="side-chat-open"
                  aria-current={active ? "page" : undefined}
                  title={s.title}
                  onClick={() => {
                    selectSession(s.id);
                    open("chat");
                  }}
                >
                  <span>{s.title || tr("Untitled chat", "Чат без назви")}</span>
                  {waiting ? (
                    <i className="dot dot-wait pulse" title={tr("Waiting for you", "Чекає на вас")} />
                  ) : busy ? (
                    <i className="dot pulse" title={tr("Working", "Працює")} />
                  ) : (
                    <time>{ago(stamp(s))}</time>
                  )}
                </button>
                <button
                  className="side-chat-delete"
                  title={tr("Delete chat", "Видалити чат")}
                  aria-label={`${tr("Delete chat", "Видалити чат")} ${s.title}`}
                  onClick={() => void remove(s)}
                >
                  <Trash2 size={13} />
                </button>
              </div>
            );
          })}
          {sessions.length > CHATS_SHOWN && (
            <button className="side-more" onClick={() => setAllChats((v) => !v)}>
              {allChats
                ? tr("Show fewer", "Згорнути")
                : tr(`Show ${sessions.length - CHATS_SHOWN} more`, `Показати ще ${sessions.length - CHATS_SHOWN}`)}
            </button>
          )}
        </div>

        <div className="side-foot">
          <button className="side-btn" onClick={() => setSettingsOpen(true)}>
            <SettingsIcon size={16} /> <span>{tr("Settings", "Налаштування")}</span>
          </button>
          <button
            className="icon-btn"
            title={
              daemon?.shortcut_ok === false
                ? tr("Quick widget (Alt+Space is used by another app)", "Швидкий віджет (Alt+Space зайняла інша програма)")
                : tr("Quick widget (Alt+Space)", "Швидкий віджет (Alt+Space)")
            }
            aria-label={tr("Quick widget", "Швидкий віджет")}
            onClick={widget}
          >
            <PictureInPicture2 size={16} />
          </button>
          <span className="side-status" title={core ? `${status}, ${tr("port", "порт")} ${daemon?.port}` : status}>
            <i className={`dot ${live ? "dot-ok" : phase.status === "booting" ? "pulse" : "dot-bad"}`} />
            <span className="sr-only">{status}</span>
          </span>
        </div>
      </aside>

      <main className="stage">
        {coreDown && (
          <div className="notice notice-bad stage-notice" role="alert">
            <TriangleAlert size={16} />
            <span>{daemon?.error ?? tr("The local core stopped answering.", "Локальне ядро перестало відповідати.")}</span>
            <button className="btn btn-sm" onClick={retry}>
              {tr("Restart core", "Перезапустити ядро")}
            </button>
          </div>
        )}
        <BootScreen />
        {visited.map((id) => {
          const View = VIEWS[id];
          const active = id === tab && ready;
          return (
            <div key={id} className={`view view-${id}`} hidden={!active}>
              <View active={active} go={open} />
            </div>
          );
        })}
      </main>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} actions={actions} />
      <SettingsDialog open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </div>
  );
}
