import React, { useEffect, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { tr } from "../lib/i18n";
import { modeOf, modes, planMode } from "../lib/modes";
import { useKremo } from "../state/KremoStore";

/** How much Kemchyk does without asking, next to the message field. */
export const ModePicker: React.FC = () => {
  const { config, agent, setWorkMode } = useKremo();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const now = agent?.main_agent === "plan" ? planMode() : modeOf(config?.options?.default_mode);

  useEffect(() => {
    if (!open) return;
    box.current?.querySelector<HTMLElement>('.menu-item[aria-checked="true"]')?.focus();
    const outside = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("pointerdown", outside);
    return () => window.removeEventListener("pointerdown", outside);
  }, [open]);

  const close = () => {
    setOpen(false);
    box.current?.querySelector<HTMLElement>(".chip")?.focus();
  };

  const move = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") close();
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const items = [...(box.current?.querySelectorAll<HTMLElement>(".menu-item") ?? [])];
    const at = items.indexOf(document.activeElement as HTMLElement);
    items.at((at + (e.key === "ArrowDown" ? 1 : at < 0 ? 0 : -1)) % items.length)?.focus();
  };

  return (
    <div className="picker" ref={box} onKeyDown={open ? move : undefined}>
      <button
        className={`chip mode-${now.id}`}
        aria-haspopup="menu"
        aria-expanded={open}
        title={now.hint}
        aria-label={`${tr("Mode", "Режим")}: ${now.name}`}
        onClick={() => setOpen((v) => !v)}
      >
        <now.Icon size={14} />
        <span>{now.name}</span>
        <ChevronDown size={13} />
      </button>
      {open && (
        <div className="menu menu-modes" role="menu" aria-label={tr("Mode", "Режим")}>
          {[planMode(), ...modes()].map(({ id, Icon, name, hint }) => (
            <button
              key={id}
              className="menu-item"
              role="menuitemradio"
              aria-checked={now.id === id}
              onClick={() => {
                close();
                if (now.id !== id) void setWorkMode(id);
              }}
            >
              <Icon size={15} />
              <span>
                <strong>{name}</strong>
                <small>{hint}</small>
              </span>
              {now.id === id && <Check size={14} />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
