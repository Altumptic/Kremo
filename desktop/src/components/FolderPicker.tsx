import React, { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Folder, FolderOpen, FolderPlus, Folders, HardDrive, X } from "lucide-react";
import { api } from "../lib/api";
import * as bridge from "../lib/bridge";
import { errorMessage } from "../lib/errors";
import { tr } from "../lib/i18n";
import { joinRoots, samePath } from "../lib/places";
import { baseName } from "../lib/time";
import type { Project } from "../lib/types";
import { useKremo } from "../state/KremoStore";
import { useUi } from "../state/ui";

const RECENT = 7;

/** Where Kemchyk works: a folder, a project of several, or the computer. */
export const FolderPicker: React.FC<{ below?: boolean }> = ({ below }) => {
  const { place, openPlace, setRoots } = useKremo();
  const { notify } = useUi();
  const [open, setOpen] = useState(false);
  const [recent, setRecent] = useState<Project[]>([]);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    api.listProjects().then((list) => setRecent(list ?? []), () => undefined);
    const outside = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("pointerdown", outside);
    return () => window.removeEventListener("pointerdown", outside);
  }, [open]);

  const attempt = async (what: () => Promise<void>) => {
    try {
      await what();
    } catch (e) {
      notify("error", errorMessage(e));
    }
  };

  const pick = () =>
    attempt(async () => {
      const [first, ...rest] = await bridge.pickFolders(
        tr("Choose the folder to work in, or several for one project", "Виберіть теку для роботи або кілька для одного проєкту"),
        place.path,
      );
      if (!first) return;
      setOpen(false);
      openPlace(first, false, rest.length ? rest : undefined);
    });

  const add = () =>
    attempt(async () => {
      const more = await bridge.pickFolders(tr("Add folders to the project", "Додати теки до проєкту"), place.path);
      if (more.length) setRoots(joinRoots(place.path, place.roots, more));
    });

  const whole = () =>
    attempt(async () => {
      const { home } = await bridge.wholeComputer();
      setOpen(false);
      openPlace(home, true);
    });

  const move = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      setOpen(false);
      box.current?.querySelector<HTMLElement>(".chip")?.focus();
    }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const items = [...(box.current?.querySelectorAll<HTMLElement>(".menu-item, .menu-row button") ?? [])];
    const at = items.indexOf(document.activeElement as HTMLElement);
    items.at((at + (e.key === "ArrowDown" ? 1 : at < 0 ? 0 : -1)) % items.length)?.focus();
  };

  const several = !place.whole && place.roots.length > 0;
  const name = place.whole ? tr("Whole computer", "Увесь комп'ютер") : baseName(place.path);
  const Icon = place.whole ? HardDrive : several ? Folders : Folder;
  const others = recent.filter((p) => place.whole || !samePath(p.path, place.path)).slice(0, RECENT);

  return (
    <div className={`picker ${below ? "is-below" : ""}`} ref={box} onKeyDown={open ? move : undefined}>
      <button
        className="chip"
        aria-haspopup="true"
        aria-expanded={open}
        title={place.whole ? undefined : [place.path, ...place.roots].join("\n")}
        aria-label={`${tr("Kemchyk works in", "Кемчик працює в")}: ${name}`}
        onClick={() => setOpen((v) => !v)}
      >
        <Icon size={14} />
        <span>{name}</span>
        {several && <em>+{place.roots.length}</em>}
        <ChevronDown size={13} />
      </button>
      {open && (
        <div className="menu menu-folders">
          {!place.whole && (
            <>
              <div className="menu-title">{several ? tr("Folders of this project", "Теки цього проєкту") : tr("Working in", "Працюємо в")}</div>
              <div className="menu-row" title={place.path}>
                <Folder size={14} />
                <span>
                  <strong>{baseName(place.path)}</strong> <small>{place.path}</small>
                </span>
              </div>
              {place.roots.map((r) => (
                <div key={r} className="menu-row" title={r}>
                  <Folder size={14} />
                  <span>
                    <strong>{baseName(r)}</strong> <small>{r}</small>
                  </span>
                  <button
                    className="icon-btn icon-btn-sm"
                    title={tr("Take out of the project", "Прибрати з проєкту")}
                    aria-label={`${tr("Take out of the project", "Прибрати з проєкту")}: ${r}`}
                    onClick={() => setRoots(place.roots.filter((x) => x !== r))}
                  >
                    <X size={13} />
                  </button>
                </div>
              ))}
              <button className="menu-item" onClick={() => void add()}>
                <FolderPlus size={14} /> <span>{tr("Add a folder to the project", "Додати теку до проєкту")}</span>
              </button>
            </>
          )}
          <hr />
          <button className="menu-item" onClick={() => void pick()}>
            <FolderOpen size={14} /> <span>{tr("Open another folder", "Відкрити іншу теку")}</span>
          </button>
          <button
            className="menu-item"
            aria-pressed={place.whole}
            title={tr("Reads files on every drive. Asks before changing any.", "Читає файли на всіх дисках. Перед змінами питає.")}
            onClick={() => (place.whole ? setOpen(false) : void whole())}
          >
            <HardDrive size={14} /> <span>{tr("Whole computer, no folder", "Увесь комп'ютер, без теки")}</span>
            {place.whole && <Check size={14} />}
          </button>
          {others.length > 0 && (
            <>
              <div className="menu-title">{tr("Recent", "Нещодавні")}</div>
              <div className="menu-scroll">
                {others.map((p) => (
                  <button
                    key={p.path}
                    className="menu-item"
                    title={p.path}
                    onClick={() => {
                      setOpen(false);
                      openPlace(p.path);
                    }}
                  >
                    <Folder size={14} />
                    <span>
                      {baseName(p.path)} <small>{p.path}</small>
                    </span>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
};
