// Brings sign-ins into the panel's browser: cookies of the sites the person
// picks, from a browser of theirs or from a file.
import React, { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { FileUp } from "lucide-react";
import { Loading } from "../components/common";
import { Frame } from "../components/Frame";
import { count } from "../lib/activity";
import * as bridge from "../lib/bridge";
import { errorMessage } from "../lib/errors";
import { tr } from "../lib/i18n";
import { useUi } from "../state/ui";

export const CookieImport: React.FC<{ onClose: () => void; onDone: () => void }> = ({ onClose, onDone }) => {
  const { notify } = useUi();
  const [sources, setSources] = useState<bridge.CookieSource[] | null>(null);
  const [source, setSource] = useState("");
  const [sites, setSites] = useState<{ site: string; count: number }[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    bridge.cookieSources().then(
      (found) => {
        setSources(found);
        setSource(found[0]?.id ?? "");
      },
      (e) => {
        setSources([]);
        setError(errorMessage(e));
      },
    );
  }, []);

  useEffect(() => {
    setSites(null);
    setPicked(new Set());
    setError("");
    if (!source) return;
    let over = false;
    bridge.cookieSites(source).then(
      (found) => !over && setSites(found),
      (e) => {
        if (over) return;
        setSites([]);
        setError(`${tr("Could not read this browser", "Не вдалося прочитати цей браузер")}: ${errorMessage(e)}`);
      },
    );
    return () => {
      over = true;
    };
  }, [source]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (sites ?? []).filter((s) => s.site.includes(q));
  }, [sites, query]);
  const all = shown.length > 0 && shown.every((s) => picked.has(s.site));

  const toggle = (names: string[], on: boolean) =>
    setPicked((old) => {
      const next = new Set(old);
      for (const name of names) {
        if (on) next.add(name);
        else next.delete(name);
      }
      return next;
    });

  const run = async (what: () => Promise<number | null>) => {
    setBusy(true);
    setError("");
    try {
      const n = await what();
      if (n === null) return;
      notify("success", tr(`Imported ${count(n, ["cookie", "cookies"], ["", "", ""])}.`, `Перенесено кукі: ${n}.`));
      onDone();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return createPortal(
    <Frame
      title={<h2>{tr("Bring sign-ins here", "Перенести входи сюди")}</h2>}
      label={tr("Import cookies", "Імпорт кукі")}
      busy={busy}
      onClose={onClose}
      onSubmit={() => picked.size > 0 && void run(() => bridge.importCookies(source, [...picked]))}
    >
      <p className="muted">
        {tr(
          "Pick the sites, and their cookies are copied into Kremo's browser, so you are signed in there too. Kemchyk never sees cookies.",
          "Виберіть сайти, і їхні кукі буде скопійовано в браузер Kremo, тож ви й там будете з входом. Кемчик кукі не бачить.",
        )}
      </p>
      {!sources ? (
        <Loading />
      ) : sources.length === 0 ? (
        <p>{tr("No Firefox, Zen, LibreWolf, Waterfox or Floorp here. Use a file below.", "Firefox, Zen, LibreWolf, Waterfox чи Floorp тут не знайдено. Скористайтеся файлом нижче.")}</p>
      ) : (
        <>
          <select className="select" aria-label={tr("Browser", "Браузер")} value={source} disabled={busy} onChange={(e) => setSource(e.target.value)}>
            {sources.map((s) => (
              <option key={s.id} value={s.id}>
                {s.browser} ({s.profile})
              </option>
            ))}
          </select>
          <input
            className="input"
            type="search"
            aria-label={tr("Find a site", "Знайти сайт")}
            placeholder={tr("Find a site", "Знайти сайт")}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
          />
          {!sites ? (
            <Loading />
          ) : shown.length === 0 ? (
            <p className="muted small">{tr("No such sites.", "Таких сайтів немає.")}</p>
          ) : (
            <div className="sites">
              <label>
                <input type="checkbox" checked={all} disabled={busy} onChange={(e) => toggle(shown.map((s) => s.site), e.target.checked)} />
                <span>{query.trim() ? tr("All found", "Усі знайдені") : tr("All sites", "Усі сайти")}</span>
                <small>{shown.length}</small>
              </label>
              {shown.map((s) => (
                <label key={s.site}>
                  <input type="checkbox" checked={picked.has(s.site)} disabled={busy} onChange={(e) => toggle([s.site], e.target.checked)} />
                  <span className="one-line">{s.site}</span>
                  <small>{s.count}</small>
                </label>
              ))}
            </div>
          )}
        </>
      )}
      {error && <p className="error-text">{error}</p>}
      <p className="muted small">
        {tr(
          "Chrome, Edge, Brave and Opera lock their cookies to themselves, and Kremo does not break that lock. Export a cookies.txt or JSON file there with an extension such as Cookie-Editor, then choose it here. Delete the file afterwards: it opens your accounts.",
          "Chrome, Edge, Brave та Opera тримають свої кукі під замком, і Kremo його не ламає. Експортуйте там файл cookies.txt або JSON розширенням на кшталт Cookie-Editor і виберіть його тут. Потім видаліть файл: він відкриває доступ до ваших акаунтів.",
        )}
      </p>
      <div className="dialog-actions">
        <button
          type="button"
          className="btn"
          disabled={busy}
          onClick={() => void run(() => bridge.importCookieFile(tr("Choose an exported cookies file", "Виберіть експортований файл кукі")))}
        >
          <FileUp size={14} /> {tr("From a file...", "З файлу...")}
        </button>
        <button type="submit" className="btn btn-primary" disabled={busy || picked.size === 0}>
          {busy ? tr("Copying...", "Переношу...") : `${tr("Import", "Перенести")}${picked.size ? ` (${picked.size})` : ""}`}
        </button>
      </div>
    </Frame>,
    document.body,
  );
};
