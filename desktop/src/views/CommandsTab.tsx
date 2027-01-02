import React, { useCallback, useEffect, useState } from "react";
import { Plus, SquarePen, Trash2 } from "lucide-react";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { NAME_PATTERN } from "../lib/forms";
import { tr } from "../lib/i18n";
import type { CustomCommand } from "../lib/types";
import { commandName } from "../lib/useCommands";
import { useIskro } from "../state/IskroStore";
import { useUi } from "../state/ui";
import { EmptyState, ErrorNotice, Loading, useLeaving } from "../components/common";

type Scope = "project" | "user";
const blank = { name: "", scope: "project" as Scope, content: "" };
const idOf = (d: { name: string; scope: Scope }) => `${d.scope}:${d.name.trim()}`;
const firstLine = (text: string) => text.trim().split("\n")[0].replace(/^#+\s*/, "");

/** The user's own commands: a file each, called with a slash. */
export const CommandsTab: React.FC<{ active: boolean }> = ({ active }) => {
  const { workspaceId } = useIskro();
  const { notify, confirm } = useUi();
  const [draft, setDraft] = useState(blank);
  const [commands, setCommands] = useState<CustomCommand[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [leaving, leave] = useLeaving();

  const load = useCallback(async () => {
    if (!workspaceId) return;
    try {
      // Helpers come as commands too, and have a page of their own.
      setCommands(((await api.listCommands(workspaceId)) ?? []).filter((c) => !c.id.startsWith("agent:")));
      setError("");
    } catch (e) {
      setError(`${tr("Could not list commands", "Не вдалося отримати список команд")}: ${errorMessage(e)}`);
    }
  }, [workspaceId]);
  useEffect(() => {
    if (active) void load();
  }, [active, load]);

  const valid = draft.name.trim().split(":").every((part) => NAME_PATTERN.test(part));
  const save = async () => {
    const id = idOf(draft);
    if (commands?.some((c) => c.id === id)) {
      const ok = await confirm({
        title: tr("Overwrite the command?", "Перезаписати команду?"),
        body: tr(`The command /${draft.name.trim()} already exists.`, `Команда /${draft.name.trim()} уже є.`),
        confirmLabel: tr("Save", "Зберегти"),
      });
      if (!ok) return;
    }
    setBusy(true);
    try {
      await api.saveCommand(workspaceId, id, draft.content);
      notify("success", tr(`Saved. Type /${draft.name.trim()} in the chat.`, `Збережено. Введіть /${draft.name.trim()} у чаті.`));
      setDraft(blank);
      await load();
    } catch (e) {
      notify("error", `${tr("Could not save the command", "Не вдалося зберегти команду")}: ${errorMessage(e)}`);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (c: CustomCommand) => {
    const name = commandName(c.id);
    const ok = await confirm({
      title: tr("Delete the command?", "Видалити команду?"),
      body: tr(`The file of /${name} will be permanently deleted.`, `Файл команди /${name} буде видалено назавжди.`),
      confirmLabel: tr("Delete", "Видалити"),
    });
    if (!ok) return;
    await leave(c.id, async () => {
      try {
        await api.deleteCommand(workspaceId, c.id);
      } catch (e) {
        notify("error", `${tr("Could not delete", "Не вдалося видалити")} /${name}: ${errorMessage(e)}`);
      }
      await load();
    });
  };

  const shown = (commands ?? []).filter((c) => !leaving.includes(c.id));
  const groups = [
    { title: tr("This project", "Цей проєкт"), rows: shown.filter((c) => c.id.startsWith("project:")) },
    { title: tr("Yours, everywhere", "Ваші, усюди"), rows: shown.filter((c) => c.id.startsWith("user:")) },
  ];

  return (
    <>
      {error && <ErrorNotice message={error} onRetry={() => void load()} />}
      <div className="split-2">
        <div className="card gap-3">
          <div className="form-grid">
            <label className="field">
              <span>{tr("Name", "Назва")}</span>
              <input
                className="input"
                value={draft.name}
                placeholder="release-notes"
                aria-invalid={draft.name.trim() !== "" && !valid}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              />
            </label>
            <label className="field">
              <span>{tr("Scope", "Де діє")}</span>
              <select className="select" value={draft.scope} onChange={(e) => setDraft({ ...draft, scope: e.target.value as Scope })}>
                <option value="project">{tr("this project", "цей проєкт")}</option>
                <option value="user">{tr("everywhere", "усюди")}</option>
              </select>
            </label>
          </div>
          <label className="field">
            <span>{tr("Request", "Запит")}</span>
            <textarea
              className="textarea skill-body"
              value={draft.content}
              placeholder={tr("Write release notes for $VERSION from the commits since the last tag.", "Склади опис випуску $VERSION за комітами від останнього тега.")}
              onChange={(e) => setDraft({ ...draft, content: e.target.value })}
            />
            <small className="muted">{tr("A word like $VERSION is asked for when you call the command.", "Слово на зразок $VERSION Iskro запитає під час виклику команди.")}</small>
          </label>
          <button className="btn btn-primary" disabled={!valid || !draft.content.trim() || busy} onClick={() => void save()}>
            <Plus size={14} /> {busy ? tr("Saving...", "Зберігаю...") : tr("Save command", "Зберегти команду")}
          </button>
        </div>

        <div className="list">
          {commands === null && !error && <Loading />}
          {commands !== null && shown.length === 0 && (
            <EmptyState title={tr("No commands yet", "Команд ще немає")}>{tr("Write one on the left.", "Напишіть першу ліворуч.")}</EmptyState>
          )}
          {groups.map(
            ({ title, rows }) =>
              rows.length > 0 && (
                <section key={title} className="skill-group">
                  <h2>{title}</h2>
                  {rows.map((c) => (
                    <div key={c.id} className="item">
                      <div className="min-0">
                        <strong>/{commandName(c.id)}</strong>
                        <div className="muted small">{firstLine(c.content)}</div>
                      </div>
                      <div className="item-actions">
                        <button
                          className="icon-btn"
                          title={tr("Open in the editor", "Відкрити в редакторі")}
                          aria-label={`${tr("Open", "Відкрити")} ${commandName(c.id)}`}
                          onClick={() => setDraft({ name: commandName(c.id), scope: c.id.startsWith("user:") ? "user" : "project", content: c.content.trim() })}
                        >
                          <SquarePen size={14} />
                        </button>
                        <button className="icon-btn is-danger" title={tr("Delete", "Видалити")} aria-label={`${tr("Delete", "Видалити")} ${commandName(c.id)}`} onClick={() => void remove(c)}>
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  ))}
                </section>
              ),
          )}
        </div>
      </div>
    </>
  );
};
