import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AppWindow,
  Bell,
  BookMarked,
  Check,
  FolderOpen,
  Globe,
  HeartHandshake,
  Info,
  Keyboard,
  LockKeyhole,
  MessageSquare,
  MonitorSmartphone,
  Palette,
  Play,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  Volume2,
  X,
} from "lucide-react";
import { api } from "../lib/api";
import * as bridge from "../lib/bridge";
import { BROWSER_MCP, browserServer, isBrowserServer } from "../lib/browserControl";
import { busySessionIds } from "../lib/chatState";
import { errorMessage } from "../lib/errors";
import { agentName, tr } from "../lib/i18n";
import { fullAccess, modeOf, modes } from "../lib/modes";
import { resetPrefs, setPrefs, THEME_INFO, useSettings } from "../lib/settings";
import { chime } from "../lib/signal";
import { CHOICES, type SWITCHES } from "../lib/storage";
import { baseName } from "../lib/time";
import type { AgentLanguage, MemoryNotes, PermissionMode, Permissions as Allowed } from "../lib/types";
import { useKremo } from "../state/KremoStore";
import { useUi } from "../state/ui";
import { Segmented, Toggle } from "./common";
import { AppIcon } from "./Kemchyk";
import { Passcode } from "./Passcode";
import { StitchMark } from "./Vyshyvanka";

const sections = () =>
  [
    { id: "general", label: tr("General", "Загальні"), icon: <SlidersHorizontal size={15} /> },
    { id: "app", label: tr("Application", "Програма"), icon: <AppWindow size={15} /> },
    { id: "permissions", label: tr("Permissions", "Дозволи"), icon: <ShieldCheck size={15} /> },
    { id: "browser", label: tr("Browser", "Браузер"), icon: <Globe size={15} /> },
    { id: "look", label: tr("Appearance", "Вигляд"), icon: <Palette size={15} /> },
    { id: "chat", label: tr("Chat", "Чат"), icon: <MessageSquare size={15} /> },
    { id: "memory", label: tr("Memory", "Пам’ять"), icon: <BookMarked size={15} /> },
    { id: "signals", label: tr("Notifications", "Сповіщення"), icon: <Bell size={15} /> },
    { id: "passcode", label: tr("Passcode", "Код доступу"), icon: <LockKeyhole size={15} /> },
    { id: "keys", label: tr("Shortcuts", "Клавіші"), icon: <Keyboard size={15} /> },
    { id: "about", label: tr("About", "Про Kremo"), icon: <Info size={15} /> },
    { id: "support", label: tr("Support the author", "Підтримати автора"), icon: <HeartHandshake size={15} /> },
  ] as const;
export type Section = ReturnType<typeof sections>[number]["id"];

const Row: React.FC<{ title: string; hint?: string; children: React.ReactNode }> = ({
  title,
  hint,
  children,
}) => (
  <div className="row">
    <div className="row-text">
      <strong>{title}</strong>
      {hint && <p>{hint}</p>}
    </div>
    {children}
  </div>
);

/** A row for a preference with a few fixed values. */
function Choice<K extends keyof typeof CHOICES>({
  name,
  title,
  hint,
  options,
}: {
  name: K;
  title: string;
  hint?: string;
  options: [(typeof CHOICES)[K][number], string][];
}) {
  const value = useSettings()[name] as (typeof CHOICES)[K][number];
  return (
    <Row title={title} hint={hint}>
      <Segmented
        label={title}
        value={value}
        options={options}
        onChange={(next) => setPrefs({ [name]: next })}
      />
    </Row>
  );
}

const Switch: React.FC<{ name: keyof typeof SWITCHES; title: string; hint?: string }> = ({
  name,
  title,
  hint,
}) => {
  const on = useSettings()[name];
  return (
    <Row title={title} hint={hint}>
      <Toggle label={title} checked={on} onChange={(next) => setPrefs({ [name]: next })} />
    </Row>
  );
};

/** The app in miniature, painted with the colors of the theme it stands for. */
const Miniature: React.FC<{ theme: string }> = ({ theme }) => (
  <span className="mini" data-theme={theme} aria-hidden="true">
    <span className="mini-side">
      <i />
      <i />
      <i />
    </span>
    <span className="mini-stage">
      <i className="mini-you" />
      <i className="mini-line" />
      <i className="mini-line is-short" />
      <span className="mini-box">
        <i />
      </span>
    </span>
  </span>
);

const General: React.FC = () => {
  const { config, setOption } = useKremo();
  const { confirm, notify } = useUi();

  const reset = async () => {
    const ok = await confirm({
      title: tr("Reset settings?", "Скинути налаштування?"),
      body: tr(
        "Appearance, chat and notifications go back to how they came. Chats, providers and keys stay.",
        "Вигляд, чат і сповіщення стануть такими, як були спочатку. Чати, провайдери й ключі залишаться.",
      ),
      confirmLabel: tr("Reset", "Скинути"),
    });
    if (!ok) return;
    resetPrefs();
    notify("success", tr("Settings are back to normal.", "Налаштування скинуто."));
  };

  return (
    <div className="rows">
      <Choice
        name="lang"
        title={tr("Interface language", "Мова інтерфейсу")}
        options={[
          ["system", tr("System", "Як у системі")],
          ["en", "English"],
          ["uk", "Українська"],
        ]}
      />
      <Row
        title={tr("Kemchyk answers in", "Мова відповідей Кемчика")}
        hint={tr(
          "Auto: Ukrainian when you write in Ukrainian, English otherwise. Also applies in the terminal.",
          "Авто: українською, якщо ви пишете українською, в інших випадках англійською. Діє й у терміналі.",
        )}
      >
        <Segmented<AgentLanguage>
          label={tr("Kemchyk answers in", "Мова відповідей Кемчика")}
          value={config?.options?.language || "auto"}
          options={[
            ["auto", tr("Auto", "Авто")],
            ["en", "English"],
            ["uk", "Українська"],
          ]}
          onChange={(next) => void setOption("language", next)}
        />
      </Row>
      <Choice
        name="startPage"
        title={tr("Open Kremo with", "Відкривати Kremo")}
        options={[
          ["last", tr("Last chat", "З останнім чатом")],
          ["new", tr("New chat", "З новим чатом")],
        ]}
      />
      <Row
        title={tr("Activity", "Активність")}
        hint={tr("A calendar of tokens and costs by day, kept on this computer alone. Also applies in the terminal.", "Календар токенів і витрат за днями, який зберігається лише на цьому комп’ютері. Діє й у терміналі.")}
      >
        <Toggle
          label={tr("Activity", "Активність")}
          checked={!config?.options?.disable_activity}
          onChange={(on) => void setOption("disable_activity", !on)}
        />
      </Row>
      <Row
        title={tr("Reset settings", "Скинути налаштування")}
        hint={tr("Your chats and providers stay.", "Чати й провайдери залишаться.")}
      >
        <button className="btn btn-sm" onClick={() => void reset()}>
          <RotateCcw size={13} /> {tr("Reset", "Скинути")}
        </button>
      </Row>
    </div>
  );
};

const Application: React.FC = () => {
  const { awake } = useSettings();
  return (
    <div className="rows">
      <Choice
        name="awake"
        title={tr("Keep the computer awake", "Не давати комп’ютеру заснути")}
        hint={tr("So that a long task does not stop halfway. Also behind the screen lock.", "Щоб довге завдання не зупинилося на півдорозі. Діє й тоді, коли екран Kremo заблоковано.")}
        options={[
          ["off", tr("No", "Ні")],
          ["working", tr("While Kemchyk works", "Поки працює Кемчик")],
          ["always", tr("Always", "Завжди")],
        ]}
      />
      {awake !== "off" && (
        <Switch
          name="awakeScreen"
          title={tr("Keep the screen on too", "Не вимикати й екран")}
          hint={tr("Off: the screen goes dark as usual and the work goes on.", "Вимкнено: екран гасне, як завжди, а робота триває.")}
        />
      )}
      <Switch
        name="quitOnClose"
        title={tr("Closing the window quits Kremo", "Завершувати Kremo разом із вікном")}
        hint={tr("Off: it stays by the clock and Kemchyk goes on working.", "Вимкнено: Kremo залишається біля годинника, а Кемчик працює далі.")}
      />
    </div>
  );
};

const PermissionsSection: React.FC = () => {
  const { config, setOption, workspaceId } = useKremo();
  const { confirm, notify } = useUi();
  const mode = modeOf(config?.options?.default_mode).id;
  /** These modes never ask, so there is nothing to allow. */
  const silent = mode === "yolo" || mode === "sysadmin";
  const [allowed, setAllowed] = useState<Allowed | null>(null);

  useEffect(() => {
    if (workspaceId) api.getPermissions(workspaceId).then(setAllowed, (e) => notify("error", errorMessage(e)));
  }, [workspaceId, notify]);

  const changeMode = async (next: PermissionMode) => {
    if (next === mode) return;
    if (next === "sysadmin") {
      const full = fullAccess();
      const ok = await confirm({ title: tr("Give full access?", "Дати повний доступ?"), body: full.hint, confirmLabel: full.name });
      if (!ok) return;
    }
    await setOption("default_mode", next);
  };

  const allow = async (change: Partial<Allowed>) => {
    if (!allowed) return;
    setAllowed({ ...allowed, ...change });
    try {
      setAllowed(await api.setPermissions(workspaceId, { ...allowed, ...change }));
    } catch (e) {
      setAllowed(allowed);
      notify("error", `${tr("Could not save the setting", "Не вдалося зберегти налаштування")}: ${errorMessage(e)}`);
    }
  };

  const rows: [keyof Allowed, string, string][] = [
    ["edit", tr("Change files", "Змінювати файли"), tr("In the project and outside it.", "У проєкті й поза ним.")],
    ["read", tr("Read files outside the project", "Читати файли поза проєктом"), tr("Inside the project he always may.", "У самому проєкті це дозволено завжди.")],
    ["web", tr("Read web pages and search", "Читати сторінки й шукати в інтернеті"), tr("The addresses he opens can carry what he has read.", "Разом з адресами, які він відкриває, назовні може потрапити прочитане.")],
  ];

  return (
    <>
      <div className="mode-cards" role="radiogroup" aria-label={tr("Mode", "Режим")}>
        {[...modes(), fullAccess()].map(({ id, Icon, name, hint }) => (
          <button key={id} className="mode-card" role="radio" aria-checked={mode === id} onClick={() => void changeMode(id)}>
            <Icon size={17} />
            <span>
              <strong>{name}</strong>
              <small>{hint}</small>
            </span>
            {mode === id && <Check size={16} />}
          </button>
        ))}
      </div>
      <h3>{tr("Kemchyk may without asking", "Що Кемчику можна без дозволу")}</h3>
      <div className="rows">
        {rows.map(([key, title, hint]) => (
          <Row key={key} title={title} hint={hint}>
            <Toggle label={title} disabled={!allowed || silent} checked={silent || Boolean(allowed?.[key])} onChange={(on) => void allow({ [key]: on })} />
          </Row>
        ))}
      </div>
      <p className="settings-note">
        {silent
          ? tr("In this mode everything here is allowed already.", "У цьому режимі все це вже дозволено.")
          : tr(
              "Other commands ask first. In the request itself you can allow the same kind of command until the end of the chat.",
              "На решту команд Кемчик просить дозволу. У самому запиті можна дозволити такі самі команди до кінця чату.",
            )}
      </p>
    </>
  );
};

const BrowserSection: React.FC = () => {
  const { config, workspaceId, refreshConfig } = useKremo();
  const { notify } = useUi();
  const [browsers, setBrowsers] = useState<bridge.Browsers | null>(null);
  const [busy, setBusy] = useState(false);
  const chosen = browsers?.chosen ?? null;
  const taken = config?.mcp?.[BROWSER_MCP];
  const ours = isBrowserServer(taken);
  const drives = ours && !taken?.disabled;
  const server = browserServer(chosen);

  const fail = useCallback((e: unknown) => notify("error", errorMessage(e)), [notify]);
  useEffect(() => {
    bridge.listBrowsers().then(setBrowsers, fail);
  }, [fail]);

  /** Starts the control of a browser, or ends it. */
  const drive = async (b: bridge.UserBrowser | null, on: boolean) => {
    const next = on ? browserServer(b) : null;
    if (next) await api.saveMcp(workspaceId, { name: BROWSER_MCP, type: "stdio", ...next });
    else await api.deleteMcp(workspaceId, BROWSER_MCP);
    await refreshConfig();
  };

  const change = async (what: () => Promise<bridge.Browsers>) => {
    setBusy(true);
    try {
      const next = await what();
      const moved = next.chosen?.path !== chosen?.path;
      setBrowsers(next);
      if (drives && moved) {
        await drive(next.chosen, true);
        if (!browserServer(next.chosen)) {
          notify("info", tr("Kemchyk no longer controls a browser: this one cannot be driven.", "Кемчик більше не керує браузером: вибраний цього не підтримує."));
        }
      }
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  const toggle = async (on: boolean) => {
    setBusy(true);
    try {
      await drive(chosen, on);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  const why = !chosen
    ? tr("Choose a browser below first.", "Спершу виберіть браузер нижче.")
    : chosen.kind === "tor"
      ? tr("Not for Tor Browser: remote control would undo what keeps you anonymous. Links open in it fine.", "Не для Tor Browser: керування ззовні позбавило б вас анонімності. Посилання в ньому відкривати можна.")
      : !server
        ? tr("Only browsers built on Chrome or Firefox can be controlled.", "Керувати можна лише браузерами на основі Chrome або Firefox.")
        : taken && !ours
          ? tr('An MCP server named "browser" of your own is in the way.', 'Заважає ваш власний MCP-сервер із назвою «browser».')
          : tr(
              "He clicks, types and reads pages there, in a separate profile without your sign-ins. Needs Node.js; the first start downloads the control server.",
              "Він клацає, вводить текст і читає сторінки в окремому профілі, без ваших облікових записів. Потрібен Node.js. Під час першого запуску завантажиться сервер керування.",
            );

  return (
    <>
      <div className="rows">
        <Choice
          name="links"
          title={tr("Open links in", "Відкривати посилання")}
          hint={tr("Links Kemchyk writes in a chat.", "Посилання, які Кемчик пише в чаті.")}
          options={[
            ["panel", tr("Side panel", "У правій панелі")],
            ["browser", tr("My browser", "У моєму браузері")],
          ]}
        />
        <Row title={tr("Kemchyk controls the browser", "Кемчик керує браузером")} hint={why}>
          <Toggle label={tr("Kemchyk controls the browser", "Кемчик керує браузером")} checked={drives} disabled={busy || (!drives && (!server || (Boolean(taken) && !ours)))} onChange={(on) => void toggle(on)} />
        </Row>
      </div>
      <h3>{tr("My browser", "Мій браузер")}</h3>
      <div className="browsers" role="radiogroup" aria-label={tr("My browser", "Мій браузер")}>
        <button role="radio" aria-checked={Boolean(browsers) && !chosen} disabled={busy} onClick={() => void change(() => bridge.chooseBrowser(""))}>
          <strong>{tr("As in the system", "Як у системі")}</strong>
          {browsers && !chosen && <Check size={14} strokeWidth={3} />}
        </button>
        {browsers?.found.map((b) => (
          <button key={b.path} role="radio" aria-checked={chosen?.path === b.path} disabled={busy} title={b.path} onClick={() => void change(() => bridge.chooseBrowser(b.path))}>
            <strong>{b.name}</strong>
            <span className="muted small one-line">{b.path}</span>
            {chosen?.path === b.path && <Check size={14} strokeWidth={3} />}
          </button>
        ))}
        <button className="is-other" disabled={busy} onClick={() => void change(() => bridge.pickBrowser(tr("Choose the program of the browser", "Виберіть програму браузера")))}>
          <FolderOpen size={14} /> {tr("Another one", "Інший")}
        </button>
      </div>
    </>
  );
};

const KOFI = "https://ko-fi.com/thefear";

const Support: React.FC = () => {
  const { notify } = useUi();
  return (
    <section className="about">
      <img src="/kremo-ghost.png" alt="" />
      <div>
        <h3>Altumptic (the fear078)</h3>
        <p>
          {tr(
            "Kremo is free and stays that way, with nothing held back for those who pay. If Kemchyk saves you time, you can buy his author a coffee.",
            "Kremo безкоштовний і таким залишиться, без платних можливостей. Якщо Кемчик заощаджує вам час, можете пригостити його автора кавою.",
          )}
        </p>
        <button className="btn btn-primary" title={KOFI} onClick={() => void bridge.openInBrowser(KOFI).catch((e) => notify("error", errorMessage(e)))}>
          <HeartHandshake size={14} /> {tr("Support on Ko-fi", "Підтримати на Ko-fi")}
        </button>
        <p className="muted small">{tr("Opens ko-fi.com/thefear in your browser.", "Відкриє ko-fi.com/thefear у вашому браузері.")}</p>
      </div>
    </section>
  );
};

/** The icons that come with the app, for its window, the taskbar and the tray. */
const AppIcons: React.FC = () => {
  const { icon } = useSettings();
  const names = {
    dark: tr("Dark", "Темна"),
    light: tr("Light", "Світла"),
    red: tr("Red", "Червона"),
  };
  return (
    <>
      <h3 id="app-icon">{tr("App icon", "Іконка програми")}</h3>
      <div className="app-icons" role="radiogroup" aria-labelledby="app-icon">
        {CHOICES.icon.map((name) => (
          <button
            key={name}
            className="theme"
            role="radio"
            aria-checked={icon === name}
            onClick={() => setPrefs({ icon: name })}
          >
            <AppIcon size={72} name={name} />
            <span className="theme-name">{names[name]}</span>
          </button>
        ))}
      </div>
      <p className="muted small">
        {tr(
          "Changes the window, the taskbar, the tray and the shortcuts of Kremo.",
          "Змінює вікно, панель завдань, трей і ярлики Kremo.",
        )}
      </p>
    </>
  );
};

const Appearance: React.FC = () => {
  const { theme } = useSettings();
  return (
    <>
      <h3>{tr("Theme", "Тема")}</h3>
      <div className="themes" role="radiogroup" aria-label={tr("Theme", "Тема")}>
        <button
          className="theme"
          role="radio"
          aria-checked={theme === "system"}
          onClick={() => setPrefs({ theme: "system" })}
        >
          <span className="mini-pair">
            <Miniature theme="linen" />
            <Miniature theme="altumptic" />
          </span>
          <span className="theme-name">
            <MonitorSmartphone size={13} /> {tr("System", "Системна")}
          </span>
          <span className="theme-hint">{tr("Follows Windows", "Як у Windows")}</span>
          {theme === "system" && <Check className="theme-check" size={13} strokeWidth={3} />}
        </button>
        {THEME_INFO.map((t) => (
          <button
            key={t.id}
            className="theme"
            role="radio"
            aria-checked={theme === t.id}
            onClick={() => setPrefs({ theme: t.id })}
          >
            <Miniature theme={t.id} />
            <span className="theme-name">{t.label()}</span>
            <span className="theme-hint">{t.hint()}</span>
            {theme === t.id && <Check className="theme-check" size={13} strokeWidth={3} />}
          </button>
        ))}
      </div>
      <AppIcons />
      <h3>{tr("Comfort", "Зручність")}</h3>
      <div className="rows">
        <Choice
          name="textSize"
          title={tr("Size", "Розмір")}
          hint={tr("Ctrl and + or - change it too.", "Також змінюється клавішами Ctrl і + або −.")}
          options={[
            ["small", tr("Small", "Менший")],
            ["normal", tr("Normal", "Звичайний")],
            ["large", tr("Large", "Більший")],
          ]}
        />
        <Choice
          name="chatWidth"
          title={tr("Chat width", "Ширина чату")}
          options={[
            ["narrow", tr("Narrow", "Вузько")],
            ["normal", tr("Normal", "Звичайно")],
            ["wide", tr("Wide", "Широко")],
          ]}
        />
        <Choice
          name="motion"
          title={tr("Animated embroidery", "Жива вишивка")}
          hint={tr("Calm keeps the stitches and turns their movement off.", "Спокійна: стібки залишаються, але не рухаються.")}
          options={[
            ["full", tr("Full", "Рухлива")],
            ["calm", tr("Calm", "Спокійна")],
          ]}
        />
        <Switch name="mascot" title={tr("Kemchyk on a new chat", "Кемчик у новому чаті")} />
      </div>
    </>
  );
};

const Chat: React.FC = () => {
  const { sendKey } = useSettings();
  return (
    <div className="rows">
      <Choice
        name="sendKey"
        title={tr("Send message", "Надсилати повідомлення")}
        hint={
          sendKey === "enter"
            ? tr("Shift+Enter starts a new line.", "Shift+Enter починає новий рядок.")
            : tr("Enter starts a new line.", "Enter починає новий рядок.")
        }
        options={[
          ["enter", "Enter"],
          ["ctrl-enter", "Ctrl+Enter"],
        ]}
      />
      <Choice
        name="webImages"
          title={tr("Pictures from the web", "Картинки з інтернету")}
          hint={tr("Loading one tells its site that you read the answer. Pictures on this computer always show.", "Завантажена картинка повідомляє своєму сайту, що ви читаєте відповідь. Картинки з цього комп’ютера видно завжди.")}
          options={[
            ["ask", tr("On a click", "Після натискання")],
            ["always", tr("At once", "Одразу")],
          ]}
        />
      <Choice
        name="thoughts"
        title={tr("Thought process", "Хід думок")}
        hint={tr("Hide: what he says on the way to a step folds into one line too.", "Сховати: те, що він пише дорогою до кроку, теж згортається в один рядок.")}
        options={[
          ["hidden", tr("Hide", "Сховати")],
          ["closed", tr("Folded", "Згорнуто")],
          ["open", tr("Open", "Розгорнуто")],
        ]}
      />
      <Choice
        name="steps"
        title={tr("Commands and edits", "Команди та правки")}
        hint={tr("What each step ran and what came back.", "Що виконував кожен крок і який результат отримав.")}
        options={[
          ["closed", tr("Folded", "Згорнуто")],
          ["open", tr("Open", "Розгорнуто")],
        ]}
      />
      <Switch
        name="ideas"
        title={tr("Suggested tasks", "Приклади завдань")}
        hint={tr("Three buttons under a new chat.", "Три кнопки під новим чатом.")}
      />
    </div>
  );
};

/** What Kemchyk keeps in mind from one chat to the next. */
const Memory: React.FC = () => {
  const { config, setOption, workspaceId, place } = useKremo();
  const { notify } = useUi();
  const [notes, setNotes] = useState<MemoryNotes | null>(null);
  const on = !config?.options?.disable_memory;

  useEffect(() => {
    if (workspaceId) api.memory(workspaceId).then(setNotes, (e) => notify("error", errorMessage(e)));
  }, [workspaceId, notify]);

  const forget = async (scope: keyof MemoryNotes, note: string) => {
    try {
      await api.forgetNote(workspaceId, scope, note);
      setNotes((n) => n && { ...n, [scope]: n[scope].filter((x) => x !== note) });
    } catch (e) {
      notify("error", errorMessage(e));
    }
  };

  const list = (scope: keyof MemoryNotes, title: string) => (
    <>
      <h3>{title}</h3>
      {!notes?.[scope].length ? (
        <p className="settings-note">{tr("Nothing yet.", "Поки нічого.")}</p>
      ) : (
        <ul className="notes">
          {notes[scope].map((note) => (
            <li key={note}>
              <span>{note}</span>
              <button className="icon-btn icon-btn-sm is-danger" title={tr("Forget", "Забути")} aria-label={`${tr("Forget", "Забути")}: ${note}`} onClick={() => void forget(scope, note)}>
                <Trash2 size={13} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );

  return (
    <>
      <div className="rows">
        <Row
          title={tr("Remember between chats", "Пам’ятати між чатами")}
          hint={tr("Tell him to remember something, and every later chat starts with it. Kept on this computer. Also applies in the terminal.", "Попросіть щось запам’ятати, і кожен наступний чат почнеться з цього. Зберігається на цьому комп’ютері. Діє й у терміналі.")}
        >
          <Toggle label={tr("Remember between chats", "Пам’ятати між чатами")} checked={on} onChange={(next) => void setOption("disable_memory", !next)} />
        </Row>
      </div>
      {list("user", tr("About you, in every project", "Про вас, у кожному проєкті"))}
      {list("project", `${tr("About this project", "Про цей проєкт")}: ${place.whole ? tr("whole computer", "увесь комп’ютер") : baseName(place.path)}`)}
    </>
  );
};

const Signals: React.FC = () => (
  <div className="rows">
    <Choice
      name="soundWhen"
      title={tr("Sound", "Звук")}
      hint={tr("When Kemchyk finishes or needs an answer.", "Коли Кемчик закінчив або чекає на вашу відповідь.")}
      options={[
        ["always", tr("Always", "Завжди")],
        ["away", tr("In other windows", "В інших вікнах")],
        ["off", tr("Off", "Вимкнено")],
      ]}
    />
    <Row title={tr("Listen", "Прослухати")} hint={tr("They differ, so you can tell them apart without looking.", "Вони різні, щоб ви впізнавали їх не дивлячись.")}>
      <span className="flex-row">
        <button className="btn btn-sm" onClick={() => void chime("done").catch(() => undefined)}>
          <Volume2 size={13} /> {tr("Done", "Готово")}
        </button>
        <button className="btn btn-sm" onClick={() => void chime("needs").catch(() => undefined)}>
          <Volume2 size={13} /> {tr("Needs you", "Потрібні ви")}
        </button>
      </span>
    </Row>
    <Switch name="flash" title={tr("Flash the taskbar button", "Блимати кнопкою на панелі завдань")} hint={tr("While another window is in front.", "Коли перед вами інше вікно.")} />
  </div>
);

const Shortcuts: React.FC = () => {
  const { daemon } = useKremo();
  const taken = daemon?.shortcut_ok === false;
  const keys: [string, string, string?][] = [
    [tr("New chat", "Новий чат"), "Ctrl N"],
    [tr("Search and commands", "Пошук і команди"), "Ctrl K"],
    [tr("Settings", "Налаштування"), "Ctrl ,"],
    [tr("Sidebar", "Бічна панель"), "Ctrl B"],
    [tr("Side panel", "Права панель"), "Ctrl J"],
    [tr("Lock the screen", "Заблокувати екран"), "Ctrl L"],
    [tr("Bigger, smaller", "Більше, менше"), "Ctrl + -"],
    [tr("Normal size", "Звичайний розмір"), "Ctrl 0"],
    [
      tr("Quick widget", "Швидкий віджет"),
      "Alt Space",
      taken
        ? tr(
            "Another app owns this shortcut right now. Close it and restart Kremo to use it.",
            "Цю комбінацію вже використовує інша програма. Закрийте її й перезапустіть Kremo.",
          )
        : tr("Works from any app.", "Працює з будь-якої програми."),
    ],
  ];
  return (
    <div className="rows">
      {keys.map(([title, combo, hint]) => (
        <Row key={title} title={title} hint={hint}>
          <span className="combo">
            {combo.split(" ").map((k) => (
              <kbd key={k}>{k}</kbd>
            ))}
          </span>
        </Row>
      ))}
    </div>
  );
};

const PasscodeSection: React.FC<Links> = ({ onClose }) => (
  <Passcode
    onLock={onClose}
    autoLock={
      <Choice
        name="autoLock"
        title={tr("Lock by itself", "Автоматичне блокування")}
        hint={tr("After this long without you, in minutes.", "Через скільки хвилин бездіяльності.")}
        options={[
          ["off", tr("Never", "Ніколи")],
          ["1", "1"],
          ["5", "5"],
          ["60", "60"],
        ]}
      />
    }
  />
);

/** The folder Kemchyk works in, with a way to another one. */
const FolderRow: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { place, openPlace } = useKremo();
  const { notify } = useUi();
  const change = async () => {
    try {
      const [first, ...rest] = await bridge.pickFolders(tr("Choose the folder to work in, or several for one project", "Виберіть теку для роботи або кілька для одного проєкту"), place.path);
      if (!first) return;
      onClose();
      openPlace(first, false, rest.length ? rest : undefined);
    } catch (e) {
      notify("error", errorMessage(e));
    }
  };
  return (
    <Row title={tr("Project folder", "Тека проєкту")}>
      <span className="flex-row row-value">
        <code title={place.path}>{place.whole ? tr("whole computer", "увесь комп’ютер") : place.path || tr("not opened", "не відкрита")}</code>
        <button className="btn btn-sm" onClick={() => void change()}>
          <FolderOpen size={13} /> {tr("Change", "Змінити")}
        </button>
      </span>
    </Row>
  );
};

/** The local core: its address, its port and its program. */
const CoreRows: React.FC = () => {
  const { daemon, chat, phase, restartCore } = useKremo();
  const { confirm, notify } = useUi();
  const [choice, setChoice] = useState<bridge.CoreChoice | null>(null);
  const [port, setPort] = useState("");

  const take = useCallback((next: bridge.CoreChoice) => {
    setChoice(next);
    setPort(next.port ? String(next.port) : "");
  }, []);
  const fail = useCallback((e: unknown) => notify("error", errorMessage(e)), [notify]);
  useEffect(() => {
    bridge.coreChoice().then(take, fail);
  }, [take, fail]);

  const restart = async () => {
    if (busySessionIds(chat).length > 0) {
      const ok = await confirm({
        title: tr("Restart the core?", "Перезапустити ядро?"),
        body: tr("Kemchyk is at work, and a restart stops him. The chat stays.", "Кемчик зараз працює, і перезапуск його зупинить. Чат залишиться."),
        confirmLabel: tr("Restart", "Перезапустити"),
      });
      if (!ok) return;
    }
    restartCore(true);
  };

  const apply = async (change: () => Promise<bridge.CoreChoice | null>) => {
    try {
      const next = await change();
      if (!next) return;
      await restart();
      take(next);
    } catch (e) {
      fail(e);
    }
  };

  const wanted = Number(port || 0);
  const valid = Number.isInteger(wanted) && (wanted === 0 || (wanted >= 1024 && wanted <= 65535));
  const taken = phase.status === "ready" && choice && choice.port > 0 && daemon?.running && daemon.port !== choice.port;
  return (
    <>
      <Row title={tr("Local core", "Локальне ядро")} hint={tr("The part that talks to the models and keeps the chats. Only this computer can reach it.", "Частина, що спілкується з моделями й зберігає чати. Доступна лише з цього комп’ютера.")}>
        <span className="flex-row row-value">
          <code>{daemon?.running ? `127.0.0.1:${daemon.port}` : tr("stopped", "зупинено")}</code>
          <button className="btn btn-sm" onClick={() => void restart()}>
            <RotateCcw size={13} /> {tr("Restart", "Перезапустити")}
          </button>
        </span>
      </Row>
      <Row
        title={tr("Port of the core", "Порт ядра")}
        hint={
          taken
            ? tr(`Another program has port ${choice.port}, so a free one is in use.`, `Порт ${choice.port} зайняла інша програма, тому використано вільний.`)
            : tr("Empty: any free one at every start.", "Порожньо: щоразу будь-який вільний.")
        }
      >
        <form
          className="flex-row"
          onSubmit={(e) => {
            e.preventDefault();
            if (valid) void apply(() => bridge.setCorePort(wanted));
          }}
        >
          <input className="input port" inputMode="numeric" aria-label={tr("Port of the core", "Порт ядра")} aria-invalid={!valid} placeholder={tr("auto", "авто")} value={port} onChange={(e) => setPort(e.target.value.replace(/\D/g, "").slice(0, 5))} />
          <button className="btn btn-sm" disabled={!choice || !valid || wanted === choice.port}>
            {tr("Apply", "Застосувати")}
          </button>
        </form>
      </Row>
      <Row title={tr("Program of the core", "Програма ядра")} hint={tr("Your own build of Kremo can take its place.", "Замість нього може працювати ваша власна збірка Kremo.")}>
        <span className="flex-row row-value">
          <code title={choice?.path}>{choice?.path || tr("came with the app", "з комплекту")}</code>
          {choice?.path && (
            <button className="btn btn-sm" onClick={() => void apply(bridge.resetCorePath)}>
              {tr("Use the built-in one", "Повернути комплектну")}
            </button>
          )}
          <button className="btn btn-sm" onClick={() => void apply(() => bridge.pickCore(tr("Choose the program of a Kremo core", "Виберіть програму ядра Kremo")))}>
            {tr("Change", "Змінити")}
          </button>
        </span>
      </Row>
    </>
  );
};

const About: React.FC<Links> = ({ onClose, onIntro }) => {
  const { daemon } = useKremo();
  return (
    <>
      <section className="about">
        <img src="/kremo-ghost.png" alt="" />
        <div>
          <h3>{agentName()}</h3>
          <p>
            {tr(
              "A small ghost in an embroidered shirt who does the work: reads the project, edits files, runs commands and checks what came out. He asks before he changes anything, unless you tell him not to, and speaks English and Ukrainian.",
              "Маленький привид у вишиванці, який і робить усю роботу: читає проєкт, править файли, запускає команди й перевіряє, що вийшло. Перш ніж щось змінити, питає вас, якщо ви не сказали інакше. Говорить українською й англійською.",
            )}
          </p>
          <button className="btn btn-sm" onClick={onIntro}>
            <Play size={12} /> {tr("Meet him again", "Познайомитися ще раз")}
          </button>
        </div>
      </section>
      <section className="about-more">
        <div>
          <h3>Kremo</h3>
          <p>
            {tr(
              "The home he lives in: this app, a terminal and a quick widget over one local core. You bring the models and keys. Chats stay on your computer, and there is no telemetry.",
              "Дім, у якому він живе: ця програма, термінал і швидкий віджет на одному локальному ядрі. Моделі й ключі ваші. Чати залишаються на вашому комп’ютері, телеметрії немає.",
            )}
          </p>
        </div>
        <div>
          <h3>
            <StitchMark size={15} /> Altumptic
          </h3>
          <p>
            {tr(
              "Studies how things get broken and makes what holds. Three colors, black, white and red, and embroidery for a signature: the hem over the message box, the QR cards and Kemchyk are sewn in cross-stitch.",
              "Вивчає, як ламають, і робить те, що тримає. Три кольори, чорний, білий і червоний, а замість підпису вишивка: смуга над полем повідомлення, QR-картки й Кемчик вишиті хрестиком.",
            )}
          </p>
        </div>
      </section>
      <div className="rows">
        <Row title={tr("Version", "Версія")}>
          <code>{daemon?.version || tr("unknown", "невідома")}</code>
        </Row>
        <FolderRow onClose={onClose} />
        <CoreRows />
        <Row title={tr("License", "Ліцензія")} hint={tr("Built on Crush by Charm.", "Створено на основі Crush від Charm.")}>
          <code>FSL-1.1-MIT</code>
        </Row>
      </div>
    </>
  );
};

/** What a section can ask of the dialog around it. */
interface Links {
  onClose: () => void;
  onIntro: () => void;
}

const BODY: Record<Section, React.FC<Links>> = {
  general: General,
  app: Application,
  permissions: PermissionsSection,
  browser: BrowserSection,
  look: Appearance,
  chat: Chat,
  memory: Memory,
  signals: Signals,
  passcode: PasscodeSection,
  keys: Shortcuts,
  about: About,
  support: Support,
};

export const SettingsDialog: React.FC<
  { open: boolean; section: Section; onSection: (s: Section) => void } & Links
> = ({ open, section, onSection, onClose, onIntro }) => {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    else if (!open && d.open) d.close();
  }, [open]);

  const SECTIONS = sections();
  const Body = BODY[section];
  return (
    <dialog
      ref={ref}
      className="settings"
      aria-label={tr("Settings", "Налаштування")}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
    >
      <div className="settings-grid">
        <nav className="settings-nav" aria-label={tr("Settings sections", "Розділи налаштувань")}>
          <h2>{tr("Settings", "Налаштування")}</h2>
          {SECTIONS.map((s) => (
            <button
              key={s.id}
              className={`side-btn ${section === s.id ? "active" : ""}`}
              aria-current={section === s.id ? "page" : undefined}
              onClick={() => onSection(s.id)}
            >
              {s.icon} <span>{s.label}</span>
            </button>
          ))}
        </nav>
        <div className="settings-body">
          <div className="settings-head">
            <h2>{SECTIONS.find((s) => s.id === section)?.label}</h2>
            <button className="icon-btn" aria-label={tr("Close settings", "Закрити налаштування")} onClick={onClose}>
              <X size={17} />
            </button>
          </div>
          {open && <Body onClose={onClose} onIntro={onIntro} />}
        </div>
      </div>
    </dialog>
  );
};
