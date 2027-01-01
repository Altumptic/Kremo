// A dialog with a form, a title and a cross.
import React, { useEffect, useRef } from "react";
import { X } from "lucide-react";
import { tr } from "../lib/i18n";

export const Frame: React.FC<{
  title: React.ReactNode;
  label: string;
  busy: boolean;
  onClose: () => void;
  onSubmit: () => void;
  children: React.ReactNode;
}> = ({ title, label, busy, onClose, onSubmit, children }) => {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!ref.current || ref.current.open) return;
    ref.current.showModal();
    // It would begin on the cross otherwise.
    ref.current.querySelector<HTMLElement>("input, textarea, select")?.focus();
  }, []);
  return (
    <dialog
      ref={ref}
      className="dialog connect"
      aria-label={label}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit();
        }}
      >
        <div className="flex-between">
          {title}
          <button type="button" className="icon-btn" aria-label={tr("Close", "Закрити")} disabled={busy} onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        {children}
      </form>
    </dialog>
  );
};
