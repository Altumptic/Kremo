import React, { useCallback, useEffect, useState } from "react";
import { BookOpen, Command, Cpu, Layers, Plug, QrCode, Terminal, TriangleAlert } from "lucide-react";
import * as bridge from "./lib/bridge";
import { busySessionIds } from "./lib/chatState";
import { loadState, updateState, type Tab } from "./lib/storage";
import { useKremo } from "./state/KremoStore";
import { useUi } from "./state/ui";
import { BootScreen } from "./components/BootScreen";
import { CommandPalette, type PaletteAction } from "./components/CommandPalette";
import { StatusBar } from "./components/StatusBar";
import { StitchDivider } from "./components/Vyshyvanka";
import { ChatView } from "./views/ChatView";
import { McpView } from "./views/McpView";
import { ProvidersView } from "./views/ProvidersView";
import { QrStudioView } from "./views/QrStudioView";
import { SkillsView } from "./views/SkillsView";

const NAV: { id: Tab; label: string; icon: React.ReactNode }[] = [
  { id: "chat", label: "Terminal", icon: <Terminal size={15} /> },
  { id: "providers", label: "Providers", icon: <Cpu size={15} /> },
  { id: "mcp", label: "MCP Servers", icon: <Plug size={15} /> },
  { id: "skills", label: "Skills & Agents", icon: <BookOpen size={15} /> },
  { id: "qr", label: "QR & Brand", icon: <QrCode size={15} /> },
];

const VIEWS: Record<Tab, React.FC<{ active: boolean }>> = {
  chat: ChatView,
  providers: ProvidersView,
  mcp: McpView,
  skills: SkillsView,
  qr: QrStudioView,
};

export default function App() {
  const { phase, daemon, chat, retry, createSession } = useKremo();
  const { notify } = useUi();
  const [tab, setTab] = useState<Tab>(() => loadState().tab);
  /** Views mount on first visit and stay, so drafts and results survive. */
  const [visited, setVisited] = useState<Tab[]>(() => [tab]);
  const [paletteOpen, setPaletteOpen] = useState(false);

  const open = useCallback((next: Tab) => {
    setTab(next);
    setVisited((v) => (v.includes(next) ? v : [...v, next]));
    updateState(() => ({ tab: next }));
  }, []);

  const widget = useCallback(() => {
    bridge.toggleWidget().catch(() => notify("error", "Could not open the quick widget."));
  }, [notify]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      // e.code keeps the shortcut working on Cyrillic layouts.
      if (e.code === "KeyK") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const actions: PaletteAction[] = [
    {
      id: "new",
      label: "New session",
      hint: "chat",
      run: () => {
        open("chat");
        void createSession();
      },
    },
    ...NAV.map((n) => ({ id: n.id, label: `Open ${n.label}`, hint: "view", run: () => open(n.id) })),
    { id: "widget", label: "Toggle quick widget", hint: "Alt+Space", run: widget },
  ];

  const running = busySessionIds(chat).length > 0;
  const coreDown = phase.status === "ready" && daemon?.running === false;

  return (
    <div className="app-shell">
      <div className="app-body">
        <aside className="sidebar">
          <div className="brand-header">
            <img src="/kremo-logo.png" alt="" className="brand-logo" />
            <div className="brand-text">
              <h1>KREMO</h1>
              <span>Altumptic</span>
            </div>
          </div>
          <StitchDivider />
          <nav className="nav-list" aria-label="Main">
            {NAV.map((n) => (
              <button
                key={n.id}
                className={`nav-btn ${tab === n.id ? "active" : ""}`}
                aria-current={tab === n.id ? "page" : undefined}
                onClick={() => open(n.id)}
              >
                {n.icon}
                <span>{n.label}</span>
                {n.id === "chat" && (running || chat.permissions.length > 0) && (
                  <span
                    className="nav-dot pulse"
                    title={chat.permissions.length ? "Waiting for you" : "Running"}
                  />
                )}
              </button>
            ))}
          </nav>
          <div className="sidebar-footer">
            <StitchDivider />
            <button className="kbd-hint" onClick={() => setPaletteOpen(true)}>
              <span className="flex-row">
                <Command size={12} /> Palette
              </span>
              <kbd>Ctrl+K</kbd>
            </button>
            <button className="kbd-hint" onClick={widget}>
              <span className="flex-row">
                <Layers size={12} /> Widget
              </span>
              <kbd>Alt+Space</kbd>
            </button>
          </div>
        </aside>

        <main className="main-content">
          {coreDown && (
            <div className="notice-box flex-between core-down" role="alert">
              <span className="flex-row">
                <TriangleAlert size={14} /> {daemon?.error ?? "The local core stopped answering."}
              </span>
              <button className="btn btn-sm" onClick={retry}>
                Restart core
              </button>
            </div>
          )}
          <BootScreen />
          {visited.map((id) => {
            const View = VIEWS[id];
            const active = id === tab && phase.status === "ready";
            return (
              <div key={id} className="view" hidden={!active}>
                <View active={active} />
              </div>
            );
          })}
        </main>
      </div>
      <StatusBar />
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} actions={actions} />
    </div>
  );
}
