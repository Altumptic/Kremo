// Dialogs that connect an MCP server: one of the catalog, one of your own, or
// the ones another program has in its settings.
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Activity, ExternalLink, X } from "lucide-react";
import { api } from "../lib/api";
import { openInBrowser } from "../lib/bridge";
import { errorMessage } from "../lib/errors";
import { NAME_PATTERN, splitArgs } from "../lib/forms";
import { accessOf, freeName, importServers, lineOf, parsePairs, safeName } from "../lib/mcp";
import { tr } from "../lib/i18n";
import type { McpConfig, McpOffer, McpTestResult, McpTransport } from "../lib/types";
import { say } from "../lib/ukrainian";
import { useKremo } from "../state/KremoStore";
import { Segmented } from "./common";
import { StitchSign } from "./Vyshyvanka";

type Saved = (name: string, signIn: boolean) => void;

const Frame: React.FC<{ title: React.ReactNode; label: string; busy: boolean; onClose: () => void; onSubmit: () => void; children: React.ReactNode }> = ({
  title,
  label,
  busy,
  onClose,
  onSubmit,
  children,
}) => {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (ref.current && !ref.current.open) ref.current.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      className="dialog connect"
      aria-label={label}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit();
        }}
      >
        <div className="flex-between">
          {title}
          <button type="button" className="icon-btn" aria-label={tr("Close", "Закрити")} disabled={busy} onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        {children}
      </form>
    </dialog>
  );
};

const Failure: React.FC<{ text: string }> = ({ text }) =>
  text ? (
    <div className="notice notice-bad" role="alert">
      <span>{text}</span>
    </div>
  ) : null;

export const ConnectOffer: React.FC<{ offer: McpOffer; taken: string[]; onClose: () => void; onSaved: Saved }> = ({ offer, taken, onClose, onSaved }) => {
  const { workspaceId } = useKremo();
  const [name, setName] = useState(() => freeName(offer.name, taken));
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries((offer.inputs ?? []).map((i) => [i.key, i.default ?? ""])));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const inputs = offer.inputs ?? [];
  const ready = NAME_PATTERN.test(name) && !taken.includes(name) && inputs.every((i) => !i.required || values[i.key]?.trim());

  const save = async () => {
    if (!ready || busy) return;
    setBusy(true);
    setError("");
    try {
      const { sign_in } = await api.saveMcp(workspaceId, { name, server: offer, values });
      onSaved(name, Boolean(sign_in));
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };

  return (
    <Frame
      label={offer.title}
      busy={busy}
      onClose={onClose}
      onSubmit={() => void save()}
      title={
        <div className="mcp-title">
          <StitchSign name={offer.id ?? offer.name} size={44} />
          <div>
            <h3>{offer.title}</h3>
            {offer.publisher && <span className="muted small">{offer.publisher}</span>}
          </div>
        </div>
      }
    >
      {offer.description && <p>{say(offer.description)}</p>}
      {offer.website && (
        <p>
          <button type="button" className="link" title={offer.website} onClick={() => void openInBrowser(offer.website!).catch((e) => setError(errorMessage(e)))}>
            {accessOf(offer) === "key" ? tr("Where to get access", "Де взяти доступ") : tr("About the server", "Про сервер")} <ExternalLink size={12} />
          </button>
        </p>
      )}
      {inputs.map((i) => (
        <label key={i.key} className="field">
          <span>
            {say(i.label)}
            {!i.required && ` (${tr("optional", "необов’язково")})`}
          </span>
          {i.choices?.length ? (
            <select className="select" value={values[i.key]} onChange={(e) => setValues((v) => ({ ...v, [i.key]: e.target.value }))}>
              {!i.default && <option value="" />}
              {i.choices.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          ) : (
            <input
              className="input"
              type={i.secret ? "password" : "text"}
              autoComplete="off"
              spellCheck={false}
              value={values[i.key]}
              onChange={(e) => setValues((v) => ({ ...v, [i.key]: e.target.value }))}
            />
          )}
          {i.description && <small className="muted">{say(i.description)}</small>}
        </label>
      ))}
      <label className="field">
        <span>{tr("Name in Kremo", "Назва в Kremo")}</span>
        <input className="input" spellCheck={false} value={name} aria-invalid={!NAME_PATTERN.test(name) || taken.includes(name)} onChange={(e) => setName(e.target.value)} />
        {taken.includes(name) && <small className="error-text">{tr("A server by this name is connected already.", "Сервер із такою назвою вже підключено.")}</small>}
      </label>
      <div className="mcp-runs">
        <span>{offer.url ? tr("Kremo will connect to", "Kremo з’єднуватиметься з") : tr("Kremo will run on your computer", "Kremo запускатиме на вашому комп’ютері")}</span>
        <code>{lineOf(offer)}</code>
        <small>
          {offer.featured
            ? offer.url
              ? tr("The server gets what Kemchyk sends to its tools.", "Сервер отримує те, що Кемчик передає його інструментам.")
              : tr("The program has the same rights as you.", "Програма має ті самі права, що й ви.")
            : offer.url
              ? tr("It comes from the public registry, and Altumptic has not checked it. It gets what Kemchyk sends to its tools.", "Сервер узято з відкритого реєстру, Altumptic його не перевіряла. Він отримує те, що Кемчик передає його інструментам.")
              : tr("It comes from the public registry, and Altumptic has not checked it. The program has the same rights as you, so connect it only if you trust its author.", "Програму взято з відкритого реєстру, Altumptic її не перевіряла. Вона має ті самі права, що й ви, тож підключайте її, лише якщо довіряєте автору.")}
        </small>
      </div>
      <Failure text={error} />
      <div className="dialog-actions">
        <button type="button" className="btn" disabled={busy} onClick={onClose}>
          {tr("Cancel", "Скасувати")}
        </button>
        <button className="btn btn-primary" disabled={!ready || busy}>
          {busy ? tr("Connecting", "Підключаю") : offer.sign_in ? tr("Connect and sign in", "Підключити й увійти") : tr("Connect", "Підключити")}
        </button>
      </div>
    </Frame>
  );
};

const quoted = (args: string[] | undefined) => (args ?? []).map((a) => (a === "" || /[\s"']/.test(a) ? (a.includes('"') ? `'${a}'` : `"${a}"`) : a)).join(" ");

export const OwnServer: React.FC<{ edit?: { name: string; config: McpConfig }; taken: string[]; onClose: () => void; onSaved: Saved }> = ({ edit, taken, onClose, onSaved }) => {
  const { workspaceId } = useKremo();
  const old = edit?.config;
  const [way, setWay] = useState<"form" | "import">("form");
  const [name, setName] = useState(edit?.name ?? "");
  const [type, setType] = useState<McpTransport>((old?.type as McpTransport) || "stdio");
  const [line, setLine] = useState(old?.command ? quoted([old.command, ...(old.args ?? [])]) : "");
  const [url, setUrl] = useState(old?.url ?? "");
  const [pairs, setPairs] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState<"" | "save" | "test">("");
  const [error, setError] = useState("");
  const [test, setTest] = useState<McpTestResult | null>(null);

  const stdio = type === "stdio";
  // Names stay apart from the connected ones and from each other.
  const found = useMemo(() => {
    const names = [...taken];
    return importServers(text).map((s) => {
      const name = freeName(s.name, names);
      names.push(name);
      return { ...s, name };
    });
  }, [text, taken]);
  const [command = "", ...args] = splitArgs(line);
  const complete = stdio ? Boolean(command) : /^https?:\/\/\S+$/.test(url.trim());
  const used = !edit && taken.includes(name.trim());
  const ready = way === "import" ? found.length > 0 : complete && NAME_PATTERN.test(name.trim()) && !used;
  const kept = Object.keys((stdio ? old?.env : old?.headers) ?? {});

  const save = async () => {
    if (!ready || busy) return;
    setBusy("save");
    setError("");
    try {
      if (way === "import") {
        let last: [string, boolean] = ["", false];
        for (const s of found) {
          const { sign_in } = await api.saveMcp(workspaceId, s);
          last = [s.name, Boolean(sign_in)];
        }
        // Several sign-ins at once would open a browser tab for each.
        onSaved(last[0], found.length === 1 && last[1]);
        return;
      }
      const given = parsePairs(pairs, stdio ? "=" : ":");
      const { sign_in } = await api.saveMcp(workspaceId, {
        name: name.trim(),
        type,
        ...(stdio ? { command, args, env: given } : { url: url.trim(), headers: given }),
      });
      onSaved(name.trim(), Boolean(sign_in));
    } catch (e) {
      setError(errorMessage(e));
      setBusy("");
    }
  };

  const check = async () => {
    setBusy("test");
    setTest(null);
    setError("");
    try {
      setTest(await api.testMcp(workspaceId, { type, command, url: url.trim() }));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy("");
    }
  };

  const title = edit ? edit.name : tr("Your own server", "Свій сервер");
  return (
    <Frame label={title} busy={busy === "save"} onClose={onClose} onSubmit={() => void save()} title={<h3>{title}</h3>}>
      {!edit && (
        <Segmented
          label={tr("How to add", "Як додати")}
          value={way}
          options={[
            ["form", tr("Command or address", "Команда чи адреса")],
            ["import", tr("From another program", "З іншої програми")],
          ]}
          onChange={setWay}
        />
      )}
      {way === "import" ? (
        <>
          <label className="field">
            <span>{tr("Paste the settings of Claude, Cursor, VS Code or OpenCode", "Вставте налаштування Claude, Cursor, VS Code або OpenCode")}</span>
            <textarea className="textarea mcp-import" autoFocus spellCheck={false} value={text} placeholder={'{\n  "mcpServers": {\n    "docs": { "url": "https://example.com/mcp" }\n  }\n}'} onChange={(e) => setText(e.target.value)} />
          </label>
          {text.trim() && !found.length && <p className="muted small">{tr("There are no MCP servers in this text.", "У цьому тексті немає MCP-серверів.")}</p>}
          {found.length > 0 && (
            <ul className="mcp-found">
              {found.map((s) => (
                <li key={s.name}>
                  <strong>{s.name}</strong>
                  <code>{lineOf(s)}</code>
                </li>
              ))}
            </ul>
          )}
        </>
      ) : (
        <>
          <label className="field">
            <span>{tr("Where it runs", "Де працює")}</span>
            <select className="select" value={type} onChange={(e) => setType(e.target.value as McpTransport)}>
              <option value="stdio">{tr("On this computer, by a command", "На цьому комп’ютері, за командою")}</option>
              <option value="http">{tr("At an address (HTTP)", "За адресою (HTTP)")}</option>
              <option value="sse">{tr("At an address (SSE, older)", "За адресою (SSE, старіший)")}</option>
            </select>
          </label>
          {stdio ? (
            <label className="field">
              <span>{tr("Command. Put values with spaces in quotes", "Команда. Значення з пробілами беріть у лапки")}</span>
              <input className="input" spellCheck={false} value={line} placeholder="npx -y @playwright/mcp@latest" onChange={(e) => setLine(e.target.value)} />
            </label>
          ) : (
            <label className="field">
              <span>{tr("Address", "Адреса")}</span>
              <input className="input" spellCheck={false} value={url} placeholder="https://example.com/mcp" onChange={(e) => setUrl(e.target.value)} />
            </label>
          )}
          {!edit && (
            <label className="field">
              <span>{tr("Name", "Назва")}</span>
              <input className="input" spellCheck={false} value={name} placeholder="docs" aria-invalid={name !== "" && (!NAME_PATTERN.test(name.trim()) || used)} onChange={(e) => setName(e.target.value)} onBlur={() => setName((n) => safeName(n))} />
              {used && <small className="error-text">{tr("A server by this name is connected already.", "Сервер із такою назвою вже підключено.")}</small>}
            </label>
          )}
          <label className="field">
            <span>{stdio ? tr("Environment, one NAME=value per line", "Змінні середовища, по одній НАЗВА=значення в рядку") : tr("Headers, one Name: value per line", "Заголовки, по одному Назва: значення в рядку")}</span>
            <textarea
              className="textarea"
              spellCheck={false}
              rows={2}
              value={pairs}
              placeholder={kept.length ? tr(`Stored: ${kept.join(", ")}. Leave empty to keep`, `Збережено: ${kept.join(", ")}. Залиште порожнім, щоб не змінювати`) : stdio ? "API_KEY=..." : "Authorization: Bearer ..."}
              onChange={(e) => setPairs(e.target.value)}
            />
          </label>
          {test && (
            <div className={`notice ${test.ok ? "" : "notice-bad"}`} role="status">
              <span>
                {say(test.detail || test.error || "")}
              </span>
            </div>
          )}
        </>
      )}
      <Failure text={error} />
      <div className="dialog-actions">
        {way === "form" && (
          <button type="button" className="btn" disabled={!complete || busy !== ""} onClick={() => void check()}>
            <Activity size={14} /> {busy === "test" ? tr("Checking", "Перевіряю") : tr("Check", "Перевірити")}
          </button>
        )}
        <button className="btn btn-primary" disabled={!ready || busy !== ""}>
          {busy === "save"
            ? tr("Connecting", "Підключаю")
            : edit
              ? tr("Save", "Зберегти")
              : way === "import" && found.length > 1
                ? tr(`Connect ${found.length}`, `Підключити ${found.length}`)
                : tr("Connect", "Підключити")}
        </button>
      </div>
    </Frame>
  );
};
