// The choice of the Strata level, next to the model.
import React, { useEffect, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { tr } from "../lib/i18n";
import { STRATA, strataHint, strataLimit, strataModel, strataName, strataNow, strataNumber } from "../lib/strata";
import type { StrataLevel } from "../lib/types";
import { useIskro } from "../state/IskroStore";

/** Four layers of ground, filled up to the level. */
export const StrataMark: React.FC<{ level?: StrataLevel; size?: number }> = ({ level, size = 16 }) => {
  const filled = level ? STRATA.indexOf(level) + 1 : 0;
  return (
    <svg className="strata-mark" width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
      {["M1 12.5h14l-1.2 2.5H2.2z", "M2.4 9h11.2l1 2.3H1.4z", "M4 5.5h8l1.1 2.3H2.9z", "M8 1l3.4 3.3H4.6z"].map((d, i) => (
        <path key={d} d={d} className={i < filled ? "is-filled" : ""} />
      ))}
    </svg>
  );
};

export const StrataPicker: React.FC = () => {
  const { config, strata, setOption } = useIskro();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const now = strataNow(strata);

  useEffect(() => {
    if (!open) return;
    box.current?.querySelector<HTMLElement>('.menu-item[aria-checked="true"]')?.focus();
    const outside = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("pointerdown", outside);
    return () => window.removeEventListener("pointerdown", outside);
  }, [open]);

  if (!strata) return null;

  const close = () => {
    setOpen(false);
    box.current?.querySelector<HTMLElement>(".chip")?.focus();
  };
  const choose = (level: StrataLevel | "off") => {
    close();
    if ((now?.level ?? "off") !== level) void setOption("strata", level);
  };
  const move = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") close();
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const items = [...(box.current?.querySelectorAll<HTMLElement>(".menu-item") ?? [])];
    const at = items.indexOf(document.activeElement as HTMLElement);
    items.at((at + (e.key === "ArrowDown" ? 1 : at < 0 ? 0 : -1)) % items.length)?.focus();
  };
  const title = tr("Strata level", "Рівень Strata");

  return (
    <div className="picker picker-strata" ref={box} onKeyDown={open ? move : undefined}>
      <button
        className="chip"
        aria-haspopup="menu"
        aria-expanded={open}
        title={now ? `${title}. ${strataHint(now.level)}` : title}
        aria-label={`${title}: ${now ? strataName(now.level) : tr("none", "без рівня")}`}
        onClick={() => setOpen((v) => !v)}
      >
        <StrataMark level={now?.level} size={14} />
        <span>{now ? strataName(now.level) : "Strata"}</span>
        <ChevronDown size={13} />
      </button>
      {open && (
        <div className="menu menu-strata" role="menu" aria-label={title}>
          {/* The heaviest lies on top, as it does in the ground. */}
          {[...strata.levels].reverse().map((info) => {
            const { name, effort } = strataModel(config, info);
            const on = now?.level === info.level;
            return (
              <button key={info.level} className="menu-item" role="menuitemradio" aria-checked={on} onClick={() => choose(info.level)}>
                <StrataMark level={info.level} size={22} />
                <span>
                  <strong>
                    {strataName(info.level)} <em>{strataNumber(info.level)}</em>
                  </strong>
                  <small>{strataHint(info.level)}</small>
                  <small className={info.unavailable ? "is-warning" : "strata-runs"}>
                    {info.unavailable
                      ? tr(`The model of this level is not available, ${name} stands in`, `Модель цього рівня недоступна, замість неї ${name}`)
                      : [name, effort && tr(`reasoning: ${effort}`, `міркування: ${effort}`), strataLimit(info)].filter(Boolean).join(", ")}
                  </small>
                </span>
                {on && <Check size={14} />}
              </button>
            );
          })}
          <hr />
          <button className="menu-item" role="menuitemradio" aria-checked={!now} onClick={() => choose("off")}>
            <StrataMark size={22} />
            <span>
              <strong>{tr("No level", "Без рівня")}</strong>
              <small>{tr("The chat's model with its own settings and every tool.", "Модель чату з її власними налаштуваннями та всі інструменти.")}</small>
            </span>
            {!now && <Check size={14} />}
          </button>
        </div>
      )}
    </div>
  );
};
