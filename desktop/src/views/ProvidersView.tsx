import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Activity, Check, ChevronRight, Eye, EyeOff, Pencil, Plus, RefreshCw, Trash2 } from "lucide-react";
import { ConnectProvider, OWN, type Draft } from "../components/ConnectProvider";
import { api } from "../lib/api";
import { ProviderIcon } from "../components/BrandIcon";
import { catalogMatches, family } from "../lib/catalog";
import { errorMessage } from "../lib/errors";
import { hiddenModels, withHidden } from "../lib/models";
import { tr } from "../lib/i18n";
import type { CatalogProvider, LocalServer, PingResult, ProviderConfig } from "../lib/types";
import { say } from "../lib/ukrainian";
import { useKremo } from "../state/KremoStore";
import { useUi } from "../state/ui";
import { EmptyState, ErrorNotice, Loading, Segmented, ViewHeader, useLeaving, type ViewProps } from "../components/common";

/** Shown first, before any search. */
const POPULAR = [
  "openrouter", "openai", "anthropic", "gemini", "deepseek", "mistral", "alibaba-singapore", "moonshot", "zai", "xai",
  "groq", "togetherai", "nvidia", "huggingface", "ollama-cloud", "cerebras",
];
const STEP = 60;
const MODELS_SHOWN = 60;

const fromCatalog = (p: CatalogProvider): Draft => ({
  id: p.id,
  name: p.name,
  type: p.type,
  base_url: p.base_url ?? "",
  models: "",
  // Azure has an address for each customer, which only they know.
  listed: Boolean(p.base_url || p.sign_in),
  variables: p.variables,
  env: p.env,
  env_set: p.env_set,
  doc: p.doc,
  sign_in: p.sign_in,
});

const fromServer = (s: LocalServer): Draft => ({
  id: s.id,
  name: s.name,
  type: s.type,
  base_url: s.base_url,
  models: "",
  listed: false,
  local: true,
});

/** The host of an address, or the address when it isn't one. */
const host = (address: string) => {
  try {
    return new URL(address).host;
  } catch {
    return address;
  }
};

/** A connected provider, folded until its models are wanted. */
const Connected: React.FC<{
  id: string;
  provider: ProviderConfig;
  open: boolean;
  onOpen: () => void;
  onEdit: () => void;
  onRemove: () => void;
}> = ({ id, provider: p, open, onOpen, onEdit, onRemove }) => {
  const { workspaceId, config, activeModel, setModel, setOption } = useKremo();
  const [changing, setChanging] = useState(false);
  const [query, setQuery] = useState("");
  const [ping, setPing] = useState<PingResult | null>(null);
  const [checking, setChecking] = useState(false);
  const models = p.models ?? [];
  const wanted = query.trim().toLowerCase();
  const found = wanted ? models.filter((m) => `${m.id} ${m.name ?? ""}`.toLowerCase().includes(wanted)) : models;
  const hidden = hiddenModels(config);
  const isHidden = (model: string) => hidden.has(`${id}/${model}`);
  const hiddenHere = models.filter((m) => isHidden(m.id)).length;
  const current = activeModel.startsWith(`${id}/`) ? activeModel.slice(id.length + 1) : "";
  const currentName = models.find((m) => m.id === current)?.name || current;

  /** Takes models out of the lists to choose from, or brings them back. */
  const hide = async (ids: string[], on: boolean) => {
    setChanging(true);
    await setOption("hidden_models", withHidden([...hidden], id, ids, on));
    setChanging(false);
  };

  const check = async () => {
    setChecking(true);
    setPing(null);
    try {
      // Without a key the core takes the stored one.
      setPing(await api.pingProvider(workspaceId, { id, base_url: p.base_url ?? "", api_key: "", type: p.type ?? "" }));
    } catch (e) {
      setPing({ ok: false, latency_ms: 0, error: errorMessage(e) });
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className={`provider ${open ? "is-open" : ""}`}>
      <div className="provider-head">
        <button className="provider-open" aria-expanded={open} onClick={onOpen}>
          <ChevronRight size={15} />
          <ProviderIcon id={id} name={p.name} url={p.base_url} />
          <span className="provider-name">
            <strong>{p.name || id}</strong>
            <span className="muted small one-line">
              {[
                p.disable ? tr("disabled", "вимкнено") : currentName || `${tr("models", "моделей")}: ${models.length}`,
                p.api_key ? tr("key stored", "ключ збережено") : tr("no key", "без ключа"),
                hiddenHere > 0 && `${tr("hidden", "сховано")}: ${hiddenHere}`,
                p.base_url && host(p.base_url),
              ]
                .filter(Boolean)
                .join(", ")}
            </span>
          </span>
        </button>
        {current && (
          <span className="pill pill-success">
            <Check size={11} /> {tr("in use", "використовується")}
          </span>
        )}
        <button className="btn btn-sm" aria-label={`${tr("Check", "Перевірити")} ${p.name || id}`} disabled={checking} onClick={() => void check()}>
          <Activity size={13} /> <span>{checking ? tr("Checking", "Перевіряю") : tr("Check", "Перевірити")}</span>
        </button>
        <button className="btn btn-sm" aria-label={`${tr("Edit", "Змінити")} ${p.name || id}`} onClick={onEdit}>
          <Pencil size={13} /> <span>{tr("Edit", "Змінити")}</span>
        </button>
        <button className="icon-btn is-danger" aria-label={`${tr("Delete", "Видалити")} ${id}`} title={tr("Delete", "Видалити")} onClick={onRemove}>
          <Trash2 size={14} />
        </button>
      </div>
      {ping && (
        <p className={`provider-ping small ${ping.ok ? "is-ok" : "is-bad"}`} role="status">
          {ping.ok
            ? `${tr("It answers", "Відповідає")}, ${ping.latency_ms} ${tr("ms", "мс")}${ping.models?.length ? `, ${tr("models", "моделей")}: ${ping.models.length}` : ""}`
            : `${tr("No answer", "Не відповідає")}${ping.error ? `. ${say(ping.error)}` : ""}`}
        </p>
      )}
      {open && (
        <div className="provider-models">
          {models.length > 12 && (
            <input className="input" type="search" aria-label={tr("Find a model", "Знайти модель")} placeholder={tr("Find a model", "Знайти модель")} value={query} onChange={(e) => setQuery(e.target.value)} />
          )}
          {models.length > 1 && (
            <div className="flex-between flex-wrap">
              <span className="muted small">
                {tr("Hidden models do not show up where you choose one.", "Сховані моделі не з’являються у списку вибору.")}
              </span>
              <span className="flex-row">
                <button className="btn btn-sm" disabled={changing || found.every((m) => isHidden(m.id) || m.id === current)} onClick={() => void hide(found.filter((m) => m.id !== current).map((m) => m.id), true)}>
                  <EyeOff size={13} /> {wanted ? tr("Hide the found ones", "Сховати знайдені") : tr("Hide all", "Сховати всі")}
                </button>
                <button className="btn btn-sm" disabled={changing || !found.some((m) => isHidden(m.id))} onClick={() => void hide(found.map((m) => m.id), false)}>
                  <Eye size={13} /> {wanted ? tr("Show the found ones", "Показати знайдені") : tr("Show all", "Показати всі")}
                </button>
              </span>
            </div>
          )}
          <div className="flex-row flex-wrap">
            {found.slice(0, MODELS_SHOWN).map((m) => {
              const off = isHidden(m.id);
              const name = m.name || m.id;
              const act = off ? tr("Show in the lists", "Показувати в списках") : tr("Hide from the lists", "Сховати зі списків");
              return (
                <span key={m.id} className={`model-chip ${off ? "is-off" : ""}`}>
                  <button className={`btn btn-sm ${current === m.id ? "is-on" : ""}`} aria-pressed={current === m.id} title={m.id} disabled={p.disable} onClick={() => void setModel({ provider: id, model: m.id })}>
                    {current === m.id && <Check size={11} />} {name}
                  </button>
                  <button className="icon-btn icon-btn-sm" title={act} aria-label={`${act}: ${name}`} disabled={changing} onClick={() => void hide([m.id], !off)}>
                    {off ? <EyeOff size={13} /> : <Eye size={13} />}
                  </button>
                </span>
              );
            })}
            {found.length > MODELS_SHOWN && (
              <span className="muted small">{tr(`${found.length - MODELS_SHOWN} more, use the search`, `Ще ${found.length - MODELS_SHOWN}, скористайтеся пошуком`)}</span>
            )}
            {found.length === 0 && <span className="muted small">{tr("No such model.", "Такої моделі немає.")}</span>}
          </div>
        </div>
      )}
    </div>
  );
};

export const ProvidersView: React.FC<ViewProps> = ({ active }) => {
  const { workspaceId, config, activeModel, applyProviderChange } = useKremo();
  const { notify, confirm } = useUi();
  const [catalog, setCatalog] = useState<CatalogProvider[] | null>(null);
  const [servers, setServers] = useState<LocalServer[] | null>(null);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [shown, setShown] = useState(STEP);
  const [open, setOpen] = useState("");
  const [find, setFind] = useState("");
  /** The tab somebody chose. Until then the connected ones come first. */
  const [chosen, setChosen] = useState<"connected" | "add" | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [leaving, leave] = useLeaving();

  const load = useCallback(() => {
    setError("");
    api.providerCatalog(workspaceId).then(
      (list) => setCatalog(list ?? []),
      (e) => setError(errorMessage(e)),
    );
  }, [workspaceId]);

  const scan = useCallback(async () => {
    setScanning(true);
    try {
      setServers((await api.localServers(workspaceId)) ?? []);
    } catch (e) {
      setServers([]);
      notify("error", `${tr("Could not look for local servers", "Не вдалося виконати пошук локальних серверів")}: ${errorMessage(e)}`);
    } finally {
      setScanning(false);
    }
  }, [workspaceId, notify]);

  useEffect(() => {
    if (!active || !workspaceId) return;
    if (!catalog) load();
    void scan();
    // Once for each visit: a server may have been started in between.
  }, [active, workspaceId]);

  const connected = Object.entries(config?.providers ?? {})
    .filter(([id]) => !leaving.includes(id))
    // The one in use first, then by name.
    .sort(
      ([a, p], [b, q]) =>
        Number(activeModel.startsWith(`${b}/`)) - Number(activeModel.startsWith(`${a}/`)) || (p.name || a).localeCompare(q.name || b),
    );
  const tab = chosen ?? (connected.length ? "connected" : "add");
  const wanted = find.trim().toLowerCase();
  const listed = connected.filter(([id, p]) => `${id} ${p.name ?? ""}`.toLowerCase().includes(wanted));
  const has = (id: string) => Boolean(config?.providers?.[id]);

  const matches = useMemo(() => catalogMatches(catalog ?? [], query), [catalog, query]);
  const popular = POPULAR.flatMap((id) => catalog?.find((p) => p.id === id) ?? []);
  const running = servers?.filter((s) => s.running) ?? [];
  const idle = servers?.filter((s) => !s.running) ?? [];

  const edit = (id: string, p: ProviderConfig) => {
    const known = catalog?.find((c) => c.id === id && !c.variables?.length && (!p.base_url || c.base_url === p.base_url));
    setDraft(
      known
        ? fromCatalog(known)
        : {
            id,
            name: p.name || id,
            type: p.type || "completions",
            base_url: p.base_url ?? "",
            models: (p.models ?? []).map((m) => m.id).join("\n"),
            listed: false,
          },
    );
  };

  const choose = (id: string, start: Draft) => {
    const provider = config?.providers?.[id];
    if (provider) edit(id, provider);
    else setDraft(start);
  };

  const remove = async (id: string) => {
    const ok = await confirm({
      title: tr("Delete provider?", "Видалити провайдера?"),
      body: tr(`"${config?.providers?.[id]?.name || id}" and its stored API key will be removed from your global config.`, `«${config?.providers?.[id]?.name || id}» і його збережений ключ буде видалено з глобальних налаштувань.`),
      confirmLabel: tr("Delete", "Видалити"),
    });
    if (!ok) return;
    await leave(id, async () => {
      try {
        await api.deleteProvider(workspaceId, id);
        // Only the global config is edited; other sources keep the provider.
        const after = await api.getConfig(workspaceId);
        if (after.providers?.[id]) {
          notify("info", tr(`"${id}" is still configured by the environment or a project file.`, `«${id}» усе ще заданий середовищем або файлом проєкту.`));
        } else {
          notify("success", tr(`Removed provider "${id}".`, `Провайдера «${id}» видалено.`));
        }
        await applyProviderChange();
      } catch (e) {
        notify("error", `${tr("Could not delete", "Не вдалося видалити")}: ${errorMessage(e)}`);
      }
    });
  };

  const card = (p: CatalogProvider, models: string[] = []) => (
    <button key={p.id} className={`offer ${has(p.id) ? "is-connected" : ""}`} title={p.base_url} onClick={() => choose(p.id, fromCatalog(p))}>
      <ProviderIcon id={p.id} name={p.name} url={p.base_url} />
      <strong>{p.name}</strong>
      <span>
        {has(p.id) ? (
          <b>{tr("connected, edit", "підключено, змінити")}</b>
        ) : p.env_set ? (
          <b>{tr("key found", "ключ знайдено")}</b>
        ) : models.length ? (
          models.slice(0, 3).join(", ")
        ) : (
          `${family(p.id) && `${family(p.id)}, `}${tr("models", "моделей")}: ${p.models?.length ?? 0}`
        )}
      </span>
    </button>
  );

  const own = (
    <button className="btn" onClick={() => setDraft(OWN)}>
      <Plus size={14} /> {tr("Your own server", "Свій сервер")}
    </button>
  );

  return (
    <div className="providers">
      <ViewHeader
        title={tr("Providers", "Провайдери")}
        subtitle={tr("Hosted models with your own key, or any model that runs on your computer.", "Хмарні моделі зі своїм ключем або будь-яка модель, що працює на вашому комп’ютері.")}
        actions={own}
      />

      {!config ? (
        <Loading />
      ) : (
        <div className="provider-tabs">
          <Segmented
            label={tr("Providers", "Провайдери")}
            value={tab}
            options={[
              ["connected", `${tr("Connected", "Підключені")} ${connected.length}`],
              ["add", tr("Add", "Додати")],
            ]}
            onChange={setChosen}
          />
          {tab === "connected" && connected.length > 6 && (
            <input
              className="input"
              type="search"
              aria-label={tr("Find a connected provider", "Знайти підключеного провайдера")}
              placeholder={tr("Find a connected provider", "Знайти підключеного провайдера")}
              value={find}
              onChange={(e) => setFind(e.target.value)}
            />
          )}
        </div>
      )}

      {config && tab === "connected" && (
        <section>
          {connected.length === 0 ? (
            <EmptyState title={tr("Nothing is connected yet", "Ще нічого не підключено")}>
              {tr("Kemchyk needs a model: a hosted one with your key, or one on your computer.", "Кемчику потрібна модель: хмарна з вашим ключем або та, що працює на вашому комп’ютері.")}
            </EmptyState>
          ) : (
            <div className="provider-list">
              {listed.map(([id, p]) => (
                <Connected
                  key={id}
                  id={id}
                  provider={p}
                  open={open === id}
                  onOpen={() => setOpen(open === id ? "" : id)}
                  onEdit={() => edit(id, p)}
                  onRemove={() => void remove(id)}
                />
              ))}
              {listed.length === 0 && <p className="muted">{tr("Nothing by that name", "З такою назвою нічого немає")}</p>}
            </div>
          )}
        </section>
      )}

      {tab === "add" && (
        <>
          <section>
            <div className="flex-between">
              <h3>{tr("On this computer", "На цьому комп’ютері")}</h3>
              <button className="icon-btn icon-btn-sm" disabled={scanning} title={tr("Look again", "Шукати знову")} aria-label={tr("Look again", "Шукати знову")} onClick={() => void scan()}>
                <RefreshCw size={13} className={scanning ? "spin" : undefined} />
              </button>
            </div>
            <p className="muted">
              {tr(
                "Free, and nothing leaves your computer. Kremo does not limit the choice: uncensored models from Ollama, LM Studio or your own files work the same.",
                "Безкоштовно, і нічого не виходить за межі комп’ютера. Kremo не обмежує вибір: моделі без цензури з Ollama, LM Studio чи ваших файлів працюють так само.",
              )}
            </p>
            {running.length > 0 && (
              <div className="offers">
                {running.map((s) => (
                  <button key={s.id} className="offer is-live" title={s.base_url} onClick={() => choose(s.id, fromServer(s))}>
                    <ProviderIcon id={s.id} name={s.name} />
                    <strong>
                      <i className="dot dot-ok" /> {s.name}
                    </strong>
                    <span>{has(s.id) ? <b>{tr("connected, edit", "підключено, змінити")}</b> : `${tr("running, models", "запущено, моделей")}: ${s.models?.length ?? 0}`}</span>
                  </button>
                ))}
              </div>
            )}
            {idle.length > 0 && (
              <div className="flex-row flex-wrap local-idle">
                <span className="muted small">{running.length ? tr("Not running:", "Не запущені:") : tr("None is running now. Start one, or set it up ahead:", "Зараз жоден не запущений. Запустіть один із них або налаштуйте наперед:")}</span>
                {idle.map((s) => (
                  <button key={s.id} className="btn btn-sm" title={s.base_url} onClick={() => setDraft(fromServer(s))}>
                    {s.name}
                  </button>
                ))}
              </div>
            )}
          </section>

          <section>
            <h3>{tr("Hosted", "Хмарні")}</h3>
            <div className="catalog-search">
              <input
                className="input"
                type="search"
                aria-label={tr("Find a provider or a model", "Знайти провайдера або модель")}
                placeholder={catalog ? tr(`Search ${catalog.length} providers and their models: qwen, mistral, kimi`, `Провайдери (${catalog.length}) та їхні моделі: qwen, mistral, kimi`) : tr("Search", "Пошук")}
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setShown(STEP);
                }}
              />
            </div>
            {error ? (
              <ErrorNotice message={error} onRetry={load} />
            ) : !catalog ? (
              <Loading />
            ) : query.trim() ? (
              matches.length ? (
                <div className="offers">{matches.slice(0, shown).map((m) => card(m.provider, m.models))}</div>
              ) : (
                <EmptyState title={tr("Nothing by that name", "З такою назвою нічого немає")}>
                  {tr("Any server that speaks the OpenAI or Anthropic protocol can be added by its address.", "Будь-який сервер із протоколом OpenAI чи Anthropic можна додати за адресою.")}
                </EmptyState>
              )
            ) : (
              <>
                <div className="offers">{popular.map((p) => card(p))}</div>
                <h4>{tr("All of them", "Усі")}</h4>
                <div className="offers">
                  {matches
                    .filter((m) => !POPULAR.includes(m.provider.id))
                    .slice(0, shown)
                    .map((m) => card(m.provider))}
                </div>
              </>
            )}
            {matches.length - (query.trim() ? 0 : popular.length) > shown && (
              <button className="btn show-more" onClick={() => setShown((n) => n + STEP * 2)}>
                {tr("Show more", "Показати ще")}
              </button>
            )}
            <p className="muted small">
              {tr(
                "The list comes from Catwalk and models.dev. Altumptic has not vetted these services: what you write goes to the one you choose.",
                "Список узято з Catwalk і models.dev. Altumptic ці сервіси не перевіряла: ваші повідомлення отримує той, який ви вибрали.",
              )}
            </p>
          </section>
        </>
      )}

      {draft && (
        <ConnectProvider
          key={draft.id}
          draft={draft}
          existing={draft.id ? config?.providers?.[draft.id] : undefined}
          onClose={() => setDraft(null)}
          onSaved={(id) => {
            setDraft(null);
            setOpen(id);
            setFind("");
            setChosen("connected");
          }}
        />
      )}
    </div>
  );
};
