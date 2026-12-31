import React, { useEffect, useRef, useState } from "react";
import { ArrowRight, X } from "lucide-react";
import * as bridge from "../lib/bridge";
import { tr } from "../lib/i18n";
import { passcodeError } from "../lib/passcode";
import { useSettings } from "../lib/settings";
import { useKremo } from "../state/KremoStore";
import { StitchBand, StitchGhost } from "./StitchCanvas";
import { WindowControls } from "./WindowControls";

/** Covers a window until the passcode is given. It shows nothing of the work. */
export const LockScreen: React.FC<{ widget?: boolean }> = ({ widget }) => {
  const { phase, unlock } = useKremo();
  useSettings();
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [strokes, setStrokes] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const focus = () => input.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && widget) void bridge.hideWidget();
    };
    focus();
    window.addEventListener("focus", focus);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("focus", focus);
      window.removeEventListener("keydown", onKey);
    };
  }, [widget]);

  if (phase.status !== "locked") return null;
  const { lock } = phase;
  const doing = lock.sealed
    ? tr("Enter your passcode to open Kremo", "Введіть код, щоб відкрити Kremo")
    : lock.waiting
      ? tr("Kemchyk is waiting for you", "Кемчик чекає на вас")
      : lock.busy
        ? tr("Kemchyk is working", "Кемчик працює")
        : tr("Kemchyk is resting", "Кемчик відпочиває");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!code || busy) return;
    setBusy(true);
    setError("");
    try {
      await unlock(code);
    } catch (reason) {
      setError(passcodeError(reason));
      setCode("");
      setBusy(false);
      requestAnimationFrame(() => input.current?.focus());
    }
  };

  return (
    <div className={`lock ${widget ? "is-widget" : ""}`}>
      <header className="titlebar" data-tauri-drag-region>
        <div className="crumbs" data-tauri-drag-region />
        {widget ? (
          <button className="icon-btn" aria-label={tr("Hide", "Сховати")} onClick={() => void bridge.hideWidget()}>
            <X size={15} />
          </button>
        ) : (
          <WindowControls />
        )}
      </header>
      <form className="lock-body" onSubmit={(e) => void submit(e)}>
        <StitchGhost size={widget ? 130 : 230} asleep={!lock.busy && !lock.waiting && !lock.sealed} />
        <div className="lock-band">
          <StitchBand running={lock.busy || busy} strokes={strokes} />
        </div>
        <p role="status">{doing}</p>
        <div className={`lock-field ${error ? "is-wrong" : ""}`}>
          <input
            ref={input}
            type="password"
            autoComplete="off"
            aria-label={tr("Passcode", "Код доступу")}
            aria-invalid={Boolean(error)}
            placeholder={tr("Passcode", "Код доступу")}
            value={code}
            readOnly={busy}
            onChange={(e) => {
              setCode(e.target.value);
              setStrokes((n) => n + 1);
              if (error) setError("");
            }}
          />
          <button className="send-btn" aria-label={tr("Unlock", "Розблокувати")} title={tr("Unlock", "Розблокувати")} disabled={!code || busy}>
            <ArrowRight size={18} strokeWidth={2.4} />
          </button>
        </div>
        <p className="lock-error" role="alert">
          {error}
        </p>
      </form>
    </div>
  );
};
