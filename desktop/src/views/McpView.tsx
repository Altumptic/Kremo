import React, { useCallback, useEffect, useRef, useState } from "react";
import { KeyRound, LogIn, Monitor, Pencil, Plus, RefreshCw, Trash2 } from "lucide-react";
import { api } from "../lib/api";
import { openInBrowser } from "../lib/bridge";
import { errorMessage } from "../lib/errors";
import { accessOf, lineOf } from "../lib/mcp";
import { loadState, updateState } from "../lib/storage";
import type { McpConfig, McpOffer, McpState } from "../lib/types";
import { useKremo } from "../state/KremoStore";
import { useUi } from "../state/ui";
import { EmptyState, ErrorNotice, Loading, Segmented, Toggle, ViewHeader, useLeaving, type ViewProps } from "../components/common";
import { ConnectOffer, OwnServer } from "../components/ConnectMcp";
import { OfferIcon, ServerIcon } from "../components/BrandIcon";
import { tr } from "../lib/i18n";
import { say } from "../lib/ukrainian";

const NEEDS_SIGN_IN = "needs auth";

/** The core's connection states in words; an unknown one is shown as it is. */
const stateName = (state: string, tools: number) =>
  ({
    connected: tr(`${tools} tools`, `інструментів: ${tools}`),
    starting: tr("starting", "запускається"),
    error: tr("does not work", "не працює"),
    disabled: tr("off", "вимкнено"),
    idle: tr("waiting", "очікує"),
    [NEEDS_SIGN_IN]: tr("sign in", "потрібен вхід"),
  })[state] ?? state;

const Offer: React.FC<{ offer: McpOffer; connected: boolean; onOpen: () => void }> = ({ offer, connected, onOpen }) => {
  const access = accessOf(offer);
  return (
    <button className={`mcp-offer ${connected ? "is-connected" : ""}`} title={lineOf(offer)} onClick={onOpen}>
      <OfferIcon offer={offer} />
      <span className="mcp-offer-text">
        <strong>{offer.title}</strong>
        <span>{say(offer.description ?? "")}</span>
        <small>
          {connected ? (
            <b>{tr("connected", "підключено")}</b>
          ) : (
            <>
              {!offer.featured && offer.publisher && <em>{offer.publisher}</em>}
              {access === "sign-in" && (
                <i>
                  <LogIn size={12} /> {tr("sign in", "вхід")}
                </i>
              )}
              {access === "key" && (
                <i>
                  <KeyRound size={12} /> {tr("key", "ключ")}
                </i>
              )}
              {offer.type === "stdio" && (
                <i>
                  <Monitor size={12} /> {tr("on your computer", "на комп’ютері")}
                </i>
              )}
              {access === "open" && offer.type !== "stdio" && offer.featured && <i>{tr("no account needed", "без акаунта")}</i>}
            </>
          )}
        </small>
      </span>
    </button>
  );
};

export const McpView: React.FC<ViewProps> = ({ active }) => {
  const { workspaceId, config, mcpTick, refreshConfig } = useKremo();
  const { notify, confirm } = useUi();
  const [states, setStates] = useState<Record<string, McpState> | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [leaving, leave] = useLeaving();
  const [chosen, setChosen] = useState<"connected" | "add" | null>(null);
  const [offer, setOffer] = useState<McpOffer | null>(null);
  const [own, setOwn] = useState<{ edit?: { name: string; config: McpConfig } } | null>(null);
  const [signing, setSigning] = useState<string[]>([]);

  const [featured, setFeatured] = useState<McpOffer[] | null>(null);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<{ query: string; servers: McpOffer[]; next: string; error?: string } | null>(null);
  const [more, setMore] = useState(false);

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

  const servers = config?.mcp ?? {};
  const names = [...new Set([...Object.keys(servers), ...Object.keys(states ?? {})])].filter((n) => !leaving.includes(n)).sort();
  const tab = chosen ?? (names.length ? "connected" : "add");

  useEffect(() => {
    if (!active || !workspaceId || featured) return;
    api.featuredMcp(workspaceId).then(setFeatured, (e) => setError(errorMessage(e)));
  }, [active, workspaceId, featured]);

  // The registry is asked once typing stops.
  const wanted = query.trim();
  const asked = useRef("");
  const search = useCallback(
    async (text: string, cursor = "") => {
      asked.current = text;
      try {
        const page = await api.searchMcp(workspaceId, text, cursor);
        if (asked.current !== text) return;
        setFound((old) => ({ query: text, servers: cursor && old ? [...old.servers, ...page.servers.filter((s) => !old.servers.some((o) => o.id === s.id))] : page.servers, next: page.next ?? "" }));
      } catch (e) {
        if (asked.current === text) setFound({ query: text, servers: [], next: "", error: errorMessage(e) });
      }
    },
    [workspaceId],
  );
  useEffect(() => {
    if (wanted.length < 2) {
      asked.current = "";
      setFound(null);
      return;
    }
    const timer = setTimeout(() => void search(wanted), 350);
    return () => clearTimeout(timer);
  }, [wanted, search]);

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

  const signIn = async (name: string) => {
    if (signing.includes(name)) return;
    setSigning((list) => [...list, name]);
    let over = false;
    const page = async () => {
      // The address of the page appears once the server has told it.
      for (let i = 0; i < 60 && !over; i++) {
        const { auth_url } = await api.mcpSignInUrl(workspaceId, name).catch(() => ({ auth_url: "" }));
        if (auth_url) return openInBrowser(auth_url);
        await new Promise((r) => setTimeout(r, 500));
      }
    };
    void page().catch((e) => notify("error", errorMessage(e)));
    try {
      await api.signInMcp(workspaceId, name);
      notify("success", tr(`${name} is connected.`, `${name} підключено.`));
    } catch (e) {
      notify("error", `${tr(`Could not sign in to ${name}`, `Не вдалося ввійти в ${name}`)}: ${errorMessage(e)}`);
    } finally {
      over = true;
      setSigning((list) => list.filter((n) => n !== name));
      await loadStates();
    }
  };

  const saved = (name: string, needsSignIn: boolean) => {
    setOffer(null);
    setOwn(null);
    setChosen("connected");
    void Promise.all([loadStates(), refreshConfig()]);
    if (needsSignIn) void signIn(name);
  };

  // The entry of the registry gives the server its icon.
  const savedOffer = (name: string, needsSignIn: boolean) => {
    const id = offer?.id;
    updateState((s) => {
      const { [name]: _, ...rest } = s.mcpOffers;
      return { mcpOffers: id ? { ...rest, [name]: id } : rest };
    });
    saved(name, needsSignIn);
  };

  const reconnect = (server: string) =>
    act(server, tr(`Could not connect ${server}`, `Не вдалося підключити ${server}`), async () => {
      const r = await api.reconnectMcp(workspaceId, server);
      if (!r.ok) throw new Error(r.error || tr("unknown error", "невідома помилка"));
    });

  const remove = async (server: string) => {
    const ok = await confirm({
      title: tr(`Delete ${server}?`, `Видалити ${server}?`),
      body: tr("Kemchyk loses its tools, and its keys and sign-in are erased from this computer.", "Кемчик втратить його інструменти, а ключі та вхід буде стерто з цього комп’ютера."),
      confirmLabel: tr("Delete", "Видалити"),
    });
    if (!ok) return;
    await leave(server, () => act(server, tr("Could not delete the server", "Не вдалося видалити сервер"), () => api.deleteMcp(workspaceId, server)));
  };

  // A server is recognized by what it connects to, whatever it is called.
  const lines = new Set(Object.values(servers).map(lineOf));
  const isConnected = (o: McpOffer) => lines.has(lineOf(o)) || (Boolean(o.featured) && Boolean(servers[o.name]));
  const proven = (featured ?? []).filter((o) => `${o.title} ${o.name} ${say(o.description ?? "")} ${o.description}`.toLowerCase().includes(wanted.toLowerCase()));
  const searching = wanted.length >= 2 && found?.query !== wanted;
  const card = (o: McpOffer) => <Offer key={o.id ?? o.name} offer={o} connected={isConnected(o)} onOpen={() => setOffer(o)} />;

  return (
    <div className="providers">
      <ViewHeader
        title={tr("MCP servers", "MCP-сервери")}
        subtitle={tr("Extra tools for Kemchyk: your services, documentation, a browser. Every call asks you first, unless you allowed it.", "Додаткові інструменти для Кемчика: ваші сервіси, документація, браузер. Перед кожним викликом він питає вас, якщо ви не дозволили інакше.")}
        actions={
          <button className="btn" onClick={() => setOwn({})}>
            <Plus size={14} /> {tr("Your own server", "Свій сервер")}
          </button>
        }
      />
      {error && <ErrorNotice message={error} onRetry={() => void loadStates()} />}

      <div className="provider-tabs">
        <Segmented
          label={tr("MCP servers", "MCP-сервери")}
          value={tab}
          options={[
            ["connected", `${tr("Connected", "Підключені")} ${names.length}`],
            ["add", tr("Catalog", "Каталог")],
          ]}
          onChange={setChosen}
        />
      </div>

      {tab === "connected" ? (
        <section className="list">
          {states === null && !error && <Loading />}
          {states !== null && names.length === 0 && (
            <EmptyState title={tr("Nothing is connected yet", "Ще нічого не підключено")}>
              {tr("Pick a server in the catalog, or let Kemchyk ask for one when it needs it.", "Виберіть сервер у каталозі, або Кемчик сам попросить, коли той знадобиться.")}
            </EmptyState>
          )}
          {names.map((server) => {
            const info = states?.[server];
            const cfg = servers[server];
            const off = Boolean(cfg?.disabled) || info?.state === "disabled";
            const state = info?.state || (off ? "disabled" : "idle");
            const waits = signing.includes(server);
            return (
              <div key={server} className={`item mcp-item ${off ? "is-off" : ""}`}>
                <ServerIcon name={server} config={cfg} />
                <div className="mcp-item-text">
                  <div className="flex-row flex-wrap">
                    <strong>{server}</strong>
                    <span className={`pill ${state === "connected" ? "pill-success" : state === "error" ? "pill-danger" : off ? "" : "pill-warning"} ${state === "starting" ? "pulse" : ""}`}>
                      {waits ? tr("sign in in the browser", "увійдіть у браузері") : stateName(state, info?.tool_count ?? 0)}
                    </span>
                  </div>
                  {cfg && (
                    <span className="muted small one-line" title={lineOf(cfg)}>
                      {lineOf(cfg)}
                    </span>
                  )}
                  {info?.error && !off && !waits && <div className="error-text">{say(info.error)}</div>}
                </div>
                <div className="item-actions">
                  {state === NEEDS_SIGN_IN && !off && (
                    <button className="btn btn-sm btn-primary" disabled={waits} onClick={() => void signIn(server)}>
                      <LogIn size={13} /> {tr("Sign in", "Увійти")}
                    </button>
                  )}
                  {state !== NEEDS_SIGN_IN && (
                    <button className="icon-btn" title={tr("Connect again", "Підключити знову")} aria-label={`${tr("Connect again", "Підключити знову")} ${server}`} disabled={off || busy !== ""} onClick={() => void reconnect(server)}>
                      <RefreshCw size={14} className={busy === server ? "spin" : ""} />
                    </button>
                  )}
                  {cfg && (
                    <button className="icon-btn" title={tr("Edit", "Змінити")} aria-label={`${tr("Edit", "Змінити")} ${server}`} onClick={() => setOwn({ edit: { name: server, config: cfg } })}>
                      <Pencil size={14} />
                    </button>
                  )}
                  <button className="icon-btn is-danger" title={tr("Delete", "Видалити")} aria-label={`${tr("Delete", "Видалити")} ${server}`} disabled={busy !== ""} onClick={() => void remove(server)}>
                    <Trash2 size={14} />
                  </button>
                  <Toggle
                    label={`${tr("Enable", "Увімкнути")} ${server}`}
                    checked={!off}
                    disabled={busy !== ""}
                    onChange={(on) => void act(server, tr(`Could not change ${server}`, `Не вдалося змінити ${server}`), () => api.setMcpDisabled(workspaceId, server, !on))}
                  />
                </div>
              </div>
            );
          })}
        </section>
      ) : (
        <>
          <div className="catalog-search">
            <input
              className="input"
              type="search"
              aria-label={tr("Find a server", "Знайти сервер")}
              placeholder={tr("Search the catalog and the whole MCP registry: slack, postgres, figma", "Пошук у каталозі та всьому реєстрі MCP: slack, postgres, figma")}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          {(!wanted || proven.length > 0) && (
            <section>
              <h3>{tr("Recommended", "Рекомендовані")}</h3>
              {featured ? <div className="mcp-offers">{proven.map(card)}</div> : <Loading />}
            </section>
          )}
          {wanted.length >= 2 ? (
            <section aria-busy={searching}>
              <h3>{tr("In the MCP registry", "У реєстрі MCP")}</h3>
              {searching ? (
                <Loading label={tr("Searching", "Шукаю")} />
              ) : found?.error ? (
                <ErrorNotice message={found.error} onRetry={() => void search(wanted)} />
              ) : found?.servers.length ? (
                <>
                  <div className="mcp-offers">{found.servers.map(card)}</div>
                  {found.next && (
                    <button
                      className="btn show-more"
                      disabled={more}
                      onClick={() => {
                        setMore(true);
                        void search(wanted, found.next).finally(() => setMore(false));
                      }}
                    >
                      {tr("Show more", "Показати ще")}
                    </button>
                  )}
                </>
              ) : (
                <EmptyState title={tr("Nothing by that name", "З такою назвою нічого немає")}>
                  {tr("Any server can be added by its command or address.", "Будь-який сервер можна додати за командою чи адресою.")}
                </EmptyState>
              )}
            </section>
          ) : (
            <p className="muted small">
              {tr(
                "Search also covers the official registry that Anthropic started and the makers of other agents use. Anyone may publish there, so look at who the author is.",
                "Пошук охоплює й офіційний реєстр, який започаткувала Anthropic і яким користуються інші агенти. Публікувати там може будь-хто, тож зважайте на автора.",
              )}
            </p>
          )}
        </>
      )}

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

      {offer && <ConnectOffer key={offer.id ?? offer.name} offer={offer} taken={names} onClose={() => setOffer(null)} onSaved={savedOffer} />}
      {own && <OwnServer key={own.edit?.name ?? ""} edit={own.edit} taken={names} onClose={() => setOwn(null)} onSaved={saved} />}
    </div>
  );
};
