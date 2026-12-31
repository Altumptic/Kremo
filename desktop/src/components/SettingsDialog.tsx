import React, { useEffect, useRef } from "react";
import {
  Bell,
  Check,
  Info,
  Keyboard,
  LockKeyhole,
  MessageSquare,
  MonitorSmartphone,
  Palette,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Volume2,
  X,
} from "lucide-react";
import { agentName, tr } from "../lib/i18n";
import { resetPrefs, setPrefs, THEME_INFO, useSettings } from "../lib/settings";
import { chime } from "../lib/signal";
import type { CHOICES, SWITCHES } from "../lib/storage";
import type { AgentLanguage } from "../lib/types";
import { useKremo } from "../state/KremoStore";
import { useUi } from "../state/ui";
import { Segmented, Toggle } from "./common";
import { Passcode } from "./Passcode";
import { StitchMark } from "./Vyshyvanka";

const sections = () =>
  [
    { id: "general", label: tr("General", "Загальні"), icon: <SlidersHorizontal size={15} /> },
    { id: "look", label: tr("Appearance", "Вигляд"), icon: <Palette size={15} /> },
    { id: "chat", label: tr("Chat", "Чат"), icon: <MessageSquare size={15} /> },
    { id: "signals", label: tr("Notifications", "Сповіщення"), icon: <Bell size={15} /> },
    { id: "passcode", label: tr("Passcode", "Код доступу"), icon: <LockKeyhole size={15} /> },
    { id: "keys", label: tr("Shortcuts", "Клавіші"), icon: <Keyboard size={15} /> },
    { id: "about", label: tr("About", "Про Kremo"), icon: <Info size={15} /> },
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
  const mode = config?.options?.default_mode || "normal";

  const changeMode = async (next: string) => {
    if (next === "yolo") {
      const ok = await confirm({
        title: tr("Work without asking?", "Працювати без запитань?"),
        body: tr(
          "Kemchyk will edit files and run commands without asking first. Dangerous commands stay blocked.",
          "Кемчик змінюватиме файли й запускатиме команди без дозволу. Небезпечні команди лишаться заблокованими.",
        ),
        confirmLabel: tr("Do not ask", "Не питати"),
      });
      if (!ok) return;
    }
    await setOption("default_mode", next);
  };

  const reset = async () => {
    const ok = await confirm({
      title: tr("Reset settings?", "Скинути налаштування?"),
      body: tr(
        "Appearance, chat and notifications go back to how they came. Chats, providers and keys stay.",
        "Вигляд, чат і сповіщення стануть як спочатку. Чати, провайдери й ключі лишаться.",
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
        title={tr("Kemchyk answers in", "Кемчик відповідає")}
        hint={tr(
          "Auto: Ukrainian when you write in Ukrainian, English otherwise. Also applies in the terminal.",
          "Авто: українською, якщо ви пишете українською, інакше англійською. Діє і в терміналі.",
        )}
      >
        <Segmented<AgentLanguage>
          label={tr("Kemchyk answers in", "Кемчик відповідає")}
          value={config?.options?.language || "auto"}
          options={[
            ["auto", tr("Auto", "Авто")],
            ["en", "English"],
            ["uk", "Українська"],
          ]}
          onChange={(next) => void setOption("language", next)}
        />
      </Row>
      <Row
        title={tr("Before changing files", "Перед змінами у файлах")}
        hint={tr("Applies after you restart Kremo.", "Діятиме після перезапуску Kremo.")}
      >
        <Segmented
          label={tr("Before changing files", "Перед змінами у файлах")}
          value={mode}
          options={[
            ["normal", tr("Ask me", "Питати мене")],
            ["yolo", tr("Do not ask", "Не питати")],
          ]}
          onChange={(next) => void changeMode(next)}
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
        title={tr("Reset settings", "Скинути налаштування")}
        hint={tr("Your chats and providers stay.", "Чати й провайдери лишаться.")}
      >
        <button className="btn btn-sm" onClick={() => void reset()}>
          <RotateCcw size={13} /> {tr("Reset", "Скинути")}
        </button>
      </Row>
    </div>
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
      <h3>{tr("Comfort", "Зручність")}</h3>
      <div className="rows">
        <Choice
          name="textSize"
          title={tr("Size", "Розмір")}
          hint={tr("Ctrl and + or - change it too.", "Також Ctrl і + або -.")}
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
          hint={tr("Calm keeps the stitches and turns their movement off.", "Спокійно: стібки лишаються, але не рухаються.")}
          options={[
            ["full", tr("Full", "Рухається")],
            ["calm", tr("Calm", "Спокійно")],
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
        name="thoughts"
        title={tr("Thought process", "Хід думок")}
        options={[
          ["hidden", tr("Hide", "Сховати")],
          ["closed", tr("Folded", "Згорнуто")],
          ["open", tr("Open", "Розгорнуто")],
        ]}
      />
      <Choice
        name="steps"
        title={tr("Commands and edits", "Команди та правки")}
        hint={tr("What each step ran and what came back.", "Що запускав кожен крок і що отримав.")}
        options={[
          ["closed", tr("Folded", "Згорнуто")],
          ["open", tr("Open", "Розгорнуто")],
        ]}
      />
      <Switch
        name="ideas"
        title={tr("Suggested tasks", "Підказки завдань")}
        hint={tr("Three buttons under a new chat.", "Три кнопки під новим чатом.")}
      />
    </div>
  );
};

const Signals: React.FC = () => (
  <>
    <p className="settings-note">
      {tr(
        "When Kemchyk finishes or needs an answer, and Kremo is not the window in front.",
        "Коли Кемчик закінчив або чекає на відповідь, а перед вами інше вікно.",
      )}
    </p>
    <div className="rows">
      <Switch name="flash" title={tr("Flash the taskbar button", "Блимати на панелі завдань")} />
      <Switch name="sound" title={tr("Play a sound", "Грати звук")} />
      <Row title={tr("Listen to the sound", "Послухати звук")}>
        <button className="btn btn-sm" onClick={chime}>
          <Volume2 size={13} /> {tr("Play", "Увімкнути")}
        </button>
      </Row>
    </div>
  </>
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
            "Цю комбінацію зараз займає інша програма. Закрийте її й перезапустіть Kremo.",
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
        title={tr("Lock by itself", "Блокувати самостійно")}
        hint={tr("After this long without you, in minutes.", "Якщо вас немає стільки хвилин.")}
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

const About: React.FC<Links> = ({ onIntro }) => {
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
              "Дім, у якому він живе: ця програма, термінал і швидкий віджет на одному локальному ядрі. Моделі й ключі ваші. Чати лишаються на вашому комп'ютері, телеметрії немає.",
            )}
          </p>
        </div>
        <div>
          <h3>
            <StitchMark size={15} /> Altumptic
          </h3>
          <p>
            {tr(
              "The company behind Kremo. Its colors are black, ivory and crimson, and its signature is embroidery: the hem over the message box, the QR cards and Kemchyk himself are sewn in cross-stitch.",
              "Компанія, яка робить Kremo. Її кольори чорний, айворі й червоний, а підпис це вишивка: смуга над полем повідомлення, QR-картки й сам Кемчик вишиті хрестиком.",
            )}
          </p>
        </div>
      </section>
      <div className="rows">
        <Row title={tr("Version", "Версія")}>
          <code>{daemon?.version || tr("unknown", "невідома")}</code>
        </Row>
        <Row title={tr("Project folder", "Тека проєкту")}>
          <code>{daemon?.cwd || tr("not opened", "не відкрита")}</code>
        </Row>
        <Row title={tr("Local core", "Локальне ядро")}>
          <code>{daemon?.running ? `127.0.0.1:${daemon.port}` : tr("stopped", "зупинено")}</code>
        </Row>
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
  look: Appearance,
  chat: Chat,
  signals: Signals,
  passcode: PasscodeSection,
  keys: Shortcuts,
  about: About,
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
