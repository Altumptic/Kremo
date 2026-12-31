import React, { useState } from "react";
import { Lock } from "lucide-react";
import { tr } from "../lib/i18n";
import { PASSCODE_MIN, passcodeError } from "../lib/passcode";
import { useKremo } from "../state/KremoStore";
import { useUi } from "../state/ui";

const Field: React.FC<{ label: string; value: string; onChange: (v: string) => void; focus?: boolean }> = ({
  label,
  value,
  onChange,
  focus,
}) => (
  <label className="field">
    <span>{label}</span>
    <input
      className="input"
      type="password"
      autoComplete="off"
      autoFocus={focus}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  </label>
);

/** Sets, changes or turns off the passcode. */
const Form: React.FC<{ mode: "set" | "change" | "off"; onDone: () => void }> = ({ mode, onDone }) => {
  const { changePasscode } = useKremo();
  const { notify } = useUi();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const asksNext = mode !== "off";

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (asksNext && [...next].length < PASSCODE_MIN) {
      setError(tr(`Use at least ${PASSCODE_MIN} characters.`, `Потрібно щонайменше ${PASSCODE_MIN} символи.`));
      return;
    }
    if (asksNext && next !== again) {
      setError(tr("The two passcodes differ.", "Коди не збігаються."));
      return;
    }
    setBusy(true);
    setError("");
    try {
      const skipped = await changePasscode(current, asksNext ? next : "");
      notify(
        "success",
        mode === "off"
          ? tr("The passcode is off.", "Код вимкнено.")
          : tr("Done. Ctrl+L locks the screen.", "Готово. Ctrl+L блокує екран."),
      );
      if (skipped.length) {
        notify(
          "info",
          tr(
            `Open in another Kremo right now, will follow next time: ${skipped.join(", ")}`,
            `Зараз відкрито в іншому Kremo, зміниться наступного разу: ${skipped.join(", ")}`,
          ),
        );
      }
      onDone();
    } catch (reason) {
      setError(passcodeError(reason));
      setBusy(false);
    }
  };

  return (
    <form className="passcode-form" onSubmit={(e) => void submit(e)}>
      {mode !== "set" && <Field focus label={tr("Current passcode", "Поточний код")} value={current} onChange={setCurrent} />}
      {asksNext && (
        <>
          <Field focus={mode === "set"} label={tr("New passcode", "Новий код")} value={next} onChange={setNext} />
          <Field label={tr("Once more", "Ще раз")} value={again} onChange={setAgain} />
        </>
      )}
      {error && <p className="error-text" role="alert">{error}</p>}
      <div className="flex-row">
        <button className="btn btn-primary" disabled={busy}>
          {busy
            ? tr("Encrypting...", "Шифрую...")
            : mode === "set"
              ? tr("Turn on", "Увімкнути")
              : mode === "change"
                ? tr("Change", "Змінити")
                : tr("Turn off", "Вимкнути")}
        </button>
        <button type="button" className="btn" disabled={busy} onClick={onDone}>
          {tr("Cancel", "Скасувати")}
        </button>
      </div>
    </form>
  );
};

/** autoLock is the row with the delay, which Settings draws like its others. */
export const Passcode: React.FC<{ autoLock: React.ReactNode; onLock: () => void }> = ({ autoLock, onLock }) => {
  const { passcode, lockScreen } = useKremo();
  const [form, setForm] = useState<"set" | "change" | "off" | null>(null);

  return (
    <>
      <p className="settings-note">
        {tr(
          "The passcode hides Kremo and encrypts your chats, keys and logins on this computer. Kemchyk keeps working behind the lock.",
          "Код ховає Kremo і шифрує чати, ключі та входи на цьому комп’ютері. Кемчик працює далі, навіть коли екран заблоковано.",
        )}
      </p>
      {form ? (
        <Form key={form} mode={form} onDone={() => setForm(null)} />
      ) : passcode ? (
        <div className="rows">
          <div className="row">
            <div className="row-text">
              <strong>{tr("Lock now", "Заблокувати зараз")}</strong>
              <p>{tr("Ctrl+L from anywhere in Kremo.", "Ctrl+L з будь-якого місця в Kremo.")}</p>
            </div>
            <button
              className="btn btn-sm"
              onClick={() => {
                onLock();
                void lockScreen();
              }}
            >
              <Lock size={13} /> {tr("Lock", "Заблокувати")}
            </button>
          </div>
          {autoLock}
          <div className="row">
            <div className="row-text">
              <strong>{tr("Passcode", "Код доступу")}</strong>
              <p>{tr("Turning it off decrypts your data.", "Без коду дані буде розшифровано.")}</p>
            </div>
            <div className="flex-row">
              <button className="btn btn-sm" onClick={() => setForm("change")}>
                {tr("Change", "Змінити")}
              </button>
              <button className="btn btn-sm" onClick={() => setForm("off")}>
                {tr("Turn off", "Вимкнути")}
              </button>
            </div>
          </div>
        </div>
      ) : (
        <button className="btn btn-primary" onClick={() => setForm("set")}>
          <Lock size={14} /> {tr("Set a passcode", "Встановити код")}
        </button>
      )}
      <div className="passcode-facts">
        <p>
          <strong>{tr("There is no way to recover it.", "Відновити код неможливо.")}</strong>{" "}
          {tr(
            "If you forget it, the chats and keys stay encrypted for good.",
            "Якщо його забути, чати й ключі назавжди залишаться зашифрованими.",
          )}
        </p>
        <p>
          {tr(
            "Project files, skills, logs and config files you wrote yourself are not encrypted. The terminal asks for the same passcode.",
            "Файли проєктів, навички, журнали та файли налаштувань, які ви писали самі, не шифруються. Термінал просить той самий код.",
          )}
        </p>
      </div>
    </>
  );
};
