import React, { useState } from "react";
import { tr } from "../lib/i18n";
import type { CommandArgument } from "../lib/types";
import { Frame } from "./Frame";

/** Asks for the values a command needs before it runs. */
export const CommandArguments: React.FC<{
  title: string;
  args: CommandArgument[];
  onClose: () => void;
  onDone: (values: Record<string, string>) => void;
}> = ({ title, args, onClose, onDone }) => {
  const [values, setValues] = useState<Record<string, string>>({});
  const missing = args.some((a) => a.required && !values[a.id]?.trim());
  return (
    <Frame title={<h3>{title}</h3>} label={title} busy={false} onClose={onClose} onSubmit={() => !missing && onDone(values)}>
      {args.map((a, i) => (
        <label key={a.id} className="field">
          <span>{a.id === "TASK" ? tr("Task", "Завдання") : a.title || a.id}</span>
          <input
            className="input"
            autoFocus={i === 0}
            value={values[a.id] ?? ""}
            onChange={(e) => setValues((v) => ({ ...v, [a.id]: e.target.value }))}
          />
          {a.description && <small className="muted">{a.description}</small>}
        </label>
      ))}
      <div className="dialog-actions">
        <button type="button" className="btn" onClick={onClose}>
          {tr("Cancel", "Скасувати")}
        </button>
        <button className="btn btn-primary" disabled={missing}>
          {tr("Run", "Виконати")}
        </button>
      </div>
    </Frame>
  );
};
