import React, { useCallback, useEffect, useState } from "react";
import { BookOpen, Eye, Plus, Trash2 } from "lucide-react";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { decodeBase64Utf8, NAME_PATTERN, parseSkillFile } from "../lib/forms";
import { loadState, updateState, type SkillDraft } from "../lib/storage";
import type { SkillInfo } from "../lib/types";
import { useKremo } from "../state/KremoStore";
import { useUi } from "../state/ui";
import { EmptyState, ErrorNotice, Loading, Toggle, ViewHeader } from "../components/common";

const BLANK: SkillDraft = {
  name: "",
  description: "",
  content: "# Instructions\n\nDescribe the workflow for this agent profile or skill.",
  scope: "project",
};

interface Row {
  name: string;
  info?: SkillInfo;
  off: boolean;
}

export const SkillsView: React.FC<{ active: boolean }> = ({ active }) => {
  const { workspaceId, config, skillsTick, refreshConfig } = useKremo();
  const { notify, confirm } = useUi();
  const [draft, setDraft] = useState<SkillDraft>(() => loadState().skillDraft ?? BLANK);
  const [skills, setSkills] = useState<SkillInfo[] | null>(null);
  const [sessionOff, setSessionOff] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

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
      setError(`Could not list skills: ${errorMessage(e)}`);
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
    .sort()
    .map((name) => ({ name, info: byName.get(name), off: off.has(name) }));

  const name = draft.name.trim().toLowerCase();
  const validName = NAME_PATTERN.test(name);

  const save = async () => {
    if (byName.has(name)) {
      const ok = await confirm({
        title: "Overwrite skill?",
        body: `A skill named "${name}" already exists. Saving writes SKILL.md in the ${draft.scope} scope.`,
        confirmLabel: "Save",
      });
      if (!ok) return;
    }
    setBusy(true);
    try {
      await api.saveSkill(workspaceId, { ...draft, name });
      notify("success", `Saved skill "${name}".`);
      setDraft(BLANK);
      updateState(() => ({ skillDraft: null }));
      await load();
    } catch (e) {
      notify("error", `Could not save the skill: ${errorMessage(e)}`);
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
          title: "Replace your draft?",
          body: `The unsaved draft "${draft.name}" will be replaced.`,
          confirmLabel: "Replace",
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
      notify("error", `Could not read the skill: ${errorMessage(e)}`);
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
      notify("error", `Could not change "${skill}": ${errorMessage(e)}`);
    }
    await Promise.all([refreshConfig(), load()]);
  };

  const remove = async (skill: string) => {
    const ok = await confirm({
      title: "Delete skill?",
      body: `The folder of "${skill}", with everything in it, will be permanently deleted.`,
      confirmLabel: "Delete",
    });
    if (!ok) return;
    try {
      await api.deleteSkill(workspaceId, skill);
      notify("success", `Deleted "${skill}".`);
    } catch (e) {
      notify("error", `Could not delete "${skill}": ${errorMessage(e)}`);
    }
    await load();
  };

  return (
    <>
      <ViewHeader
        icon={<BookOpen size={17} />}
        title="Agents & Local Skills (.md)"
        subtitle="Create, load and toggle SKILL.md profiles for specialized coding and security tasks."
      />
      {error && <ErrorNotice message={error} onRetry={() => void load()} />}
      <div className="split-2 scroll-area">
        <div className="card card-accent gap-3">
          <div className="form-grid">
            <label className="field">
              <span>Skill name (slug)</span>
              <input
                className="input"
                value={draft.name}
                placeholder="web-audit"
                aria-invalid={name !== "" && !validName}
                onChange={(e) => change({ name: e.target.value })}
              />
            </label>
            <label className="field">
              <span>Scope</span>
              <select
                className="select"
                value={draft.scope}
                onChange={(e) => change({ scope: e.target.value === "global" ? "global" : "project" })}
              >
                <option value="project">project</option>
                <option value="global">global</option>
              </select>
            </label>
          </div>
          <label className="field">
            <span>Description</span>
            <input
              className="input"
              value={draft.description}
              placeholder="When the agent should activate this skill"
              onChange={(e) => change({ description: e.target.value })}
            />
          </label>
          <label className="field">
            <span>Markdown body (SKILL.md)</span>
            <textarea
              className="textarea skill-body"
              value={draft.content}
              onChange={(e) => change({ content: e.target.value })}
            />
          </label>
          <button className="btn btn-primary" disabled={!validName || busy} onClick={save}>
            <Plus size={14} /> {busy ? "Saving..." : "Save SKILL.md"}
          </button>
        </div>

        <div className="gap-2">
          {skills === null && !error && <Loading />}
          {skills !== null && rows.length === 0 && (
            <EmptyState title="No skills yet">Write one on the left.</EmptyState>
          )}
          {rows.map(({ name: skill, info, off: isOff }) => (
            <div key={skill} className={`card flex-between item-card ${isOff ? "is-off" : ""}`}>
              <div className="min-0">
                <div className="flex-row">
                  <strong className="mono">{skill}</strong>
                  {info?.source && <span className="pill">{info.source === "system" ? "builtin" : info.source}</span>}
                </div>
                <div className="muted small">{isOff ? "Disabled" : info?.description || "Local skill"}</div>
              </div>
              <div className="flex-row">
                {info && (
                  <button className="btn btn-sm" title="Load into editor" aria-label={`Load ${skill}`} onClick={() => open(info)}>
                    <Eye size={12} />
                  </button>
                )}
                <Toggle label={`Enable ${skill}`} checked={!isOff} onChange={(on) => void toggle(skill, on)} />
                {info && info.source !== "system" && (
                  <button
                    className="btn btn-sm btn-danger"
                    title="Delete"
                    aria-label={`Delete ${skill}`}
                    onClick={() => remove(skill)}
                  >
                    <Trash2 size={12} />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </>
  );
};
