import React, { useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import { Copy, Download, QrCode } from "lucide-react";
import { errorMessage } from "../lib/errors";
import { QR_MAX_BYTES, redactUrl, sanitizeMcp, utf8Length } from "../lib/forms";
import { containsSecret } from "../lib/secrets";
import { useKremo } from "../state/KremoStore";
import { useUi } from "../state/ui";
import { ViewHeader } from "../components/common";
import { StitchDivider } from "../components/Vyshyvanka";

const MODES = ["brand", "mcp", "provider", "custom"] as const;
type Mode = (typeof MODES)[number];

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

export const QrStudioView: React.FC<{ active: boolean }> = () => {
  const { config, activeModel } = useKremo();
  const { notify } = useUi();
  const [mode, setMode] = useState<Mode>("brand");
  const [custom, setCustom] = useState("");
  const [edited, setEdited] = useState<string | null>(null);
  const [fingerprint, setFingerprint] = useState("");
  const [ready, setReady] = useState(false);
  const [problem, setProblem] = useState("");
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const preset = (): string => {
    if (mode === "brand") return "https://altumptic.com";
    if (mode === "mcp") return JSON.stringify({ kremo_mcp: sanitizeMcp(config?.mcp ?? {}) });
    if (mode === "provider") {
      const id = activeModel.split("/")[0] || Object.keys(config?.providers ?? {})[0] || "";
      const p = config?.providers?.[id];
      return JSON.stringify({
        kremo_provider: p
          ? { id, type: p.type || "openai-compat", base_url: redactUrl(p.base_url ?? "") }
          : null,
      });
    }
    return custom;
  };
  const payload = edited ?? preset();

  useEffect(() => {
    let stale = false;
    setReady(false);
    setFingerprint("");
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    const fail = (message: string) => {
      if (canvas && context) context.clearRect(0, 0, canvas.width, canvas.height);
      setProblem(message);
    };
    if (!canvas) return;
    if (!payload) return fail("Enter a payload to encode.");
    if (containsSecret(payload)) {
      return fail("This payload looks like it contains a key or token, so it is not encoded.");
    }
    if (utf8Length(payload) > QR_MAX_BYTES) {
      return fail(`The payload is too large for a QR code (${utf8Length(payload)} of ${QR_MAX_BYTES} bytes).`);
    }
    setProblem("");
    // Draw off screen so that a slower, older payload cannot win.
    const next = document.createElement("canvas");
    Promise.all([
      QRCode.toCanvas(next, payload, {
        width: 220,
        margin: 1,
        errorCorrectionLevel: "M",
        color: { dark: "#0D0E0F", light: "#F4F0EA" },
      }),
      sha256Hex(payload),
    ]).then(
      ([, hash]) => {
        if (stale) return;
        canvas.width = next.width;
        canvas.height = next.height;
        context?.drawImage(next, 0, 0);
        setFingerprint(hash);
        setReady(true);
      },
      (e) => !stale && fail(`Could not encode: ${errorMessage(e)}`),
    );
    return () => {
      stale = true;
    };
  }, [payload]);

  const short = fingerprint.slice(0, 16).toUpperCase();
  const posture = `NO-TELEMETRY · LOCAL-FIRST · ${mode.toUpperCase()}`;

  const download = () => {
    const code = canvasRef.current;
    const out = document.createElement("canvas");
    out.width = 360;
    out.height = 440;
    const ctx = out.getContext("2d");
    if (!code || !ctx) return;
    const rect = (color: string, x: number, y: number, w: number, h: number) => {
      ctx.fillStyle = color;
      ctx.fillRect(x, y, w, h);
    };
    const stitch = (x: number, y: number, color: string) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + 5, y + 5);
      ctx.moveTo(x + 5, y);
      ctx.lineTo(x, y + 5);
      ctx.stroke();
    };
    const row = (y: number) => {
      for (let x = 30; x <= 318; x += 36) {
        for (const [dx, dy] of [[12, 0], [6, 6], [18, 6], [0, 12], [24, 12], [6, 18], [18, 18], [12, 24]]) {
          stitch(x + dx, y + dy / 2, "#C81E2B");
        }
        stitch(x + 12, y + 6, "#F4F0EA");
      }
    };
    rect("#0D0E0F", 0, 0, out.width, out.height);
    ctx.strokeStyle = "#C81E2B";
    ctx.lineWidth = 3;
    ctx.strokeRect(12, 12, out.width - 24, out.height - 24);
    ctx.textAlign = "center";
    ctx.fillStyle = "#F4F0EA";
    ctx.font = "bold 16px monospace";
    ctx.fillText("KREMO · BY ALTUMPTIC", 180, 44);
    row(58);
    rect("#C81E2B", 55, 87, 250, 250);
    rect("#F4F0EA", 58, 90, 244, 244);
    ctx.drawImage(code, 70, 102, 220, 220);
    row(350);
    ctx.fillStyle = "#F4F0EA";
    ctx.font = "11px monospace";
    ctx.fillText(`SHA-256: ${short}`, 180, 394);
    ctx.fillStyle = "#C81E2B";
    ctx.font = "10px monospace";
    ctx.fillText(posture, 180, 414);
    const link = document.createElement("a");
    link.download = `kremo-altumptic-${mode}-stitched-qr.png`;
    link.href = out.toDataURL("image/png");
    link.click();
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(payload);
      notify("success", "Payload copied.");
    } catch (e) {
      notify("error", `Could not copy: ${errorMessage(e)}`);
    }
  };

  return (
    <>
      <ViewHeader
        icon={<QrCode size={17} />}
        title="Altumptic Profile & Stitched QR"
        subtitle="Export sanitized MCP configs, provider presets or links as stitched QR cards with a SHA-256 fingerprint."
      />
      <div className="split-2 scroll-area">
        <div className="card gap-3">
          <div className="flex-row flex-wrap">
            {MODES.map((m) => (
              <button
                key={m}
                className={`btn btn-sm ${mode === m ? "btn-primary" : ""}`}
                aria-pressed={mode === m}
                onClick={() => {
                  setMode(m);
                  setEdited(null);
                }}
              >
                {m.toUpperCase()}
              </button>
            ))}
          </div>
          <label className="field">
            <span>QR payload (env, headers and keys are left out of exports)</span>
            <textarea
              className="textarea skill-body"
              value={payload}
              onChange={(e) => (mode === "custom" ? setCustom(e.target.value) : setEdited(e.target.value))}
            />
          </label>
          {problem && <div className="notice-box">{problem}</div>}
          {fingerprint && (
            <div className="result-box">
              <div className="muted small">SHA-256 FINGERPRINT</div>
              <code className="break">{fingerprint}</code>
            </div>
          )}
          <div className="flex-row">
            <button className="btn" disabled={!payload} onClick={copy}>
              <Copy size={13} /> Copy payload
            </button>
            <button className="btn btn-primary" disabled={!ready} onClick={download}>
              <Download size={13} /> Download stitched PNG
            </button>
          </div>
        </div>
        <div className="qr-card">
          <div className="wordmark small-mark">
            KREMO <span>BY ALTUMPTIC</span>
          </div>
          <StitchDivider />
          <div className={`qr-frame ${ready ? "" : "is-empty"}`}>
            <canvas ref={canvasRef} width={220} height={220} aria-label="QR code" />
          </div>
          <StitchDivider />
          <div className="mono small">SHA-256: {short || "..."}</div>
          <div className="mono small accent">{posture}</div>
        </div>
      </div>
    </>
  );
};
