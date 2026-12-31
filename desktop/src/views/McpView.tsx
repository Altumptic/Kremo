import React, { useCallback, useEffect, useState } from "react";
import { Activity, Plus, RefreshCw, Trash2 } from "lucide-react";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { NAME_PATTERN, splitArgs } from "../lib/forms";
import { loadState, updateState } from "../lib/storage";
import type { McpState, McpTestResult, McpTransport } from "../lib/types";
import { useKremo } from "../state/KremoStore";
import { useUi } from "../state/ui";
import { EmptyState, ErrorNotice, Loading, Toggle, ViewHeader, useLeaving, type ViewProps } from "../components/common";
import { tr } from "../lib/i18n";
import { say } from "../lib/ukrainian";

interface Preset {
  name: string;
  type: McpTransport;
  command: string;
  args: string;
  url: string;
  warning?: () => string;
}

const PRESETS: Preset[] = [
  {
    name: "blood-browser",
    type: "stdio",
    command: "blood-browser",
    args: "mcp",
    url: "",
    warning: () =>
      tr(
        "Blood Browser has no formal security audit and its processes are not a sandbox. Use an isolated profile. On Windows its MCP server runs only in WSL.",
        "Blood Browser не проходив аудиту безпеки, і його процеси не ізольовані. Використовуйте окремий профіль. У Windows його MCP-сервер працює лише через WSL.",
      ),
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

/** The core's connection states in words; an unknown one is shown as it is. */
const stateName = (state: string) =>
  ({
    connected: tr("connected", "підключено"),
    starting: tr("starting", "запускається"),
    error: tr("error", "помилка"),
    disabled: tr("disabled", "вимкнено"),
    idle: tr("idle", "очікує"),
  })[state] ?? state.replace("_", " ");

const EMPTY: Preset = { name: "", type: "stdio", command: "", args: "", url: "" };

export const McpView: React.FC<ViewProps> = ({ active }) => {
  const { workspaceId, config, mcpTick, refreshConfig } = useKremo();
  const { notify, confirm } = useUi();
  const [form, setForm] = useState<Preset>(EMPTY);
  const [states, setStates] = useState<Record<string, McpState> | null>(null);
  const [error, setError] = useState("");
  const [test, setTest] = useState<McpTestResult | null>(null);
  const [busy, setBusy] = useState("");
  const [leaving, leave] = useLeaving();
  const [logsOpen, setLogsOpen] = useState(() => loadState().logsOpen);
  const [logs, setLogs] = useState<string[]>([]);
  const [logsError, setLogsError] = useState("");

  const loadStates = useCallback(async () => {
    if (!workspaceId) return;
    try {
      setStates((await api.mcpStates(workspaceId)) ?? {});
      setError("");
    } catch (e) {
      setError(`${tr("Could not read MCP status", "Не вдалося прочитати стан MCP")}: ${errorMessage(e)}`);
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
  const names = [...new Set([...Object.keys(servers), ...Object.keys(states ?? {})])]
    .filter((n) => !leaving.includes(n))
    .sort();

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
      notify("error", `${tr("Test failed", "Перевірка не вдалася")}: ${errorMessage(e)}`);
    } finally {
      setBusy("");
    }
  };

  const save = async () => {
    if (servers[name]) {
      const ok = await confirm({
        title: tr("Replace MCP server?", "Замінити MCP-сервер?"),
        body: tr(`"${name}" already exists. Saving replaces it, including its environment and headers.`, `«${name}» уже є. Збереження замінить його разом зі змінними середовища й заголовками.`),
        confirmLabel: tr("Replace", "Замінити"),
      });
      if (!ok) return;
    }
    await act("save", tr("Could not save the server", "Не вдалося зберегти сервер"), async () => {
      await api.saveMcp(workspaceId, {
        name,
        type: form.type,
        ...(stdio
          ? { command: form.command.trim(), args: splitArgs(form.args) }
          : { url: form.url.trim() }),
      });
      notify("success", tr(`Saved MCP server "${name}".`, `MCP-сервер «${name}» збережено.`));
      setForm(EMPTY);
      setTest(null);
    });
  };

  const reconnect = (server: string) =>
    act(server, tr(`Reconnect "${server}" failed`, `Не вдалося перепідключити «${server}»`), async () => {
      const r = await api.reconnectMcp(workspaceId, server);
      if (!r.ok) throw new Error(r.error || tr("unknown error", "невідома помилка"));
      notify("success", tr(`"${server}" connected (${r.tool_count ?? 0} tools).`, `«${server}» підключено, інструментів: ${r.tool_count ?? 0}.`));
    });

  const remove = async (server: string) => {
    const ok = await confirm({
      title: tr("Delete MCP server?", "Видалити MCP-сервер?"),
      body: tr(`"${server}" will be removed from your global config.`, `«${server}» буде видалено з глобальних налаштувань.`),
      confirmLabel: tr("Delete", "Видалити"),
    });
    if (!ok) return;
    await leave(server, () =>
      act(server, tr("Could not delete the server", "Не вдалося видалити сервер"), () => api.deleteMcp(workspaceId, server)),
    );
  };

  return (
    <>
      <ViewHeader
        title={tr("MCP servers", "MCP-сервери")}
        subtitle={tr("Extra tools for Kemchyk. It can ask to connect one, and nothing connects until you approve.", "Додаткові інструменти для Кемчика. Він може попросити підключити сервер, але без вашого дозволу нічого не підключиться.")}
        actions={
          <button
            className="btn btn-sm"
            onClick={() => {
              void loadStates();
              void refreshConfig();
              if (logsOpen) void loadLogs();
            }}
          >
            <RefreshCw size={12} /> {tr("Refresh", "Оновити")}
          </button>
        }
      />
      {error && <ErrorNotice message={error} onRetry={() => void loadStates()} />}

      <div className="split-2">
        <div className="card gap-3">
          <div className="flex-row flex-wrap">
            {PRESETS.map((p) => (
              <button key={p.name} className="btn btn-sm" onClick={() => set({ ...p, warning: p.warning })}>
                {p.name}
              </button>
            ))}
          </div>
          {form.warning && <div className="notice">{form.warning()}</div>}
          <div className="form-grid">
            <label className="field">
              <span>{tr("Server name", "Назва сервера")}</span>
              <input
                className="input"
                value={form.name}
                placeholder="blood-browser"
                aria-invalid={name !== "" && !NAME_PATTERN.test(name)}
                onChange={(e) => set({ name: e.target.value })}
              />
            </label>
            <label className="field">
              <span>{tr("Transport", "Транспорт")}</span>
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
                <span>{tr("Command", "Команда")}</span>
                <input className="input" value={form.command} placeholder="npx" onChange={(e) => set({ command: e.target.value })} />
              </label>
              <label className="field">
                <span>{tr("Arguments (quote values that contain spaces)", "Аргументи (значення з пробілами беріть у лапки)")}</span>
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
              <span>{tr("Endpoint URL", "Адреса")}</span>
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
              <Activity size={13} /> {busy === "test" ? tr("Checking...", "Перевіряю...") : tr("Check connection", "Перевірити з’єднання")}
            </button>
            <button
              className="btn btn-primary"
              disabled={!NAME_PATTERN.test(name) || !complete || busy !== ""}
              onClick={save}
            >
              <Plus size={14} /> {servers[name] ? tr("Update server", "Оновити сервер") : tr("Add server", "Додати сервер")}
            </button>
          </div>
          {test && (
            <div className="result-box" role="status">
              <span className={`pill ${test.ok ? "pill-success" : "pill-danger"}`}>
                {test.ok ? tr("Reachable", "Відповідає") : tr("Failed", "Не відповідає")}, {test.latency_ms ?? 0} {tr("ms", "мс")}
              </span>
              <div className={test.ok ? "muted small" : "error-text"}>{say(test.detail || test.error || "")}</div>
            </div>
          )}
        </div>

        <div className="list">
          {states === null && !error && <Loading />}
          {states !== null && names.length === 0 && (
            <EmptyState title={tr("No MCP servers yet", "MCP-серверів ще немає")}>
              {tr("Pick a preset, or let Kemchyk ask for one when it needs it.", "Виберіть готовий, або Кемчик сам попросить про сервер, коли той знадобиться.")}
            </EmptyState>
          )}
          {names.map((server) => {
            const info = states?.[server];
            const off = Boolean(servers[server]?.disabled) || info?.state === "disabled";
            const state = info?.state || (off ? "disabled" : "idle");
            return (
              <div key={server} className="item">
                <div className="min-0">
                  <div className="flex-row flex-wrap">
                    <strong>{server}</strong>
                    <span
                      className={`pill ${
                        state === "connected" ? "pill-success" : state === "error" ? "pill-danger" : "pill-warning"
                      } ${state === "starting" ? "pulse" : ""}`}
                    >
                      {stateName(state)}
                    </span>
                    <span className="pill">{tr(`${info?.tool_count ?? 0} tools`, `інструментів: ${info?.tool_count ?? 0}`)}</span>
                  </div>
                  {info?.error && <div className="error-text">{info.error}</div>}
                </div>
                <div className="item-actions">
                  <button
                    className="icon-btn"
                    title={tr("Reconnect", "Перепідключити")}
                    aria-label={`${tr("Reconnect", "Перепідключити")} ${server}`}
                    disabled={off || busy !== ""}
                    onClick={() => void reconnect(server)}
                  >
                    <RefreshCw size={14} className={busy === server ? "spin" : ""} />
                  </button>
                  <Toggle
                    label={`${tr("Enable", "Увімкнути")} ${server}`}
                    checked={!off}
                    disabled={busy !== ""}
                    onChange={(on) =>
                      void act(server, tr(`Could not change "${server}"`, `Не вдалося змінити «${server}»`), () =>
                        api.setMcpDisabled(workspaceId, server, !on),
                      )
                    }
                  />
                  <button
                    className="icon-btn is-danger"
                    title={tr("Delete", "Видалити")}
                    aria-label={`${tr("Delete", "Видалити")} ${server}`}
                    disabled={busy !== ""}
                    onClick={() => void remove(server)}
                  >
                    <Trash2 size={14} />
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
        <summary>{tr("Core log", "Журнал ядра")}</summary>
        <div className="logs-box">
          {logsError ? `${tr("Could not read the log", "Не вдалося прочитати журнал")}: ${logsError}` : logs.join("\n") || tr("No log output yet.", "Журнал поки порожній.")}
        </div>
      </details>
    </>
  );
};
