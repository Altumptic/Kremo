import React from "react";
import { useKremo } from "../state/KremoStore";
import { StitchMark } from "./Vyshyvanka";

export const StatusBar: React.FC = () => {
  const { daemon, activeModel, streamConnected, phase } = useKremo();
  const core = Boolean(daemon?.running);
  const live = core && streamConnected;
  const label = !core
    ? phase.status === "booting"
      ? "core starting"
      : "core offline"
    : live
      ? `core :${daemon?.port}`
      : "reconnecting";
  return (
    <footer className="status-bar">
      <div className="status-group">
        <span className="flex-row status-brand">
          <StitchMark size={11} />
          <strong>Kremo by Altumptic</strong>
          {daemon?.version && <span className="muted">{daemon.version}</span>}
        </span>
        <span className="pill pill-crimson">NO-TELEMETRY · LOCAL-FIRST · FAIL-CLOSED</span>
        {activeModel && <span className="status-model">model: {activeModel}</span>}
      </div>
      <div className="status-group">
        <span className="flex-row">
          <span className={`status-dot ${live ? "dot-ok" : "dot-err"}`} />
          {label}
        </span>
        <span className="muted">
          {daemon?.shortcut_ok === false ? "Alt+Space is taken · " : "Alt+Space widget · "}
          Ctrl+K palette
        </span>
      </div>
    </footer>
  );
};
