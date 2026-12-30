import React, { useCallback, useEffect, useState } from "react";
import { Activity, Plug, Plus, RefreshCw, Trash2 } from "lucide-react";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { NAME_PATTERN, splitArgs } from "../lib/forms";
import { loadState, updateState } from "../lib/storage";
import type { McpState, McpTestResult, McpTransport } from "../lib/types";
import { useKremo } from "../state/KremoStore";
import { useUi } from "../state/ui";
import { EmptyState, ErrorNotice, Loading, Toggle, ViewHeader } from "../components/common";

interface Preset {
  name: string;
  type: McpTransport;
  command: string;
  args: string;
  url: string;
  warning?: string;
}

const PRESETS: Preset[] = [
  {
    name: "blood-browser",
    type: "sse",
    command: "",
    args: "",
    url: "http://127.0.0.1:3030/sse",
    warning:
      "Blood Browser has no formal security audit and its processes are not a sandbox. Use an isolated profile.",
  },
  { name: "caido", type: "http", command: "", args: "", url: "http://127.0.0.1:8080/mcp" },
  { name: "playwright", type: "stdio", command: "npx", args: "-y @playwright/mcp@latest", url: "" },
  {
    name: "filesystem",
    type: "stdio",
    command: "npx",
    args: "-y @modelcontextprotocol/server-filesystem .",
    url: "",
  },
  { name: "sqlite", type: "stdio", command: "uvx", args: "mcp-server-sqlite --db-path ./data.db", url: "" },
];

const EMPTY: Preset = { name: "", type: "stdio", command: "", args: "", url: "" };

export const McpView: React.FC<{ active: boolean }> = ({ active }) => {
  const { workspaceId, config, mcpTick, refreshConfig } = useKremo();
  const { notify, confirm } = useUi();
  const [form, setForm] = useState<Preset>(EMPTY);
  const [states, setStates] = useState<Record<string, McpState> | null>(null);
  const [error, setError] = useState("");
  const [test, setTest] = useState<McpTestResult | null>(null);
  const [busy, setBusy] = useState("");
  const [logsOpen, setLogsOpen] = useState(() => loadState().logsOpen);
  const [logs, setLogs] = useState<string[]>([]);
  const [logsError, setLogsError] = useState("");

  const loadStates = useCallback(async () => {
    if (!workspaceId) return;
    try {
      setStates((await api.mcpStates(workspaceId)) ?? {});
      setError("");
    } catch (e) {
      setError(`Could not read MCP status: ${errorMessage(e)}`);
    }
  }, [workspaceId]);

  const loadLogs = useCallback(async () => {
    if (!workspaceId) return;
    try {
      setLogs((await api.logs(workspaceId, 60)).lines ?? []);
      setLogsError("");
    } catch (e) {
      setLogsError(errorMessage(e));
    }
  }, [workspaceId]);

  useEffect(() => {
    if (active) void loadStates();
  }, [active, loadStates, mcpTick]);

  useEffect(() => {
    if (!active || !logsOpen) return;
    void loadLogs();
    const timer = setInterval(() => {
      if (!document.hidden) void loadLogs();
    }, 4000);
    return () => clearInterval(timer);
  }, [active, logsOpen, loadLogs]);

  const set = (patch: Partial<Preset>) => {
    setForm((f) => ({ ...f, ...patch }));
    setTest(null);
  };

  const stdio = form.type === "stdio";
  const name = form.name.trim();
  const complete = stdio ? Boolean(form.command.trim()) : /^https?:\/\/\S+$/.test(form.url.trim());
  const servers = config?.mcp ?? {};
  const names = [...new Set([...Object.keys(servers), ...Object.keys(states ?? {})])].sort();

  /** Runs one server action, reports its failure and reloads. */
  const act = async (key: string, what: string, action: () => Promise<void>) => {
    setBusy(key);
    try {
      await action();
    } catch (e) {
      notify("error", `${what}: ${errorMessage(e)}`);
    } finally {
      setBusy("");
      await Promise.all([loadStates(), refreshConfig()]);
    }
  };

  const runTest = async () => {
    setBusy("test");
    setTest(null);
    try {
      setTest(
        await api.testMcp(workspaceId, {
          type: form.type,
          command: form.command.trim(),
          url: form.url.trim(),
        }),
      );
    } catch (e) {
      notify("error", `Test failed: ${errorMessage(e)}`);
    } finally {
      setBusy("");
    }
  };

  const save = async () => {
    if (servers[name]) {
      const ok = await confirm({
        title: "Replace MCP server?",
        body: `"${name}" already exists. Saving replaces it, including its environment and headers.`,
        confirmLabel: "Replace",
      });
      if (!ok) return;
    }
    await act("save", "Could not save the server", async () => {
      await api.saveMcp(workspaceId, {
        name,
        type: form.type,
        ...(stdio
          ? { command: form.command.trim(), args: splitArgs(form.args) }
          : { url: form.url.trim() }),
      });
      notify("success", `Saved MCP server "${name}".`);
      setForm(EMPTY);
      setTest(null);
    });
  };

  const reconnect = (server: string) =>
    act(server, `Reconnect "${server}" failed`, async () => {
      const r = await api.reconnectMcp(workspaceId, server);
      if (!r.ok) throw new Error(r.error || "unknown error");
      notify("success", `"${server}" connected (${r.tool_count ?? 0} tools).`);
    });

  const remove = async (server: string) => {
    const ok = await confirm({
      title: "Delete MCP server?",
      body: `"${server}" will be removed from your global config.`,
      confirmLabel: "Delete",
    });
    if (!ok) return;
    await act(server, "Could not delete the server", () => api.deleteMcp(workspaceId, server));
  };

  return (
    <>
      <ViewHeader
        icon={<Plug size={17} />}
        title="MCP Servers"
        subtitle="On-demand stdio, http and sse servers. The AI can only request them through mcp_connect, which fails closed."
        actions={
          <button
            className="btn btn-sm"
            onClick={() => {
              void loadStates();
              void refreshConfig();
              if (logsOpen) void loadLogs();
            }}
          >
            <RefreshCw size={12} /> Refresh
          </button>
        }
      />
      {error && <ErrorNotice message={error} onRetry={() => void loadStates()} />}

      <div className="split-2 scroll-area">
        <div className="card card-accent gap-3">
          <div className="flex-row flex-wrap">
            {PRESETS.map((p) => (
              <button key={p.name} className="btn btn-sm" onClick={() => set(p.warning ? p : { ...p, warning: "" })}>
                + {p.name}
              </button>
            ))}
          </div>
          {form.warning && <div className="notice-box">{form.warning}</div>}
          <div className="form-grid">
            <label className="field">
              <span>Server name</span>
              <input
                className="input"
                value={form.name}
                placeholder="blood-browser"
                aria-invalid={name !== "" && !NAME_PATTERN.test(name)}
                onChange={(e) => set({ name: e.target.value })}
              />
            </label>
            <label className="field">
              <span>Transport</span>
              <select
                className="select"
                value={form.type}
                onChange={(e) => set({ type: e.target.value as McpTransport })}
              >
                <option value="stdio">stdio</option>
                <option value="http">http</option>
                <option value="sse">sse</option>
              </select>
            </label>
          </div>
          {stdio ? (
            <>
              <label className="field">
                <span>Command</span>
                <input className="input" value={form.command} placeholder="npx" onChange={(e) => set({ command: e.target.value })} />
              </label>
              <label className="field">
                <span>Arguments (quote values that contain spaces)</span>
                <input
                  className="input"
                  value={form.args}
                  placeholder="-y @playwright/mcp@latest"
                  onChange={(e) => set({ args: e.target.value })}
                />
              </label>
            </>
          ) : (
            <label className="field">
              <span>Endpoint URL</span>
              <input
                className="input"
                value={form.url}
                placeholder="http://127.0.0.1:3030/sse"
                onChange={(e) => set({ url: e.target.value })}
              />
            </label>
          )}
          <div className="flex-row">
            <button className="btn" disabled={!complete || busy !== ""} onClick={runTest}>
              <Activity size={13} /> {busy === "test" ? "Testing..." : "Test connection"}
            </button>
            <button
              className="btn btn-primary"
              disabled={!NAME_PATTERN.test(name) || !complete || busy !== ""}
              onClick={save}
            >
              <Plus size={14} /> {servers[name] ? "Update server" : "Add server"}
            </button>
          </div>
          {test && (
            <div className="result-box" role="status">
              <span className={`pill ${test.ok ? "pill-success" : "pill-danger"}`}>
                {test.ok ? "REACHABLE" : "FAILED"} · {test.latency_ms ?? 0}ms
              </span>
              <div className={test.ok ? "muted small" : "error-text"}>{test.detail || test.error}</div>
            </div>
          )}
        </div>

        <div className="gap-2">
          {states === null && !error && <Loading />}
          {states !== null && names.length === 0 && (
            <EmptyState title="No MCP servers yet">
              Pick a preset, or let the AI request one when it needs it.
            </EmptyState>
          )}
          {names.map((server) => {
            const info = states?.[server];
            const off = Boolean(servers[server]?.disabled) || info?.state === "disabled";
            const state = info?.state || (off ? "disabled" : "idle");
            return (
              <div key={server} className="card flex-between item-card">
                <div className="min-0">
                  <div className="flex-row flex-wrap">
                    <strong className="mono">{server}</strong>
                    <span
                      className={`pill ${
                        state === "connected" ? "pill-success" : state === "error" ? "pill-danger" : "pill-warning"
                      } ${state === "starting" ? "pulse" : ""}`}
                    >
                      {state.replace("_", " ")}
                    </span>
                    <span className="pill">{info?.tool_count ?? 0} tools</span>
                  </div>
                  {info?.error && <div className="error-text">{info.error}</div>}
                </div>
                <div className="flex-row">
                  <button
                    className="btn btn-sm"
                    title="Reconnect"
                    aria-label={`Reconnect ${server}`}
                    disabled={off || busy !== ""}
                    onClick={() => void reconnect(server)}
                  >
                    <RefreshCw size={12} className={busy === server ? "spin" : ""} />
                  </button>
                  <Toggle
                    label={`Enable ${server}`}
                    checked={!off}
                    disabled={busy !== ""}
                    onChange={(on) =>
                      void act(server, `Could not change "${server}"`, () =>
                        api.setMcpDisabled(workspaceId, server, !on),
                      )
                    }
                  />
                  <button
                    className="btn btn-sm btn-danger"
                    title="Delete"
                    aria-label={`Delete ${server}`}
                    disabled={busy !== ""}
                    onClick={() => void remove(server)}
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <details
        className="logs"
        open={logsOpen}
        onToggle={(e) => {
          const open = e.currentTarget.open;
          setLogsOpen(open);
          updateState(() => ({ logsOpen: open }));
        }}
      >
        <summary>CORE & MCP LOGS</summary>
        <div className="logs-box">
          {logsError ? `Could not read the log: ${logsError}` : logs.join("\n") || "No log output yet."}
        </div>
      </details>
    </>
  );
};
