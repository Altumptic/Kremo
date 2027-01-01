import React, { useEffect, useState } from "react";
import { Undo2 } from "lucide-react";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { tr } from "../lib/i18n";
import { withoutNotes } from "../lib/parts";
import type { UndoPreview, UndoRequest } from "../lib/types";
import { useKremo } from "../state/KremoStore";
import { Loading, Toggle } from "./common";
import { Counts } from "./Diff";
import { Frame } from "./Frame";

/** Asks what to take back of everything since a message, the latest one without an id. */
export const RollbackDialog: React.FC<{
  messageId?: string;
  onClose: () => void;
  onRun: (request: UndoRequest) => Promise<boolean>;
}> = ({ messageId, onClose, onRun }) => {
  const { workspaceId, sessionId } = useKremo();
  const [preview, setPreview] = useState<UndoPreview | null>(null);
  const [failed, setFailed] = useState("");
  const [files, setFiles] = useState(true);
  const [chat, setChat] = useState(true);
  const [overwrite, setOverwrite] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let over = false;
    api.undoPreview(workspaceId, sessionId, messageId).then(
      (p) => {
        if (over) return;
        setPreview(p);
        setFiles(p.files.length > 0);
        setChat(!p.compacted);
      },
      (e: unknown) => !over && setFailed(errorMessage(e)),
    );
    return () => {
      over = true;
    };
  }, [workspaceId, sessionId, messageId]);

  const title = messageId ? tr("Roll back from here", "Відкотити звідси") : tr("Roll back the last step", "Відкотити останній крок");
  const changed = preview?.files.filter((f) => f.changed) ?? [];
  const going = preview?.files.filter((f) => overwrite || !f.changed) ?? [];
  const ready = preview !== null && !busy && (chat || (files && going.length > 0));

  const run = async () => {
    if (!preview || !ready) return;
    setBusy(true);
    const done = await onRun({ message_id: preview.message_id, files: files && preview.files.length > 0, chat, overwrite });
    setBusy(false);
    if (done) onClose();
  };

  return (
    <Frame
      title={
        <h3 className="rollback-title">
          <Undo2 size={17} /> {title}
        </h3>
      }
      label={title}
      busy={busy}
      onClose={onClose}
      onSubmit={() => void run()}
    >
      {failed && <div className="notice notice-bad">{failed}</div>}
      {!preview && !failed && <Loading label={tr("Looking at what changed", "Дивлюся, що змінилося")} />}
      {preview && (
        <>
          {preview.prompt && <blockquote className="rollback-prompt">{withoutNotes(preview.prompt)}</blockquote>}
          {preview.files.length > 0 ? (
            <section>
              <div className="rollback-row">
                <span>{tr("Put the files back as they were", "Повернути файли, як були")}</span>
                <Toggle checked={files} label={tr("Put the files back", "Повернути файли")} onChange={setFiles} />
              </div>
              <ul className={`rollback-files ${files ? "" : "is-off"}`}>
                {preview.files.map((f) => (
                  <li key={f.path} className={f.changed && !overwrite ? "is-kept" : ""}>
                    <span title={f.path}>{f.path}</span>
                    {f.removed && <em>{tr("will be deleted", "буде видалено")}</em>}
                    {f.changed && <em className="is-changed">{tr("changed after Kemchyk", "змінено після Кемчика")}</em>}
                    <Counts added={f.additions} removed={f.removals} />
                  </li>
                ))}
              </ul>
              {changed.length > 0 && files && (
                <div className="rollback-row">
                  <span>
                    {tr("Also those changed after Kemchyk", "Також змінені після Кемчика")}
                    <small>{tr("Those later changes will be lost.", "Пізніші зміни в них зникнуть.")}</small>
                  </span>
                  <Toggle checked={overwrite} label={tr("Also changed files", "Також змінені файли")} onChange={setOverwrite} />
                </div>
              )}
            </section>
          ) : (
            <p className="muted">{tr("Kemchyk edited no files here.", "Тут Кемчик не редагував файлів.")}</p>
          )}
          <div className="rollback-row">
            <span>
              {tr("Remove this message and all after it", "Прибрати це повідомлення й усі після нього")}
              <small>
                {preview.compacted
                  ? tr("This part of the chat is compacted. Bring back the full chat first.", "Цю частину чату стиснуто. Спершу поверніть повний чат.")
                  : tr("Its text returns to the field, so you can change it.", "Його текст повернеться в поле, і ви зможете його змінити.")}
              </small>
            </span>
            <Toggle checked={chat} disabled={preview.compacted} label={tr("Remove the messages", "Прибрати повідомлення")} onChange={setChat} />
          </div>
          <p className="muted rollback-note">{tr("What terminal commands changed is not tracked and stays.", "Зміни від команд термінала не відстежуються й залишаться.")}</p>
        </>
      )}
      <div className="dialog-actions">
        <button type="button" className="btn" disabled={busy} onClick={onClose}>
          {tr("Leave as is", "Залишити")}
        </button>
        <button className="btn btn-primary" disabled={!ready}>
          {tr("Roll back", "Відкотити")}
        </button>
      </div>
    </Frame>
  );
};
