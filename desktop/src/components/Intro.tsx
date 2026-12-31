import React, { useEffect, useRef, useState } from "react";
import { tr } from "../lib/i18n";
import { useSettings } from "../lib/settings";
import { StitchBand, StitchGhost } from "./StitchCanvas";

const SHOWN_MS = 3400;
const LEAVING_MS = 420;

/**
 * The greeting of the first launch: Kemchyk is sewn, says hello and steps
 * aside. The core starts behind it. Any key or click ends it.
 */
export const Intro: React.FC<{ onDone: () => void }> = ({ onDone }) => {
  const { calm } = useSettings();
  const [leaving, setLeaving] = useState(false);
  const done = useRef(onDone);
  done.current = onDone;

  useEffect(() => {
    const end = () => setLeaving(true);
    const timer = setTimeout(end, SHOWN_MS);
    window.addEventListener("keydown", end);
    window.addEventListener("pointerdown", end);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("keydown", end);
      window.removeEventListener("pointerdown", end);
    };
  }, []);

  useEffect(() => {
    if (!leaving) return;
    const timer = setTimeout(() => done.current(), calm ? 0 : LEAVING_MS);
    return () => clearTimeout(timer);
  }, [leaving, calm]);

  return (
    <div className={`intro ${leaving ? "is-leaving" : ""}`} role="dialog" aria-label={tr("Welcome", "Вітання")}>
      <StitchGhost size={300} />
      <div className="intro-band">
        <StitchBand running strokes={0} />
      </div>
      <h1>{tr("Hi, I am Kemchyk", "Привіт, я Кемчик")}</h1>
      <p>{tr("Kremo by Altumptic", "Kremo від Altumptic")}</p>
    </div>
  );
};
