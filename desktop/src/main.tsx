import React from "react";
import ReactDOM from "react-dom/client";
import "./styles/index.css";
import App from "./App";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { KremoProvider } from "./state/KremoStore";
import { UiProvider } from "./state/ui";
import { WidgetView } from "./views/WidgetView";

const role =
  new URLSearchParams(window.location.search).get("mode") === "widget" ? "widget" : "main";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <UiProvider>
        <KremoProvider role={role}>{role === "widget" ? <WidgetView /> : <App />}</KremoProvider>
      </UiProvider>
    </ErrorBoundary>
  </React.StrictMode>,
);
