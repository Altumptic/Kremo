import React, { useEffect, useRef, useState } from "react";
import { Scissors, Undo2 } from "lucide-react";
import { tr, uiLang } from "../lib/i18n";
import { useKremo } from "../state/KremoStore";

const RADIUS = 7;
const ROUND = 2 * Math.PI * RADIUS;

/** How full the model's memory of this chat is, and a way to free it. */
export const ContextMeter: React.FC<{ busy: boolean }> = ({ busy }) => {
  const { chat, sessionId, agent, compact } = useKremo();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const session = chat.sessions.find((s) => s.id === sessionId);
  const used = (session?.prompt_tokens ?? 0) + (session?.completion_tokens ?? 0);
  const room = agent?.model?.context_window ?? 0;

  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("pointerdown", outside);
    return () => window.removeEventListener("pointerdown", outside);
  }, [open]);

  if (!session || !chat.messages[sessionId]?.length) return null;
  const share = room ? Math.min(1, used / room) : 0;
  const percent = `${Math.round(share * 100)}%`;
  const number = (n: number) => n.toLocaleString(uiLang() === "uk" ? "uk-UA" : "en-US");
  const run = (undo: boolean) => {
    setOpen(false);
    void compact(undo);
  };

  return (
    <div
      className="picker meter"
      ref={box}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !open) return;
        setOpen(false);
        box.current?.querySelector<HTMLElement>("button")?.focus();
      }}
    >
      <button
        className={`icon-btn ${share > 0.8 ? "is-full" : ""}`}
        aria-haspopup="true"
        aria-expanded={open}
        title={`${tr("Context used", "Зайнято контексту")}: ${percent}`}
        aria-label={`${tr("Context used", "Зайнято контексту")}: ${percent}`}
        onClick={() => setOpen((v) => !v)}
      >
        <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
          <circle cx="9" cy="9" r={RADIUS} />
          <circle cx="9" cy="9" r={RADIUS} strokeDasharray={`${share * ROUND} ${ROUND}`} transform="rotate(-90 9 9)" />
        </svg>
      </button>
      {open && (
        <div className="menu">
          <div className="meter-text">
            <strong>{tr(`${percent} of the context is used`, `Зайнято ${percent} контексту`)}</strong>
            {room > 0 && <p>{tr(`${number(used)} of ${number(room)} tokens.`, `${number(used)} із ${number(room)} токенів.`)}</p>}
            <p>
              {tr(
                "Compacting turns the older part of the chat into a summary. Kremo does it by itself when the room runs out.",
                "Стискання перетворює старішу частину чату на підсумок. Коли місця бракує, Kremo робить це сам.",
              )}
            </p>
          </div>
          <button className="menu-item" disabled={busy} onClick={() => run(false)}>
            <span>{tr("Compact the chat", "Стиснути чат")}</span>
            <Scissors size={14} />
          </button>
          {session.summary_message_id && (
            <button className="menu-item" disabled={busy} onClick={() => run(true)}>
              <span>{tr("Bring back the full chat", "Повернути повний чат")}</span>
              <Undo2 size={14} />
            </button>
          )}
        </div>
      )}
    </div>
  );
};
