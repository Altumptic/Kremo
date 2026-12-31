import React, { useCallback, useEffect, useRef, useState } from "react";
import { ArrowUp, Maximize2, Plug, Plus, Square, X } from "lucide-react";
import * as bridge from "../lib/bridge";
import { api } from "../lib/api";
import { isBusy } from "../lib/chatState";
import { errorMessage } from "../lib/errors";
import { messageText } from "../lib/parts";
import { loadState, updateState } from "../lib/storage";
import type { McpState } from "../lib/types";
import { useKremo } from "../state/KremoStore";
import { useUi } from "../state/ui";
import { BootScreen } from "../components/BootScreen";
import { Markdown } from "../components/Markdown";
import { PromptStack } from "../components/Prompts";
import { StitchBand, StitchGhost } from "../components/StitchCanvas";
import { StitchLoader } from "../components/Vyshyvanka";
import { agentName, tr } from "../lib/i18n";
import { useSettings } from "../lib/settings";
import { KemchykMark } from "../components/Kemchyk";

export const WidgetView: React.FC = () => {
  const { phase, workspaceId, sessionId, chat, mcpTick, send, cancel, selectSession, passcode, lockScreen } = useKremo();
  const { notify } = useUi();
  useSettings();
  const [prompt, setPrompt] = useState(() => loadState().widgetDraft);
  const [mcp, setMcp] = useState<Record<string, McpState>>({});
  const [strokes, setStrokes] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  const change = (text: string) => {
    setPrompt(text);
    updateState(() => ({ widgetDraft: text }));
  };

  const loadMcp = useCallback(async () => {
    if (!workspaceId) return;
    try {
      setMcp((await api.mcpStates(workspaceId)) ?? {});
    } catch (e) {
      notify("error", `${tr("Could not read MCP status", "Не вдалося прочитати стан MCP")}: ${errorMessage(e)}`);
    }
  }, [workspaceId, notify]);

  useEffect(() => {
    void loadMcp();
  }, [loadMcp, mcpTick]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") void bridge.hideWidget();
      if (passcode && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.code === "KeyL") {
        e.preventDefault();
        void lockScreen();
      }
    };
    const onFocus = () => input.current?.focus();
    window.addEventListener("keydown", onKey);
    window.addEventListener("focus", onFocus);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("focus", onFocus);
    };
  }, [passcode, lockScreen]);

  const busy = isBusy(chat, sessionId);
  const messages = chat.messages[sessionId] ?? [];
  const reply = [...messages].reverse().find((m) => m.role === "assistant" && messageText(m));

  const submit = async () => {
    const text = prompt.trim();
    if (!text || busy) return;
    change("");
    const { failedIn } = await send(text, `${tr("Widget", "Віджет")}: ${text.slice(0, 32)}`);
    if (failedIn !== null) change(text);
  };

  const toggleMcp = async (name: string, disabled: boolean) => {
    try {
      await api.setMcpDisabled(workspaceId, name, disabled);
    } catch (e) {
      notify("error", `${tr("Could not change", "Не вдалося змінити")} ${name}: ${errorMessage(e)}`);
    }
    await loadMcp();
  };

  const openMain = async () => {
    await bridge.showMainWindow();
    await bridge.hideWidget();
  };

  return (
    <div className="widget-shell">
      <div className="widget-header" data-tauri-drag-region>
        <KemchykMark />
        <strong data-tauri-drag-region>{agentName()}</strong>
        <button className="icon-btn" title={tr("New chat", "Новий чат")} aria-label={tr("New chat", "Новий чат")} onClick={() => selectSession("")}>
          <Plus size={15} />
        </button>
        <button className="icon-btn" title={tr("Open full window", "Відкрити головне вікно")} aria-label={tr("Open full window", "Відкрити головне вікно")} onClick={openMain}>
          <Maximize2 size={14} />
        </button>
        <button className="icon-btn" title={tr("Hide (Esc)", "Сховати (Esc)")} aria-label={tr("Hide", "Сховати")} onClick={() => void bridge.hideWidget()}>
          <X size={15} />
        </button>
      </div>
      {phase.status !== "ready" ? (
        <BootScreen />
      ) : (
        <>
          <PromptStack />
          <div className="widget-response">
            {reply && <Markdown text={messageText(reply)} />}
            {busy && <StitchLoader label={chat.permissions.length + chat.questions.length > 0 ? tr("Waiting for you", "Чекаю на вас") : tr("Working", "Працюю")} />}
            {!reply && !busy && (
              <div className="widget-idle">
                <StitchGhost size={132} />
                <span>{tr("Ask something quick. The answer stays here and in your chats.", "Запитайте щось коротке. Відповідь залишиться тут і в чатах.")}</span>
              </div>
            )}
          </div>
          <div className="widget-foot">
            <StitchBand running={busy} strokes={strokes} />
            <div className="composer composer-line">
              <input
                ref={input}
                autoFocus
                aria-label={tr("Quick message", "Швидке повідомлення")}
                placeholder={tr("Ask Kemchyk", "Запитайте Кемчика")}
                value={prompt}
                onChange={(e) => {
                  change(e.target.value);
                  setStrokes((n) => n + 1);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.nativeEvent.isComposing) void submit();
                }}
              />
              {busy ? (
                <button className="send-btn is-stop" aria-label={tr("Stop", "Зупинити")} title={tr("Stop", "Зупинити")} onClick={() => void cancel()}>
                  <Square size={12} fill="currentColor" />
                </button>
              ) : (
                <button className="send-btn" aria-label={tr("Send", "Надіслати")} title={tr("Send", "Надіслати")} disabled={!prompt.trim()} onClick={() => void submit()}>
                  <ArrowUp size={18} strokeWidth={2.4} />
                </button>
              )}
            </div>
            {Object.keys(mcp).length > 0 && (
              <div className="widget-mcp" role="group" aria-label={tr("MCP servers", "MCP-сервери")}>
                {Object.entries(mcp).map(([name, info]) => {
                  const on = info.state !== "disabled";
                  return (
                    <button
                      key={name}
                      className={`btn btn-sm ${on ? "is-on" : ""}`}
                      aria-pressed={on}
                      title={on ? tr(`Turn ${name} off`, `Вимкнути ${name}`) : tr(`Turn ${name} on`, `Увімкнути ${name}`)}
                      onClick={() => void toggleMcp(name, on)}
                    >
                      <Plug size={12} /> {name}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
};
