import React, { useCallback, useState } from "react";
import type { Tab } from "../lib/storage";
import { StitchLoader, StitchMark } from "./Vyshyvanka";
import { tr } from "../lib/i18n";

export interface ViewProps {
  active: boolean;
  go: (tab: Tab) => void;
}

export const ViewHeader: React.FC<{
  title: React.ReactNode;
  subtitle: React.ReactNode;
  actions?: React.ReactNode;
}> = ({ title, subtitle, actions }) => (
  <header className="view-header">
    <div>
      <h2>{title}</h2>
      <p>{subtitle}</p>
    </div>
    {actions && <div className="flex-row">{actions}</div>}
  </header>
);

export const EmptyState: React.FC<{ title: string; children?: React.ReactNode }> = ({
  title,
  children,
}) => (
  <div className="empty-state">
    <StitchMark size={34} />
    <strong>{title}</strong>
    {children && <p>{children}</p>}
  </div>
);

export const Loading: React.FC<{ label?: string }> = ({ label = tr("Loading", "Завантаження") }) => (
  <div className="empty-state">
    <StitchLoader label={label} />
  </div>
);

export const ErrorNotice: React.FC<{ message: string; onRetry?: () => void }> = ({
  message,
  onRetry,
}) => (
  <div className="notice notice-bad" role="alert">
    <span>{message}</span>
    {onRetry && (
      <button className="btn btn-sm" onClick={onRetry}>
        {tr("Try again", "Спробувати ще")}
      </button>
    )}
  </div>
);

export const Toggle: React.FC<{
  checked: boolean;
  label: string;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}> = ({ checked, label, disabled, onChange }) => (
  <label className="toggle" title={label}>
    <input
      type="checkbox"
      aria-label={label}
      checked={checked}
      disabled={disabled}
      onChange={(e) => onChange(e.target.checked)}
    />
    <span className="toggle-slider" />
  </label>
);

export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: [T, string][];
  onChange: (value: T) => void;
}) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map(([id, text]) => (
        <button key={id} aria-pressed={value === id} onClick={() => onChange(id)}>
          {text}
        </button>
      ))}
    </div>
  );
}

/**
 * Items being deleted, which leave the list at once. One comes back when its
 * deletion fails.
 */
export function useLeaving(): [string[], (name: string, remove: () => Promise<void>) => Promise<void>] {
  const [leaving, setLeaving] = useState<string[]>([]);
  const leave = useCallback(async (name: string, remove: () => Promise<void>) => {
    setLeaving((list) => [...list, name]);
    try {
      await remove();
    } finally {
      setLeaving((list) => list.filter((n) => n !== name));
    }
  }, []);
  return [leaving, leave];
}
