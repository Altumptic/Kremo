import React, { memo, useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import {
  diffClass,
  finishError,
  headLines,
  indexToolResults,
  partsOf,
  partText,
  prettyJson,
  toolSummary,
  visibleMessages,
  type ToolResultData,
} from "../lib/parts";
import type { Message, MessagePart } from "../lib/types";

const OUTPUT_LINES = 40;

const Disclosure: React.FC<{ label: React.ReactNode; className: string; children: React.ReactNode }> = ({
  label,
  className,
  children,
}) => {
  const [open, setOpen] = useState(false);
  return (
    <div className={className}>
      <button className="disclosure" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        {open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
        {label}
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
        <button className="disclosure" onClick={() => setAll(true)}>
          Show {hidden} more lines
        </button>
      )}
    </div>
  );
};

const Part: React.FC<{ part: MessagePart; results: Map<string, ToolResultData> }> = ({
  part,
  results,
}) => {
  switch (part.type) {
    case "text": {
      const text = partText(part, "text");
      return text && part.data?.hidden !== true ? <div className="msg-text">{text}</div> : null;
    }
    case "reasoning": {
      const thinking = partText(part, "thinking");
      return thinking ? (
        <Disclosure className="thinking-box" label="thinking">
          {thinking}
        </Disclosure>
      ) : null;
    }
    case "tool_call": {
      const input = partText(part, "input");
      const result = results.get(partText(part, "id"));
      return (
        <Disclosure
          className={`tool-call-box ${result?.isError ? "tool-failed" : ""}`}
          label={
            <>
              <span className="tool-name">{partText(part, "name") || "tool"}</span>
              <span className="tool-summary">{toolSummary(input)}</span>
              <span className={`tool-state ${result ? "" : "pulse"}`}>
                {result ? (result.isError ? "failed" : "done") : "working"}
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
        <div className="tool-call-box">
          <Output text={partText(part, "content")} />
        </div>
      ) : null;
    case "shell_command":
      return (
        <div className="tool-call-box">
          <div className="tool-name">$ {partText(part, "command")}</div>
          <Output text={partText(part, "output")} />
        </div>
      );
    case "sub_agent_report":
      return (
        <Disclosure className="tool-call-box" label={`subagent: ${partText(part, "label")}`}>
          <Output text={partText(part, "output")} />
        </Disclosure>
      );
    case "binary":
    case "image_url":
      return <div className="muted">[attachment]</div>;
    default:
      return null;
  }
};

const MessageCard = memo(
  ({ message, results }: { message: Message; results: Map<string, ToolResultData> }) => {
    const error = finishError(message);
    return (
      <article className={`msg-card msg-${message.role === "user" ? "user" : "assistant"}`}>
        <div className="msg-meta">
          <span className="msg-role">{message.role === "user" ? "you" : "kremo"}</span>
          {message.model && <span>{message.model}</span>}
        </div>
        {partsOf(message).map((p, i) => (
          <Part key={i} part={p} results={results} />
        ))}
        {error && <div className="notice-box">{error}</div>}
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
      className="chat-messages"
      ref={box}
      onScroll={() => {
        const el = box.current;
        if (el && el.clientHeight > 0) {
          pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
        }
      }}
    >
      {shown.length === 0
        ? empty
        : shown.map((m) => <MessageCard key={m.id} message={m} results={results} />)}
      {footer}
    </div>
  );
};
