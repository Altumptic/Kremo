import React, { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Cpu } from "lucide-react";
import type { Tab } from "../lib/storage";
import { useKremo } from "../state/KremoStore";
import { tr } from "../lib/i18n";
import { modelName } from "../lib/models";
import { effortOf } from "../lib/effort";
import { Segmented } from "./common";

/** Drawing thousands of models at once is slow, and nobody reads them. */
const SHOWN = 150;

export const ModelPicker: React.FC<{ go: (tab: Tab) => void }> = ({ go }) => {
  const { config, agent, activeModel, setModel, setEffort } = useKremo();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    const outside = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("pointerdown", outside);
    return () => window.removeEventListener("pointerdown", outside);
  }, [open]);

  const all = Object.entries(config?.providers ?? {})
    .filter(([, p]) => !p.disable && p.models?.length)
    .map(([id, p]) => ({ id, name: p.name || id, models: p.models ?? [] }));
  const total = all.reduce((n, p) => n + p.models.length, 0);
  const wanted = query.trim().toLowerCase();
  const groups = all
    .map((p) => ({
      ...p,
      models: p.models.filter((m) => `${p.name} ${m.id} ${m.name ?? ""}`.toLowerCase().includes(wanted)),
    }))
    .filter((p) => p.models.length);
  const matches = groups.reduce((n, p) => n + p.models.length, 0);
  /** The rest of a long list shows up once the search narrows it. */
  let room = SHOWN;
  const slash = activeModel.indexOf("/");
  const label = modelName(config, activeModel.slice(0, Math.max(0, slash)), activeModel.slice(slash + 1));
  const effort = activeModel ? effortOf(agent?.model, agent?.model_cfg) : null;
  const level = effort?.options.find(([id]) => id === effort.now)?.[1];

  const move = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      setOpen(false);
      box.current?.querySelector<HTMLElement>(".chip")?.focus();
    }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const items = [...(box.current?.querySelectorAll<HTMLElement>(".menu-item") ?? [])];
    const at = items.indexOf(document.activeElement as HTMLElement);
    items.at((at + (e.key === "ArrowDown" ? 1 : at < 0 ? 0 : -1)) % items.length)?.focus();
  };

  return (
    <div className="picker" ref={box} onKeyDown={open ? move : undefined}>
      <button
        className="chip"
        aria-haspopup="true"
        aria-expanded={open}
        onClick={() => (total ? setOpen((v) => !v) : go("providers"))}
      >
        <Cpu size={14} />
        <span>{label || (total ? tr("Choose a model", "Вибрати модель") : tr("Add a provider", "Додати провайдера"))}</span>
        {level && <em title={tr("Reasoning effort", "Глибина міркувань")}>{level}</em>}
        {total > 0 && <ChevronDown size={13} />}
      </button>
      {open && (
        <div className="menu menu-models">
          {total > 8 && (
            <input
              autoFocus
              className="input"
              aria-label={tr("Filter models", "Знайти модель")}
              placeholder={tr("Filter models", "Знайти модель")}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          )}
          <div className="menu-scroll">
            {groups.map((p) => {
              const models = p.models.slice(0, room);
              room -= models.length;
              return models.length === 0 ? null : (
              <div key={p.id} role="group" aria-label={p.name}>
                <div className="menu-title">{p.name}</div>
                {models.map((m) => {
                  const on = activeModel === `${p.id}/${m.id}`;
                  return (
                    <button
                      key={m.id}
                      className="menu-item"
                      aria-pressed={on}
                      onClick={() => {
                        setOpen(false);
                        if (!on) void setModel({ provider: p.id, model: m.id });
                      }}
                    >
                      <span>{m.name || m.id}</span>
                      {on && <Check size={14} />}
                    </button>
                  );
                })}
              </div>
              );
            })}
            {matches > SHOWN && (
              <div className="menu-title">{tr(`${matches - SHOWN} more. Type to find one.`, `Ще ${matches - SHOWN}. Почніть писати назву.`)}</div>
            )}
            {groups.length === 0 && <div className="menu-title">{tr("No model matches.", "Такої моделі немає.")}</div>}
          </div>
          {effort && (
            <div className="menu-effort">
              <div className="menu-title">{tr("Reasoning effort", "Глибина міркувань")}</div>
              <Segmented
                label={tr("Reasoning effort", "Глибина міркувань")}
                value={effort.now}
                options={effort.options}
                onChange={(id) => void setEffort(effort.pick(id))}
              />
            </div>
          )}
          <button className="menu-item menu-foot" onClick={() => go("providers")}>
            {tr("Manage providers", "Керувати провайдерами")}
          </button>
        </div>
      )}
    </div>
  );
};
