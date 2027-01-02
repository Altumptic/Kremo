// The split of work between the chat's model and a cheaper one.
import React from "react";
import { cheaper } from "../lib/activity";
import { tr } from "../lib/i18n";
import { modelName } from "../lib/models";
import { strataModel, strataName, strataNow } from "../lib/strata";
import type { IskroConfig, Orchestrator, SelectedModel } from "../lib/types";
import { useIskro } from "../state/IskroStore";
import { Segmented, Toggle } from "./common";

export type Role = "brain" | "worker" | "level";

/** Whether the subagents run on a model of their own now. */
export const splitting = (o: Orchestrator | null): boolean => Boolean(o?.enabled && !o.problem);

const infoOf = (config: IskroConfig | null, m: SelectedModel | undefined) =>
  m && config?.providers?.[m.provider]?.models?.find((known) => known.id === m.model);

/** Says what the level does to the model and lets it have one of its own. */
export const LevelRow: React.FC<{ role: Role; onRole: (role: Role) => void }> = ({ role, onRole }) => {
  const { config, orchestrator, strata, setLevelModel } = useIskro();
  const level = strataNow(strata);
  if (!level) return null;
  const { name } = strataModel(config, level);
  return (
    <div className="split">
      <div className="split-head">
        <span>
          <strong>{strataName(level.level)}</strong>
          <small>
            {level.chosen
              ? tr(`Runs on its own model: ${name}`, `Працює на власній моделі: ${name}`)
              : level.level === "base"
                ? tr(`Runs on the light model: ${name}`, `Працює на легкій моделі: ${name}`)
                : tr(`Runs on the chat's model: ${name}`, `Працює на моделі чату: ${name}`)}
          </small>
        </span>
        {level.chosen && (
          <button
            className="btn btn-sm"
            onClick={(e) => {
              // The button goes away, and Escape has to reach the menu still.
              e.currentTarget.closest(".picker")?.querySelector<HTMLElement>(".chip")?.focus();
              void setLevelModel(level.level, null);
              onRole("brain");
            }}
          >
            {tr("Reset", "Скинути")}
          </button>
        )}
      </div>
      {/* With the orchestrator on, its row has the choice between all three. */}
      {!orchestrator?.enabled && (
        <Segmented
          label={tr("Which model to choose", "Яку модель вибрати")}
          value={role === "level" ? "level" : "brain"}
          options={[
            ["brain", tr("The chat's", "Модель чату")],
            ["level", tr(`For ${strataName(level.level)}`, `Для ${strataName(level.level)}`)],
          ]}
          onChange={(id) => onRole(id as Role)}
        />
      )}
    </div>
  );
};

/** Turns the orchestrator on and says which of the two models the list below is for. */
export const OrchestratorRow: React.FC<{ role: Role; onRole: (role: Role) => void; brain: SelectedModel | undefined }> = ({
  role,
  onRole,
  brain,
}) => {
  const { config, orchestrator, strata, setOption } = useIskro();
  if (!orchestrator) return null;
  const level = strataNow(strata);
  const { enabled, problem, worker } = orchestrator;
  const name = modelName(config, worker.provider, worker.model);
  const price = cheaper(infoOf(config, brain), infoOf(config, worker));
  const note = !enabled
    ? tr("The chat's model thinks, a cheaper one does the work.", "Модель чату думає, а дешевша робить роботу.")
    : problem === "same_model"
      ? tr("Both are the same model. Choose a cheaper worker.", "Обидві моделі однакові. Виберіть дешевшого виконавця.")
      : problem
        ? tr("The worker model is not available. Choose another one.", "Модель-виконавець недоступна. Виберіть іншу.")
        : `${tr("Worker", "Виконавець")}: ${name}${price ? `, ${price}` : ""}`;
  return (
    <div className="split">
      <div className="split-head">
        <span>
          <strong>{tr("Orchestrator", "Оркестратор")}</strong>
          <small className={enabled && problem ? "is-warning" : ""}>{note}</small>
        </span>
        <Toggle
          label={tr("Orchestrator", "Оркестратор")}
          checked={enabled}
          onChange={(on) => {
            void setOption("orchestrator", on);
            onRole(on ? "worker" : "brain");
          }}
        />
      </div>
      {enabled && (
        <Segmented
          label={tr("Which model to choose", "Яку модель вибрати")}
          value={role}
          options={[
            ["brain", tr("Brain", "Мозок")],
            ["worker", tr("Worker", "Виконавець")],
            ...(level ? [["level", tr(`For ${strataName(level.level)}`, `Для ${strataName(level.level)}`)] as [Role, string]] : []),
          ]}
          onChange={onRole}
        />
      )}
    </div>
  );
};
