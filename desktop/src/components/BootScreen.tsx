import React from "react";
import { useIskro } from "../state/IskroStore";
import { StitchFox } from "./StitchCanvas";
import { StitchLoader } from "./Vyshyvanka";
import { tr } from "../lib/i18n";

export const BootScreen: React.FC = () => {
  const { phase, retry } = useIskro();
  if (phase.status === "ready" || phase.status === "locked") return null;
  return (
    <div className="boot-screen">
      <StitchFox size={200} />
      {phase.status === "booting" ? (
        <StitchLoader label={phase.step} />
      ) : (
        <div className="boot-error" role="alert">
          <h2>{tr("Iskro could not start", "Iskro не запустився")}</h2>
          <p>{phase.error}</p>
          <button className="btn btn-primary" onClick={retry}>
            {tr("Try again", "Спробувати ще")}
          </button>
        </div>
      )}
    </div>
  );
};
