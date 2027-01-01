// Files sent along with a message.
import { tr } from "./i18n";
import { partsOf, partText } from "./parts";
import type { Attachment, Message, ModelInfo } from "./types";

const IMAGES = ["image/png", "image/jpeg", "image/gif", "image/webp"];
const TEXT = /\.(txt|md|mdx|csv|tsv|json|jsonc|ya?ml|toml|ini|cfg|conf|env|log|xml|html?|css|scss|less|js|jsx|ts|tsx|mjs|cjs|vue|svelte|py|rb|go|rs|java|kt|swift|c|h|cc|cpp|hpp|cs|php|sh|bash|ps1|bat|sql|graphql|proto|tex|diff|patch|lua|dart|ex|exs|erl|hs|scala|r|jl|pl|zig|tf|gradle|properties|dockerfile|makefile)$/i;
export const MOST_BYTES = 5 * 1024 * 1024;

export const isImage = (mime: string) => IMAGES.includes(mime);

/** What the file is sent as, or "" when a model could not read it. */
export function attachmentType(name: string, mime: string): string {
  if (isImage(mime)) return mime;
  if (mime.startsWith("text/") || TEXT.test(name) || /^(dockerfile|makefile|\.\w+rc|\.gitignore)$/i.test(name)) return "text/plain";
  return "";
}

/** Whether the model is known to be blind. */
export const cannotSee = (model?: ModelInfo): boolean => Boolean(model) && (model?.capabilities as { vision?: boolean } | undefined)?.vision !== true;

export async function readAttachment(file: File): Promise<Attachment> {
  const name = file.name || `${tr("picture", "зображення")}.${file.type.split("/")[1] || "png"}`;
  const mime = attachmentType(name, file.type);
  if (!mime) throw new Error(tr(`${name}: only pictures and text files can be attached. Name any other file with @ and Kemchyk opens it.`, `${name}: прикріпити можна лише зображення й текстові файли. Інший файл згадайте через @, і Кемчик його відкриє.`));
  if (file.size > MOST_BYTES) throw new Error(tr(`${name} is larger than 5 MB.`, `${name} більший за 5 МБ.`));
  const url = await new Promise<string>((done, fail) => {
    const reader = new FileReader();
    reader.onload = () => done(String(reader.result));
    reader.onerror = () => fail(new Error(tr(`Could not read ${name}.`, `Не вдалося прочитати ${name}.`)));
    reader.readAsDataURL(file);
  });
  return { file_path: name, file_name: name, mime_type: mime, content: url.slice(url.indexOf(",") + 1) };
}

/** The file name being typed after an @ that ends at the caret. */
export function mentionAt(text: string, caret: number): { from: number; query: string } | null {
  const m = /(?:^|\s)@([^\s@]*)$/.exec(text.slice(0, caret));
  return m ? { from: caret - m[1].length - 1, query: m[1] } : null;
}

/** The files a message was sent with, to send them anew. */
export const attachmentsOf = (message: Message): Attachment[] =>
  partsOf(message)
    .filter((p) => p.type === "binary")
    .map((p) => ({
      file_path: partText(p, "Path"),
      file_name: partText(p, "Path").split(/[\\/]/).pop() || tr("Attachment", "Вкладення"),
      mime_type: partText(p, "MIMEType"),
      content: partText(p, "Data"),
    }));
