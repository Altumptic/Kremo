import React, { useCallback, useEffect, useRef, useState } from "react";
import { Hand, Keyboard, Plus, SquareTerminal, X } from "lucide-react";
import { EmptyState, Loading } from "../components/common";
import { api, ApiError } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { agentName, tr } from "../lib/i18n";
import { baseName } from "../lib/time";
import { terminalKey, type TerminalKey } from "../lib/terminalKeys";
import type { TerminalInfo, TerminalScreen, TerminalSpan } from "../lib/types";
import { useKremo } from "../state/KremoStore";
import { useUi } from "../state/ui";

/** The 16 ANSI colors come from the theme, the rest of 256 are fixed. */
function color(c: string | undefined): string | undefined {
  if (!c) return undefined;
  if (c.startsWith("#")) return c;
  const n = Number(c);
  if (n < 16) return `var(--ansi-${n})`;
  if (n >= 232) {
    const v = 8 + (n - 232) * 10;
    return `rgb(${v} ${v} ${v})`;
  }
  const step = (i: number) => (i ? 55 + i * 40 : 0);
  const i = n - 16;
  return `rgb(${step(Math.floor(i / 36))} ${step(Math.floor(i / 6) % 6)} ${step(i % 6)})`;
}

function look(s: TerminalSpan): React.CSSProperties {
  let fg = color(s.fg);
  let bg = color(s.bg);
  if (s.reverse) [fg, bg] = [bg ?? "var(--bg)", fg ?? "var(--fg)"];
  const lines = [s.underline && "underline", s.strikethrough && "line-through"].filter(Boolean);
  return {
    color: fg,
    background: bg,
    fontWeight: s.bold ? 700 : undefined,
    fontStyle: s.italic ? "italic" : undefined,
    opacity: s.faint ? 0.65 : undefined,
    textDecoration: lines.length ? lines.join(" ") : undefined,
  };
}

const Line = React.memo<{ json: string }>(({ json }) => (
  <div className="term-line">
    {(JSON.parse(json) as TerminalSpan[]).map((s, i) => (
      <span key={i} style={look(s)}>
        {s.text}
      </span>
    ))}
  </div>
));

/** Shows one terminal and types into it while the person has its keyboard. */
const Screen: React.FC<{ id: string; active: boolean; onGone: () => void; onInfo: (t: TerminalInfo) => void }> = ({
  id,
  active,
  onGone,
  onInfo,
}) => {
  const { workspaceId } = useKremo();
  const { notify } = useUi();
  const [screen, setScreen] = useState<TerminalScreen | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const ruler = useRef<HTMLSpanElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const [cell, setCell] = useState({ w: 7.5, h: 17 });
  const latest = useRef({ onGone, onInfo });
  latest.current = { onGone, onInfo };

  useEffect(() => {
    if (!active) return;
    let over = false;
    const follow = async () => {
      let version = 0;
      let failed = 0;
      while (!over) {
        try {
          const next = await api.terminalScreen(workspaceId, id, version);
          if (over) return;
          failed = 0;
          if (next.version !== version) {
            version = next.version;
            setScreen(next);
            latest.current.onInfo(next.terminal);
          }
          // Only the last picture is left to show.
          if (next.terminal.exited) return;
        } catch (e) {
          if (over) return;
          if ((e instanceof ApiError && e.status === 404) || ++failed > 5) {
            latest.current.onGone();
            return;
          }
          await new Promise((r) => setTimeout(r, 500));
        }
      }
    };
    void follow();
    return () => {
      over = true;
    };
  }, [active, workspaceId, id]);

  // The program is told how many cells fit.
  useEffect(() => {
    const el = box.current;
    if (!active || !el) return;
    let timer = 0;
    let last = "";
    const fit = () => {
      const r = ruler.current?.getBoundingClientRect();
      if (!r?.width || !el.clientWidth) return;
      // The ruler and the box are measured alike, at any text size.
      const outer = el.getBoundingClientRect();
      const w = r.width / 10;
      setCell((c) => (c.w === w && c.h === r.height ? c : { w, h: r.height }));
      const cols = Math.min(500, Math.max(20, Math.floor((outer.width - 20) / w)));
      const rows = Math.min(200, Math.max(5, Math.floor((outer.height - 16) / r.height)));
      if (last === `${cols}x${rows}`) return;
      last = `${cols}x${rows}`;
      void api.resizeTerminal(workspaceId, id, cols, rows).catch(() => undefined);
    };
    const seen = new ResizeObserver(() => {
      clearTimeout(timer);
      timer = window.setTimeout(fit, 80);
    });
    seen.observe(el);
    return () => {
      clearTimeout(timer);
      seen.disconnect();
    };
  }, [active, workspaceId, id]);

  // One request at a time, so that keys arrive in the order they were hit.
  const queue = useRef<(TerminalKey & { paste?: boolean })[]>([]);
  const sending = useRef(false);
  const type = useCallback(
    async (key: TerminalKey & { paste?: boolean }) => {
      queue.current.push(key);
      if (sending.current) return;
      sending.current = true;
      try {
        while (queue.current.length) {
          const first = queue.current.shift()!;
          if ("key" in first) {
            const keys = [first.key];
            while (queue.current[0] && "key" in queue.current[0]) keys.push((queue.current.shift() as { key: string }).key);
            await api.terminalInput(workspaceId, id, { keys });
          } else {
            let { text } = first;
            while (!first.paste && queue.current[0] && "text" in queue.current[0] && !queue.current[0].paste) {
              text += (queue.current.shift() as { text: string }).text;
            }
            await api.terminalInput(workspaceId, id, { text, paste: first.paste });
          }
        }
      } catch (e) {
        queue.current = [];
        notify("error", errorMessage(e));
      } finally {
        sending.current = false;
      }
    },
    [workspaceId, id, notify],
  );

  const t = screen?.terminal;
  const mine = Boolean(t?.user_controlled && !t.exited);
  useEffect(() => {
    if (active && mine) input.current?.focus();
  }, [active, mine]);

  /** What the field collected: typed, composed or picked from a panel. */
  const flush = () => {
    const field = input.current;
    if (!field?.value) return;
    void type({ text: field.value });
    field.value = "";
  };

  return (
    <div
      ref={box}
      className="term"
      tabIndex={-1}
      onMouseUp={() => {
        // A drag selects text to copy, a click goes on typing.
        if (!String(getSelection())) input.current?.focus();
      }}
      onKeyDown={(e) => {
        if (!mine) return;
        const native = e.nativeEvent;
        const ctrl = e.ctrlKey && !e.altKey;
        // These stay with the app, and copying and pasting with the browser.
        if (ctrl && !e.shiftKey && (e.code === "KeyL" || e.code === "KeyJ")) return;
        if (ctrl && e.code === "KeyV") return;
        if (ctrl && e.code === "KeyC" && (e.shiftKey || String(getSelection()))) return;
        const key = terminalKey({
          key: e.key,
          code: e.code,
          ctrlKey: e.ctrlKey,
          altKey: e.altKey,
          shiftKey: e.shiftKey,
          metaKey: e.metaKey,
          altGraph: native.getModifierState("AltGraph"),
        });
        if (!key || native.isComposing) return;
        native.stopPropagation();
        if ("text" in key) {
          // The field takes it, wherever the focus was.
          input.current?.focus();
          return;
        }
        e.preventDefault();
        flush();
        void type(key);
      }}
      onPaste={(e) => {
        const text = e.clipboardData.getData("text");
        if (!mine || !text) return;
        e.preventDefault();
        void type({ text, paste: true });
      }}
    >
      <textarea
        ref={input}
        className="term-input"
        readOnly={!mine}
        aria-label={tr("Terminal", "Термінал")}
        autoCapitalize="off"
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        style={{ transform: `translate(${(screen?.cursor.x ?? 0) * cell.w}px, ${(screen?.cursor.y ?? 0) * cell.h}px)`, height: cell.h }}
        onInput={(e) => {
          if (!(e.nativeEvent as InputEvent).isComposing) flush();
        }}
        onCompositionEnd={flush}
      />
      <span ref={ruler} className="term-ruler" aria-hidden="true">
        0000000000
      </span>
      {screen?.lines.map((line, y) => <Line key={y} json={JSON.stringify(line)} />)}
      {screen && !screen.cursor.hidden && !screen.terminal.exited && (
        <i
          className={`term-cursor ${mine ? "" : "is-away"}`}
          style={{
            width: cell.w,
            height: cell.h,
            transform: `translate(${screen.cursor.x * cell.w}px, ${screen.cursor.y * cell.h}px)`,
          }}
        />
      )}
    </div>
  );
};

/** A short name for a terminal in the list of them. */
const nameOf = (t: TerminalInfo) =>
  t.user_opened ? baseName(t.title || t.command || "") || tr("Terminal", "Термінал") : `${agentName()}: ${t.title || t.command}`;

export const Terminal: React.FC<{ active: boolean }> = ({ active }) => {
  const { workspaceId } = useKremo();
  const { notify } = useUi();
  const [list, setList] = useState<TerminalInfo[]>([]);
  const [chosen, setChosen] = useState("");
  const [opening, setOpening] = useState(false);
  const [problem, setProblem] = useState("");
  const starting = useRef(false);
  const current = list.find((t) => t.id === chosen) ?? null;

  const keep = useCallback(
    (t: TerminalInfo) => setList((l) => (l.some((x) => x.id === t.id) ? l.map((x) => (x.id === t.id ? t : x)) : [...l, t])),
    [],
  );

  const open = useCallback(async () => {
    if (starting.current || !workspaceId) return;
    starting.current = true;
    setOpening(true);
    setProblem("");
    try {
      const t = await api.openTerminal(workspaceId, 80, 24);
      // The ones that ended make room.
      setList((l) => [...l.filter((x) => !x.exited), t]);
      setChosen(t.id);
    } catch (e) {
      setProblem(errorMessage(e));
    } finally {
      starting.current = false;
      setOpening(false);
    }
  }, [workspaceId]);

  // Another folder has terminals of its own.
  useEffect(() => {
    setList([]);
    setChosen("");
  }, [workspaceId]);

  // A shell is there as soon as someone looks. Those that Kemchyk opens show
  // up by themselves.
  const state = useRef({ list, chosen });
  state.current = { list, chosen };
  useEffect(() => {
    if (!active || !workspaceId) return;
    let over = false;
    const look = async (first: boolean) => {
      const found = await api.listTerminals(workspaceId).catch(() => null);
      if (over || !found) return;
      const live = found.filter((t) => !t.exited);
      const { list: old, chosen: id } = state.current;
      const fresh = live.filter((t) => !old.some((o) => o.id === t.id));
      // The one that ended stays until the person leaves it.
      const ended = old.filter((t) => t.id === id && !live.some((l) => l.id === t.id));
      setList([...ended, ...live]);
      const his = fresh.find((t) => !t.user_opened);
      if (his) setChosen(his.id);
      else if (!live.some((t) => t.id === id)) {
        if (first && live.length) setChosen(live[live.length - 1].id);
        else if (first) void open();
      }
    };
    void look(true);
    const timer = setInterval(() => document.hidden || void look(false), 3000);
    return () => {
      over = true;
      clearInterval(timer);
    };
  }, [active, workspaceId, open]);

  const control = async (action: "agent" | "user") => {
    if (!current) return;
    try {
      await api.controlTerminal(workspaceId, current.id, action);
    } catch (e) {
      notify("error", errorMessage(e));
    }
  };

  const close = (t: TerminalInfo) => {
    const left = list.filter((x) => x.id !== t.id);
    setList(left);
    if (t.id === chosen) setChosen(left[left.length - 1]?.id ?? "");
    if (!t.exited) void api.controlTerminal(workspaceId, t.id, "kill").catch((e) => notify("error", errorMessage(e)));
  };

  if (!current) {
    return opening ? (
      <Loading />
    ) : (
      <EmptyState title={problem ? tr("Could not open a terminal", "Не вдалося відкрити термінал") : tr("Your shell, next to the chat", "Ваш термінал поруч із чатом")}>
        {problem || tr("Kemchyk does not see what you type here. His own terminals show up here too.", "Кемчик не бачить, що ви тут пишете. Його термінали теж з’являться тут.")}
        <br />
        <button className="btn btn-primary panel-cta" disabled={!workspaceId} onClick={() => void open()}>
          <SquareTerminal size={14} /> {tr("New terminal", "Новий термінал")}
        </button>
      </EmptyState>
    );
  }

  const his = !current.user_opened;
  return (
    <>
      <div className="panel-bar strip">
        <div className="strip-tabs" role="tablist" aria-label={tr("Terminals", "Термінали")}>
          {list.map((t) => (
            <span key={t.id} className={`strip-tab ${t.id === chosen ? "active" : ""}`}>
              <button role="tab" aria-selected={t.id === chosen} title={t.title || t.command || t.working_dir} onClick={() => setChosen(t.id)}>
                <span className="one-line">{nameOf(t)}</span>
                {t.exited && <small>({t.exit_code})</small>}
              </button>
              <button
                className="strip-close"
                title={t.exited ? tr("Close", "Закрити") : tr("End it", "Завершити")}
                aria-label={`${t.exited ? tr("Close", "Закрити") : tr("End the terminal", "Завершити термінал")}: ${nameOf(t)}`}
                onClick={() => close(t)}
              >
                <X size={12} />
              </button>
            </span>
          ))}
        </div>
        <button className="icon-btn icon-btn-sm" disabled={opening} title={tr("New terminal", "Новий термінал")} aria-label={tr("New terminal", "Новий термінал")} onClick={() => void open()}>
          <Plus size={14} />
        </button>
      </div>
      {!current.exited && (his || !current.user_controlled) && (
        <div className="panel-bar">
          <span className="bar-path" title={current.command}>
            <bdi>{current.command}</bdi>
          </span>
          {!current.user_controlled ? (
            <button className="btn btn-sm" onClick={() => void control("user")}>
              <Keyboard size={13} /> {tr("Take the keyboard", "Керувати вручну")}
            </button>
          ) : (
            <button className="btn btn-sm" onClick={() => void control("agent")}>
              <Hand size={13} /> {tr(`Back to ${agentName()}`, "Повернути Кемчику")}
            </button>
          )}
        </div>
      )}
      <Screen key={current.id} id={current.id} active={active} onInfo={keep} onGone={() => setList((l) => l.filter((t) => t.id !== current.id))} />
    </>
  );
};
