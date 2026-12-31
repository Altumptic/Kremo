// Toasts and confirmation dialogs shared by all views.
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { tr } from "../lib/i18n";

export type ToastKind = "info" | "success" | "error";

interface Toast {
  id: number;
  kind: ToastKind;
  text: string;
}

export interface ConfirmOptions {
  title: string;
  body: string;
  confirmLabel: string;
}

interface UiApi {
  notify: (kind: ToastKind, text: string) => void;
  confirm: (options: ConfirmOptions) => Promise<boolean>;
}

const UiContext = createContext<UiApi | null>(null);

export function useUi(): UiApi {
  const ctx = useContext(UiContext);
  if (!ctx) throw new Error("useUi outside UiProvider");
  return ctx;
}

export const UiProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [dialog, setDialog] = useState<(ConfirmOptions & { done: (ok: boolean) => void }) | null>(
    null,
  );
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => {
    setToasts((list) => list.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback(
    (kind: ToastKind, text: string) => {
      const id = nextId.current++;
      setToasts((list) => [...list.filter((t) => t.text !== text), { id, kind, text }].slice(-4));
      setTimeout(() => dismiss(id), kind === "error" ? 9000 : 4000);
    },
    [dismiss],
  );

  const pending = useRef<((ok: boolean) => void) | null>(null);
  const confirm = useCallback(
    (options: ConfirmOptions) =>
      new Promise<boolean>((resolve) => {
        // A newer question cancels the one still open.
        pending.current?.(false);
        const done = (ok: boolean) => {
          pending.current = null;
          setDialog(null);
          resolve(ok);
        };
        pending.current = done;
        setDialog({ ...options, done });
      }),
    [],
  );

  const value = useMemo(() => ({ notify, confirm }), [notify, confirm]);

  return (
    <UiContext.Provider value={value}>
      {children}
      <div className="toast-stack" role="status" aria-live="polite">
        {toasts.map((t) => (
          <button key={t.id} className={`toast toast-${t.kind}`} onClick={() => dismiss(t.id)}>
            {t.text}
          </button>
        ))}
      </div>
      {dialog && <ConfirmDialog {...dialog} />}
    </UiContext.Provider>
  );
};

const ConfirmDialog: React.FC<ConfirmOptions & { done: (ok: boolean) => void }> = ({
  title,
  body,
  confirmLabel,
  done,
}) => {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);

  return (
    <dialog
      ref={ref}
      className="dialog"
      onCancel={(e) => {
        e.preventDefault();
        done(false);
      }}
    >
      <h3>{title}</h3>
      <p>{body}</p>
      <div className="dialog-actions">
        {/* Cancel is focused first: destructive actions stay deliberate. */}
        <button className="btn" autoFocus onClick={() => done(false)}>
          {tr("Cancel", "Скасувати")}
        </button>
        <button className="btn btn-primary" onClick={() => done(true)}>
          {confirmLabel}
        </button>
      </div>
    </dialog>
  );
};
