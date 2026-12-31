import React, { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, AtSign, RotateCw, X } from "lucide-react";
import { EmptyState } from "../components/common";
import { toAddress } from "../lib/address";
import * as bridge from "../lib/bridge";
import { errorMessage } from "../lib/errors";
import { tr } from "../lib/i18n";
import { mention } from "../lib/mention";
import { useUi } from "../state/ui";

/** The box in window pixels. Text size zooms the page, so undo that. */
function boundsOf(el: Element): bridge.Bounds {
  const scale = window.innerWidth / document.documentElement.getBoundingClientRect().width || 1;
  const r = el.getBoundingClientRect();
  return {
    x: Math.round(r.x * scale),
    y: Math.round(r.y * scale),
    width: Math.round(r.width * scale),
    height: Math.round(r.height * scale),
  };
}

/** The page lies over everything, so it steps aside for dialogs and drags. */
const covered = () =>
  Boolean(document.querySelector("dialog[open], .intro")) || "resizing" in document.documentElement.dataset;

/**
 * A real browser: the shell draws a webview of its own over this box. target
 * is what to open next, and carries a number so that it can repeat.
 */
export const Browser: React.FC<{ active: boolean; target: { url: string; n: number } | null }> = ({ active, target }) => {
  const { notify } = useUi();
  const [text, setText] = useState("");
  const [page, setPage] = useState<{ url: string; loading: boolean } | null>(null);
  const [title, setTitle] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const typing = useRef(false);

  useEffect(() => {
    const pages = bridge.subscribe<{ url: string; loading: boolean }>("kremo-browser", (p) => {
      setPage((old) => (old ? p : old));
      if (!typing.current) setText(p.url);
      if (p.loading) setTitle("");
    });
    const titles = bridge.subscribe<{ title: string }>("kremo-browser-title", (t) => setTitle(t.title));
    return () => {
      pages.dispose();
      titles.dispose();
      void bridge.browserGo("close").catch(() => undefined);
    };
  }, []);

  const open = (url: string) => {
    if (!box.current) return;
    setText(url);
    setPage({ url, loading: true });
    bridge.browserOpen(url, boundsOf(box.current)).catch((e) => {
      setPage(null);
      notify("error", `${tr("Could not open the page", "Не вдалося відкрити сторінку")}: ${errorMessage(e)}`);
    });
  };

  const openRef = useRef(open);
  openRef.current = open;
  useEffect(() => {
    if (target) openRef.current(target.url);
  }, [target]);

  // Follow the box, frame by frame while it moves.
  const shown = Boolean(page);
  useEffect(() => {
    if (!shown) return;
    let frame = 0;
    let last = "";
    const place = (bounds: bridge.Bounds | null) => {
      const key = JSON.stringify(bounds);
      if (key === last) return;
      last = key;
      void bridge.browserPlace(bounds).catch(() => undefined);
    };
    if (!active) {
      place(null);
      return;
    }
    const tick = () => {
      const el = box.current;
      place(el && el.clientWidth > 0 && !covered() ? boundsOf(el) : null);
      frame = requestAnimationFrame(tick);
    };
    tick();
    return () => {
      cancelAnimationFrame(frame);
      place(null);
    };
  }, [active, shown]);

  const go = (action: "back" | "forward" | "reload" | "close") =>
    void bridge.browserGo(action).catch((e) => notify("error", errorMessage(e)));

  return (
    <>
      <form
        className="panel-bar"
        onSubmit={(e) => {
          e.preventDefault();
          if (!text.trim()) return;
          typing.current = false;
          open(toAddress(text));
        }}
      >
        <button type="button" className="icon-btn icon-btn-sm" disabled={!page} aria-label={tr("Back", "Назад")} title={tr("Back", "Назад")} onClick={() => go("back")}>
          <ArrowLeft size={14} />
        </button>
        <button type="button" className="icon-btn icon-btn-sm" disabled={!page} aria-label={tr("Forward", "Вперед")} title={tr("Forward", "Вперед")} onClick={() => go("forward")}>
          <ArrowRight size={14} />
        </button>
        <button type="button" className="icon-btn icon-btn-sm" disabled={!page} aria-label={tr("Reload", "Оновити")} title={tr("Reload", "Оновити")} onClick={() => go("reload")}>
          <RotateCw size={13} className={page?.loading ? "spin" : undefined} />
        </button>
        <input
          className="input"
          aria-label={tr("Address or search", "Адреса або пошук")}
          placeholder={tr("Address or search", "Адреса або пошук")}
          title={title || undefined}
          spellCheck={false}
          value={text}
          onFocus={(e) => {
            typing.current = true;
            e.target.select();
          }}
          onBlur={() => {
            typing.current = false;
          }}
          onChange={(e) => setText(e.target.value)}
        />
        {page && (
          <>
            <button type="button" className="icon-btn icon-btn-sm" title={tr("Mention in the chat", "Згадати в чаті")} aria-label={tr("Mention in the chat", "Згадати в чаті")} onClick={() => mention(page.url)}>
              <AtSign size={13} />
            </button>
            <button
              type="button"
              className="icon-btn icon-btn-sm"
              title={tr("Close the page", "Закрити сторінку")}
              aria-label={tr("Close the page", "Закрити сторінку")}
              onClick={() => {
                go("close");
                setPage(null);
                setText("");
                setTitle("");
              }}
            >
              <X size={14} />
            </button>
          </>
        )}
      </form>
      <div className="page" ref={box}>
        {!page && (
          <EmptyState title={tr("A browser next to the chat", "Браузер поруч із чатом")}>
            {tr("Open your site from localhost, docs, anything. Kemchyk sees a page only when you mention it.", "Відкрийте свій сайт на localhost, документацію чи будь-що інше. Кемчик бачить сторінку, лише коли ви її згадаєте.")}
          </EmptyState>
        )}
      </div>
    </>
  );
};
