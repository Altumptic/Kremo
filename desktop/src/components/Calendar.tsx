// A year of days, one cross-stitch each: the more was used, the brighter.
import React, { useLayoutEffect, useRef } from "react";
import { dayName, LEVELS, monthsOf, shift, show, weeksOf, type Metric } from "../lib/activity";
import { tr } from "../lib/i18n";
import type { ActivityReport } from "../lib/types";

const CELL = 16;
const LEFT = 30;
const TOP = 22;

const Stitch: React.FC<{ x: number; y: number; level: number }> = ({ x, y, level }) => (
  <path className={`day day-${level}`} d={`M${x + 4} ${y + 4}l8 8m0 -8l-8 8`} />
);

export const Calendar: React.FC<{
  report: ActivityReport;
  metric: Metric;
  selected: string;
  onSelect: (date: string) => void;
}> = ({ report, metric, selected, onSelect }) => {
  const weeks = weeksOf(report, metric);
  const box = useRef<HTMLDivElement>(null);
  // In a narrow window the newest weeks are the ones to see.
  useLayoutEffect(() => {
    if (box.current) box.current.scrollLeft = box.current.scrollWidth;
  }, [report.to]);

  const at = (e: React.PointerEvent<SVGSVGElement>) => {
    const area = e.currentTarget.getBoundingClientRect();
    const size = area.width / (LEFT + weeks.length * CELL);
    const week = Math.floor(((e.clientX - area.left) / size - LEFT) / CELL);
    const day = Math.floor(((e.clientY - area.top) / size - TOP) / CELL);
    return weeks[week]?.[day]?.date;
  };
  const pick = (e: React.PointerEvent<SVGSVGElement>) => {
    const date = at(e);
    if (date && date >= report.from && date !== selected) onSelect(date);
  };
  const move = (e: React.KeyboardEvent) => {
    const step = { ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1, ArrowDown: 1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const next = shift(selected, step);
    if (next >= weeks[0][0].date && next >= report.from && next <= report.to) onSelect(next);
  };

  const names = [tr("Mon", "Пн"), tr("Wed", "Ср"), tr("Fri", "Пт")];
  const chosen = weeks.flat().find((d) => d.date === selected);
  const index = weeks.flat().indexOf(chosen!);
  return (
    <div className="calendar" ref={box}>
      <svg
        viewBox={`0 0 ${LEFT + weeks.length * CELL} ${TOP + 7 * CELL}`}
        role="slider"
        tabIndex={0}
        aria-label={tr("Day", "День")}
        aria-valuemin={0}
        aria-valuemax={weeks.flat().length - 1}
        aria-valuenow={index}
        aria-valuetext={`${dayName(selected)}: ${show(metric, chosen?.totals)}`}
        onPointerMove={pick}
        onPointerDown={pick}
        onKeyDown={move}
      >
        {monthsOf(weeks).map(({ week, name }) => (
          <text key={week} x={LEFT + week * CELL + 2} y={12}>
            {name}
          </text>
        ))}
        {names.map((name, n) => (
          <text key={name} x={0} y={TOP + n * 2 * CELL + 12}>
            {name}
          </text>
        ))}
        {weeks.map((week, x) =>
          week.map((day, y) => day.date >= report.from && <Stitch key={day.date} x={LEFT + x * CELL} y={TOP + y * CELL} level={day.level} />),
        )}
        {index >= 0 && (
          <rect
            className="day-chosen"
            x={LEFT + Math.floor(index / 7) * CELL + 0.75}
            y={TOP + (index % 7) * CELL + 0.75}
            width={CELL - 1.5}
            height={CELL - 1.5}
            rx={3.5}
          />
        )}
      </svg>
    </div>
  );
};

export const Legend: React.FC = () => (
  <span className="calendar-legend">
    {tr("less", "менше")}
    <svg viewBox={`0 0 ${(LEVELS + 1) * CELL} ${CELL}`} width={(LEVELS + 1) * CELL} height={CELL} aria-hidden="true">
      {Array.from({ length: LEVELS + 1 }, (_, level) => (
        <Stitch key={level} x={level * CELL} y={0} level={level} />
      ))}
    </svg>
    {tr("more", "більше")}
  </span>
);
