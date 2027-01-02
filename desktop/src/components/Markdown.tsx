// Model output as React elements. Raw HTML in it stays text.
import React, { createContext, memo, useContext, useMemo, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import ReactMarkdown, { defaultUrlTransform, type Components } from "react-markdown";
import rehypeHighlight from "rehype-highlight";
import remarkGfm from "remark-gfm";
import { useKremo } from "../state/KremoStore";
import { useUi } from "../state/ui";
import { errorMessage } from "../lib/errors";
import { tr } from "../lib/i18n";
import { isWebPage, openLink } from "../lib/links";
import { fileRef, looksLikeFile, namedMedia, readableLinks } from "../lib/media";
import { useSettings } from "../lib/settings";
import { LocalMedia, openRef, useFileInfo, WebImage } from "./Media";

export const CopyButton: React.FC<{ text: () => string; label: string }> = ({ text, label }) => {
  const { notify } = useUi();
  const [done, setDone] = useState(false);
  return (
    <button
      className="icon-btn icon-btn-sm"
      title={label}
      aria-label={label}
      onClick={() =>
        navigator.clipboard.writeText(text()).then(
          () => {
            setDone(true);
            setTimeout(() => setDone(false), 1400);
          },
          () => notify("error", tr("Could not reach the clipboard.", "Буфер обміну недоступний.")),
        )
      }
    >
      {done ? <Check size={14} /> : <Copy size={14} />}
    </button>
  );
};

const CodeBlock: React.FC<{ children?: React.ReactNode }> = ({ children }) => {
  useSettings();
  const ref = useRef<HTMLPreElement>(null);
  const cls = React.isValidElement<{ className?: string }>(children) ? children.props.className : "";
  const lang = /language-([\w+#-]+)/.exec(cls ?? "")?.[1] ?? "";
  return (
    <div className="code-block">
      <div className="code-head">
        <span>{lang || "text"}</span>
        <CopyButton label={tr("Copy code", "Скопіювати код")} text={() => ref.current?.textContent ?? ""} />
      </div>
      <pre ref={ref}>{children}</pre>
    </div>
  );
};

/** Pages open where Settings say, and files in the side panel. The rest is copied. */
const Link: React.FC<{ href?: string; children?: React.ReactNode }> = ({ href = "", children }) => {
  const { place } = useKremo();
  const { notify } = useUi();
  const file = isWebPage(href) ? null : fileRef(href);
  return (
    <a
      href={href}
      title={isWebPage(href) ? href : file ? file.path : `${href} ${tr("(click to copy)", "(натисніть, щоб скопіювати)")}`}
      onAuxClick={(e) => e.preventDefault()}
      onClick={(e) => {
        e.preventDefault();
        if (isWebPage(href)) openLink(href).catch((err) => notify("error", errorMessage(err)));
        else if (file) openRef(file, place.path).catch((err) => notify("error", errorMessage(err)));
        else {
          navigator.clipboard.writeText(href).then(
            () => notify("success", tr("Link copied.", "Посилання скопійовано.")),
            () => notify("error", tr("Could not reach the clipboard.", "Буфер обміну недоступний.")),
          );
        }
      }}
    >
      {children}
    </a>
  );
};

/** Code in a line. The path of a file that is there opens it. */
const InlineCode: React.FC<{ text: string; children?: React.ReactNode }> = ({ text, children }) => {
  const { place } = useKremo();
  const { notify } = useUi();
  const ref = useMemo(() => (looksLikeFile(text) ? fileRef(text) : null), [text]);
  const info = useFileInfo(ref?.path ?? "", place.path);
  if (!ref || !info) return <code>{children}</code>;
  return (
    <button
      type="button"
      className="code-link"
      title={`${tr("Open", "Відкрити")}: ${info.path}`}
      onClick={() => openRef(ref, place.path).catch((e) => notify("error", errorMessage(e)))}
    >
      <code>{children}</code>
    </button>
  );
};

const InBlock = createContext(false);
const Code: React.FC<{ className?: string; children?: React.ReactNode }> = ({ className, children }) => {
  const block = useContext(InBlock);
  if (block || typeof children !== "string") return <code className={className}>{children}</code>;
  return <InlineCode text={children}>{children}</InlineCode>;
};

/**
 * A picture, video or sound. Those of this computer are shown. One from the
 * web tells its server that you read this, so it waits for a click.
 */
const Embedded: React.FC<{ src: string; alt: string }> = ({ src, alt }) => {
  const file = fileRef(src);
  if (/^https:\/\//i.test(src)) return <WebImage src={src} alt={alt} />;
  if (!file) return <Link href={src}>{alt || tr("image", "зображення")}</Link>;
  return <LocalMedia path={file.path} alt={alt} missing />;
};

const components: Components = {
  pre: ({ children }) => (
    <InBlock.Provider value={true}>
      <CodeBlock>{children}</CodeBlock>
    </InBlock.Provider>
  ),
  code: ({ className, children }) => <Code className={className}>{children}</Code>,
  a: ({ href, children }) => <Link href={href}>{children}</Link>,
  img: ({ src, alt }) => <Embedded src={typeof src === "string" ? src : ""} alt={alt ?? ""} />,
  table: ({ children }) => (
    <div className="table-scroll">
      <table>{children}</table>
    </div>
  ),
};

/** Keeps the addresses of files, which would count as unsafe. */
const address = (url: string) => (fileRef(url) ? url : defaultUrlTransform(url));

export const Markdown = memo(({ text, media = false }: { text: string; /** Also show the pictures a text only names. */ media?: boolean }) => {
  const named = useMemo(() => (media ? namedMedia(text) : []), [media, text]);
  return (
    <div className="markdown">
      <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeHighlight]} components={components} urlTransform={address}>
        {readableLinks(text)}
      </ReactMarkdown>
      {named.map((path) => (
        <LocalMedia key={path} path={path} alt="" />
      ))}
    </div>
  );
});
