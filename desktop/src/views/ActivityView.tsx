import React, { useCallback, useEffect, useRef, useState } from "react";
import { CalendarOff, ChevronLeft, ChevronRight } from "lucide-react";
import { count, dateName, dayName, earlier, later, money, short, show, type Metric } from "../lib/activity";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { tr } from "../lib/i18n";
import { modelName } from "../lib/models";
import { baseName } from "../lib/time";
import type { ActivityReport, Totals } from "../lib/types";
import { Calendar, Legend } from "../components/Calendar";
import { EmptyState, ErrorNotice, Loading, Segmented, ViewHeader, type ViewProps } from "../components/common";
import { useKremo } from "../state/KremoStore";
import { useUi } from "../state/ui";

type Scope = "project" | "all";

const SHOWN = 8;

const Ranking: React.FC<{ title: string; metric: Metric; rows: (Totals & { name: string; hint: string })[] }> = ({
  title,
  metric,
  rows,
}) => {
  const top = Math.max(...rows.map((r) => r[metric]), 0);
  return (
    <section className="ranking">
      <h3>{title}</h3>
      <ol>
        {rows.slice(0, SHOWN).map((r) => (
          <li key={r.hint} title={r.hint} style={{ "--share": top ? r[metric] / top : 0 } as React.CSSProperties}>
            <span>{r.name}</span>
            <small>{metric === "cost" ? short(r.tokens) : money(r.cost)}</small>
            <b>{show(metric, r)}</b>
          </li>
        ))}
      </ol>
    </section>
  );
};

/** What Kemchyk used, by day. */
export const ActivityView: React.FC<ViewProps> = ({ active }) => {
  const { workspaceId, config, chat, setOption } = useKremo();
  const { confirm } = useUi();
  const off = config?.options?.disable_activity === true;
  const [scope, setScope] = useState<Scope>("project");
  /** A calendar year, or zero for the one that ends today. */
  const [year, setYear] = useState(0);
  const [metric, setMetric] = useState<Metric>("tokens");
  const [report, setReport] = useState<ActivityReport | null>(null);
  const [day, setDay] = useState("");
  const [error, setError] = useState("");
  const asked = useRef(0);

  const load = useCallback(async () => {
    if (!workspaceId || off) return;
    const turn = ++asked.current;
    try {
      const next = await api.activity(workspaceId, scope === "all", year);
      if (turn !== asked.current) return;
      setReport(next);
      setDay((d) => (d && d >= next.from && d <= next.to ? d : next.to));
      setError("");
    } catch (e) {
      if (turn === asked.current) setError(`${tr("Could not add up the activity", "Не вдалося порахувати активність")}: ${errorMessage(e)}`);
    }
  }, [workspaceId, scope, year, off]);

  const spent = chat.sessions.reduce((n, s) => n + (s.cost ?? 0), 0);
  useEffect(() => {
    if (active) void load();
  }, [active, load, spent]);

  const before = report ? earlier(report, year) : 0;
  const switchOff = async () => {
    const ok = await confirm({
      title: tr("Switch the activity off?", "Вимкнути активність?"),
      body: tr(
        "Kremo stops keeping what requests use and hides this page. What was kept stays on this computer. You can switch it on again in Settings.",
        "Kremo перестане зберігати, скільки витрачають запити, і сховає цей розділ. Збережене лишиться на цьому комп’ютері. Увімкнути знову можна в налаштуваннях.",
      ),
      confirmLabel: tr("Switch off", "Вимкнути"),
    });
    if (ok) await setOption("disable_activity", true);
  };

  const on = report?.days?.find((d) => d.date === day);
  const facts: [string, string, string?][] = report
    ? [
        [
          tr("Tokens", "Токени"),
          short(report.total.tokens),
          tr(
            `Besides, ${short(report.total.cache_read)} were read from the cache, which costs much less.`,
            `Ще ${short(report.total.cache_read)} прочитано з кешу, а це значно дешевше.`,
          ),
        ],
        [tr("Spent", "Витрачено"), money(report.total.cost)],
        ...(report.saved >= 0.01
          ? [[
              tr("Saved by the orchestrator", "Заощадив оркестратор"),
              `≈${money(report.saved)}`,
              tr("How much more the helpers would have cost on the chats' own models.", "На стільки дорожче помічники обійшлися б на моделях самих чатів."),
            ] as [string, string, string]]
          : []),
        [tr("Active", "Активно"), count(report.days?.length ?? 0, ["day", "days"], ["день", "дні", "днів"])],
        ...(year ? [] : [[tr("In a row", "Поспіль"), count(report.streak, ["day", "days"], ["день", "дні", "днів"])] as [string, string]]),
        [tr("Record", "Рекорд"), count(report.longest_streak, ["day", "days"], ["день", "дні", "днів"])],
      ]
    : [];

  return (
    <div>
      <ViewHeader
        title={tr("Activity", "Активність")}
        subtitle={tr("How much Kemchyk worked each day, from the first one on.", "Скільки Кемчик працював кожного дня, від найпершого.")}
        actions={!off && (
          <>
          <Segmented
            label={tr("Whose activity", "Чия активність")}
            value={scope}
            options={[
              ["project", tr("This project", "Цей проєкт")],
              ["all", tr("All projects", "Усі проєкти")],
            ]}
            onChange={setScope}
          />
          <button className="icon-btn" title={tr("Switch the activity off", "Вимкнути активність")} aria-label={tr("Switch the activity off", "Вимкнути активність")} onClick={() => void switchOff()}>
            <CalendarOff size={16} />
          </button>
          </>
        )}
      />
      {off && (
        <EmptyState title={tr("Activity is off", "Активність вимкнено")}>
          {tr("Kremo does not keep what requests use. What was kept before is still on this computer.", "Kremo не зберігає, скільки витрачають запити. Збережене раніше лишилося на цьому комп’ютері.")}
          <br />
          <button className="btn btn-primary panel-cta" onClick={() => void setOption("disable_activity", false)}>
            {tr("Switch it on", "Увімкнути")}
          </button>
        </EmptyState>
      )}
      {!off && error && <ErrorNotice message={error} onRetry={() => void load()} />}
      {!off && !report && !error && <Loading label={tr("Adding up", "Рахую")} />}
      {!off && report && !report.ever?.days && (
        <EmptyState title={tr("No activity yet", "Активності ще немає")}>
          {tr("Write to Kemchyk, and today gets its first stitch.", "Напишіть Кемчику, і сьогоднішній день отримає перший стібок.")}
        </EmptyState>
      )}
      {!off && report && (report.ever?.days ?? 0) > 0 && day && (
        <>
          <div className="years">
            <button
              className="icon-btn"
              disabled={!before}
              title={before ? `${tr("Earlier", "Раніше")}: ${before}` : tr("Nothing is older", "Раніших записів немає")}
              aria-label={tr("An earlier year", "Раніший рік")}
              onClick={() => setYear(before)}
            >
              <ChevronLeft size={17} />
            </button>
            <strong aria-live="polite">{year || tr("Last year", "Останній рік")}</strong>
            <button
              className="icon-btn"
              disabled={!year}
              title={tr("Later", "Пізніше")}
              aria-label={tr("A later year", "Пізніший рік")}
              onClick={() => setYear(later(year))}
            >
              <ChevronRight size={17} />
            </button>
            <p>
              {tr("Since", "Від")} {dateName(report.ever.first ?? report.from)}:{" "}
              {[
                tr(`${short(report.ever.total.tokens)} tokens`, `токенів: ${short(report.ever.total.tokens)}`),
                money(report.ever.total.cost),
                count(report.ever.days, ["active day", "active days"], ["активний день", "активні дні", "активних днів"]),
                `${tr("record", "рекорд")}: ${count(report.ever.longest_streak, ["day", "days"], ["день", "дні", "днів"])} ${tr("in a row", "поспіль")}`,
              ].join(", ")}
            </p>
          </div>
          <dl className="facts">
            {facts.map(([name, value, hint]) => (
              <div key={name} title={hint}>
                <dt>{name}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          <Calendar report={report} metric={metric} selected={day} onSelect={setDay} />
          <div className="calendar-foot">
            <p>
              <strong>{dayName(day)}</strong>
              {on
                ? `${count(on.requests, ["request", "requests"], ["запит", "запити", "запитів"])}, ${tr(`${short(on.tokens)} tokens`, `токенів: ${short(on.tokens)}`)}, ${money(on.cost)}`
                : tr("No activity", "Активності не було")}
            </p>
            <Legend />
            <Segmented
              label={tr("Measure days by", "Чим міряти дні")}
              value={metric}
              options={[
                ["tokens", tr("Tokens", "Токени")],
                ["cost", tr("Cost", "Витрати")],
                ["requests", tr("Requests", "Запити")],
              ]}
              onChange={setMetric}
            />
          </div>
          <div className="split-2">
            <Ranking
              title={tr("Models", "Моделі")}
              metric={metric}
              rows={(report.models ?? []).map((m) => ({ ...m, name: modelName(config, m.provider, m.model), hint: `${m.provider}/${m.model}` }))}
            />
            {scope === "all" && (
              <Ranking
                title={tr("Projects", "Проєкти")}
                metric={metric}
                rows={(report.projects ?? []).map((p) => ({ ...p, name: baseName(p.path), hint: p.path }))}
              />
            )}
          </div>
          {(report.unread?.length ?? 0) > 0 && (
            <p className="small muted">{`${tr("Could not be read", "Не вдалося прочитати")}: ${report.unread?.join(", ")}`}</p>
          )}
        </>
      )}
    </div>
  );
};
