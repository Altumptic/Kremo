// The only module that talks to the Tauri shell.
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { getCurrentWindow, UserAttentionType } from "@tauri-apps/api/window";
import type { DaemonInfo, ProxyResponse } from "./types";

export const getDaemonInfo = () => invoke<DaemonInfo>("get_daemon_info");
/** Starts the core again. force: also one that works. */
export const restartCore = (force = false) => invoke<void>("restart_core", { force });

/** Port 0 is any free one, and an empty path the core of this app. */
export interface CoreChoice {
  port: number;
  path: string;
}
export const coreChoice = () => invoke<CoreChoice>("core_choice");
export const setCorePort = (port: number) => invoke<CoreChoice>("set_core_port", { port });
export const resetCorePath = () => invoke<CoreChoice>("reset_core_path");
/** Null when the person chose nothing. */
export const pickCore = (title: string) => invoke<CoreChoice | null>("pick_core", { title });
export const startSseStream = (workspaceId: string) =>
  invoke<void>("start_sse_stream", { workspaceId });
export const toggleWidget = () => invoke<void>("toggle_widget");
export const hideWidget = () => invoke<void>("hide_widget");
export const showMainWindow = () => invoke<void>("show_main_window");

/** Where a page of the side panel's browser goes, over the main window. */
export interface Bounds {
  x: number;
  y: number;
  width: number;
  height: number;
}
/** Opens a page in a tab, which is made when there is none with this id. */
export const browserOpen = (id: number, url: string, bounds: Bounds) =>
  invoke<void>("browser_open", { id, url, bounds });
/** Shows one tab and hides the others. Without bounds, hides them all. */
export const browserPlace = (id: number | null, bounds: Bounds | null) =>
  invoke<void>("browser_place", { id, bounds });
export const browserGo = (id: number, action: "back" | "forward" | "reload" | "close") =>
  invoke<void>("browser_go", { id, action });
/** Closes every tab, also those a reload of the window forgot. */
export const browserReset = () => invoke<void>("browser_reset");

/** A profile of a browser on this computer that cookies can come from. */
export interface CookieSource {
  id: string;
  browser: string;
  profile: string;
}
export const cookieSources = () => invoke<CookieSource[]>("cookie_sources");
/** The sites a profile has cookies of. The cookies themselves never come here. */
export const cookieSites = (source: string) => invoke<{ site: string; count: number }[]>("cookie_sites", { source });
/** Copies the cookies of some sites into the panel's browser. */
export const importCookies = (source: string, sites: string[]) =>
  invoke<number>("import_cookies", { source, sites });
/** Asks for an exported file. null when none was chosen. */
export const importCookieFile = (title: string) => invoke<number | null>("import_cookie_file", { title });
export const clearCookies = () => invoke<number>("clear_cookies");

export interface FileInfo {
  /** The full path. */
  path: string;
  name: string;
  kind: "folder" | "image" | "video" | "audio" | "file";
  size: number;
  /** Milliseconds since 1970. */
  modified: number;
}
/** What a path in a text stands for, read from a folder. null is nothing. */
export const fileInfo = (path: string, base: string) => invoke<FileInfo | null>("file_info", { path, base });
/** Shows a file in the system's file manager, without opening it. */
export const revealFile = (path: string) => invoke<void>("reveal_file", { path });
/** The address of a picture, video or sound of this computer, for the page. */
export const mediaUrl = (file: FileInfo) => `${convertFileSrc(file.path, "iskro-media")}?v=${file.modified}`;

/** Asks for folders with the system's dialog. */
export const pickFolders = (title: string, start: string) =>
  invoke<string[]>("pick_folders", { title, start });
/** The home folder and every drive. */
export const wholeComputer = () => invoke<{ home: string; roots: string[] }>("whole_computer");

export interface UserBrowser {
  name: string;
  path: string;
  /** What drives it. "other" can only be handed links. */
  kind: "chromium" | "firefox" | "tor" | "other" | string;
}
export interface Browsers {
  found: UserBrowser[];
  /** null is the system's own choice. */
  chosen: UserBrowser | null;
}
export const listBrowsers = () => invoke<Browsers>("list_browsers");
export const chooseBrowser = (path: string) => invoke<Browsers>("choose_browser", { path });
export const pickBrowser = (title: string) => invoke<Browsers>("pick_browser", { title });
/** Opens a page in the chosen browser. */
export const openInBrowser = (url: string) => invoke<void>("open_link", { url });

export const keepAwake = (system: boolean, screen: boolean) =>
  invoke<void>("keep_awake", { system, screen });
/** The tray menu speaks the language of the interface. */
export const setLanguage = (ukrainian: boolean) => invoke<void>("set_language", { ukrainian });
export const setAppIcon = (name: string) => invoke<void>("set_app_icon", { name });
export const quitOnClose = (quit: boolean) => invoke<void>("quit_on_close", { quit });

export const minimizeWindow = () => getCurrentWindow().minimize();
export const toggleMaximize = () => getCurrentWindow().toggleMaximize();
/** The shell hides the window to the tray, or quits when told to. */
export const closeWindow = () => getCurrentWindow().close();
/** Flashes the taskbar button until the window is opened. */
export const requestAttention = () =>
  getCurrentWindow().requestUserAttention(UserAttentionType.Informational);
/** Matches native menus and dialogs to the theme. */
export const setWindowTheme = (scheme: "light" | "dark") => getCurrentWindow().setTheme(scheme);

export const rawRequest = <T>(method: string, path: string, body?: unknown) =>
  invoke<ProxyResponse<T>>("iskro_request", { method, path, body: body ?? null });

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
