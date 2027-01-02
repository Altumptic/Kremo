import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowUp, FileText, ListChecks, Paperclip, Square, Terminal, Undo2, X, Zap } from "lucide-react";
import { api } from "../lib/api";
import { attachmentsOf, cannotSee, isImage, mentionAt, readAttachment } from "../lib/attach";
import { isBusy } from "../lib/chatState";
import { errorMessage } from "../lib/errors";
import { useSettings } from "../lib/settings";
import { onMention } from "../lib/mention";
import { modeOf } from "../lib/modes";
import { planReady } from "../lib/plan";
import { onRollback } from "../lib/rollback";
import { withoutNotes } from "../lib/parts";
import { shellOf, slashAt } from "../lib/slash";
import { useCommands, type SlashCommand } from "../lib/useCommands";
import { loadState, updateState } from "../lib/storage";
import { baseName } from "../lib/time";
import type { Attachment, Message, SkillInfo, UndoRequest } from "../lib/types";
import { say } from "../lib/ukrainian";
import { useKremo } from "../state/KremoStore";
import { useUi } from "../state/ui";
import { Loading, type ViewProps } from "../components/common";
import { CommandArguments } from "../components/CommandArguments";
import { ContextMeter } from "../components/ContextMeter";
import { FolderPicker } from "../components/FolderPicker";
import { MessageList } from "../components/MessageList";
import { ModelPicker } from "../components/ModelPicker";
import { ModePicker } from "../components/ModePicker";
import { StrataPicker } from "../components/StrataPicker";
import { PromptStack } from "../components/Prompts";
import { RollbackDialog } from "../components/RollbackDialog";
import { StitchBand, StitchGhost } from "../components/StitchCanvas";
import { StitchLoader } from "../components/Vyshyvanka";
import { tr } from "../lib/i18n";

const ideas = () => [
  tr("Explain how this project is laid out", "Поясни, як влаштований цей проєкт"),
  tr("Review my uncommitted changes", "Перевір мої незакомічені зміни"),
  tr("Find a bug and fix it", "Знайди помилку і виправ її"),
];

const computerIdeas = () => [
  tr("Find what takes up space on the disk", "Знайди, що займає місце на диску"),
  tr("Suggest how to tidy up my Downloads", "Запропонуй, як навести лад у Завантаженнях"),
  tr("Show what starts together with the system", "Покажи, що запускається разом із системою"),
];

export const ChatView: React.FC<ViewProps> = ({ active, go }) => {
  const { workspaceId, chat, sessionId, activeModel, agent, config, place, send, shell, undo, cancel, unqueue, interrupt, setWorkMode } = useKremo();
  const { notify } = useUi();
  const { sendKey, mascot, ideas: showIdeas } = useSettings();
  const draftKey = sessionId || "new";
  const [drafts, setDrafts] = useState(() => loadState().drafts);
  /** Keystrokes so far: each one shakes a stitch loose from the band. */
  const [strokes, setStrokes] = useState(0);
  const input = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [attached, setAttached] = useState<Record<string, Attachment[]>>({});
  const [dropping, setDropping] = useState(false);
  /** The file being named after an @, and the files that match. */
  const [naming, setNaming] = useState<{ from: number; query: string } | null>(null);
  const [matches, setMatches] = useState<string[]>([]);
  const [picked, setPicked] = useState(0);
  const prompt = drafts[draftKey] ?? "";

  const setDraft = (key: string, text: string) => {
    setDrafts((d) => ({ ...d, [key]: text }));
    updateState((s) => ({ drafts: { ...s.drafts, [key]: text } }));
  };

  useEffect(() => {
    if (active) input.current?.focus();
  }, [active, sessionId]);

  useEffect(
    () =>
      onMention((path) => {
        setDrafts((d) => {
          const text = d[draftKey] ?? "";
          const next = `${text}${text && !/\s$/.test(text) ? " " : ""}${path} `;
          updateState((s) => ({ drafts: { ...s.drafts, [draftKey]: next } }));
          return { ...d, [draftKey]: next };
        });
        input.current?.focus();
      }),
    [draftKey],
  );

  const busy = isBusy(chat, sessionId);
  const messages = chat.messages[sessionId] ?? [];
  const loading = Boolean(chat.loading[sessionId]) && messages.length === 0;
  const fresh = !loading && !busy && messages.length === 0;
  const folder = place.path ? baseName(place.path) : "";
  const queued = chat.queued[sessionId] ?? [];
  const files = attached[draftKey] ?? [];
  const blind = files.some((f) => isImage(f.mime_type)) && cannotSee(agent?.model);

  const setFiles = (key: string, change: (list: Attachment[]) => Attachment[]) =>
    setAttached((all) => ({ ...all, [key]: change(all[key] ?? []) }));

  const attach = async (list: Iterable<File>) => {
    const key = draftKey;
    for (const file of [...list]) {
      try {
        const next = await readAttachment(file);
        setFiles(key, (now) => [...now, next]);
      } catch (e) {
        notify("error", errorMessage(e));
      }
    }
    input.current?.focus();
  };

  const command = shellOf(prompt);
  const canSend = command !== "" || (Boolean(activeModel) && (prompt.trim() !== "" || files.length > 0) && prompt.trim() !== "!");

  const submit = async () => {
    const text = prompt.trim();
    if (!canSend) return;
    const key = draftKey;
    if (command) {
      setDraft(key, "");
      if (!(await shell(command))) setDraft(key, text);
      return;
    }
    setDraft(key, "");
    setFiles(key, () => []);
    setNaming(null);
    const { failedIn } = await send(text, undefined, files);
    if (failedIn === null) return;
    setDraft(failedIn || "new", text);
    setFiles(failedIn || "new", () => files);
  };

  /** Puts messages that were waiting back into the field. */
  const giveBack = (waiting: string[]) => {
    if (waiting.length) setDraft(draftKey, [...waiting, prompt].filter(Boolean).join("\n\n"));
    input.current?.focus();
  };

  const query = naming?.query;
  useEffect(() => {
    if (query === undefined || !workspaceId || place.whole) return setMatches([]);
    let over = false;
    const timer = setTimeout(() => {
      api.findFiles(workspaceId, "", query).then(
        (found) => {
          if (over) return;
          setMatches((found ?? []).slice(0, 8));
          setPicked(0);
        },
        () => undefined,
      );
    }, 80);
    return () => {
      over = true;
      clearTimeout(timer);
    };
  }, [query, workspaceId, place.whole]);

  const nameFile = (path: string) => {
    const el = input.current;
    if (!naming || !el) return;
    const before = `${prompt.slice(0, naming.from)}${path} `;
    setDraft(draftKey, before + prompt.slice(naming.from + 1 + naming.query.length).trimStart());
    setNaming(null);
    el.focus();
    requestAnimationFrame(() => el.setSelectionRange(before.length, before.length));
  };

  /** Commands work with the chat of the moment they were chosen in. */
  const latest = useRef({ draftKey, send, attachSkill: async (_: SkillInfo) => undefined as void });
  latest.current = {
    draftKey,
    send,
    attachSkill: async (skill) => {
      const { content } = await api.readSkill(workspaceId, skill.id);
      setFiles(draftKey, (now) => [
        ...now.filter((f) => f.file_name !== skill.name),
        { file_path: skill.name, file_name: skill.name, mime_type: "text/markdown", content },
      ]);
    },
  };
  /** What is asked about: the chat since a message, or since the latest one. */
  const [rolling, setRolling] = useState<{ message?: Message } | null>(null);
  useEffect(() => onRollback(() => setRolling({})), []);
  useEffect(() => setRolling(null), [sessionId]);
  const rollBackFrom = useCallback((message: Message) => setRolling({ message }), []);

  const rollBack = async (request: UndoRequest) => {
    const key = draftKey;
    const message = messages.find((m) => m.id === request.message_id);
    const result = await undo(request);
    if (!result) return false;
    if (result.prompt) setDraft(key, [withoutNotes(result.prompt), drafts[key]].filter(Boolean).join("\n\n"));
    if (request.chat && message) setFiles(key, (now) => [...attachmentsOf(message), ...now]);
    if (result.kept.length) {
      notify("info", tr(`Left alone, as they changed since: ${result.kept.join(", ")}`, `Не чіпаю, бо їх змінено пізніше: ${result.kept.join(", ")}`));
    } else if (result.restored.length) {
      notify("success", tr(`Files put back: ${result.restored.length}`, `Повернуто файлів: ${result.restored.length}`));
    }
    input.current?.focus();
    return true;
  };

  const actions = useMemo(() => {
    const fail = (e: unknown) => notify("error", errorMessage(e));
    return {
      ask: (text: string) => void latest.current.send(text),
      attachSkill: (skill: SkillInfo) => void latest.current.attachSkill(skill).catch(fail),
      rollback: () => setRolling({}),
      fail,
    };
  }, [notify]);
  const [closedSlash, setClosedSlash] = useState(false);
  const typed = closedSlash ? null : slashAt(prompt);
  const commands = useCommands(typed, actions);
  useEffect(() => setPicked(0), [typed]);
  const [asking, setAsking] = useState<SlashCommand | null>(null);

  const runCommand = (c: SlashCommand) => {
    setDraft(draftKey, "");
    input.current?.focus();
    if (c.args?.length) setAsking(c);
    else c.run({});
  };

  const choices =
    naming !== null
      ? matches.map((path) => {
          const cut = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")) + 1;
          return { key: path, icon: <FileText size={14} />, name: path.slice(cut), note: path.slice(0, cut), pick: () => nameFile(path) };
        })
      : commands.map((c) => ({ key: c.name, icon: c.icon, name: `/${c.name}`, note: c.hint, pick: () => runCommand(c) }));
  const menu = choices.length > 0;
  const closeMenu = () => {
    setNaming(null);
    setClosedSlash(true);
  };
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    list.current?.children[picked]?.scrollIntoView({ block: "nearest" });
  }, [picked]);

  const planning = agent?.main_agent === "plan";
  const handOver = planning && !busy && planReady(messages);
  const carryOut = async () => {
    if (await setWorkMode(modeOf(config?.options?.default_mode).id)) await send(tr("Implement the plan.", "Виконай цей план."));
  };

  const working = () => {
    if (waiting) return tr("Waiting for you", "Чекаю на вас");
    const why = chat.retrying[sessionId];
    return why ? say(why) : tr("Working", "Працюю");
  };

  // Kemchyk does nothing until the question below the messages is answered.
  const waiting = chat.permissions.length + chat.questions.length > 0;

  return (
    <div className={`chat ${fresh ? "is-fresh" : ""}`}>
      {asking && (
        <CommandArguments
          title={`/${asking.name}`}
          args={asking.args ?? []}
          onClose={() => setAsking(null)}
          onDone={(values) => {
            setAsking(null);
            asking.run(values);
          }}
        />
      )}
      {rolling && !busy && (
        <RollbackDialog messageId={rolling.message?.id} onClose={() => setRolling(null)} onRun={rollBack} />
      )}
      <MessageList
        key={sessionId}
        messages={messages}
        onRollback={busy ? undefined : rollBackFrom}
        footer={
          busy && <StitchLoader label={working()} />
        }
        empty={
          loading ? (
            <Loading label={tr("Opening chat", "Відкриваю чат")} />
          ) : (
            fresh && (
              <div className="hero">
                <h1>
                  {place.whole
                    ? tr("What needs doing on this computer?", "Що зробити на цьому комп’ютері?")
                    : folder
                    ? tr(`What needs doing in ${folder}?`, `Що зробити в ${folder}?`)
                    : tr("What needs doing?", "Що зробити?")}
                </h1>
                {mascot && <StitchGhost size={216} />}
              </div>
            )
          )
        }
      />

      <div className="column composer-zone">
        <PromptStack />
        {handOver && (
          <div className="queue plan-ready">
            <ListChecks size={16} />
            <span>{tr("The plan is ready. Agree, or write what to change.", "План готовий. Погодьтеся або напишіть, що змінити.")}</span>
            <button className="btn btn-primary btn-sm" onClick={() => void carryOut()}>
              {tr("Carry it out", "Виконати план")}
            </button>
          </div>
        )}
        <StitchBand running={busy} strokes={strokes} />
        {queued.length > 0 && (
          <div className="queue">
            <ul aria-label={tr("Waiting messages", "Повідомлення в черзі")}>
              {queued.map((text, i) => (
                <li key={i} title={text}>
                  {text || tr("Attachment", "Вкладення")}
                </li>
              ))}
            </ul>
            <small className="muted">{tr("Kemchyk reads this after the step he is on.", "Кемчик прочитає це після поточного кроку.")}</small>
            <button className="btn btn-sm" title={tr("Stops the current step", "Зупиняє поточний крок")} onClick={() => void interrupt()}>
              <Zap size={13} /> {tr("Send now", "Надіслати зараз")}
            </button>
            <button className="btn btn-sm" onClick={() => void unqueue().then(giveBack)}>
              <Undo2 size={13} /> {tr("Take back", "Повернути")}
            </button>
          </div>
        )}
        <div
          className={`composer ${dropping ? "is-dropping" : ""}`}
          onClick={() => input.current?.focus()}
          onDragOver={(e) => {
            if (!e.dataTransfer.types.includes("Files")) return;
            e.preventDefault();
            setDropping(true);
          }}
          onDragLeave={() => setDropping(false)}
          onDrop={(e) => {
            if (!e.dataTransfer.files.length) return;
            e.preventDefault();
            setDropping(false);
            void attach(e.dataTransfer.files);
          }}
        >
          {menu && (
            <div className="menu files-menu" role="listbox" id="files-menu" ref={list} aria-label={naming ? tr("Files", "Файли") : tr("Commands", "Команди")}>
              {choices.map((c, i) => (
                <button
                  key={c.key}
                  id={`file-${i}`}
                  role="option"
                  aria-selected={i === picked}
                  className={`menu-item ${i === picked ? "is-picked" : ""}`}
                  onMouseMove={() => setPicked(i)}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={(e) => {
                    e.stopPropagation();
                    c.pick();
                  }}
                >
                  {c.icon}
                  <span>{c.name}</span>
                  <small>{c.note}</small>
                </button>
              ))}
            </div>
          )}
          {files.length > 0 && (
            <div className="attachments">
              {files.map((f, i) => (
                <span key={i} className="attachment" title={f.file_name}>
                  {isImage(f.mime_type) ? <img src={`data:${f.mime_type};base64,${f.content}`} alt="" /> : <FileText size={16} />}
                  <span>{f.file_name}</span>
                  <button aria-label={`${tr("Remove", "Прибрати")} ${f.file_name}`} onClick={() => setFiles(draftKey, (now) => now.filter((x) => x !== f))}>
                    <X size={13} />
                  </button>
                </span>
              ))}
            </div>
          )}
          {prompt.startsWith("!") && (
            <p className="composer-warning">
              <Terminal size={13} /> {tr("Runs in the project folder as a command, not as a message.", "Виконається в теці проєкту як команда, а не як повідомлення.")}
            </p>
          )}
          {blind && <p className="composer-warning">{tr("This model does not see pictures. Choose another one for them.", "Ця модель не бачить зображень. Виберіть для них іншу.")}</p>}
          <textarea
            ref={input}
            rows={1}
            aria-label={tr("Message", "Повідомлення")}
            placeholder={
              busy
                ? tr("Kemchyk is working. Write the next message", "Кемчик працює. Можна писати наступне повідомлення")
                : planning
                ? tr("What should Kemchyk plan?", "Що Кемчику спланувати?")
                : tr("Ask Kemchyk, or type / for commands", "Попросіть Кемчика або введіть / для команд")
            }
            value={prompt}
            aria-controls={menu ? "files-menu" : undefined}
            aria-activedescendant={menu ? `file-${picked}` : undefined}
            onChange={(e) => {
              setDraft(draftKey, e.target.value);
              setNaming(mentionAt(e.target.value, e.target.selectionStart));
              setClosedSlash(false);
              setStrokes((n) => n + 1);
            }}
            onBlur={closeMenu}
            onFocus={() => setClosedSlash(false)}
            onPaste={(e) => {
              if (!e.clipboardData.files.length) return;
              e.preventDefault();
              void attach(e.clipboardData.files);
            }}
            onKeyDown={(e) => {
              if (menu && !e.nativeEvent.isComposing) {
                const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
                if (step || e.key === "Enter" || e.key === "Tab" || e.key === "Escape") {
                  e.preventDefault();
                  e.stopPropagation();
                  if (step) setPicked((n) => (n + step + choices.length) % choices.length);
                  else if (e.key === "Escape") closeMenu();
                  else choices[Math.min(picked, choices.length - 1)].pick();
                  return;
                }
              }
              if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
              if (sendKey === "ctrl-enter" && !e.ctrlKey && !e.metaKey) return;
              e.preventDefault();
              void submit();
            }}
          />
          <div className="composer-bar" onClick={(e) => e.stopPropagation()}>
            <div className="composer-picks">
              <button className="icon-btn" title={tr("Attach a picture or a text file", "Прикріпити зображення або текстовий файл")} aria-label={tr("Attach a file", "Прикріпити файл")} onClick={() => picker.current?.click()}>
                <Paperclip size={16} />
              </button>
              <input
                ref={picker}
                type="file"
                multiple
                hidden
                onChange={(e) => {
                  void attach(e.target.files ?? []);
                  e.target.value = "";
                }}
              />
              <FolderPicker />
              <ModePicker />
              <StrataPicker />
              <ModelPicker go={go} />
            </div>
            <ContextMeter busy={busy} />
            {busy && !prompt.trim() && files.length === 0 ? (
              <button
                className="send-btn is-stop"
                title={tr("Stop", "Зупинити")}
                aria-label={tr("Stop", "Зупинити")}
                onClick={() => void cancel().then(giveBack)}
              >
                <Square size={12} fill="currentColor" />
              </button>
            ) : (
              <button
                className="send-btn"
                title={`${busy ? tr("Send next", "Надіслати наступним") : tr("Send", "Надіслати")} (${sendKey === "enter" ? "Enter" : "Ctrl+Enter"})`}
                aria-label={tr("Send", "Надіслати")}
                disabled={!canSend}
                onClick={() => void submit()}
              >
                <ArrowUp size={18} strokeWidth={2.4} />
              </button>
            )}
          </div>
        </div>
        {fresh &&
          (activeModel ? showIdeas && (
            <div className="ideas">
              {(place.whole ? computerIdeas() : ideas()).map((idea) => (
                <button
                  key={idea}
                  className="btn"
                  onClick={() => {
                    setDraft(draftKey, idea);
                    input.current?.focus();
                  }}
                >
                  {idea}
                </button>
              ))}
            </div>
          ) : (
            <p className="composer-note">
              {tr("Kemchyk needs a model to work with.", "Кемчику потрібна модель, щоб працювати.")}{" "}
              <button className="link" onClick={() => go("providers")}>
                {tr("Add a provider", "Додати провайдера")}
              </button>
            </p>
          ))}
      </div>
    </div>
  );
};
