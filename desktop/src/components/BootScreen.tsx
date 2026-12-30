import React from "react";
import { useKremo } from "../state/KremoStore";
import { StitchLandscape, StitchLoader } from "./Vyshyvanka";

export const BootScreen: React.FC = () => {
  const { phase, retry } = useKremo();
  if (phase.status === "ready") return null;
  return (
    <div className="boot-screen">
      <StitchLandscape />
      <div className="wordmark">
        KREMO <span>BY ALTUMPTIC</span>
      </div>
      {phase.status === "booting" ? (
        <StitchLoader label={phase.step} />
      ) : (
        <div className="boot-error" role="alert">
          <strong>Kremo could not start</strong>
          <p>{phase.error}</p>
          <button className="btn btn-primary" onClick={retry}>
            Try again
          </button>
        </div>
      )}
    </div>
  );
};
