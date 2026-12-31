// The only module that talks to the Tauri shell.
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { getCurrentWindow, UserAttentionType } from "@tauri-apps/api/window";
import type { DaemonInfo, ProxyResponse } from "./types";

export const getDaemonInfo = () => invoke<DaemonInfo>("get_daemon_info");
export const restartCore = () => invoke<void>("restart_core");
export const startSseStream = (workspaceId: string) =>
  invoke<void>("start_sse_stream", { workspaceId });
export const toggleWidget = () => invoke<void>("toggle_widget");
export const hideWidget = () => invoke<void>("hide_widget");
export const showMainWindow = () => invoke<void>("show_main_window");

/** The page of the side panel's browser, drawn over the main window. */
export interface Bounds {
  x: number;
  y: number;
  width: number;
  height: number;
}
export const browserOpen = (url: string, bounds: Bounds) =>
  invoke<void>("browser_open", { url, bounds });
/** Moves the page, or hides it without bounds. */
export const browserPlace = (bounds: Bounds | null) => invoke<void>("browser_place", { bounds });
export const browserGo = (action: "back" | "forward" | "reload" | "close") =>
  invoke<void>("browser_go", { action });

export const minimizeWindow = () => getCurrentWindow().minimize();
export const toggleMaximize = () => getCurrentWindow().toggleMaximize();
/** The shell hides the window to the tray. */
export const closeWindow = () => getCurrentWindow().close();
/** Flashes the taskbar button until the window is opened. */
export const requestAttention = () =>
  getCurrentWindow().requestUserAttention(UserAttentionType.Informational);
/** Matches native menus and dialogs to the theme. */
export const setWindowTheme = (scheme: "light" | "dark") => getCurrentWindow().setTheme(scheme);

export const rawRequest = <T>(method: string, path: string, body?: unknown) =>
  invoke<ProxyResponse<T>>("kremo_request", { method, path, body: body ?? null });

/**
 * Subscribes to a shell event and returns a synchronous disposer that is safe
 * to call before the underlying listener has finished registering.
 */
export function subscribe<T>(
  name: string,
  handler: (payload: T) => void,
): { ready: Promise<void>; dispose: () => void } {
  let unlisten: UnlistenFn | null = null;
  let disposed = false;
  const ready = listen<T>(name, (event) => {
    if (!disposed) handler(event.payload);
  }).then((fn) => {
    if (disposed) fn();
    else unlisten = fn;
  });
  return {
    ready,
    dispose: () => {
      disposed = true;
      unlisten?.();
      unlisten = null;
    },
  };
}
