import React, { useEffect, useRef, useState } from "react";
import { ArrowUp, Square } from "lucide-react";
import { isBusy } from "../lib/chatState";
import { useSettings } from "../lib/settings";
import { onMention } from "../lib/mention";
import { loadState, updateState } from "../lib/storage";
import { baseName } from "../lib/time";
import { useKremo } from "../state/KremoStore";
import { Loading, type ViewProps } from "../components/common";
import { FolderPicker } from "../components/FolderPicker";
import { MessageList } from "../components/MessageList";
import { ModelPicker } from "../components/ModelPicker";
import { ModePicker } from "../components/ModePicker";
import { PromptStack } from "../components/Prompts";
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
  const { chat, sessionId, activeModel, place, send, cancel } = useKremo();
  const { sendKey, mascot, ideas: showIdeas } = useSettings();
  const draftKey = sessionId || "new";
  const [drafts, setDrafts] = useState(() => loadState().drafts);
  /** Keystrokes so far: each one shakes a stitch loose from the band. */
  const [strokes, setStrokes] = useState(0);
  const input = useRef<HTMLTextAreaElement>(null);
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
  const queued = chat.queued[sessionId] ?? 0;

  const submit = async () => {
    const text = prompt.trim();
    if (!text || busy) return;
    const key = draftKey;
    setDraft(key, "");
    const { failedIn } = await send(text);
    if (failedIn !== null) setDraft(failedIn || "new", text);
  };

  // Kemchyk does nothing until the question below the messages is answered.
  const waiting = chat.permissions.length + chat.questions.length > 0;

  return (
    <div className={`chat ${fresh ? "is-fresh" : ""}`}>
      <MessageList
        key={sessionId}
        messages={messages}
        footer={
          busy && <StitchLoader label={waiting ? tr("Waiting for you", "Чекаю на вас") : queued > 0 ? tr(`Working, ${queued} more in line`, `Працюю, ще в черзі: ${queued}`) : tr("Working", "Працюю")} />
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
        <StitchBand running={busy} strokes={strokes} />
        <div className="composer" onClick={() => input.current?.focus()}>
          <textarea
            ref={input}
            rows={1}
            aria-label={tr("Message", "Повідомлення")}
            placeholder={
              busy
                ? tr("Kemchyk is working. Write the next message", "Кемчик працює. Можна писати наступне повідомлення")
                : tr("Ask Kemchyk to build, fix or explain", "Попросіть Кемчика зробити, виправити чи пояснити")
            }
            value={prompt}
            onChange={(e) => {
              setDraft(draftKey, e.target.value);
              setStrokes((n) => n + 1);
            }}
            onKeyDown={(e) => {
              if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
              if (sendKey === "ctrl-enter" && !e.ctrlKey && !e.metaKey) return;
              e.preventDefault();
              void submit();
            }}
          />
          <div className="composer-bar" onClick={(e) => e.stopPropagation()}>
            <div className="composer-picks">
              <FolderPicker />
              <ModePicker />
              <ModelPicker go={go} />
            </div>
            {busy ? (
              <button
                className="send-btn is-stop"
                title={tr("Stop", "Зупинити")}
                aria-label={tr("Stop", "Зупинити")}
                onClick={() => void cancel()}
              >
                <Square size={12} fill="currentColor" />
              </button>
            ) : (
              <button
                className="send-btn"
                title={`${tr("Send", "Надіслати")} (${sendKey === "enter" ? "Enter" : "Ctrl+Enter"})`}
                aria-label={tr("Send", "Надіслати")}
                disabled={!prompt.trim() || !activeModel}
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
