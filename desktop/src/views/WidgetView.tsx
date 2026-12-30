import React, { useCallback, useEffect, useRef, useState } from "react";
import { Maximize2, Plus, Send, Square, X } from "lucide-react";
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
import { PromptStack } from "../components/Prompts";
import { StitchDivider, StitchLoader } from "../components/Vyshyvanka";

export const WidgetView: React.FC = () => {
  const { phase, workspaceId, sessionId, chat, mcpTick, send, cancel, selectSession } = useKremo();
  const { notify } = useUi();
  const [prompt, setPrompt] = useState(() => loadState().widgetDraft);
  const [mcp, setMcp] = useState<Record<string, McpState>>({});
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
      notify("error", `Could not read MCP status: ${errorMessage(e)}`);
    }
  }, [workspaceId, notify]);

  useEffect(() => {
    void loadMcp();
  }, [loadMcp, mcpTick]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") void bridge.hideWidget();
    };
    const onFocus = () => input.current?.focus();
    window.addEventListener("keydown", onKey);
    window.addEventListener("focus", onFocus);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("focus", onFocus);
    };
  }, []);

  const busy = isBusy(chat, sessionId);
  const messages = chat.messages[sessionId] ?? [];
  const reply = [...messages].reverse().find((m) => m.role === "assistant" && messageText(m));
  const output = reply ? messageText(reply) : busy ? "" : "Ready. Alt+Space toggles, Esc hides.";

  const submit = async () => {
    const text = prompt.trim();
    if (!text || busy) return;
    change("");
    const { failedIn } = await send(text, `Widget: ${text.slice(0, 32)}`);
    if (failedIn !== null) change(text);
  };

  const toggleMcp = async (name: string, disabled: boolean) => {
    try {
      await api.setMcpDisabled(workspaceId, name, disabled);
    } catch (e) {
      notify("error", `Could not change "${name}": ${errorMessage(e)}`);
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
        <div className="flex-row" data-tauri-drag-region>
          <img src="/kremo-logo.png" alt="" className="widget-logo" />
          <strong className="mono">KREMO · ALTUMPTIC</strong>
          <span className="pill pill-crimson">QUICK</span>
        </div>
        <div className="flex-row">
          <button className="btn btn-sm" title="New conversation" aria-label="New conversation" onClick={() => selectSession("")}>
            <Plus size={12} />
          </button>
          <button className="btn btn-sm" title="Open full window" aria-label="Open full window" onClick={openMain}>
            <Maximize2 size={12} />
          </button>
          <button className="btn btn-sm" title="Hide (Esc)" aria-label="Hide" onClick={() => void bridge.hideWidget()}>
            <X size={12} />
          </button>
        </div>
      </div>
      <StitchDivider />
      {phase.status !== "ready" ? (
        <BootScreen />
      ) : (
        <>
          <div className="flex-row flex-wrap">
            {Object.entries(mcp).map(([name, info]) => {
              const on = info.state !== "disabled";
              return (
                <button
                  key={name}
                  className={`pill pill-button ${on ? "pill-crimson" : ""}`}
                  aria-pressed={on}
                  onClick={() => void toggleMcp(name, on)}
                >
                  {name}: {on ? "ON" : "OFF"}
                </button>
              );
            })}
          </div>
          <PromptStack />
          <div className="widget-response">
            {output}
            {busy && <StitchLoader label="Working" />}
          </div>
          <div className="flex-row">
            <input
              ref={input}
              autoFocus
              className="input"
              aria-label="Quick prompt"
              placeholder="Quick command or question..."
              value={prompt}
              onChange={(e) => change(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing) void submit();
              }}
            />
            {busy ? (
              <button className="btn btn-danger" aria-label="Stop" onClick={() => void cancel()}>
                <Square size={13} />
              </button>
            ) : (
              <button className="btn btn-primary" aria-label="Send" disabled={!prompt.trim()} onClick={() => void submit()}>
                <Send size={13} />
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
};
