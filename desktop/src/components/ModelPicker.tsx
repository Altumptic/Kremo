import React, { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Cpu } from "lucide-react";
import type { Tab } from "../lib/storage";
import { useKremo } from "../state/KremoStore";
import { tr } from "../lib/i18n";
import { hiddenModels, modelName } from "../lib/models";
import { effortOf } from "../lib/effort";
import { strataModel, strataName, strataNow } from "../lib/strata";
import { Segmented } from "./common";
import { LevelRow, OrchestratorRow, splitting, type Role } from "./OrchestratorRow";

/** Drawing thousands of models at once is slow, and nobody reads them. */
const SHOWN = 150;

export const ModelPicker: React.FC<{ go: (tab: Tab) => void }> = ({ go }) => {
  const { config, agent, activeModel, orchestrator, strata, setModel, setWorker, setLevelModel, setEffort } = useKremo();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [role, setRole] = useState<Role>("brain");
  const box = useRef<HTMLDivElement>(null);
  /** The level messages run at puts its model in the place of the chat's. */
  const layer = strataNow(strata);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    // The list opens on the model that answers.
    setRole(layer && `${layer.model.provider}/${layer.model.model}` !== activeModel ? "level" : "brain");
    const outside = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("pointerdown", outside);
    return () => window.removeEventListener("pointerdown", outside);
  }, [open]);

  const worker = orchestrator?.worker;
  /** What the list marks: the model of the role being chosen. */
  const target = role === "level" ? layer?.model : worker;
  const picked = role === "brain" ? activeModel : `${target?.provider}/${target?.model}`;
  const all = Object.entries(config?.providers ?? {})
    .filter(([, p]) => !p.disable && p.models?.length)
    .map(([id, p]) => ({ id, name: p.name || id, models: p.models ?? [] }));
  const hidden = hiddenModels(config);
  const total = all.reduce((n, p) => n + p.models.length, 0);
  const wanted = query.trim().toLowerCase();
  const groups = all
    .map((p) => ({
      ...p,
      models: p.models.filter((m) => `${p.name} ${m.id} ${m.name ?? ""}`.toLowerCase().includes(wanted) && (!hidden.has(`${p.id}/${m.id}`) || picked === `${p.id}/${m.id}`)),
    }))
    .filter((p) => p.models.length);
  const matches = groups.reduce((n, p) => n + p.models.length, 0);
  /** The rest of a long list shows up once the search narrows it. */
  let room = SHOWN;
  const slash = activeModel.indexOf("/");
  const runs = layer && strataModel(config, layer);
  const label = runs?.name || modelName(config, activeModel.slice(0, Math.max(0, slash)), activeModel.slice(slash + 1));
  const split = splitting(orchestrator) && worker;
  const effort = activeModel && !layer ? effortOf(agent?.model, agent?.model_cfg) : null;
  const level = runs ? runs.effort : effort?.options.find(([id]) => id === effort.now)?.[1];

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
        title={layer && tr(`The model ${strataName(layer.level)} runs on`, `Модель, на якій працює ${strataName(layer.level)}`)}
        onClick={() => (total ? setOpen((v) => !v) : go("providers"))}
      >
        <Cpu size={14} />
        <span>{label || (total ? tr("Choose a model", "Вибрати модель") : tr("Add a provider", "Додати провайдера"))}</span>
        {split && (
          <em className="chip-worker" title={tr("The worker of the orchestrator", "Виконавець оркестратора")}>
            + {modelName(config, split.provider, split.model)}
          </em>
        )}
        {level && !split && <em title={tr("Reasoning effort", "Глибина міркувань")}>{level}</em>}
        {total > 0 && <ChevronDown size={13} />}
      </button>
      {open && (
        <div className="menu menu-models">
          <OrchestratorRow role={role} onRole={setRole} brain={agent?.model_cfg?.model ? agent.model_cfg : config?.models?.large} />
          <LevelRow role={role} onRole={setRole} />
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
                  const on = picked === `${p.id}/${m.id}`;
                  return (
                    <button
                      key={m.id}
                      className="menu-item"
                      aria-pressed={on}
                      onClick={() => {
                        setOpen(false);
                        const model = { provider: p.id, model: m.id };
                        if (role === "worker") void setWorker(model);
                        else if (role === "level" && layer) void setLevelModel(layer.level, model);
                        else if (!on) void setModel(model);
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
            {groups.length === 0 && (
              <div className="menu-title">
                {wanted ? tr("No model matches.", "Такої моделі немає.") : tr("All models are hidden. Show some in the providers.", "Усі моделі сховано. Покажіть потрібні в провайдерах.")}
              </div>
            )}
          </div>
          {effort && role === "brain" && (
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
