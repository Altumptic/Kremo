import React, { useState } from "react";
import { Activity, Check, Cpu, Pencil, Plus, Trash2 } from "lucide-react";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { mergeModels, NAME_PATTERN, parseModelLines, wouldEraseKey } from "../lib/forms";
import type { PingResult, ProviderConfig } from "../lib/types";
import { useKremo } from "../state/KremoStore";
import { useUi } from "../state/ui";
import { EmptyState, Loading, ViewHeader } from "../components/common";

const PRESETS = [
  { id: "ollama", name: "Ollama (Local)", type: "openai-compat", base_url: "http://localhost:11434/v1" },
  { id: "lmstudio", name: "LM Studio (Local)", type: "openai-compat", base_url: "http://localhost:1234/v1" },
  { id: "openrouter", name: "OpenRouter", type: "openai-compat", base_url: "https://openrouter.ai/api/v1" },
  { id: "deepseek", name: "DeepSeek", type: "openai-compat", base_url: "https://api.deepseek.com/v1" },
  { id: "openai", name: "OpenAI", type: "openai", base_url: "https://api.openai.com/v1" },
  { id: "anthropic", name: "Anthropic", type: "anthropic", base_url: "https://api.anthropic.com" },
];

const MODELS_SHOWN = 8;

export const ProvidersView: React.FC<{ active: boolean }> = () => {
  const { workspaceId, config, activeModel, setModel, applyProviderChange } = useKremo();
  const { notify, confirm } = useUi();
  const [form, setForm] = useState({ ...PRESETS[0], models: "" });
  const [apiKey, setApiKey] = useState("");
  const [dropKey, setDropKey] = useState(false);
  const [ping, setPing] = useState<PingResult | null>(null);
  const [busy, setBusy] = useState<"" | "ping" | "save">("");
  const [expanded, setExpanded] = useState<string[]>([]);

  const providers = Object.entries(config?.providers ?? {}).sort(([a], [b]) => a.localeCompare(b));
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
      notify("error", `Healthcheck failed: ${errorMessage(e)}`);
    } finally {
      setBusy("");
    }
  };

  const save = async () => {
    const id = form.id.trim();
    if (existing?.extra_headers && Object.keys(existing.extra_headers).length) {
      const ok = await confirm({
        title: "Custom headers will be removed",
        body: `"${id}" has extra headers that this form cannot keep. Saving replaces the provider.`,
        confirmLabel: "Save anyway",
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
      notify("success", `Saved provider "${id}".`);
      await applyProviderChange();
    } catch (e) {
      notify("error", `Could not save: ${errorMessage(e)}`);
    } finally {
      setBusy("");
    }
  };

  const remove = async (id: string) => {
    const ok = await confirm({
      title: "Delete provider?",
      body: `"${id}" and its stored API key will be removed from your global config.`,
      confirmLabel: "Delete",
    });
    if (!ok) return;
    try {
      await api.deleteProvider(workspaceId, id);
      // Only the global config is edited; other sources keep the provider.
      const after = await api.getConfig(workspaceId);
      if (after.providers?.[id]) {
        notify("info", `"${id}" is still configured by the environment or a project file.`);
      } else {
        notify("success", `Removed provider "${id}".`);
      }
      await applyProviderChange();
    } catch (e) {
      notify("error", `Could not delete: ${errorMessage(e)}`);
    }
  };

  return (
    <>
      <ViewHeader
        icon={<Cpu size={17} />}
        title="Providers & Models (BYOK)"
        subtitle="OpenAI and Anthropic compatible endpoints, including plain HTTP localhost (Ollama, LM Studio)."
      />
      <div className="split-2 scroll-area">
        <div className="card card-accent gap-3">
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
              <span>Provider ID</span>
              <input
                className="input"
                value={form.id}
                aria-invalid={!validId}
                onChange={(e) => set({ id: e.target.value })}
              />
            </label>
            <label className="field">
              <span>Protocol type</span>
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
            <span>Display name</span>
            <input className="input" value={form.name} onChange={(e) => set({ name: e.target.value })} />
          </label>
          <label className="field">
            <span>Base URL (http:// or https://)</span>
            <input
              className="input"
              value={form.base_url}
              aria-invalid={!validUrl}
              placeholder="http://localhost:11434/v1"
              onChange={(e) => set({ base_url: e.target.value })}
            />
          </label>
          <label className="field">
            <span>API key {existing?.api_key ? "(a key is stored)" : "(optional for local endpoints)"}</span>
            <input
              className="input"
              type="password"
              autoComplete="off"
              value={apiKey}
              placeholder={existing?.api_key ? "Re-enter to keep it" : "sk-... or blank"}
              onChange={(e) => setApiKey(e.target.value)}
            />
          </label>
          {erasesKey && (
            <label className="notice-box check-row">
              <input type="checkbox" checked={dropKey} onChange={(e) => setDropKey(e.target.checked)} />
              <span>
                Saving replaces this provider. Re-enter the key above to keep it, or tick this to
                remove the stored key.
              </span>
            </label>
          )}
          <label className="field">
            <span>Models (one ID per line, filled in by the healthcheck)</span>
            <textarea
              className="textarea"
              value={form.models}
              placeholder={"llama3.2:latest\nqwen2.5-coder:14b"}
              onChange={(e) => setForm((f) => ({ ...f, models: e.target.value }))}
            />
          </label>
          <div className="flex-row">
            <button className="btn" disabled={busy !== "" || !validUrl} onClick={runPing}>
              <Activity size={14} /> {busy === "ping" ? "Checking..." : "Healthcheck"}
            </button>
            <button
              className="btn btn-primary"
              disabled={busy !== "" || !validId || !validUrl || (erasesKey && !dropKey)}
              onClick={save}
            >
              <Plus size={14} /> {busy === "save" ? "Saving..." : existing ? "Update provider" : "Save provider"}
            </button>
          </div>
          {ping && (
            <div className="result-box" role="status">
              <span className={`pill ${ping.ok ? "pill-success" : "pill-danger"}`}>
                {ping.ok ? "ONLINE" : "OFFLINE"} · {ping.latency_ms}ms
              </span>
              {ping.models && <span className="muted"> {ping.models.length} models discovered</span>}
              {ping.error && <div className="error-text">{ping.error}</div>}
            </div>
          )}
        </div>

        <div className="gap-2">
          {!config && <Loading />}
          {config && providers.length === 0 && (
            <EmptyState title="No providers yet">
              Pick a preset, run the healthcheck and save it.
            </EmptyState>
          )}
          {providers.map(([id, p]) => {
            const models = p.models ?? [];
            const all = expanded.includes(id);
            return (
              <div key={id} className="card gap-2 item-card">
                <div className="flex-between">
                  <div className="min-0">
                    <strong className="mono">{p.name || id}</strong>
                    <div className="muted small">
                      {id} · {p.type || "openai-compat"}
                      {p.api_key ? " · key stored" : ""}
                      {p.disable ? " · disabled" : ""}
                    </div>
                  </div>
                  <div className="flex-row">
                    <button className="btn btn-sm" aria-label={`Edit ${id}`} title="Edit" onClick={() => edit(id, p)}>
                      <Pencil size={12} />
                    </button>
                    <button
                      className="btn btn-sm btn-danger"
                      aria-label={`Delete ${id}`}
                      title="Delete"
                      onClick={() => remove(id)}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>
                <div className="flex-row flex-wrap">
                  {models.slice(0, all ? undefined : MODELS_SHOWN).map((m) => {
                    const current = activeModel === `${id}/${m.id}`;
                    return (
                      <button
                        key={m.id}
                        className={`btn btn-sm ${current ? "btn-primary" : ""}`}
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
                      +{models.length - MODELS_SHOWN} more
                    </button>
                  )}
                  {models.length === 0 && <span className="muted small">No models listed.</span>}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </>
  );
};
