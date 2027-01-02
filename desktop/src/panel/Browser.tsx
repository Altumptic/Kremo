import React, { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, AtSign, Cookie, Ellipsis, ExternalLink, Globe, LoaderCircle, Plus, RotateCw, X } from "lucide-react";
import { EmptyState } from "../components/common";
import { toAddress } from "../lib/address";
import * as bridge from "../lib/bridge";
import { errorMessage } from "../lib/errors";
import { tr } from "../lib/i18n";
import { mention } from "../lib/mention";
import { loadState, PAGES_MAX, panelOf, updateState, withPanel, type SavedPage } from "../lib/storage";
import { useUi } from "../state/ui";
import { CookieImport } from "./CookieImport";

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

/** The page lies over everything, so it steps aside for dialogs, menus and drags. */
const covered = () =>
  Boolean(document.querySelector("dialog[open], .intro, [data-over-page]")) || "resizing" in document.documentElement.dataset;

/** Pages that a reload of the window left behind are closed first. */
let ready: Promise<void> | null = null;
export const closeForgotten = () => (ready ??= bridge.browserReset().catch(() => undefined));

interface PageTab extends SavedPage {
  id: number;
  loading: boolean;
  /** Its page is open. One from the last time loads when it is looked at. */
  live: boolean;
}

const blank = (id: number): PageTab => ({ id, url: "", title: "", loading: false, live: false });

/**
 * A real browser with tabs: the shell draws a webview of each over this box.
 * target is what to open next, and carries a number so that it can repeat.
 */
export const Browser: React.FC<{
  /** Whose tabs these are. */
  project: string;
  active: boolean;
  target: { url: string; n: number } | null;
}> = ({ project, active, target }) => {
  const { notify, confirm } = useUi();
  const last = useRef(0);
  const next = () => ++last.current;
  const [{ tabs, at }, setState] = useState<{ tabs: PageTab[]; at: number }>(() => {
    const saved = panelOf(loadState(), project);
    const tabs = saved.pages.map((p) => ({ ...blank(next()), ...p }));
    if (!tabs.length) tabs.push(blank(next()));
    return { tabs, at: (tabs[saved.page] ?? tabs[0]).id };
  });
  const tab = tabs.find((t) => t.id === at) ?? tabs[0];
  const [text, setText] = useState(tab.url);
  const [menu, setMenu] = useState(false);
  const [cookies, setCookies] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const typing = useRef(false);
  const latest = useRef({ tabs, at });
  latest.current = { tabs, at };

  const patch = (id: number, change: Partial<PageTab>) =>
    setState((s) => ({ ...s, tabs: s.tabs.map((t) => (t.id === id ? { ...t, ...change } : t)) }));
  const fail = (e: unknown) => notify("error", errorMessage(e));

  /** Loads a page into a tab that is there. */
  const load = (id: number, url: string) => {
    if (!box.current) return;
    patch(id, { url, title: "", loading: true, live: true });
    const bounds = boundsOf(box.current);
    closeForgotten()
      .then(() => bridge.browserOpen(id, url, bounds))
      .catch((e) => {
        patch(id, { loading: false, live: false });
        notify("error", `${tr("Could not open the page", "Не вдалося відкрити сторінку")}: ${errorMessage(e)}`);
      });
  };

  /** Opens a page in a new tab, or in the empty one in front. */
  const open = (url: string) => {
    const { tabs, at } = latest.current;
    const known = tabs.find((t) => t.url === url);
    const empty = tabs.find((t) => t.id === at && !t.url);
    if (known) {
      setState((s) => ({ ...s, at: known.id }));
      return;
    }
    if (!empty && tabs.length >= PAGES_MAX) {
      notify("info", tr(`There are ${PAGES_MAX} tabs already. Close some first.`, `Уже відкрито ${PAGES_MAX} вкладок. Спершу закрийте зайві.`));
      return;
    }
    const id = empty?.id ?? next();
    // The next one may come before this is drawn.
    latest.current = { tabs: empty ? tabs : [...tabs, { ...blank(id), url }], at: id };
    setState((s) => ({ tabs: empty ? s.tabs : [...s.tabs, blank(id)], at: id }));
    load(id, url);
  };

  const close = (ids: number[]) => {
    for (const id of ids) void bridge.browserGo(id, "close").catch(() => undefined);
    setState((s) => {
      const index = s.tabs.findIndex((t) => t.id === s.at);
      let left = s.tabs.filter((t) => !ids.includes(t.id));
      if (!left.length) left = [blank(next())];
      const at = left.some((t) => t.id === s.at) ? s.at : left[Math.min(index, left.length - 1)].id;
      return { tabs: left, at };
    });
  };

  const openRef = useRef(open);
  openRef.current = open;
  useEffect(() => {
    const known = (id: number) => latest.current.tabs.some((t) => t.id === id);
    const subs = [
      bridge.subscribe<{ id: number; url: string; loading: boolean }>("kremo-browser", ({ id, url, loading }) => {
        if (known(id) && url !== "about:blank") patch(id, loading ? { url, loading, title: "" } : { url, loading });
      }),
      bridge.subscribe<{ id: number; title: string }>("kremo-browser-title", ({ id, title }) => patch(id, { title })),
      bridge.subscribe<{ id: number; url: string }>("kremo-browser-new", ({ id, url }) => known(id) && openRef.current(url)),
    ];
    return () => {
      subs.forEach((s) => s.dispose());
      ready = bridge.browserReset().catch(() => undefined);
    };
  }, []);

  useEffect(() => {
    if (target) openRef.current(target.url);
  }, [target]);

  // A tab from the last time loads once someone looks at it.
  useEffect(() => {
    if (active && tab.url && !tab.live) load(tab.id, tab.url);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, tab.id, tab.url, tab.live]);

  useEffect(() => {
    if (!typing.current) setText(tab.url);
  }, [tab.id, tab.url]);

  useEffect(() => {
    const pages = tabs.filter((t) => t.url);
    updateState((s) =>
      withPanel(s, project, {
        pages: pages.map(({ url, title }) => ({ url, title })),
        page: Math.max(0, pages.findIndex((t) => t.id === at)),
      }),
    );
  }, [project, tabs, at]);

  // Follow the box, frame by frame while it moves.
  const shown = tab.live ? tab.id : null;
  useEffect(() => {
    let frame = 0;
    let last = "";
    const place = (bounds: bridge.Bounds | null) => {
      const key = JSON.stringify(bounds);
      if (key === last) return;
      last = key;
      void bridge.browserPlace(shown, bounds).catch(() => undefined);
    };
    if (!active || shown === null) {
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

  const go = (action: "back" | "forward" | "reload") => void bridge.browserGo(tab.id, action).catch(fail);

  const add = () => {
    if (!tab.url) {
      field.current?.focus();
      return;
    }
    if (tabs.length >= PAGES_MAX) {
      notify("info", tr(`There are ${PAGES_MAX} tabs already. Close some first.`, `Уже відкрито ${PAGES_MAX} вкладок. Спершу закрийте зайві.`));
      return;
    }
    const id = next();
    setState((s) => ({ tabs: [...s.tabs, blank(id)], at: id }));
    field.current?.focus();
  };

  const forget = async () => {
    const ok = await confirm({
      title: tr("Sign out everywhere?", "Вийти звідусіль?"),
      body: tr(
        "Kremo forgets all cookies of this browser, so its sites ask you to sign in again. Your own browsers stay as they are.",
        "Kremo забуде всі кукі цього браузера, тож сайти в ньому знову попросять увійти. Вашого основного браузера це не стосується.",
      ),
      confirmLabel: tr("Delete cookies", "Видалити кукі"),
    });
    if (!ok) return;
    try {
      await bridge.clearCookies();
      if (tab.live) go("reload");
      notify("success", tr("Cookies deleted.", "Кукі видалено."));
    } catch (e) {
      fail(e);
    }
  };

  useEffect(() => {
    if (!menu) return;
    const away = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !(e.target as Element).closest?.(".browser-menu")) setMenu(false);
    };
    window.addEventListener("pointerdown", away);
    window.addEventListener("keydown", away);
    return () => {
      window.removeEventListener("pointerdown", away);
      window.removeEventListener("keydown", away);
    };
  }, [menu]);

  const choose = (run: () => void) => () => {
    setMenu(false);
    run();
  };

  return (
    <>
      <div className="panel-bar strip">
        <div className="strip-tabs" role="tablist" aria-label={tr("Pages", "Сторінки")}>
          {tabs.map((t) => {
            const name = t.title || t.url.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "") || tr("New tab", "Нова вкладка");
            return (
              <span
                key={t.id}
                className={`strip-tab ${t.id === tab.id ? "active" : ""}`}
                onAuxClick={(e) => e.button === 1 && close([t.id])}
                onMouseDown={(e) => e.button === 1 && e.preventDefault()}
              >
                <button
                  role="tab"
                  aria-selected={t.id === tab.id}
                  title={t.url || name}
                  ref={(el) => {
                    if (el && t.id === tab.id) el.scrollIntoView({ block: "nearest", inline: "nearest" });
                  }}
                  onClick={() => setState((s) => ({ ...s, at: t.id }))}
                >
                  {t.loading ? <LoaderCircle size={12} className="spin" /> : <Globe size={12} />}
                  <span className="one-line">{name}</span>
                </button>
                <button className="strip-close" title={tr("Close the tab", "Закрити вкладку")} aria-label={`${tr("Close the tab", "Закрити вкладку")}: ${name}`} onClick={() => close([t.id])}>
                  <X size={12} />
                </button>
              </span>
            );
          })}
        </div>
        <button className="icon-btn icon-btn-sm" title={tr("New tab", "Нова вкладка")} aria-label={tr("New tab", "Нова вкладка")} onClick={add}>
          <Plus size={14} />
        </button>
        <span className="browser-menu">
          <button className="icon-btn icon-btn-sm" title={tr("More", "Ще")} aria-label={tr("More", "Ще")} aria-expanded={menu} onClick={() => setMenu((v) => !v)}>
            <Ellipsis size={15} />
          </button>
          {menu && (
            <div className="menu" data-over-page>
              <button className="menu-item" onClick={choose(() => setCookies(true))}>
                <span>{tr("Import cookies...", "Імпортувати кукі...")}</span> <Cookie size={14} />
              </button>
              <button className="menu-item" onClick={choose(() => void forget())}>
                <span>{tr("Delete all cookies...", "Видалити всі кукі...")}</span>
              </button>
              <button className="menu-item" disabled={!tab.url} onClick={choose(() => void bridge.openInBrowser(tab.url).catch(fail))}>
                <span>{tr("Open in my browser", "Відкрити в моєму браузері")}</span> <ExternalLink size={14} />
              </button>
              <button className="menu-item" disabled={tabs.length < 2} onClick={choose(() => close(tabs.filter((t) => t.id !== tab.id).map((t) => t.id)))}>
                <span>{tr("Close the other tabs", "Закрити інші вкладки")}</span>
              </button>
              <button className="menu-item" onClick={choose(() => close(tabs.map((t) => t.id)))}>
                <span>{tr("Close all tabs", "Закрити всі вкладки")}</span>
              </button>
            </div>
          )}
        </span>
      </div>
      <form
        className="panel-bar"
        onSubmit={(e) => {
          e.preventDefault();
          if (!text.trim()) return;
          typing.current = false;
          field.current?.blur();
          load(tab.id, toAddress(text));
        }}
      >
        <button type="button" className="icon-btn icon-btn-sm" disabled={!tab.live} aria-label={tr("Back", "Назад")} title={tr("Back", "Назад")} onClick={() => go("back")}>
          <ArrowLeft size={14} />
        </button>
        <button type="button" className="icon-btn icon-btn-sm" disabled={!tab.live} aria-label={tr("Forward", "Вперед")} title={tr("Forward", "Вперед")} onClick={() => go("forward")}>
          <ArrowRight size={14} />
        </button>
        <button type="button" className="icon-btn icon-btn-sm" disabled={!tab.live} aria-label={tr("Reload", "Оновити")} title={tr("Reload", "Оновити")} onClick={() => go("reload")}>
          <RotateCw size={13} className={tab.loading ? "spin" : undefined} />
        </button>
        <input
          ref={field}
          className="input"
          aria-label={tr("Address or search", "Адреса або пошук")}
          placeholder={tr("Address or search", "Адреса або пошук")}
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
        {tab.url && (
          <button type="button" className="icon-btn icon-btn-sm" title={tr("Mention in the chat", "Згадати в чаті")} aria-label={tr("Mention in the chat", "Згадати в чаті")} onClick={() => mention(tab.url)}>
            <AtSign size={13} />
          </button>
        )}
      </form>
      <div className="page" ref={box}>
        {!tab.live && (
          <EmptyState title={tr("A browser next to the chat", "Браузер поруч із чатом")}>
            {tr("Open your site from localhost, docs, anything. Kemchyk sees a page only when you mention it.", "Відкрийте свій сайт на localhost, документацію чи будь-що інше. Кемчик бачить сторінку, лише коли ви її згадаєте.")}
            <br />
            <button className="btn panel-cta" onClick={() => setCookies(true)}>
              <Cookie size={14} /> {tr("Bring sign-ins from my browser", "Перенести входи з мого браузера")}
            </button>
          </EmptyState>
        )}
      </div>
      {cookies && (
        <CookieImport
          onClose={() => setCookies(false)}
          onDone={() => {
            setCookies(false);
            if (tab.live) go("reload");
          }}
        />
      )}
    </>
  );
};
