import React, { useEffect, useRef, useState } from "react";
import { Search } from "lucide-react";

export interface PaletteAction {
  id: string;
  label: string;
  hint?: string;
  run: () => void;
}

interface Props {
  open: boolean;
  onClose: () => void;
  actions: PaletteAction[];
}

export const CommandPalette: React.FC<Props> = ({ open, onClose, actions }) => {
  const ref = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      setQuery("");
      setIndex(0);
      d.showModal();
    } else if (!open && d.open) d.close();
  }, [open]);

  const filtered = actions.filter((a) =>
    `${a.label} ${a.hint ?? ""}`.toLowerCase().includes(query.trim().toLowerCase()),
  );
  const current = Math.min(index, Math.max(0, filtered.length - 1));

  const run = (action: PaletteAction) => {
    onClose();
    action.run();
  };

  return (
    <dialog
      ref={ref}
      className="palette"
      aria-label="Command palette"
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
    >
      <div className="palette-search">
        <Search size={15} />
        <input
          autoFocus
          className="palette-input"
          role="combobox"
          aria-expanded="true"
          aria-controls="palette-list"
          aria-activedescendant={filtered[current] && `palette-${filtered[current].id}`}
          placeholder="Type to filter actions"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setIndex(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              const step = e.key === "ArrowDown" ? 1 : -1;
              if (filtered.length) setIndex((current + step + filtered.length) % filtered.length);
            } else if (e.key === "Enter" && !e.nativeEvent.isComposing && filtered[current]) {
              e.preventDefault();
              run(filtered[current]);
            }
          }}
        />
        <kbd>ESC</kbd>
      </div>
      <div className="palette-list" id="palette-list" role="listbox">
        {filtered.length === 0 && <div className="palette-empty">No matching commands.</div>}
        {filtered.map((a, i) => (
          <button
            key={a.id}
            id={`palette-${a.id}`}
            role="option"
            aria-selected={i === current}
            className="palette-item"
            onMouseMove={() => setIndex(i)}
            onClick={() => run(a)}
          >
            <span>{a.label}</span>
            {a.hint && <kbd>{a.hint}</kbd>}
          </button>
        ))}
      </div>
    </dialog>
  );
};
