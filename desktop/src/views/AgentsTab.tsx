import React, { useCallback, useEffect, useState } from "react";
import { Plus, SquarePen, Trash2 } from "lucide-react";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { NAME_PATTERN } from "../lib/forms";
import { tr } from "../lib/i18n";
import type { OwnAgent } from "../lib/types";
import { useKremo } from "../state/KremoStore";
import { useUi } from "../state/ui";
import { EmptyState, ErrorNotice, Loading, useLeaving } from "../components/common";

const blank: OwnAgent = { name: "", description: "", access: "read", model: "", instructions: "", scope: "project" };
const keyOf = (a: OwnAgent) => `${a.scope}:${a.name}`;

/** The user's own helpers: a file with instructions each. */
export const AgentsTab: React.FC<{ active: boolean }> = ({ active }) => {
  const { workspaceId, config } = useKremo();
  const { notify, confirm } = useUi();
  const [draft, setDraft] = useState<OwnAgent>(blank);
  const [agents, setAgents] = useState<OwnAgent[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [leaving, leave] = useLeaving();

  const load = useCallback(async () => {
    if (!workspaceId) return;
    try {
      setAgents((await api.listAgents(workspaceId)) ?? []);
      setError("");
    } catch (e) {
      setError(`${tr("Could not list helpers", "Не вдалося отримати список помічників")}: ${errorMessage(e)}`);
    }
  }, [workspaceId]);
  useEffect(() => {
    if (active) void load();
  }, [active, load]);

  const change = (patch: Partial<OwnAgent>) => setDraft((d) => ({ ...d, ...patch }));
  const name = draft.name.trim();
  const valid = NAME_PATTERN.test(name);
  const models = Object.entries(config?.providers ?? {})
    .filter(([, p]) => !p.disable)
    .flatMap(([id, p]) => (p.models ?? []).map((m) => ({ value: `${id}/${m.id}`, label: `${m.name || m.id} (${p.name || id})` })));
  // A model that is not there any more stays visible in the field.
  const unknown = draft.model && !models.some((m) => m.value === draft.model);

  const save = async () => {
    const next = { ...draft, name };
    if (agents?.some((a) => keyOf(a) === keyOf(next))) {
      const ok = await confirm({
        title: tr("Overwrite the helper?", "Перезаписати помічника?"),
        body: tr(`A helper named "${name}" already exists.`, `Помічник «${name}» уже є.`),
        confirmLabel: tr("Save", "Зберегти"),
      });
      if (!ok) return;
    }
    setBusy(true);
    try {
      await api.saveAgent(workspaceId, next);
      notify("success", tr(`Saved. Call it with /agent:${name}.`, `Збережено. Викликайте через /agent:${name}.`));
      setDraft(blank);
      await load();
    } catch (e) {
      notify("error", `${tr("Could not save the helper", "Не вдалося зберегти помічника")}: ${errorMessage(e)}`);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (a: OwnAgent) => {
    const ok = await confirm({
      title: tr("Delete the helper?", "Видалити помічника?"),
      body: tr(`The file of "${a.name}" will be permanently deleted.`, `Файл помічника «${a.name}» буде видалено назавжди.`),
      confirmLabel: tr("Delete", "Видалити"),
    });
    if (!ok) return;
    await leave(keyOf(a), async () => {
      try {
        await api.deleteAgent(workspaceId, a.name, a.scope ?? "project");
      } catch (e) {
        notify("error", `${tr("Could not delete", "Не вдалося видалити")} ${a.name}: ${errorMessage(e)}`);
      }
      await load();
    });
  };

  const shown = (agents ?? []).filter((a) => !leaving.includes(keyOf(a)));
  return (
    <>
      {error && <ErrorNotice message={error} onRetry={() => void load()} />}
      <div className="split-2">
        <div className="card gap-3">
          <div className="form-grid form-grid-even">
            <label className="field">
              <span>{tr("Name", "Назва")}</span>
              <input className="input" value={draft.name} placeholder="reviewer" aria-invalid={name !== "" && !valid} onChange={(e) => change({ name: e.target.value })} />
            </label>
            <label className="field">
              <span>{tr("Scope", "Де діє")}</span>
              <select className="select" value={draft.scope} onChange={(e) => change({ scope: e.target.value as OwnAgent["scope"] })}>
                <option value="project">{tr("this project", "цей проєкт")}</option>
                <option value="global">{tr("everywhere", "усюди")}</option>
              </select>
            </label>
            <label className="field">
              <span>{tr("May", "Може")}</span>
              <select className="select" value={draft.access} onChange={(e) => change({ access: e.target.value as OwnAgent["access"] })}>
                <option value="read">{tr("read and check", "читати й перевіряти")}</option>
                <option value="write">{tr("change files too", "ще й змінювати файли")}</option>
              </select>
            </label>
            <label className="field">
              <span>{tr("Model", "Модель")}</span>
              <select className="select" value={draft.model} onChange={(e) => change({ model: e.target.value })}>
                <option value="">{tr("the same as in the chat", "така сама, як у чаті")}</option>
                {unknown && <option value={draft.model}>{draft.model}</option>}
                {models.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="field">
            <span>{tr("Description", "Опис")}</span>
            <input
              className="input"
              value={draft.description}
              placeholder={tr("When Kemchyk should call this helper", "Коли Кемчику кликати цього помічника")}
              onChange={(e) => change({ description: e.target.value })}
            />
          </label>
          <label className="field">
            <span>{tr("Instructions (Markdown)", "Інструкції (Markdown)")}</span>
            <textarea
              className="textarea skill-body"
              value={draft.instructions}
              placeholder={tr("You review code. Look for bugs first, then for missing tests.", "Ти перевіряєш код. Спершу шукай помилки, тоді — чого бракує в тестах.")}
              onChange={(e) => change({ instructions: e.target.value })}
            />
          </label>
          <button className="btn btn-primary" disabled={!valid || !draft.instructions.trim() || busy} onClick={() => void save()}>
            <Plus size={14} /> {busy ? tr("Saving...", "Зберігаю...") : tr("Save helper", "Зберегти помічника")}
          </button>
        </div>

        <div className="list">
          {agents === null && !error && <Loading />}
          {agents !== null && shown.length === 0 && (
            <EmptyState title={tr("No helpers yet", "Помічників ще немає")}>{tr("Write one on the left.", "Напишіть першого ліворуч.")}</EmptyState>
          )}
          {shown.map((a) => (
            <div key={keyOf(a)} className="item">
              <div className="min-0">
                <div className="flex-row">
                  <strong>{a.name}</strong>
                  {a.access === "write" && <span className="pill">{tr("changes files", "змінює файли")}</span>}
                  {a.scope === "global" && <span className="pill">{tr("everywhere", "усюди")}</span>}
                </div>
                <div className="muted small">{a.description || a.instructions.split("\n")[0]}</div>
              </div>
              <div className="item-actions">
                <button className="icon-btn" title={tr("Open in the editor", "Відкрити в редакторі")} aria-label={`${tr("Open", "Відкрити")} ${a.name}`} onClick={() => setDraft({ ...blank, ...a })}>
                  <SquarePen size={14} />
                </button>
                <button className="icon-btn is-danger" title={tr("Delete", "Видалити")} aria-label={`${tr("Delete", "Видалити")} ${a.name}`} onClick={() => void remove(a)}>
                  <Trash2 size={14} />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </>
  );
};
