import React from "react";
import ReactDOM from "react-dom/client";
import "./styles/index.css";
import App from "./App";
import { LockScreen } from "./components/LockScreen";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { setWindowTheme } from "./lib/bridge";
import { watchActivity } from "./lib/idle";
import { startSettings } from "./lib/settings";
import { KremoProvider, useKremo } from "./state/KremoStore";
import { UiProvider } from "./state/ui";
import { WidgetView } from "./views/WidgetView";

const role =
  new URLSearchParams(window.location.search).get("mode") === "widget" ? "widget" : "main";

// Native menus are cosmetic: a shell that refuses keeps its own colors.
startSettings((scheme) => void setWindowTheme(scheme).catch(() => undefined));

watchActivity();

/** While locked nothing of the app stays mounted, so none of it is in memory. */
const Window: React.FC = () => {
  const widget = role === "widget";
  if (useKremo().phase.status === "locked") return <LockScreen widget={widget} />;
  return widget ? <WidgetView /> : <App />;
};

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <UiProvider>
        <KremoProvider role={role}>
          <Window />
        </KremoProvider>
      </UiProvider>
    </ErrorBoundary>
  </React.StrictMode>,
);
