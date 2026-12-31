import React from "react";
import ReactDOM from "react-dom/client";
import "./styles/index.css";
import App from "./App";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { setWindowTheme } from "./lib/bridge";
import { startSettings } from "./lib/settings";
import { KremoProvider } from "./state/KremoStore";
import { UiProvider } from "./state/ui";
import { WidgetView } from "./views/WidgetView";

const role =
  new URLSearchParams(window.location.search).get("mode") === "widget" ? "widget" : "main";

// Native menus are cosmetic: a shell that refuses keeps its own colors.
startSettings((scheme) => void setWindowTheme(scheme).catch(() => undefined));

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <UiProvider>
        <KremoProvider role={role}>{role === "widget" ? <WidgetView /> : <App />}</KremoProvider>
      </UiProvider>
    </ErrorBoundary>
  </React.StrictMode>,
);
