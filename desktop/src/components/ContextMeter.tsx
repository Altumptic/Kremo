import React, { useEffect, useRef, useState } from "react";
import { Scissors, Undo2 } from "lucide-react";
import { money, short } from "../lib/activity";
import { api } from "../lib/api";
import { tr, uiLang } from "../lib/i18n";
import { modelName } from "../lib/models";
import type { ChatUsage, UsagePart } from "../lib/types";
import { useKremo } from "../state/KremoStore";

const RADIUS = 7;
const ROUND = 2 * Math.PI * RADIUS;

/** The chat itself first, then what it handed over. */
const order = (p: UsagePart) => ["chat", "helper", "service"].indexOf(p.kind ?? "chat");

/** How full the model's memory of this chat is, and a way to free it. */
export const ContextMeter: React.FC<{ busy: boolean }> = ({ busy }) => {
  const { chat, sessionId, agent, compact, workspaceId, config } = useKremo();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const session = chat.sessions.find((s) => s.id === sessionId);
  const used = (session?.prompt_tokens ?? 0) + (session?.completion_tokens ?? 0);
  const room = agent?.model?.context_window ?? 0;

  // The cost grows with every request, those of the helpers included.
  const [usage, setUsage] = useState<{ id: string; of: ChatUsage } | null>(null);
  const cost = session?.cost ?? 0;
  useEffect(() => {
    if (!workspaceId || !sessionId) return;
    let stale = false;
    api
      .chatUsage(workspaceId, sessionId)
      .then((of) => !stale && setUsage({ id: sessionId, of }))
      // The figures are a nicety, and the next request asks for them again.
      .catch(() => undefined);
    return () => {
      stale = true;
    };
  }, [workspaceId, sessionId, cost, busy]);
  const spent = usage?.id === sessionId ? usage.of : null;
  const saved = spent && spent.saved >= 0.01 ? money(spent.saved) : "";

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

  const part = (p: UsagePart) => (
    <div key={`${p.kind}/${p.provider}/${p.model}`}>
      <dt>
        {modelName(config, p.provider, p.model)}
        <small>
          {p.kind === "helper" ? tr("helpers", "помічники") : p.kind === "service" ? tr("titles and summaries", "назви й підсумки") : tr("the chat", "чат")}
        </small>
      </dt>
      <dd>
        {short(p.tokens)} <b>{money(p.cost)}</b>
      </dd>
    </div>
  );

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
      {saved && (
        <button className="meter-saved" onClick={() => setOpen((v) => !v)}>
          {tr(`saved ≈${saved}`, `заощаджено ≈${saved}`)}
        </button>
      )}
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
          {spent && (spent.parts?.length ?? 0) > 0 && (
            <div className="meter-text">
              <strong>{tr("Spent in this chat", "Витрачено в цьому чаті")}</strong>
              <dl>{[...(spent.parts ?? [])].sort((a, b) => order(a) - order(b)).map(part)}</dl>
              {saved && (
                <p>
                  {tr(
                    `The orchestrator saved about ${saved}: that much more the helpers would have cost on the chat's model.`,
                    `Оркестратор заощадив приблизно ${saved}: на стільки дорожче помічники обійшлися б на моделі чату.`,
                  )}
                </p>
              )}
            </div>
          )}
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
