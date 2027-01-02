import React, { memo, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  BookMarked,
  Bot,
  Check,
  ChevronRight,
  FilePen,
  FileSearch,
  Globe,
  HelpCircle,
  ListChecks,
  LoaderCircle,
  Paperclip,
  Plug,
  Scissors,
  Terminal,
  Undo2,
  Wrench,
  X,
} from "lucide-react";
import {
  diffClass,
  finishError,
  headLines,
  indexToolResults,
  messageText,
  partsOf,
  partText,
  prettyJson,
  toolCallIds,
  visibleMessages,
  withoutNotes,
  type ToolResultData,
  changesModel,
} from "../lib/parts";
import { isPlan } from "../lib/plan";
import { asides, firstLine, splitThinking } from "../lib/thinking";
import { useIskro } from "../state/IskroStore";
import { modelName } from "../lib/models";
import { isMedia } from "../lib/media";
import { describeStep, fieldsOf, todosOf, type Fields } from "../lib/tools";
import type { Message, MessagePart } from "../lib/types";
import { Counts, Diff } from "./Diff";
import { FoxFace } from "./Fox";
import { CopyButton, Markdown } from "./Markdown";
import { LocalMedia, Picture } from "./Media";
import { agentName, tr } from "../lib/i18n";
import { useSettings } from "../lib/settings";

const OUTPUT_LINES = 40;

const Disclosure: React.FC<{
  label: React.ReactNode;
  className: string;
  /** How the settings want it shown until the person opens or closes it. */
  initially: boolean;
  children: React.ReactNode;
}> = ({ label, className, initially, children }) => {
  const [turned, setTurned] = useState<boolean | null>(null);
  const open = turned ?? initially;
  return (
    <div className={className}>
      <button className="disclosure" aria-expanded={open} onClick={() => setTurned(!open)}>
        {label}
        <ChevronRight size={14} className="disclosure-arrow" />
      </button>
      {open && <div className="disclosure-body">{children}</div>}
    </div>
  );
};

const Output: React.FC<{ text: string; diff?: boolean }> = ({ text, diff = true }) => {
  const [all, setAll] = useState(false);
  const { lines, hidden } = headLines(text, all ? Infinity : OUTPUT_LINES);
  return (
    <div className="tool-output">
      {lines.map((l, i) => (
        <div key={i} className={diff ? diffClass(l) : ""}>
          {l || "\u00a0"}
        </div>
      ))}
      {hidden > 0 && (
        <button className="btn btn-sm" onClick={() => setAll(true)}>
          {tr(`Show ${hidden} more lines`, `Показати ще рядків: ${hidden}`)}
        </button>
      )}
    </div>
  );
};

const TOOL_ICONS: [RegExp, React.ReactNode][] = [
  [/^(write|edit|multiedit|patch)/, <FilePen size={14} />],
  [/^(bash|shell|job|run|terminal)/, <Terminal size={14} />],
  [/^(view|read|grep|glob|ls|search|lsp)/, <FileSearch size={14} />],
  [/^(fetch|web|download|agentic_fetch|sourcegraph)/, <Globe size={14} />],
  [/^mcp/, <Plug size={14} />],
  [/^memory/, <BookMarked size={14} />],
  [/^todos/, <ListChecks size={14} />],
  [/^question/, <HelpCircle size={14} />],
  [/^(agent|task)/, <Bot size={14} />],
];
const toolIcon = (name: string) =>
  TOOL_ICONS.find(([re]) => re.test(name))?.[1] ?? <Wrench size={14} />;

/** What the core adds after the output of a command for the model alone. */
const CWD_NOTE = /\n*<cwd>[^<]*<\/cwd>\s*$/;

/** The inside of a step: what it did, in the form that reads best. */
const StepBody: React.FC<{ name: string; title: string; input: string; fields: Fields; result?: ToolResultData; diff: string }> = ({
  name,
  title,
  input,
  fields,
  result,
  diff,
}) => {
  if (name === "todos") {
    const todos = todosOf(fields);
    if (todos.length) {
      return (
        <ul className="todos">
          {todos.map((t, i) => (
            <li key={i} className={`is-${t.status}`}>
              {t.status === "completed" ? <Check size={13} /> : <i />}
              {t.content}
            </li>
          ))}
        </ul>
      );
    }
  }
  if (diff && !result?.isError) return <Diff text={diff} />;
  const path = [fields.file_path, fields.path].find((p): p is string => typeof p === "string" && isMedia(p));
  if (result?.image) return <Picture src={result.image} name={title} />;
  if (path && result && !result.isError) return <LocalMedia path={path} alt="" />;
  const command = name === "bash" && typeof fields.command === "string" ? fields.command : "";
  const output = result?.content.replace(CWD_NOTE, "") ?? "";
  return (
    <>
      {command ? <pre className="command">{command}</pre> : input && <pre>{prettyJson(input)}</pre>}
      {output && <Output text={output} diff={!command && name !== "view"} />}
    </>
  );
};

const Thought: React.FC<{ text: string; open: boolean }> = ({ text, open }) => (
  <Disclosure initially={open} className="tool thinking" label={<span className="tool-summary">{tr("Thought process", "Хід думок")}</span>}>
    {text}
  </Disclosure>
);

const Part: React.FC<{
  part: MessagePart;
  results: Map<string, ToolResultData>;
  mine: boolean;
  /** Said on the way to a step rather than to the person. */
  aside: boolean;
}> = ({ part, results, mine, aside }) => {
  const { thoughts, steps } = useSettings();
  switch (part.type) {
    case "text": {
      const raw = partText(part, "text");
      if (!raw || part.data?.hidden === true) return null;
      // What the person typed is shown as typed.
      if (mine) return <div className="msg-text">{raw}</div>;
      if (isPlan(raw)) {
        return (
          <section className="plan" aria-label={tr("Plan", "План")}>
            <Markdown text={withoutNotes(raw)} />
          </section>
        );
      }
      const { thinking, text: said } = splitThinking(raw);
      const text = withoutNotes(said);
      const thought = thinking && thoughts !== "hidden" && <Thought text={thinking} open={thoughts === "open"} />;
      if (!text.trim()) return thought || null;
      return (
        <>
          {thought}
          {aside && thoughts === "hidden" ? (
            <Disclosure initially={false} className="tool thinking aside" label={<span className="tool-summary">{firstLine(text)}</span>}>
              <Markdown text={text} media />
            </Disclosure>
          ) : (
            <Markdown text={text} media />
          )}
        </>
      );
    }
    case "reasoning": {
      const thinking = partText(part, "thinking");
      return thinking && thoughts !== "hidden" ? <Thought text={thinking} open={thoughts === "open"} /> : null;
    }
    case "tool_call": {
      const input = partText(part, "input");
      const result = results.get(partText(part, "id"));
      const name = partText(part, "name") || "tool";
      const { title, detail } = describeStep(name, input);
      const done = fieldsOf(result?.metadata);
      const diff = typeof done.diff === "string" ? done.diff : "";
      return (
        <Disclosure
          initially={steps === "open"}
          className={`tool ${result?.isError ? "tool-failed" : ""}`}
          label={
            <>
              <span className="tool-icon">{toolIcon(name)}</span>
              <span className="tool-name">{title}</span>
              <span className="tool-summary">{detail}</span>
              {diff && <Counts added={Number(done.additions) || 0} removed={Number(done.removals) || 0} />}
              <span className="tool-state">
                {!result ? (
                  <LoaderCircle size={14} className="spin" aria-label={tr("working", "працює")} />
                ) : result.isError ? (
                  <X size={14} aria-label={tr("failed", "помилка")} />
                ) : (
                  <Check size={14} aria-label={tr("done", "готово")} />
                )}
              </span>
            </>
          }
        >
          <StepBody name={name} title={title} input={input} fields={fieldsOf(input)} result={result} diff={diff} />
        </Disclosure>
      );
    }
    case "tool_result":
      return partText(part, "content") ? (
        <div className="tool tool-plain">
          <Output text={partText(part, "content")} />
        </div>
      ) : null;
    case "shell_command":
      return (
        <div className="tool tool-plain">
          <div className="tool-name">$ {partText(part, "command")}</div>
          <Output text={partText(part, "output")} />
        </div>
      );
    case "sub_agent_report":
      return (
        <Disclosure
          initially={steps === "open"}
          className="tool"
          label={
            <>
              <span className="tool-icon">{toolIcon("agent")}</span>
              <span className="tool-name">{tr("subagent", "помічник")}</span>
              <span className="tool-summary">{partText(part, "label")}</span>
            </>
          }
        >
          <Output text={partText(part, "output")} />
        </Disclosure>
      );
    case "binary": {
      const [mime, data] = [partText(part, "MIMEType"), partText(part, "Data")];
      const name = partText(part, "Path").split(/[\\/]/).pop() || tr("Attachment", "Вкладення");
      return /^image\/(png|jpeg|gif|webp)$/.test(mime) && data ? (
        <Picture src={`data:${mime};base64,${data}`} name={name} />
      ) : (
        <span className="pill">
          <Paperclip size={12} /> {name}
        </span>
      );
    }
    case "image_url":
      return <span className="pill">{tr("Attachment", "Вкладення")}</span>;
    default:
      return null;
  }
};

const MessageCard = memo(
  ({
    message,
    results,
    model,
    opens,
    closes,
    onRollback,
  }: {
    message: Message;
    results: Map<string, ToolResultData>;
    /** The name of the model that answered. */
    model?: string;
    /** First and last message of one side's turn, or of a model's part of it. */
    opens: boolean;
    closes: boolean;
    /** Absent while nothing can be rolled back. */
    onRollback?: (message: Message) => void;
  }) => {
    useSettings();
    const error = finishError(message);
    const mine = message.role === "user";
    const text = messageText(message);
    const led = asides(message);
    if (message.is_summary_message && !error) {
      const done = partsOf(message).some((p) => p.type === "finish");
      return (
        <Disclosure
          initially={false}
          className="tool compacted"
          label={
            <>
              <span className="tool-icon">
                <Scissors size={14} />
              </span>
              <span className="tool-name">
                {done
                  ? tr("The older part of the chat is now a summary", "Старішу частину чату стиснуто до підсумку")
                  : tr("Summarizing the older part of the chat", "Стискаю старішу частину чату")}
              </span>
              <span className="tool-state">{!done && <LoaderCircle size={14} className="spin" />}</span>
            </>
          }
        >
          <Markdown text={withoutNotes(text)} />
        </Disclosure>
      );
    }
    return (
      <article
        className={`msg ${mine ? "msg-user" : "msg-assistant"}`}
        aria-label={mine ? tr("You", "Ви") : agentName()}
      >
        {!mine && opens && (
          <div className="msg-meta">
            <FoxFace size={19} />
            <strong>{agentName()}</strong>
            {model && <span>{model}</span>}
          </div>
        )}
        {partsOf(message).map((p, i) => (
          <Part key={i} part={p} results={results} mine={mine} aside={led.has(p)} />
        ))}
        {error && <div className="notice notice-bad">{error}</div>}
        {mine && text && (
          <div className="msg-actions msg-actions-mine">
            {onRollback && (
              <button
                className="icon-btn icon-btn-sm"
                title={tr("Roll back from here, or change this message", "Відкотити звідси або змінити це повідомлення")}
                aria-label={tr("Roll back from here", "Відкотити звідси")}
                onClick={() => onRollback(message)}
              >
                <Undo2 size={14} />
              </button>
            )}
            <CopyButton label={tr("Copy message", "Скопіювати повідомлення")} text={() => withoutNotes(text)} />
          </div>
        )}
        {!mine && closes && text && (
          <div className="msg-actions">
            <CopyButton label={tr("Copy answer", "Скопіювати відповідь")} text={() => text} />
          </div>
        )}
      </article>
    );
  },
  // The list of results is new with every update, while most messages have
  // none of the changed ones.
  (a, b) =>
    a.message === b.message &&
    a.model === b.model &&
    a.opens === b.opens &&
    a.closes === b.closes &&
    a.onRollback === b.onRollback &&
    [...toolCallIds([b.message])].every((id) => {
      const [x, y] = [a.results.get(id), b.results.get(id)];
      return x?.content === y?.content && x?.image === y?.image && x?.isError === y?.isError && x?.metadata === y?.metadata;
    }),
);

export const MessageList: React.FC<{
  messages: Message[];
  footer?: React.ReactNode;
  empty: React.ReactNode;
  onRollback?: (message: Message) => void;
}> = ({ messages, footer, empty, onRollback }) => {
  const { config } = useIskro();
  const box = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const lastTop = useRef(0);
  const [away, setAway] = useState(false);
  const results = useMemo(() => indexToolResults(messages), [messages]);
  const shown = useMemo(() => visibleMessages(messages), [messages]);
  const first = messages[0]?.id;

  // A different conversation starts at its end.
  useEffect(() => {
    pinned.current = true;
    setAway(false);
  }, [first]);

  const toEnd = () => {
    const el = box.current;
    if (el) el.scrollTop = el.scrollHeight;
  };

  // Follow the answer, whatever makes it or the room for it change size.
  // Only the reader scrolling up stops that.
  useEffect(() => {
    if (!box.current || !inner.current) return;
    const sizes = new ResizeObserver(() => pinned.current && toEnd());
    sizes.observe(box.current);
    sizes.observe(inner.current);
    return () => sizes.disconnect();
  }, []);

  return (
    <div
      className={`chat-messages ${shown.length ? "" : "is-empty"}`}
      ref={box}
      onScroll={() => {
        const el = box.current;
        if (!el || el.clientHeight === 0) return;
        const below = el.scrollHeight - el.scrollTop - el.clientHeight;
        if (below < 8) pinned.current = true;
        else if (el.scrollTop < lastTop.current - 1) pinned.current = false;
        lastTop.current = el.scrollTop;
        setAway(!pinned.current && below > 240);
      }}
    >
      <div className="column" ref={inner}>
        {shown.length === 0
          ? empty
          : shown.map((m, i) => {
              const side = (x?: Message) => x && (x.role === "user" ? "user" : "assistant");
              return (
                <MessageCard
                  key={m.id}
                  message={m}
                  results={results}
                  model={m.model && modelName(config, m.provider, m.model)}
                  opens={side(shown[i - 1]) !== side(m) || changesModel(shown[i - 1], m)}
                  onRollback={onRollback}
                  closes={!footer && side(shown[i + 1]) !== side(m)}
                />
              );
            })}
        {footer}
      </div>
      {away && (
        <button
          className="to-end"
          aria-label={tr("To the latest message", "До останнього повідомлення")}
          title={tr("To the latest message", "До останнього повідомлення")}
          onClick={() => {
            pinned.current = true;
            setAway(false);
            toEnd();
          }}
        >
          <ArrowDown size={16} />
        </button>
      )}
    </div>
  );
};
