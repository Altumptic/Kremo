import React, { useEffect, useRef, useState } from "react";
import { Plus, Send, Square, Terminal, Trash2 } from "lucide-react";
import { isBusy } from "../lib/chatState";
import { loadState, updateState } from "../lib/storage";
import { useKremo } from "../state/KremoStore";
import { useUi } from "../state/ui";
import { Loading, ViewHeader } from "../components/common";
import { MessageList } from "../components/MessageList";
import { PromptStack } from "../components/Prompts";
import { StitchLandscape, StitchLoader } from "../components/Vyshyvanka";

export const ChatView: React.FC<{ active: boolean }> = ({ active }) => {
  const { chat, sessionId, activeModel, selectSession, createSession, deleteSession, send, cancel } =
    useKremo();
  const { confirm } = useUi();
  const draftKey = sessionId || "new";
  const [drafts, setDrafts] = useState(() => loadState().drafts);
  const input = useRef<HTMLTextAreaElement>(null);
  const prompt = drafts[draftKey] ?? "";

  const setDraft = (key: string, text: string) => {
    setDrafts((d) => ({ ...d, [key]: text }));
    updateState((s) => ({ drafts: { ...s.drafts, [key]: text } }));
  };

  useEffect(() => {
    if (active) input.current?.focus();
  }, [active, sessionId]);

  const busy = isBusy(chat, sessionId);
  const messages = chat.messages[sessionId] ?? [];
  const loading = Boolean(chat.loading[sessionId]) && messages.length === 0;
  const queued = chat.queued[sessionId] ?? 0;
  const session = chat.sessions.find((s) => s.id === sessionId);

  const submit = async () => {
    const text = prompt.trim();
    if (!text || busy) return;
    const key = draftKey;
    setDraft(key, "");
    const { failedIn } = await send(text);
    if (failedIn !== null) setDraft(failedIn || "new", text);
  };

  const remove = async () => {
    const ok = await confirm({
      title: "Delete session?",
      body: `"${session?.title || "This session"}" and its messages will be permanently deleted.`,
      confirmLabel: "Delete",
    });
    if (ok) await deleteSession(sessionId);
  };

  return (
    <>
      <ViewHeader
        icon={<Terminal size={17} />}
        title={
          <>
            Terminal Stream
            {busy && <span className="pill pill-crimson pulse">RUNNING</span>}
          </>
        }
        subtitle={`Local agent execution · ${activeModel || "configure a provider to start"}`}
        actions={
          <>
            <select
              className="select session-select"
              aria-label="Session"
              value={sessionId}
              onChange={(e) => selectSession(e.target.value)}
            >
              <option value="">New conversation</option>
              {chat.sessions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title || s.id.slice(0, 8)}
                </option>
              ))}
            </select>
            <button className="btn btn-sm" onClick={() => void createSession()}>
              <Plus size={13} /> New
            </button>
            {sessionId && (
              <button
                className="btn btn-sm btn-danger"
                title="Delete session"
                aria-label="Delete session"
                onClick={remove}
              >
                <Trash2 size={13} />
              </button>
            )}
          </>
        }
      />

      <PromptStack />

      <MessageList
        key={sessionId}
        messages={messages}
        footer={
          busy && (
            <StitchLoader label={queued > 0 ? `Working · ${queued} queued` : "Working"} />
          )
        }
        empty={
          loading ? (
            <Loading label="Loading conversation" />
          ) : (
            <div className="hero">
              <StitchLandscape />
              <div className="wordmark">
                KREMO <span>BY ALTUMPTIC</span>
              </div>
              <p>
                Local-first autonomous agent. Configure Ollama, LM Studio, OpenRouter or DeepSeek in{" "}
                <strong>Providers</strong>. When the AI needs an MCP tool it asks for your approval
                via <code>mcp_connect</code>.
              </p>
            </div>
          )
        }
      />

      <div className="composer">
        <textarea
          ref={input}
          className="textarea composer-input"
          aria-label="Prompt"
          placeholder="Ask Kremo... (Enter to send, Shift+Enter for newline)"
          value={prompt}
          onChange={(e) => setDraft(draftKey, e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void submit();
            }
          }}
        />
        {busy ? (
          <button className="btn btn-danger" onClick={() => void cancel()}>
            <Square size={14} /> Stop
          </button>
        ) : (
          <button className="btn btn-primary" disabled={!prompt.trim()} onClick={() => void submit()}>
            <Send size={14} /> Send
          </button>
        )}
      </div>
    </>
  );
};
