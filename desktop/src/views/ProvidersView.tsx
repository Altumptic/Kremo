import React, { useState } from "react";
import { Activity, Check, Pencil, Plus, Trash2 } from "lucide-react";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { mergeModels, NAME_PATTERN, parseModelLines, wouldEraseKey } from "../lib/forms";
import type { PingResult, ProviderConfig } from "../lib/types";
import { useKremo } from "../state/KremoStore";
import { useUi } from "../state/ui";
import { EmptyState, Loading, ViewHeader, useLeaving, type ViewProps } from "../components/common";
import { tr } from "../lib/i18n";

const PRESETS = [
  { id: "ollama", name: "Ollama (Local)", type: "openai-compat", base_url: "http://localhost:11434/v1" },
  { id: "lmstudio", name: "LM Studio (Local)", type: "openai-compat", base_url: "http://localhost:1234/v1" },
  { id: "openrouter", name: "OpenRouter", type: "openai-compat", base_url: "https://openrouter.ai/api/v1" },
  { id: "deepseek", name: "DeepSeek", type: "openai-compat", base_url: "https://api.deepseek.com/v1" },
  { id: "openai", name: "OpenAI", type: "openai", base_url: "https://api.openai.com/v1" },
  { id: "anthropic", name: "Anthropic", type: "anthropic", base_url: "https://api.anthropic.com" },
];

const MODELS_SHOWN = 8;

export const ProvidersView: React.FC<ViewProps> = () => {
  const { workspaceId, config, activeModel, setModel, applyProviderChange } = useKremo();
  const { notify, confirm } = useUi();
  const [form, setForm] = useState({ ...PRESETS[0], models: "" });
  const [apiKey, setApiKey] = useState("");
  const [dropKey, setDropKey] = useState(false);
  const [ping, setPing] = useState<PingResult | null>(null);
  const [busy, setBusy] = useState<"" | "ping" | "save">("");
  const [expanded, setExpanded] = useState<string[]>([]);
  const [leaving, leave] = useLeaving();

  const providers = Object.entries(config?.providers ?? {})
    .filter(([id]) => !leaving.includes(id))
    .sort(([a], [b]) => a.localeCompare(b));
  const existing: ProviderConfig | undefined = config?.providers?.[form.id.trim()];
  const erasesKey = wouldEraseKey(existing, apiKey);
  const validId = NAME_PATTERN.test(form.id.trim());
  const validUrl = /^https?:\/\/\S+$/.test(form.base_url.trim());

  const set = (patch: Partial<typeof form>) => {
    setForm((f) => ({ ...f, ...patch }));
    setPing(null);
    setDropKey(false);
  };

  const edit = (id: string, p: ProviderConfig) => {
    set({
      id,
      name: p.name || id,
      type: p.type || "openai-compat",
      base_url: p.base_url ?? "",
      models: (p.models ?? []).map((m) => m.id).join("\n"),
    });
    setApiKey("");
  };

  const runPing = async () => {
    setBusy("ping");
    setPing(null);
    try {
      const result = await api.pingProvider(workspaceId, {
        base_url: form.base_url.trim(),
        api_key: apiKey.trim(),
        type: form.type,
      });
      setPing(result);
      if (result.models?.length) {
        setForm((f) =>
          f.models.trim() ? f : { ...f, models: result.models!.slice(0, 8).join("\n") },
        );
      }
    } catch (e) {
      notify("error", `${tr("The check failed", "Перевірка не вдалася")}: ${errorMessage(e)}`);
    } finally {
      setBusy("");
    }
  };

  const save = async () => {
    const id = form.id.trim();
    if (existing?.extra_headers && Object.keys(existing.extra_headers).length) {
      const ok = await confirm({
        title: tr("Custom headers will be removed", "Власні заголовки буде видалено"),
        body: tr(`"${id}" has extra headers that this form cannot keep. Saving replaces the provider.`, `"${id}" має додаткові заголовки, яких ця форма не зберігає. Збереження замінить провайдера.`),
        confirmLabel: tr("Save anyway", "Усе одно зберегти"),
      });
      if (!ok) return;
    }
    setBusy("save");
    try {
      await api.saveProvider(workspaceId, {
        id,
        name: form.name.trim() || id,
        type: form.type,
        base_url: form.base_url.trim(),
        api_key: apiKey.trim(),
        models: mergeModels(parseModelLines(form.models), existing?.models),
      });
      setApiKey("");
      setDropKey(false);
      notify("success", tr(`Saved provider "${id}".`, `Провайдера "${id}" збережено.`));
      await applyProviderChange();
    } catch (e) {
      notify("error", `${tr("Could not save", "Не вдалося зберегти")}: ${errorMessage(e)}`);
    } finally {
      setBusy("");
    }
  };

  const remove = async (id: string) => {
    const ok = await confirm({
      title: tr("Delete provider?", "Видалити провайдера?"),
      body: tr(`"${id}" and its stored API key will be removed from your global config.`, `"${id}" і його збережений ключ буде видалено з глобальних налаштувань.`),
      confirmLabel: tr("Delete", "Видалити"),
    });
    if (!ok) return;
    await leave(id, () => drop(id));
  };

  const drop = async (id: string) => {
    try {
      await api.deleteProvider(workspaceId, id);
      // Only the global config is edited; other sources keep the provider.
      const after = await api.getConfig(workspaceId);
      if (after.providers?.[id]) {
        notify("info", tr(`"${id}" is still configured by the environment or a project file.`, `"${id}" усе ще заданий середовищем або файлом проєкту.`));
      } else {
        notify("success", tr(`Removed provider "${id}".`, `Провайдера "${id}" видалено.`));
      }
      await applyProviderChange();
    } catch (e) {
      notify("error", `${tr("Could not delete", "Не вдалося видалити")}: ${errorMessage(e)}`);
    }
  };

  return (
    <>
      <ViewHeader
        title={tr("Providers", "Провайдери")}
        subtitle={tr("Connect local or hosted models with your own keys, then pick the one to work with.", "Підключіть локальні або хмарні моделі зі своїми ключами й виберіть, з якою працювати.")}
      />
      <div className="split-2">
        <div className="card gap-3">
          <div className="flex-row flex-wrap">
            {PRESETS.map((p) => (
              <button
                key={p.id}
                className="btn btn-sm"
                onClick={() => {
                  set({ ...p, models: "" });
                  setApiKey("");
                }}
              >
                {p.name}
              </button>
            ))}
          </div>
          <div className="form-grid">
            <label className="field">
              <span>{tr("Provider ID", "ID провайдера")}</span>
              <input
                className="input"
                value={form.id}
                aria-invalid={!validId}
                onChange={(e) => set({ id: e.target.value })}
              />
            </label>
            <label className="field">
              <span>{tr("Protocol", "Протокол")}</span>
              <select className="select" value={form.type} onChange={(e) => set({ type: e.target.value })}>
                {[...new Set(["openai-compat", "openai", "anthropic", form.type])].map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="field">
            <span>{tr("Display name", "Назва")}</span>
            <input className="input" value={form.name} onChange={(e) => set({ name: e.target.value })} />
          </label>
          <label className="field">
            <span>{tr("Base URL", "Базова адреса")}</span>
            <input
              className="input"
              value={form.base_url}
              aria-invalid={!validUrl}
              placeholder="http://localhost:11434/v1"
              onChange={(e) => set({ base_url: e.target.value })}
            />
          </label>
          <label className="field">
            <span>{tr("API key", "API-ключ")} {existing?.api_key ? tr("(a key is stored)", "(ключ збережено)") : tr("(optional for local endpoints)", "(для локальних не обов'язковий)")}</span>
            <input
              className="input"
              type="password"
              autoComplete="off"
              value={apiKey}
              placeholder={existing?.api_key ? tr("Re-enter to keep it", "Введіть ще раз, щоб зберегти") : tr("sk-... or blank", "sk-... або порожньо")}
              onChange={(e) => setApiKey(e.target.value)}
            />
          </label>
          {erasesKey && (
            <label className="notice check-row">
              <input type="checkbox" checked={dropKey} onChange={(e) => setDropKey(e.target.checked)} />
              <span>
                {tr(
                  "Saving replaces this provider. Re-enter the key above to keep it, or tick this to remove the stored key.",
                  "Збереження замінить провайдера. Введіть ключ ще раз, щоб лишити його, або поставте позначку, щоб видалити збережений.",
                )}
              </span>
            </label>
          )}
          <label className="field">
            <span>{tr("Models, one per line (a check fills these in)", "Моделі, по одній у рядку (перевірка заповнить сама)")}</span>
            <textarea
              className="textarea"
              value={form.models}
              placeholder={"llama3.2:latest\nqwen2.5-coder:14b"}
              onChange={(e) => setForm((f) => ({ ...f, models: e.target.value }))}
            />
          </label>
          <div className="flex-row">
            <button className="btn" disabled={busy !== "" || !validUrl} onClick={runPing}>
              <Activity size={14} /> {busy === "ping" ? tr("Checking...", "Перевіряю...") : tr("Check connection", "Перевірити з'єднання")}
            </button>
            <button
              className="btn btn-primary"
              disabled={busy !== "" || !validId || !validUrl || (erasesKey && !dropKey)}
              onClick={save}
            >
              <Plus size={14} /> {busy === "save" ? tr("Saving...", "Зберігаю...") : existing ? tr("Update provider", "Оновити провайдера") : tr("Save provider", "Зберегти провайдера")}
            </button>
          </div>
          {ping && (
            <div className="result-box" role="status">
              <span className={`pill ${ping.ok ? "pill-success" : "pill-danger"}`}>
                {ping.ok ? tr("Online", "Працює") : tr("Offline", "Не відповідає")}, {ping.latency_ms} {tr("ms", "мс")}
              </span>
              {ping.models && <span className="muted"> {tr(`${ping.models.length} models found`, `знайдено моделей: ${ping.models.length}`)}</span>}
              {ping.error && <div className="error-text">{ping.error}</div>}
            </div>
          )}
        </div>

        <div className="list">
          {!config && <Loading />}
          {config && providers.length === 0 && (
            <EmptyState title={tr("No providers yet", "Провайдерів ще немає")}>
              {tr("Pick one on the left, check the connection and save it.", "Виберіть ліворуч, перевірте з'єднання й збережіть.")}
            </EmptyState>
          )}
          {providers.map(([id, p]) => {
            const models = p.models ?? [];
            const all = expanded.includes(id);
            return (
              <div key={id} className="item item-tall">
                <div className="flex-between">
                  <div className="min-0">
                    <strong>{p.name || id}</strong>
                    <div className="muted small">
                      {[p.type || "openai-compat", p.api_key && tr("key stored", "ключ збережено"), p.disable && tr("disabled", "вимкнено")]
                        .filter(Boolean)
                        .join(", ")}
                    </div>
                  </div>
                  <div className="flex-row">
                    <button className="icon-btn" aria-label={`${tr("Edit", "Змінити")} ${id}`} title={tr("Edit", "Змінити")} onClick={() => edit(id, p)}>
                      <Pencil size={14} />
                    </button>
                    <button
                      className="icon-btn is-danger"
                      aria-label={`${tr("Delete", "Видалити")} ${id}`}
                      title={tr("Delete", "Видалити")}
                      onClick={() => remove(id)}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
                <div className="flex-row flex-wrap">
                  {models.slice(0, all ? undefined : MODELS_SHOWN).map((m) => {
                    const current = activeModel === `${id}/${m.id}`;
                    return (
                      <button
                        key={m.id}
                        className={`btn btn-sm ${current ? "is-on" : ""}`}
                        aria-pressed={current}
                        disabled={p.disable}
                        onClick={() => void setModel({ provider: id, model: m.id })}
                      >
                        {current && <Check size={11} />} {m.id}
                      </button>
                    );
                  })}
                  {!all && models.length > MODELS_SHOWN && (
                    <button className="btn btn-sm" onClick={() => setExpanded((v) => [...v, id])}>
                      {tr("more", "ще")} +{models.length - MODELS_SHOWN}
                    </button>
                  )}
                  {models.length === 0 && <span className="muted small">{tr("No models listed.", "Моделей не вказано.")}</span>}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </>
  );
};
