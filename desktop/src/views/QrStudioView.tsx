import React, { useEffect, useMemo, useState } from "react";
import { Copy, Download } from "lucide-react";
import { errorMessage } from "../lib/errors";
import { QR_MAX_BYTES, redactUrl, sanitizeMcp, utf8Length } from "../lib/forms";
import { containsSecret } from "../lib/secrets";
import { frame } from "../lib/sewn/frame";
import {
  BLACK_CLOTH,
  letters,
  lines,
  readyLetters,
  rowsToPng,
  WHITE_CLOTH,
  type Rows,
} from "../lib/sewn/needle";
import { readQr } from "../lib/sewn/read";
import { encode, MOTIFS, sewQr, type Motif } from "../lib/sewn/sewnQr";
import { useKremo } from "../state/KremoStore";
import { useUi } from "../state/ui";
import { SewnCloth, SewnMini } from "../components/SewnCloth";
import { EmptyState, Segmented, ViewHeader, type ViewProps } from "../components/common";
import { tr } from "../lib/i18n";

type Mode = "brand" | "mcp" | "provider" | "custom";
type Encoded = { text: string; hash: Uint8Array; code: ReturnType<typeof encode> };

const SIGNATURE_MAX = 22;

const motifName = (motif: Motif) =>
  ({
    mountains: tr("Mountains", "Гори"),
    star: tr("Star", "Зірка"),
    rhomb: tr("Rhombs", "Ромби"),
    own: tr("Its own", "Власний"),
  })[motif];

const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

/** The site a link opens, or the start of the fingerprint for anything else. */
function mark({ text, hash }: Encoded): string {
  try {
    const url = new URL(text);
    if (/^https?:$/.test(url.protocol)) return url.host.replace(/^www\./, "");
  } catch {
    // Not a link.
  }
  return hex(hash).slice(0, 16);
}

export const QrStudioView: React.FC<ViewProps> = () => {
  const { config, activeModel } = useKremo();
  const { notify } = useUi();
  const [mode, setMode] = useState<Mode>("brand");
  const [custom, setCustom] = useState("");
  const [edited, setEdited] = useState<string | null>(null);
  const [motif, setMotif] = useState<Motif>("mountains");
  const [cloth, setCloth] = useState<"black" | "white">("black");
  const [signature, setSignature] = useState("Kremo by Altumptic");
  const [encoded, setEncoded] = useState<Encoded | null>(null);
  const [words, setWords] = useState<Rows>([]);
  const [problem, setProblem] = useState("");
  const [saving, setSaving] = useState(false);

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
    const fail = (message: string) => {
      setEncoded(null);
      setProblem(message);
    };
    if (!payload) return fail(tr("Type what the code should contain.", "Напишіть, що має бути в коді."));
    if (containsSecret(payload)) {
      return fail(tr("This looks like it contains a key or token, so it is not put in a code.", "Схоже, тут є ключ або токен, тому в код це не потрапить."));
    }
    if (utf8Length(payload) > QR_MAX_BYTES) {
      return fail(tr(`Too long for a QR code: ${utf8Length(payload)} of ${QR_MAX_BYTES} bytes.`, `Забагато для QR-коду: ${utf8Length(payload)} з ${QR_MAX_BYTES} байтів.`));
    }
    crypto.subtle.digest("SHA-256", new TextEncoder().encode(payload)).then(
      (digest) => {
        if (stale) return;
        try {
          setEncoded({ text: payload, hash: new Uint8Array(digest), code: encode(payload) });
          setProblem("");
        } catch (e) {
          fail(`${tr("Could not make the code", "Не вдалося зробити код")}: ${errorMessage(e)}`);
        }
      },
      (e) => !stale && fail(`${tr("Could not make the code", "Не вдалося зробити код")}: ${errorMessage(e)}`),
    );
    return () => {
      stale = true;
    };
  }, [payload]);

  const night = cloth === "black";
  const threads = night ? BLACK_CLOTH : WHITE_CLOTH;
  const sewn = useMemo(
    () =>
      encoded &&
      new Map(MOTIFS.map((m) => [m, sewQr(encoded.code, encoded.hash, m, night)] as const)),
    [encoded, night],
  );
  const code = sewn?.get(motif);

  // The signature, and under it what the code really opens.
  useEffect(() => {
    if (!encoded || !code) return;
    let stale = false;
    // Words may be as wide as the cloth inside the frame.
    const inside = code.side - 4;
    const under = mark(encoded);
    void readyLetters(signature + under).then(() => {
      if (!stale) {
        setWords(lines([letters(signature, inside), letters(under, inside, 16, 2)], inside));
      }
    });
    return () => {
      stale = true;
    };
  }, [encoded, code, signature]);

  const rows = useMemo(
    () => code && frame(code.rows, words.length && words[0].length <= code.side ? words : []),
    [code, words],
  );

  const copy = () =>
    navigator.clipboard.writeText(payload).then(
      () => notify("success", tr("Contents copied.", "Вміст скопійовано.")),
      () => notify("error", tr("Could not reach the clipboard.", "Буфер обміну недоступний.")),
    );

  /** Nobody gets a picture that a separate reader does not read back. */
  const download = async () => {
    if (!rows || !encoded) return;
    setSaving(true);
    try {
      const picture = await rowsToPng(rows, threads);
      if (!picture || (await readQr(picture, rows[0].length, night)) !== encoded.text) {
        notify("error", tr(
            "The code did not read back correctly, so it was not saved. Try another ornament.",
            "Код не прочитався правильно, тому його не збережено. Спробуйте інший орнамент.",
          ));
        return;
      }
      const link = document.createElement("a");
      link.href = URL.createObjectURL(picture);
      link.download = `kremo-${mode}-${hex(encoded.hash).slice(0, 8)}.png`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
      notify("success", tr("Read back correctly and saved.", "Код прочитано правильно, картку збережено."));
    } catch (e) {
      notify("error", `${tr("Could not save the card", "Не вдалося зберегти картку")}: ${errorMessage(e)}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <ViewHeader
        title={tr("QR cards", "QR-картки")}
        subtitle={tr("Share a link, an MCP setup or a provider as an embroidered card. Keys never go into it.", "Перетворіть посилання, налаштування MCP або провайдера на вишиту картку. Ключі до неї ніколи не потрапляють.")}
      />
      <div className="split-2 split-qr">
        <div className="card gap-3">
          <Segmented
            label={tr("Card type", "Тип картки")}
            value={mode}
            options={[
              ["brand", tr("Link", "Посилання")],
              ["mcp", "MCP"],
              ["provider", tr("Provider", "Провайдер")],
              ["custom", tr("Custom", "Своє")],
            ]}
            onChange={(m) => {
              setMode(m);
              setEdited(null);
            }}
          />
          <label className="field">
            <span>{tr("What the code contains", "Що в коді")}</span>
            <textarea
              className="textarea"
              value={payload}
              onChange={(e) => (mode === "custom" ? setCustom(e.target.value) : setEdited(e.target.value))}
            />
          </label>
          {problem && <div className="notice">{problem}</div>}
          <label className="field">
            <span>{tr("Signature sewn under it", "Підпис, вишитий під кодом")}</span>
            <input
              className="input"
              value={signature}
              maxLength={SIGNATURE_MAX}
              onChange={(e) => setSignature(e.target.value)}
            />
          </label>
          {sewn && (
            <fieldset className="field">
              <legend>{tr("Ornament", "Орнамент")}</legend>
              <div className="motifs">
                {MOTIFS.map((m) => (
                  <button key={m} aria-pressed={m === motif} onClick={() => setMotif(m)}>
                    <SewnMini rows={sewn.get(m)!.rows} threads={threads} />
                    {motifName(m)}
                  </button>
                ))}
              </div>
            </fieldset>
          )}
          <div className="field">
            <span>{tr("Cloth", "Полотно")}</span>
            <Segmented
              label={tr("Cloth", "Полотно")}
              value={cloth}
              options={[
                ["black", tr("Black", "Чорне")],
                ["white", tr("White", "Біле")],
              ]}
              onChange={setCloth}
            />
            <p className="muted small">
              {night
                ? tr("Some older phones cannot read a light code on dark cloth.", "Деякі старі телефони не читають світлий код на темному полотні.")
                : tr("The safest choice for print.", "Найнадійніше для друку.")}
            </p>
          </div>
          <div className="flex-row">
            <button className="btn btn-primary" disabled={!rows || saving} onClick={() => void download()}>
              <Download size={14} /> {saving ? tr("Checking...", "Перевіряю...") : tr("Check and save PNG", "Перевірити й зберегти PNG")}
            </button>
            <button className="btn" disabled={!payload} onClick={copy}>
              <Copy size={14} /> {tr("Copy contents", "Скопіювати вміст")}
            </button>
          </div>
        </div>
        {rows && encoded ? (
          <figure className="sewn-card">
            <SewnCloth
              rows={rows}
              threads={threads}
              turn={`${motif} ${cloth}`}
              label={`${tr("Embroidered QR code", "Вишитий QR-код")}: ${encoded.text}`}
            />
            <figcaption className="muted small">
              {tr("SHA-256 fingerprint", "Відбиток SHA-256")}
              <code className="break">{hex(encoded.hash)}</code>
            </figcaption>
          </figure>
        ) : (
          <EmptyState title={tr("No card yet", "Картки ще немає")}>
            {tr("It is sewn as soon as there is something to put in it.", "Вона з’явиться, щойно буде що вишивати.")}
          </EmptyState>
        )}
      </div>
    </>
  );
};
