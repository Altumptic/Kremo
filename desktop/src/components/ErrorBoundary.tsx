import React from "react";
import { errorMessage } from "../lib/errors";
import { tr } from "../lib/i18n";

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: unknown }
> {
  state: { error: unknown } = { error: null };

  static getDerivedStateFromError(error: unknown) {
    return { error };
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="boot-screen" role="alert">
        <div className="boot-error">
          <strong>{tr("Something broke in this window", "У цьому вікні щось зламалося")}</strong>
          <p>{errorMessage(this.state.error)}</p>
          <button className="btn btn-primary" onClick={() => location.reload()}>
            {tr("Reload", "Перезавантажити")}
          </button>
        </div>
      </div>
    );
  }
}
