// Permission and question prompts. Nothing is approved by default or by a
// stray key: every answer is an explicit click.
import React, { useState } from "react";
import { HelpCircle, Plug, ShieldAlert } from "lucide-react";
import { emptyAnswer, isAnswered, toggleChoice, toResponse, type AnswerDraft } from "../lib/questions";
import type { PermissionRequest, QuestionItem, QuestionRequest } from "../lib/types";
import { useKremo } from "../state/KremoStore";

const sessionLabel = (sessions: { id: string; title: string }[], id: string, current: string) =>
  id === current ? "" : ` · ${sessions.find((s) => s.id === id)?.title || "subagent"}`;

function paramsText(params: unknown): string {
  if (params === null || params === undefined || params === "") return "";
  if (typeof params === "string") return params;
  return JSON.stringify(params, null, 2);
}

const PermissionCard: React.FC<{ request: PermissionRequest }> = ({ request }) => {
  const { resolvePermission, chat, sessionId } = useKremo();
  const [busy, setBusy] = useState(false);
  const mcp = request.tool_name === "mcp_connect";
  const params = (typeof request.params === "object" && request.params) as
    | { name?: string; warning?: string }
    | false;
  const details = paramsText(request.params);

  const answer = async (action: "allow" | "allow_session" | "deny") => {
    setBusy(true);
    await resolvePermission(request, action);
    setBusy(false);
  };

  return (
    <section className="prompt-card prompt-permission" aria-label="Permission request">
      <div className="flex-between flex-wrap">
        <strong className="flex-row">
          {mcp ? <Plug size={16} /> : <ShieldAlert size={16} />}
          {mcp
            ? `The AI requests an MCP connection: ${(params && params.name) || "server"}`
            : `Permission required: ${request.tool_name}`}
          <span className="muted">{sessionLabel(chat.sessions, request.session_id, sessionId)}</span>
        </strong>
        <div className="flex-row">
          <button className="btn btn-sm btn-success" disabled={busy} onClick={() => answer("allow")}>
            {mcp ? "Approve & connect" : "Allow once"}
          </button>
          <button className="btn btn-sm" disabled={busy} onClick={() => answer("allow_session")}>
            Allow for session
          </button>
          <button className="btn btn-sm btn-danger" disabled={busy} onClick={() => answer("deny")}>
            Deny
          </button>
        </div>
      </div>
      {request.description && <div>{request.description}</div>}
      {request.path && <code className="muted">{request.path}</code>}
      {details && <pre className="prompt-details">{details}</pre>}
      {request.danger && <div className="notice-box">Danger: {request.danger}</div>}
      {params && params.warning && <div className="notice-box">{params.warning}</div>}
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
              className={`btn btn-sm ${answer.yes === v ? "btn-primary" : ""}`}
              aria-pressed={answer.yes === v}
              onClick={() => onChange({ ...answer, yes: v })}
            >
              {v ? "Yes" : "No"}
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
                title={c.description}
                className={`btn btn-sm ${on ? "btn-primary" : ""}`}
                aria-pressed={on}
                onClick={() => onChange(toggleChoice(q, answer, c.id))}
              >
                {c.label}
              </button>
            );
          })}
        </div>
      )}
      {q.type !== "yes_no" && (
        <input
          className="input"
          aria-label={q.question}
          placeholder={choice ? "Or type your own answer" : "Type your answer"}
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
    <section className="prompt-card prompt-question" aria-label="Question from the AI">
      <div className="flex-between">
        <strong className="flex-row">
          <HelpCircle size={15} />
          {request.confirm_title || "The AI asks for input"}
          <span className="muted">{sessionLabel(chat.sessions, request.session_id, sessionId)}</span>
        </strong>
        <div className="flex-row">
          <button className="btn btn-sm btn-primary" disabled={busy || !complete} onClick={submit}>
            Send answer
          </button>
          <button className="btn btn-sm" disabled={busy} onClick={() => dismissQuestion(request)}>
            Dismiss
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
      {waiting > 0 && <span className="muted">{waiting} more waiting</span>}
    </div>
  );
};
