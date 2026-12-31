import React, { useEffect, useRef, useState } from "react";
import { Activity, ExternalLink, X } from "lucide-react";
import { api } from "../lib/api";
import { openInBrowser } from "../lib/bridge";
import { errorMessage } from "../lib/errors";
import { fillAddress, mergeModels, NAME_PATTERN, parseModelLines } from "../lib/forms";
import { tr } from "../lib/i18n";
import { say } from "../lib/ukrainian";
import type { PingResult, ProviderConfig } from "../lib/types";
import { useKremo } from "../state/KremoStore";
import { useUi } from "../state/ui";

/** What the dialog starts from. */
export interface Draft {
  id: string;
  name: string;
  type: string;
  base_url: string;
  models: string;
  /** From the catalog: the key, and values for the address, are enough. */
  listed: boolean;
  local?: boolean;
  variables?: string[];
  env?: string;
  env_set?: boolean;
  doc?: string;
  sign_in?: string;
}

export const OWN: Draft = { id: "", name: "", type: "completions", base_url: "", models: "", listed: false };

const PROTOCOLS: [string, string][] = [
  ["completions", "OpenAI Chat Completions"],
  ["responses", "OpenAI Responses"],
  ["messages", "Anthropic Messages"],
  ["ollama", "Ollama"],
  ["lmstudio", "LM Studio"],
  ["llamacpp", "llama.cpp"],
  ["litellm", "LiteLLM"],
  ["omlx", "oMLX"],
];

const signInHelp = (kind: string) =>
  ({
    aws: tr(
      "Amazon Bedrock takes your AWS sign-in, not a key. Run aws configure, or set AWS_REGION and AWS_ACCESS_KEY_ID with AWS_SECRET_ACCESS_KEY, and restart Kremo.",
      "Для Amazon Bedrock потрібен вхід в AWS, а не ключ. Виконайте aws configure або задайте AWS_REGION, AWS_ACCESS_KEY_ID і AWS_SECRET_ACCESS_KEY та перезапустіть Kremo.",
    ),
    google: tr(
      "Vertex AI takes your Google Cloud sign-in, not a key. Run gcloud auth application-default login, set VERTEXAI_PROJECT and VERTEXAI_LOCATION, and restart Kremo.",
      "Для Vertex AI потрібен вхід у Google Cloud, а не ключ. Виконайте gcloud auth application-default login, задайте VERTEXAI_PROJECT і VERTEXAI_LOCATION та перезапустіть Kremo.",
    ),
    copilot: tr(
      "GitHub Copilot signs in through your GitHub account. Run kremo in a terminal, choose a GitHub Copilot model there and sign in.",
      "GitHub Copilot працює через ваш обліковий запис GitHub. Запустіть kremo в терміналі, виберіть там модель GitHub Copilot і ввійдіть.",
    ),
  })[kind] ?? "";

export const ConnectProvider: React.FC<{
  draft: Draft;
  existing?: ProviderConfig;
  onClose: () => void;
  onSaved: (id: string) => void;
}> = ({ draft, existing, onClose, onSaved }) => {
  const { workspaceId, applyProviderChange } = useKremo();
  const { notify } = useUi();
  const [form, setForm] = useState(draft);
  const [apiKey, setApiKey] = useState("");
  const [values, setValues] = useState<Record<string, string>>({});
  const [ping, setPing] = useState<PingResult | null>(null);
  const [busy, setBusy] = useState<"" | "ping" | "save">("");
  const [error, setError] = useState("");
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d || d.open) return;
    d.showModal();
    // The first thing to fill in, or the button when all is there already.
    const empty = [...d.querySelectorAll<HTMLElement>("input")].find((el) => !(el as HTMLInputElement).value);
    (draft.local ? d.querySelector<HTMLElement>(".btn-primary") : empty)?.focus();
    // Only when it opens.
  }, []);

  const variables = form.variables ?? [];
  const address = fillAddress(form.base_url, values).trim();
  const id = form.id.trim();
  const storedKey = Boolean(existing?.api_key);
  const validId = NAME_PATTERN.test(id);
  const validUrl = /^https?:\/\/[^\s$]+$/.test(address);
  const ready = form.listed
    ? variables.every((v) => values[v]?.trim()) && Boolean(apiKey.trim() || storedKey || form.env_set || !form.env)
    : validId && validUrl;
  const set = (patch: Partial<Draft>) => {
    setForm((f) => ({ ...f, ...patch }));
    setPing(null);
    setError("");
  };

  const check = async () => {
    setBusy("ping");
    setPing(null);
    try {
      const result = await api.pingProvider(workspaceId, { id, base_url: address, api_key: apiKey.trim(), type: form.type });
      setPing(result);
      const found = result.models ?? [];
      if (!form.listed && found.length) setForm((f) => (f.models.trim() ? f : { ...f, models: found.join("\n") }));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy("");
    }
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy("save");
    setError("");
    try {
      await api.saveProvider(
        workspaceId,
        form.listed && variables.length === 0
          ? { id, api_key: apiKey.trim() }
          : {
              id,
              name: form.name.trim() || id,
              type: form.type,
              base_url: address,
              api_key: apiKey.trim(),
              ...(form.listed ? {} : { models: mergeModels(parseModelLines(form.models), existing?.models) }),
            },
      );
      await applyProviderChange();
      notify("success", tr(`${form.name || id} is connected.`, `${form.name || id} підключено.`));
      onSaved(id);
    } catch (err) {
      setError(errorMessage(err));
      setBusy("");
    }
  };

  const link = (url: string, text: string) => (
    <button type="button" className="link" title={url} onClick={() => void openInBrowser(url).catch((err) => setError(errorMessage(err)))}>
      {text} <ExternalLink size={12} />
    </button>
  );
  const help = signInHelp(form.sign_in ?? "");

  return (
    <dialog
      ref={ref}
      className="dialog connect"
      aria-label={form.name || tr("Your own server", "Свій сервер")}
      onCancel={(e) => {
        e.preventDefault();
        if (busy !== "save") onClose();
      }}
    >
      <form onSubmit={(e) => void save(e)}>
        <div className="flex-between">
          <h3>{form.listed || form.local ? form.name : existing ? form.name : tr("Your own server", "Свій сервер")}</h3>
          <button type="button" className="icon-btn" aria-label={tr("Close", "Закрити")} onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        {help ? (
          <p>{help}</p>
        ) : (
          <>
            {form.doc && /^https?:/.test(form.doc) && <p>{link(form.doc, tr("Where to get a key", "Де взяти ключ"))}</p>}
            {!form.listed && (
              <>
                <label className="field">
                  <span>{tr("Address", "Адреса")}</span>
                  <input
                    className="input"
                    spellCheck={false}
                    value={form.base_url}
                    aria-invalid={Boolean(form.base_url) && !validUrl}
                    placeholder="http://localhost:11434/v1"
                    onChange={(e) => set({ base_url: e.target.value })}
                  />
                </label>
                <div className="form-pair">
                  <label className="field">
                    <span>{tr("Name", "Назва")}</span>
                    <input
                      className="input"
                      value={form.name}
                      onChange={(e) =>
                        set({
                          name: e.target.value,
                          // The ID follows the name until it is in use.
                          ...(existing || form.local ? {} : { id: e.target.value.toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "") }),
                        })
                      }
                    />
                  </label>
                  <label className="field">
                    <span>{tr("Speaks", "Протокол")}</span>
                    <select className="select" value={form.type} onChange={(e) => set({ type: e.target.value })}>
                      {(PROTOCOLS.some(([t]) => t === form.type) ? PROTOCOLS : [...PROTOCOLS, [form.type, form.type]]).map(([t, label]) => (
                        <option key={t} value={t}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                {!existing && !form.local && (
                  <label className="field">
                    <span>{tr("Short ID, used in commands", "Короткий ID для команд")}</span>
                    <input className="input" spellCheck={false} value={form.id} aria-invalid={Boolean(id) && !validId} placeholder="my-server" onChange={(e) => set({ id: e.target.value })} />
                  </label>
                )}
              </>
            )}
            {variables.map((v) => (
              <label key={v} className="field">
                <span>{v}</span>
                <input className="input" spellCheck={false} value={values[v] ?? ""} onChange={(e) => setValues((all) => ({ ...all, [v]: e.target.value }))} />
              </label>
            ))}
            <label className="field">
              <span>
                {tr("API key", "API-ключ")}
                {!form.listed && !storedKey && ` (${tr("if the server wants one", "якщо сервер його вимагає")})`}
              </span>
              <input
                className="input"
                type="password"
                autoComplete="off"
                value={apiKey}
                placeholder={
                  storedKey
                    ? tr("Stored. Leave empty to keep it", "Збережено. Залиште порожнім, щоб не змінювати")
                    : form.env_set
                      ? tr(`Taken from ${form.env}`, `Береться з ${form.env}`)
                      : ""
                }
                onChange={(e) => setApiKey(e.target.value)}
              />
            </label>
            {!form.listed && (
              <label className="field">
                <span>{tr("Models, one per line. Leave empty to ask the server", "Моделі, по одній у рядку. Залиште порожнім, щоб узяти список із сервера")}</span>
                <textarea className="textarea" spellCheck={false} value={form.models} placeholder={"qwen3-coder:30b\ndolphin3:8b"} onChange={(e) => set({ models: e.target.value })} />
              </label>
            )}
            {form.type === "ollama" && (
              <p className="muted small">
                {tr(
                  "Ollama gives a model little memory by default. Start it with OLLAMA_CONTEXT_LENGTH=32768, or Kemchyk forgets the start of the task.",
                  "Зазвичай Ollama дає моделі мало пам’яті. Запустіть її з OLLAMA_CONTEXT_LENGTH=32768, інакше Кемчик забуватиме початок завдання.",
                )}
              </p>
            )}
          </>
        )}
        {ping && (
          <div className={`notice ${ping.ok ? "" : "notice-bad"}`} role="status">
            <span>
              {ping.ok ? tr("It answers", "Відповідає") : tr("No answer", "Не відповідає")}, {ping.latency_ms} {tr("ms", "мс")}
              {ping.models?.length ? `, ${tr("models", "моделей")}: ${ping.models.length}` : ""}
              {ping.error && `. ${say(ping.error)}`}
            </span>
          </div>
        )}
        {error && (
          <div className="notice notice-bad" role="alert">
            <span>{error}</span>
          </div>
        )}
        <div className="dialog-actions">
          {help ? (
            <button type="button" className="btn" onClick={onClose}>
              {tr("Got it", "Зрозуміло")}
            </button>
          ) : (
            <>
              <button type="button" className="btn" disabled={busy !== "" || !validUrl} onClick={() => void check()}>
                <Activity size={14} /> {busy === "ping" ? tr("Checking", "Перевіряю") : tr("Check", "Перевірити")}
              </button>
              <button className="btn btn-primary" disabled={busy !== "" || !ready}>
                {busy === "save" ? tr("Connecting", "Підключаю") : existing ? tr("Save", "Зберегти") : tr("Connect", "Підключити")}
              </button>
            </>
          )}
        </div>
      </form>
    </dialog>
  );
};
