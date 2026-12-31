import React, { memo, useEffect, useMemo, useRef, useState } from "react";
import {
  Bot,
  Check,
  ChevronRight,
  FilePen,
  FileSearch,
  Globe,
  HelpCircle,
  LoaderCircle,
  Plug,
  Terminal,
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
  toolSummary,
  visibleMessages,
  type ToolResultData,
} from "../lib/parts";
import type { Message, MessagePart } from "../lib/types";
import { CopyButton, Markdown } from "./Markdown";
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

const Output: React.FC<{ text: string }> = ({ text }) => {
  const [all, setAll] = useState(false);
  const { lines, hidden } = headLines(text, all ? Infinity : OUTPUT_LINES);
  return (
    <div className="tool-output">
      {lines.map((l, i) => (
        <div key={i} className={diffClass(l)}>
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
  [/^(bash|shell|job|run)/, <Terminal size={14} />],
  [/^(view|read|grep|glob|ls|search|lsp)/, <FileSearch size={14} />],
  [/^(fetch|web|download|agentic_fetch|sourcegraph)/, <Globe size={14} />],
  [/^mcp/, <Plug size={14} />],
  [/^question/, <HelpCircle size={14} />],
  [/^(agent|task)/, <Bot size={14} />],
];
const toolIcon = (name: string) =>
  TOOL_ICONS.find(([re]) => re.test(name))?.[1] ?? <Wrench size={14} />;

const Part: React.FC<{
  part: MessagePart;
  results: Map<string, ToolResultData>;
  mine: boolean;
}> = ({ part, results, mine }) => {
  const { thoughts, steps } = useSettings();
  switch (part.type) {
    case "text": {
      const text = partText(part, "text");
      if (!text || part.data?.hidden === true) return null;
      // What the person typed is shown as typed.
      return mine ? <div className="msg-text">{text}</div> : <Markdown text={text} />;
    }
    case "reasoning": {
      const thinking = partText(part, "thinking");
      return thinking && thoughts !== "hidden" ? (
        <Disclosure
          initially={thoughts === "open"}
          className="tool thinking" 
          label={<span className="tool-summary">{tr("Thought process", "Хід думок")}</span>}
        >
          {thinking}
        </Disclosure>
      ) : null;
    }
    case "tool_call": {
      const input = partText(part, "input");
      const result = results.get(partText(part, "id"));
      const name = partText(part, "name") || "tool";
      return (
        <Disclosure
          initially={steps === "open"}
          className={`tool ${result?.isError ? "tool-failed" : ""}`}
          label={
            <>
              <span className="tool-icon">{toolIcon(name)}</span>
              <span className="tool-name">{name}</span>
              <span className="tool-summary">{toolSummary(input)}</span>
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
          {input && <pre>{prettyJson(input)}</pre>}
          {result && <Output text={result.content} />}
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
    case "binary":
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
    opens,
    closes,
  }: {
    message: Message;
    results: Map<string, ToolResultData>;
    /** First and last message of one side's turn. */
    opens: boolean;
    closes: boolean;
  }) => {
    useSettings();
    const error = finishError(message);
    const mine = message.role === "user";
    const text = messageText(message);
    return (
      <article
        className={`msg ${mine ? "msg-user" : "msg-assistant"}`}
        aria-label={mine ? tr("You", "Ви") : agentName()}
      >
        {!mine && opens && (
          <div className="msg-meta">
            <img src="/kremo-ghost.png" alt="" />
            <strong>{agentName()}</strong>
            {message.model && <span>{message.model}</span>}
          </div>
        )}
        {partsOf(message).map((p, i) => (
          <Part key={i} part={p} results={results} mine={mine} />
        ))}
        {error && <div className="notice notice-bad">{error}</div>}
        {!mine && closes && text && (
          <div className="msg-actions">
            <CopyButton label={tr("Copy answer", "Скопіювати відповідь")} text={() => text} />
          </div>
        )}
      </article>
    );
  },
);

export const MessageList: React.FC<{
  messages: Message[];
  footer?: React.ReactNode;
  empty: React.ReactNode;
}> = ({ messages, footer, empty }) => {
  const box = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const results = useMemo(() => indexToolResults(messages), [messages]);
  const shown = useMemo(() => visibleMessages(messages), [messages]);
  const first = messages[0]?.id;

  // A different conversation starts at its end.
  useEffect(() => {
    pinned.current = true;
  }, [first]);

  // Follow the stream only while the reader is at the bottom.
  useEffect(() => {
    const el = box.current;
    if (el && pinned.current) el.scrollTop = el.scrollHeight;
  });

  return (
    <div
      className={`chat-messages ${shown.length ? "" : "is-empty"}`}
      ref={box}
      onScroll={() => {
        const el = box.current;
        if (el && el.clientHeight > 0) {
          pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
        }
      }}
    >
      <div className="column">
        {shown.length === 0
          ? empty
          : shown.map((m, i) => {
              const side = (x?: Message) => x && (x.role === "user" ? "user" : "assistant");
              return (
                <MessageCard
                  key={m.id}
                  message={m}
                  results={results}
                  opens={side(shown[i - 1]) !== side(m)}
                  closes={!footer && side(shown[i + 1]) !== side(m)}
                />
              );
            })}
        {footer}
      </div>
    </div>
  );
};
