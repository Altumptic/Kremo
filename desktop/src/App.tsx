import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  BookOpen,
  CalendarDays,
  Cpu,
  Lock,
  PanelLeft,
  PanelRight,
  Pencil,
  PictureInPicture2,
  Plug,
  Plus,
  QrCode,
  Search,
  Settings as SettingsIcon,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { askRollback } from "./lib/rollback";
import * as bridge from "./lib/bridge";
import { isBusy } from "./lib/chatState";
import { tr } from "./lib/i18n";
import { say } from "./lib/ukrainian";
import { idleFor } from "./lib/idle";
import { settings, setPrefs, stepTextSize, THEME_INFO, useSettings } from "./lib/settings";
import { placeKey } from "./lib/places";
import { loadState, panelOf, updateState, withPanel, type PanelTab, type Tab } from "./lib/storage";
import { ago } from "./lib/time";
import type { Session } from "./lib/types";
import { useKremo } from "./state/KremoStore";
import { useUi } from "./state/ui";
import { BootScreen } from "./components/BootScreen";
import { CommandPalette, type PaletteAction } from "./components/CommandPalette";
import { FolderPicker } from "./components/FolderPicker";
import { KemchykMark } from "./components/Kemchyk";
import { Intro } from "./components/Intro";
import { SettingsDialog, type Section } from "./components/SettingsDialog";
import { WindowControls } from "./components/WindowControls";
import type { ViewProps } from "./components/common";
import { SidePanel } from "./panel/SidePanel";
import { ActivityView } from "./views/ActivityView";
import { ChatView } from "./views/ChatView";
import { McpView } from "./views/McpView";
import { ProvidersView } from "./views/ProvidersView";
import { QrStudioView } from "./views/QrStudioView";
import { SkillsView } from "./views/SkillsView";

const nav = (): { id: Exclude<Tab, "chat">; label: string; icon: React.ReactNode }[] => [
  { id: "providers", label: tr("Providers", "Провайдери"), icon: <Cpu size={16} /> },
  { id: "mcp", label: tr("MCP servers", "MCP-сервери"), icon: <Plug size={16} /> },
  { id: "skills", label: tr("Skills", "Навички"), icon: <BookOpen size={16} /> },
  { id: "activity", label: tr("Activity", "Активність"), icon: <CalendarDays size={16} /> },
  { id: "qr", label: tr("QR cards", "QR-картки"), icon: <QrCode size={16} /> },
];

const VIEWS: Record<Tab, React.FC<ViewProps>> = {
  chat: ChatView,
  providers: ProvidersView,
  mcp: McpView,
  skills: SkillsView,
  activity: ActivityView,
  qr: QrStudioView,
};

const CHATS_SHOWN = 12;

const stamp = (s: Session) => s.updated_at || s.created_at || 0;

/** In a small window the panel lies over the chat, so it opens only when asked. */
const panelCovers = () => window.matchMedia("(max-width: 860px)").matches;

function panelFor(project: string) {
  const { open, tab } = panelOf(loadState(), project);
  return { project, open: open && !panelCovers(), tab };
}

export default function App() {
  const {
    phase, daemon, chat, sessionId, streamConnected, retry, selectSession, deleteSession, renameSession, passcode,
    lockScreen, place: where, setWorkMode, compact, config,
  } = useKremo();
  const { notify, confirm } = useUi();
  const { autoLock } = useSettings();
  const [tab, setTab] = useState<Tab>(() =>
    settings().startPage === "new" ? "chat" : loadState().tab,
  );
  /** Views mount on first visit and stay, so drafts and results survive. */
  const [visited, setVisited] = useState<Tab[]>(() => [tab]);
  const [sidebar, setSidebar] = useState(() => loadState().sidebarOpen);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [section, setSection] = useState<Section>("general");
  const [width, setWidth] = useState(() => loadState().panelWidth);
  const [panel, setPanel] = useState(() => {
    const { place } = loadState();
    return panelFor(place ? placeKey(place) : "");
  });
  // Every project has a panel of its own, and finds it as it was left.
  const project = where.path ? placeKey(where) : "";
  if (project && project !== panel.project) setPanel(panelFor(project));
  const [intro, setIntro] = useState(() => !loadState().greeted);
  const [allChats, setAllChats] = useState(false);
  /** The chat whose name is being written. */
  const [naming, setNaming] = useState("");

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

  const togglePanel = useCallback(() => setPanel((p) => ({ ...p, open: !p.open })), []);
  const showPanel = useCallback((next: PanelTab) => setPanel((p) => ({ ...p, open: true, tab: next })), []);
  useEffect(() => {
    const { project, open, tab } = panel;
    if (!project) return;
    updateState((s) => (panelCovers() ? withPanel(s, project, { tab }) : { ...withPanel(s, project, { open, tab }), panelOpen: open }));
  }, [panel]);

  const lock = useCallback(() => {
    if (passcode) {
      void lockScreen();
      return;
    }
    setSection("passcode");
    setSettingsOpen(true);
  }, [passcode, lockScreen]);

  // Lock by itself after a while without input in either window.
  useEffect(() => {
    if (!passcode || autoLock === "off") return;
    const limit = Number(autoLock) * 60_000;
    const timer = setInterval(() => {
      if (idleFor() >= limit) void lockScreen();
    }, 5000);
    return () => clearInterval(timer);
  }, [passcode, autoLock, lockScreen]);

  const widget = useCallback(() => {
    bridge.toggleWidget().catch(() => notify("error", tr("Could not open the quick widget.", "Не вдалося відкрити віджет.")));
  }, [notify]);

  const ready = phase.status === "ready";

  useEffect(() => {
    // e.code keeps the shortcuts working on Cyrillic layouts.
    const keys: Record<string, () => void> = {
      KeyK: () => setPaletteOpen((v) => !v),
      KeyB: toggleSidebar,
      KeyJ: togglePanel,
      Comma: () => setSettingsOpen((v) => !v),
      Equal: () => stepTextSize(1),
      Minus: () => stepTextSize(-1),
      Digit0: () => stepTextSize(0),
      ...(ready ? { KeyN: newChat, KeyL: lock } : {}),
    };
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || !keys[e.code]) return;
      e.preventDefault();
      if (!e.repeat) keys[e.code]();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [newChat, toggleSidebar, togglePanel, lock, ready]);

  const sessions = useMemo(
    () => [...chat.sessions].sort((a, b) => stamp(b) - stamp(a)),
    [chat.sessions],
  );
  const current = sessions.find((s) => s.id === sessionId);

  const NAV = nav().filter((n) => n.id !== "activity" || !config?.options?.disable_activity);
  const actions: PaletteAction[] = [
    { id: "new", label: tr("New chat", "Новий чат"), hint: "Ctrl+N", run: newChat },
    {
      id: "plan",
      label: tr("Plan mode", "Режим «План»"),
      run: () => {
        open("chat");
        void setWorkMode("plan");
      },
    },
    ...(tab === "chat" && sessionId
      ? [
          { id: "rollback", label: tr("Roll back the last step", "Відкотити останній крок"), run: askRollback },
          { id: "compact", label: tr("Compact the chat", "Стиснути чат"), run: () => void compact() },
          { id: "rename", label: tr("Rename the chat", "Перейменувати чат"), run: () => { setSidebar(true); setNaming(sessionId); } },
        ]
      : []),
    ...NAV.map((n) => ({ id: n.id, label: `${tr("Open", "Відкрити")}: ${n.label}`, run: () => open(n.id) })),
    { id: "settings", label: tr("Settings", "Налаштування"), hint: "Ctrl+,", run: () => setSettingsOpen(true) },
    { id: "sidebar", label: tr("Toggle sidebar", "Показати або сховати бічну панель"), hint: "Ctrl+B", run: toggleSidebar },
    { id: "panel", label: tr("Toggle side panel", "Показати або сховати праву панель"), hint: "Ctrl+J", run: togglePanel },
    { id: "panel-review", label: tr("Changes in the project", "Зміни в проєкті"), run: () => showPanel("review") },
    { id: "panel-files", label: tr("Open a file", "Відкрити файл"), run: () => showPanel("files") },
    { id: "panel-terminal", label: tr("Terminal", "Термінал"), run: () => showPanel("terminal") },
    { id: "panel-browser", label: tr("Browser", "Браузер"), run: () => showPanel("browser") },
    { id: "lock", label: tr("Lock the screen", "Заблокувати екран"), hint: "Ctrl+L", run: lock },
    ...(["app", "permissions", "browser", "support"] as const).map((id) => ({
      id: `settings-${id}`,
      label: {
        app: tr("Sleep and closing the window", "Сон і закриття вікна"),
        permissions: tr("Permissions", "Дозволи"),
        browser: tr("Choose a browser", "Вибрати браузер"),
        support: tr("Support the author", "Підтримати автора"),
      }[id],
      run: () => {
        setSection(id);
        setSettingsOpen(true);
      },
    })),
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
        `«${s.title || "Чат без назви"}» і всі повідомлення буде видалено назавжди.`,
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
        ? tr("Reconnecting", "Відновлюю з’єднання")
        : tr("Core stopped", "Ядро зупинено");
  const shown = allChats ? sessions : sessions.slice(0, CHATS_SHOWN);
  const place =
    tab === "chat" ? current?.title || tr("New chat", "Новий чат") : nav().find((n) => n.id === tab)?.label;

  return (
    <div
      className={`shell ${sidebar ? "" : "is-wide"} ${panel.open ? "has-panel" : ""}`}
      style={{ "--panel-width": `${width}px` } as React.CSSProperties}
    >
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
          {passcode && (
            <button
              className="icon-btn"
              title={`${tr("Lock the screen", "Заблокувати екран")} (Ctrl+L)`}
              aria-label={tr("Lock the screen", "Заблокувати екран")}
              onClick={lock}
            >
              <Lock size={15} />
            </button>
          )}
        </div>
        <div className="crumbs" data-tauri-drag-region>
          {ready && <FolderPicker below />}
          {ready && <strong>{place}</strong>}
        </div>
        <button
          className="icon-btn"
          title={`${tr("Side panel", "Права панель")} (Ctrl+J)`}
          aria-label={tr("Side panel", "Права панель")}
          aria-pressed={panel.open}
          onClick={togglePanel}
        >
          <PanelRight size={16} />
        </button>
        <WindowControls />
      </header>

      <aside className="sidebar" {...(sidebar ? {} : { inert: true })}>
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
            <p className="side-note">{where.whole
              ? tr("Your chats without a folder will be listed here.", "Тут будуть ваші чати без теки.")
              : tr("Your chats in this folder will be listed here.", "Тут будуть ваші чати в цій теці.")}</p>
          )}
          {shown.map((s) => {
            const waiting = [...chat.permissions, ...chat.questions].some(
              (p) => p.session_id === s.id,
            );
            const busy = isBusy(chat, s.id);
            const active = tab === "chat" && s.id === sessionId;
            if (naming === s.id) {
              return (
                <input
                  key={s.id}
                  className="input side-chat-name"
                  aria-label={tr("Chat name", "Назва чату")}
                  autoFocus
                  defaultValue={s.title}
                  onFocus={(e) => e.target.select()}
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing) return;
                    if (e.key === "Escape") e.currentTarget.value = s.title;
                    if (e.key === "Escape" || e.key === "Enter") e.currentTarget.blur();
                  }}
                  onBlur={(e) => {
                    const title = e.target.value.trim();
                    setNaming("");
                    if (title && title !== s.title) void renameSession(s.id, title);
                  }}
                />
              );
            }
            return (
              <div key={s.id} className={`side-chat ${active ? "active" : ""}`}>
                <button
                  className="side-chat-open"
                  aria-current={active ? "page" : undefined}
                  title={s.title}
                  onDoubleClick={() => setNaming(s.id)}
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
                  className="side-chat-delete side-chat-rename"
                  title={tr("Rename", "Перейменувати")}
                  aria-label={`${tr("Rename", "Перейменувати")} ${s.title}`}
                  onClick={() => setNaming(s.id)}
                >
                  <Pencil size={13} />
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
                ? tr("Quick widget (Alt+Space is used by another app)", "Швидкий віджет (Alt+Space використовує інша програма)")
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
            <span>{daemon?.error ? say(daemon.error) : tr("The local core stopped answering.", "Локальне ядро перестало відповідати.")}</span>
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

      <SidePanel
        key={panel.project}
        {...panel}
        width={width}
        onTab={showPanel}
        onWidth={(next, done) => {
          setWidth(next);
          if (done) updateState(() => ({ panelWidth: next }));
        }}
        onClose={togglePanel}
        onWidget={widget}
        onChat={(id) => {
          selectSession(id);
          open("chat");
        }}
      />

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} actions={actions} />
      <SettingsDialog
        open={settingsOpen}
        section={section}
        onSection={setSection}
        onClose={() => setSettingsOpen(false)}
        onIntro={() => {
          setSettingsOpen(false);
          setIntro(true);
        }}
      />
      {intro && (
        <Intro
          onDone={() => {
            setIntro(false);
            updateState(() => ({ greeted: true }));
          }}
        />
      )}
    </div>
  );
}
