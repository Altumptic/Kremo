import React from "react";
import { errorMessage } from "../lib/errors";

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
          <strong>Something broke in this window</strong>
          <p>{errorMessage(this.state.error)}</p>
          <button className="btn btn-primary" onClick={() => location.reload()}>
            Reload
          </button>
        </div>
      </div>
    );
  }
}
