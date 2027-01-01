import React, { useCallback, useEffect, useState } from "react";
import { Eye, Plus, Trash2 } from "lucide-react";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { decodeBase64Utf8, NAME_PATTERN, parseSkillFile } from "../lib/forms";
import { loadState, updateState, type SkillDraft } from "../lib/storage";
import type { SkillInfo } from "../lib/types";
import { useKremo } from "../state/KremoStore";
import { useUi } from "../state/ui";
import { EmptyState, ErrorNotice, Loading, Segmented, Toggle, ViewHeader, useLeaving, type ViewProps } from "../components/common";
import { tr } from "../lib/i18n";
import { skillText } from "../lib/ukrainian";
import { AgentsTab } from "./AgentsTab";
import { CommandsTab } from "./CommandsTab";

const blank = (): SkillDraft => ({
  name: "",
  description: "",
  content: tr("# Instructions\n\nDescribe what Kemchyk should do.", "# Інструкції\n\nОпишіть, що має робити Кемчик."),
  scope: "project",
});

interface Row {
  name: string;
  info?: SkillInfo;
  off: boolean;
}

const SkillsTab: React.FC<{ active: boolean }> = ({ active }) => {
  const { workspaceId, config, skillsTick, refreshConfig } = useKremo();
  const { notify, confirm } = useUi();
  const [draft, setDraft] = useState<SkillDraft>(() => loadState().skillDraft ?? blank());
  const [skills, setSkills] = useState<SkillInfo[] | null>(null);
  const [sessionOff, setSessionOff] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [leaving, leave] = useLeaving();

  const load = useCallback(async () => {
    if (!workspaceId) return;
    try {
      const [list, off] = await Promise.all([
        api.listSkills(workspaceId),
        api.sessionDisabledSkills(workspaceId),
      ]);
      setSkills(list ?? []);
      setSessionOff(off ?? []);
      setError("");
    } catch (e) {
      setError(`${tr("Could not list skills", "Не вдалося отримати список навичок")}: ${errorMessage(e)}`);
    }
  }, [workspaceId]);

  useEffect(() => {
    if (active) void load();
  }, [active, load, skillsTick]);

  const change = (patch: Partial<SkillDraft>) => {
    const next = { ...draft, ...patch };
    setDraft(next);
    updateState(() => ({ skillDraft: next }));
  };

  // Disabled skills are not in the catalog, so list them by name.
  const configOff = config?.options?.disabled_skills ?? [];
  const off = new Set([...configOff, ...sessionOff]);
  const byName = new Map((skills ?? []).map((s) => [s.name, s]));
  const rows: Row[] = [...new Set([...byName.keys(), ...off])]
    .filter((name) => !leaving.includes(name))
    .sort()
    .map((name) => ({ name, info: byName.get(name), off: off.has(name) }));
  // What comes with Kremo first: it would drown in a long list of one's own.
  const from = (source: string) => rows.filter((r) => r.info?.source === source);
  const groups = [
    { title: tr("Built into Kremo", "Базові, вбудовані в Kremo"), rows: from("system") },
    { title: tr("This project", "Цей проєкт"), rows: from("project") },
    { title: tr("Yours, everywhere", "Ваші, усюди"), rows: from("user") },
    { title: tr("Disabled", "Вимкнені"), rows: rows.filter((r) => !r.info) },
  ];

  const name = draft.name.trim().toLowerCase();
  const validName = NAME_PATTERN.test(name);

  const save = async () => {
    if (byName.has(name)) {
      const ok = await confirm({
        title: tr("Overwrite skill?", "Перезаписати навичку?"),
        body: tr(`A skill named "${name}" already exists. Saving writes SKILL.md in the ${draft.scope} scope.`, `Навичка «${name}» уже є. Збереження перезапише її файл SKILL.md.`),
        confirmLabel: tr("Save", "Зберегти"),
      });
      if (!ok) return;
    }
    setBusy(true);
    try {
      await api.saveSkill(workspaceId, { ...draft, name });
      notify("success", tr(`Saved skill "${name}".`, `Навичку «${name}» збережено.`));
      setDraft(blank());
      updateState(() => ({ skillDraft: null }));
      await load();
    } catch (e) {
      notify("error", `${tr("Could not save the skill", "Не вдалося зберегти навичку")}: ${errorMessage(e)}`);
    } finally {
      setBusy(false);
    }
  };

  const open = async (info: SkillInfo) => {
    try {
      const { content } = await api.readSkill(workspaceId, info.id);
      const file = parseSkillFile(decodeBase64Utf8(content));
      if (draft.name.trim() && draft.name.trim() !== info.name) {
        const ok = await confirm({
          title: tr("Replace your draft?", "Замінити чернетку?"),
          body: tr(`The unsaved draft "${draft.name}" will be replaced.`, `Незбережену чернетку «${draft.name}» буде замінено.`),
          confirmLabel: tr("Replace", "Замінити"),
        });
        if (!ok) return;
      }
      change({
        name: info.name,
        description: file.description || info.description || "",
        content: file.body,
        scope: info.source === "user" ? "global" : "project",
      });
    } catch (e) {
      notify("error", `${tr("Could not read the skill", "Не вдалося прочитати навичку")}: ${errorMessage(e)}`);
    }
  };

  const toggle = async (skill: string, on: boolean) => {
    try {
      if (on && sessionOff.includes(skill)) {
        await api.setSessionSkillDisabled(workspaceId, skill, false);
      }
      if (!on || configOff.includes(skill)) {
        await api.setSkillDisabled(workspaceId, skill, !on);
      }
    } catch (e) {
      notify("error", `${tr("Could not change", "Не вдалося змінити")} ${skill}: ${errorMessage(e)}`);
    }
    await Promise.all([refreshConfig(), load()]);
  };

  const remove = async (skill: string) => {
    const ok = await confirm({
      title: tr("Delete skill?", "Видалити навичку?"),
      body: tr(`The folder of "${skill}", with everything in it, will be permanently deleted.`, `Теку «${skill}» з усім умістом буде видалено назавжди.`),
      confirmLabel: tr("Delete", "Видалити"),
    });
    if (!ok) return;
    await leave(skill, async () => {
      try {
        await api.deleteSkill(workspaceId, skill);
        // A switched off skill would stay in the list by its name.
        if (sessionOff.includes(skill)) await api.setSessionSkillDisabled(workspaceId, skill, false);
        if (configOff.includes(skill)) await api.setSkillDisabled(workspaceId, skill, false);
        notify("success", tr(`Deleted "${skill}".`, `«${skill}» видалено.`));
      } catch (e) {
        notify("error", `${tr("Could not delete", "Не вдалося видалити")} ${skill}: ${errorMessage(e)}`);
      }
      await Promise.all([refreshConfig(), load()]);
    });
  };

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
                placeholder="web-audit"
                aria-invalid={name !== "" && !validName}
                onChange={(e) => change({ name: e.target.value })}
              />
            </label>
            <label className="field">
              <span>{tr("Scope", "Де діє")}</span>
              <select
                className="select"
                value={draft.scope}
                onChange={(e) => change({ scope: e.target.value === "global" ? "global" : "project" })}
              >
                <option value="project">{tr("this project", "цей проєкт")}</option>
                <option value="global">{tr("everywhere", "усюди")}</option>
              </select>
            </label>
          </div>
          <label className="field">
            <span>{tr("Description", "Опис")}</span>
            <input
              className="input"
              value={draft.description}
              placeholder={tr("When Kemchyk should use this skill", "Коли Кемчику застосовувати цю навичку")}
              onChange={(e) => change({ description: e.target.value })}
            />
          </label>
          <label className="field">
            <span>{tr("Instructions (Markdown)", "Інструкції (Markdown)")}</span>
            <textarea
              className="textarea skill-body"
              value={draft.content}
              onChange={(e) => change({ content: e.target.value })}
            />
          </label>
          <button className="btn btn-primary" disabled={!validName || busy} onClick={save}>
            <Plus size={14} /> {busy ? tr("Saving...", "Зберігаю...") : tr("Save skill", "Зберегти навичку")}
          </button>
        </div>

        <div className="list">
          {skills === null && !error && <Loading />}
          {skills !== null && rows.length === 0 && (
            <EmptyState title={tr("No skills yet", "Навичок ще немає")}>{tr("Write one on the left.", "Напишіть першу ліворуч.")}</EmptyState>
          )}
          {groups.map(({ title, rows: group }) =>
            group.length === 0 ? null : (
              <section key={title} className="skill-group">
                <h2>{title}</h2>
                {group.map(({ name: skill, info, off: isOff }) => (
                  <div key={skill} className={`item ${isOff ? "is-off" : ""}`}>
                    <div className="min-0">
                      <div className="flex-row">
                        <strong>{skill}</strong>
                        {info?.author && <span className="pill">{`${tr("by", "від")} ${info.author}`}</span>}
                      </div>
                      <div className="muted small">{isOff ? tr("Disabled", "Вимкнено") : (info && skillText(skill, info.description)) || tr("Local skill", "Локальна навичка")}</div>
                    </div>
                    <div className="item-actions">
                      {info && (
                        <button className="icon-btn" title={tr("Open in the editor", "Відкрити в редакторі")} aria-label={`${tr("Open", "Відкрити")} ${skill}`} onClick={() => open(info)}>
                          <Eye size={14} />
                        </button>
                      )}
                      <Toggle label={`${tr("Enable", "Увімкнути")} ${skill}`} checked={!isOff} onChange={(on) => void toggle(skill, on)} />
                      {info && info.source !== "system" && (
                        <button
                          className="icon-btn is-danger"
                          title={tr("Delete", "Видалити")}
                          aria-label={`${tr("Delete", "Видалити")} ${skill}`}
                          onClick={() => remove(skill)}
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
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

type Tab = "skills" | "commands" | "agents";

/** What the user teaches Kemchyk: skills, commands and helpers. */
export const SkillsView: React.FC<ViewProps> = ({ active }) => {
  const [tab, setTab] = useState<Tab>("skills");
  const about: Record<Tab, string> = {
    skills: tr("Instructions Kemchyk loads when a task calls for them. Each one is a SKILL.md file.", "Інструкції, які Кемчик застосовує, коли цього потребує завдання. Кожна навичка — це файл SKILL.md."),
    commands: tr("Requests you repeat often. Call them in the chat with a slash.", "Запити, які ви часто повторюєте. Викликайте їх у чаті через скісну риску."),
    agents: tr("Helpers with instructions of their own. Kemchyk hands them parts of the work, or you call one with a slash.", "Помічники з власними інструкціями. Кемчик доручає їм частину роботи, або ви викликаєте їх через скісну риску."),
  };
  return (
    <>
      <ViewHeader
        title={tr("Skills", "Навички")}
        subtitle={about[tab]}
        actions={
          <Segmented<Tab>
            label={tr("What to show", "Що показати")}
            value={tab}
            options={[
              ["skills", tr("Skills", "Навички")],
              ["commands", tr("Commands", "Команди")],
              ["agents", tr("Helpers", "Помічники")],
            ]}
            onChange={setTab}
          />
        }
      />
      {/* All stay in place, so that a draft survives a look at another one. */}
      <div hidden={tab !== "skills"}>
        <SkillsTab active={active && tab === "skills"} />
      </div>
      <div hidden={tab !== "commands"}>
        <CommandsTab active={active && tab === "commands"} />
      </div>
      <div hidden={tab !== "agents"}>
        <AgentsTab active={active && tab === "agents"} />
      </div>
    </>
  );
};
