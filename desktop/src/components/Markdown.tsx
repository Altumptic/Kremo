// Model output as React elements. Raw HTML in it stays text.
import React, { memo, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import ReactMarkdown, { type Components } from "react-markdown";
import rehypeHighlight from "rehype-highlight";
import remarkGfm from "remark-gfm";
import { useUi } from "../state/ui";
import { errorMessage } from "../lib/errors";
import { tr } from "../lib/i18n";
import { isWebPage, openLink } from "../lib/links";
import { useSettings } from "../lib/settings";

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

/** Pages open where Settings say. Any other link is copied. */
const Link: React.FC<{ href?: string; children?: React.ReactNode }> = ({ href = "", children }) => {
  const { notify } = useUi();
  return (
    <a
      href={href}
      title={isWebPage(href) ? href : `${href} ${tr("(click to copy)", "(натисніть, щоб скопіювати)")}`}
      onAuxClick={(e) => e.preventDefault()}
      onClick={(e) => {
        e.preventDefault();
        if (isWebPage(href)) {
          openLink(href).catch((err) => notify("error", errorMessage(err)));
          return;
        }
        navigator.clipboard.writeText(href).then(
          () => notify("success", tr("Link copied.", "Посилання скопійовано.")),
          () => notify("error", tr("Could not reach the clipboard.", "Буфер обміну недоступний.")),
        );
      }}
    >
      {children}
    </a>
  );
};

const components: Components = {
  pre: ({ children }) => <CodeBlock>{children}</CodeBlock>,
  a: ({ href, children }) => <Link href={href}>{children}</Link>,
  // Remote images are never fetched: that would tell a server you read this.
  img: ({ src, alt }) => <Link href={typeof src === "string" ? src : ""}>{alt || tr("image", "зображення")}</Link>,
  table: ({ children }) => (
    <div className="table-scroll">
      <table>{children}</table>
    </div>
  ),
};

export const Markdown = memo(({ text }: { text: string }) => (
  <div className="markdown">
    <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeHighlight]} components={components}>
      {text}
    </ReactMarkdown>
  </div>
));
