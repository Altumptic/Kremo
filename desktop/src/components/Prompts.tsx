// Permission and question prompts. Nothing is approved by default or by a
// stray key: every answer is an explicit click.
import React, { useState } from "react";
import { HelpCircle, Plug, ShieldAlert } from "lucide-react";
import { emptyAnswer, isAnswered, toggleChoice, toResponse, type AnswerDraft } from "../lib/questions";
import type { PermissionRequest, QuestionItem, QuestionRequest } from "../lib/types";
import { useKremo } from "../state/KremoStore";
import { compareTexts } from "../lib/diff";
import { agentName, tr } from "../lib/i18n";
import { say } from "../lib/ukrainian";
import { askTitle, fieldsOf } from "../lib/tools";
import { DiffLines } from "./Diff";

const sessionLabel = (sessions: { id: string; title: string }[], id: string, current: string) =>
  id === current ? "" : `${tr("in", "у чаті")} ${sessions.find((s) => s.id === id)?.title || tr("subagent", "помічника")}`;

/** What is about to happen, with nothing left out. */
const Subject: React.FC<{ request: PermissionRequest }> = ({ request }) => {
  const f = fieldsOf(request.params);
  const text = (key: string) => (typeof f[key] === "string" ? (f[key] as string) : "");
  const folder = text("working_dir") || request.path;
  if (request.tool_name === "bash" && text("command")) {
    return (
      <>
        {text("description") && <div>{text("description")}</div>}
        <pre className="prompt-details command">{text("command")}</pre>
        <div className="prompt-facts">
          {folder && <code>{folder}</code>}
          {f.run_in_background === true && <span>{tr("Keeps running in the background", "Працюватиме у фоні")}</span>}
        </div>
      </>
    );
  }
  if ("old_content" in f || "new_content" in f) {
    return (
      <>
        <div className="prompt-facts">
          <code>{text("file_path")}</code>
        </div>
        <DiffLines lines={compareTexts(text("old_content"), text("new_content"))} />
      </>
    );
  }
  const line = { web_search: text("query"), memory: text("note") }[request.tool_name];
  if (line) return <pre className="prompt-details">{line}</pre>;
  const details = typeof request.params === "string" ? request.params : Object.keys(f).length ? JSON.stringify(f, null, 2) : "";
  return (
    <>
      {request.description && <div>{request.description}</div>}
      <div className="prompt-facts">{request.path && <code>{request.path}</code>}</div>
      {details && <pre className="prompt-details">{details}</pre>}
    </>
  );
};

const PermissionCard: React.FC<{ request: PermissionRequest }> = ({ request }) => {
  const { resolvePermission, chat, sessionId } = useKremo();
  const [busy, setBusy] = useState(false);
  const mcp = request.tool_name === "mcp_connect";
  const params = fieldsOf(request.params) as { name?: string; warning?: string; session_program?: string };

  const answer = async (action: "allow" | "allow_session" | "deny") => {
    setBusy(true);
    await resolvePermission(request, action);
    setBusy(false);
  };

  return (
    <section className="prompt-card prompt-permission" aria-label={tr("Permission request", "Запит дозволу")}>
      <div className="flex-between flex-wrap">
        <strong className="flex-row">
          {mcp ? <Plug size={16} /> : <ShieldAlert size={16} />}
          {mcp
            ? `${agentName()} ${tr("wants to connect", "хоче підключити")} ${params.name || tr("an MCP server", "MCP-сервер")}`
            : askTitle(request.tool_name, fieldsOf(request.params))}
          <span className="muted">{sessionLabel(chat.sessions, request.session_id, sessionId)}</span>
        </strong>
        <div className="flex-row">
          <button className="btn btn-sm btn-primary" disabled={busy} onClick={() => answer("allow")}>
            {mcp ? tr("Approve and connect", "Дозволити й підключити") : tr("Allow once", "Дозволити один раз")}
          </button>
          <button className="btn btn-sm" disabled={busy} onClick={() => answer("allow_session")}>
            {params.session_program
              ? tr(`Allow ${params.session_program} for this chat`, `Дозволити ${params.session_program} в цьому чаті`)
              : tr("Allow for this chat", "Дозволити в цьому чаті")}
          </button>
          <button className="btn btn-sm" disabled={busy} onClick={() => answer("deny")}>
            {tr("Deny", "Відмовити")}
          </button>
        </div>
      </div>
      <Subject request={request} />
      {request.danger && <div className="notice notice-bad">{tr("Danger:", "Небезпечно:")} {say(request.danger)}</div>}
      {params.warning && <div className="notice notice-bad">{say(params.warning)}</div>}
    </section>
  );
};

const Question: React.FC<{
  q: QuestionItem;
  answer: AnswerDraft;
  onChange: (a: AnswerDraft) => void;
}> = ({ q, answer, onChange }) => {
  const choice = q.type === "single_choice" || q.type === "multi_choice";
  return (
    <fieldset className="field">
      <legend>{q.question}</legend>
      {q.description && <span className="muted">{q.description}</span>}
      {q.type === "yes_no" && (
        <div className="flex-row">
          {[true, false].map((v) => (
            <button
              key={String(v)}
              className={`btn btn-sm ${answer.yes === v ? "is-on" : ""}`}
              aria-pressed={answer.yes === v}
              onClick={() => onChange({ ...answer, yes: v })}
            >
              {v ? tr("Yes", "Так") : tr("No", "Ні")}
            </button>
          ))}
        </div>
      )}
      {choice && (
        <div className="flex-row flex-wrap">
          {(q.choices ?? []).map((c) => {
            const on = answer.selected.includes(c.id);
            return (
              <button
                key={c.id}
                className={`btn btn-sm ${c.description ? "btn-choice" : ""} ${on ? "is-on" : ""}`}
                aria-pressed={on}
                onClick={() => onChange(toggleChoice(q, answer, c.id))}
              >
                {c.label}
                {c.description && <small>{c.description}</small>}
              </button>
            );
          })}
        </div>
      )}
      {q.type !== "yes_no" && (
        <input
          className="input"
          aria-label={q.question}
          placeholder={choice ? tr("Or type your own answer", "Або впишіть свою відповідь") : tr("Type your answer", "Впишіть відповідь")}
          value={answer.text}
          onChange={(e) =>
            onChange({
              ...answer,
              text: e.target.value,
              selected: q.type === "single_choice" ? [] : answer.selected,
            })
          }
        />
      )}
    </fieldset>
  );
};

const QuestionCard: React.FC<{ request: QuestionRequest }> = ({ request }) => {
  const { answerQuestion, dismissQuestion, chat, sessionId } = useKremo();
  const [answers, setAnswers] = useState<Record<string, AnswerDraft>>({});
  const [busy, setBusy] = useState(false);
  const complete = request.questions.every((q) => isAnswered(q, answers[q.id]));

  const submit = async () => {
    setBusy(true);
    await answerQuestion(
      request,
      request.questions.map((q) => toResponse(q, answers[q.id] ?? emptyAnswer())),
    );
    setBusy(false);
  };

  return (
    <section className="prompt-card prompt-question" aria-label={tr("Question from Kemchyk", "Запитання від Кемчика")}>
      <div className="flex-between">
        <strong className="flex-row">
          <HelpCircle size={15} />
          {request.confirm_title || tr("Kemchyk has a question", "Кемчик має запитання")}
          <span className="muted">{sessionLabel(chat.sessions, request.session_id, sessionId)}</span>
        </strong>
        <div className="flex-row">
          <button className="btn btn-sm btn-primary" disabled={busy || !complete} onClick={submit}>
            {tr("Send answer", "Відповісти")}
          </button>
          <button className="btn btn-sm" disabled={busy} onClick={() => dismissQuestion(request)}>
            {tr("Dismiss", "Пропустити")}
          </button>
        </div>
      </div>
      {request.confirm_description && <p>{request.confirm_description}</p>}
      {request.questions.map((q) => (
        <Question
          key={q.id}
          q={q}
          answer={answers[q.id] ?? emptyAnswer()}
          onChange={(a) => setAnswers((prev) => ({ ...prev, [q.id]: a }))}
        />
      ))}
    </section>
  );
};

/** The oldest pending prompt of each kind; the rest wait in line. */
export const PromptStack: React.FC = () => {
  const { chat } = useKremo();
  const [permission] = chat.permissions;
  const [question] = chat.questions;
  if (!permission && !question) return null;
  const waiting =
    chat.permissions.length + chat.questions.length - Number(!!permission) - Number(!!question);
  return (
    <div className="prompt-stack">
      {permission && <PermissionCard key={permission.id} request={permission} />}
      {question && <QuestionCard key={question.id} request={question} />}
      {waiting > 0 && <span className="muted">{tr(`${waiting} more waiting`, `Ще чекають: ${waiting}`)}</span>}
    </div>
  );
};
