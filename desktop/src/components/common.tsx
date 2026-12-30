import React from "react";
import { StitchLoader, StitchMark } from "./Vyshyvanka";

export const ViewHeader: React.FC<{
  icon: React.ReactNode;
  title: React.ReactNode;
  subtitle: React.ReactNode;
  actions?: React.ReactNode;
}> = ({ icon, title, subtitle, actions }) => (
  <header className="view-header">
    <div className="view-title">
      <h2>
        {icon}
        {title}
      </h2>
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
    <StitchMark size={28} />
    <strong>{title}</strong>
    {children && <p>{children}</p>}
  </div>
);

export const Loading: React.FC<{ label?: string }> = ({ label = "Loading" }) => (
  <div className="empty-state">
    <StitchLoader label={label} />
  </div>
);

export const ErrorNotice: React.FC<{ message: string; onRetry?: () => void }> = ({
  message,
  onRetry,
}) => (
  <div className="notice-box flex-between" role="alert">
    <span>{message}</span>
    {onRetry && (
      <button className="btn btn-sm" onClick={onRetry}>
        Retry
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
