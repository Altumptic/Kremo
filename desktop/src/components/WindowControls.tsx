import React from "react";
import { Minus, Square, X } from "lucide-react";
import * as bridge from "../lib/bridge";
import { tr } from "../lib/i18n";

export const WindowControls: React.FC = () => (
  <div className="window-controls">
    <button aria-label={tr("Minimize", "Згорнути")} onClick={() => void bridge.minimizeWindow()}>
      <Minus size={15} />
    </button>
    <button aria-label={tr("Maximize", "Розгорнути")} onClick={() => void bridge.toggleMaximize()}>
      <Square size={12} />
    </button>
    <button className="is-close" aria-label={tr("Close to tray", "Сховати в область сповіщень")} onClick={() => void bridge.closeWindow()}>
      <X size={16} />
    </button>
  </div>
);
