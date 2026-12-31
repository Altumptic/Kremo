// What the core, the native part and the model services say in English, for the
// Ukrainian interface. Anything not listed is shown as it came.
import { uiLang } from "./i18n";

type Rule = [RegExp, string | ((...parts: string[]) => string)];

const rules: Rule[] = [
  // Why a run stopped.
  [/^Provider Error$/i, "Помилка провайдера"],
  [/^Provider stopped the response$/, "Провайдер обірвав відповідь"],
  [/^The provider ended this response before it was complete.*$/, "Провайдер завершив відповідь завчасно. Спробуйте ще раз або виберіть іншу модель."],
  [/^Context window too small$/, "Замале контекстне вікно"],
  [
    /^Even right after compacting, the conversation fills this model's (\d+)-token context window\..*$/,
    "Навіть після стиснення розмова заповнює все контекстне вікно моделі, $1 токенів. Виберіть модель із більшим вікном або скоротіть файли контексту, як-от AGENTS.md.",
  ],
  [/^Request timed out$/, "Час очікування вичерпано"],
  [/^Your credentials for (.+) were rejected\. Update its API key in the provider settings\.$/, "$1 не приймає ваш ключ. Оновіть його в розділі «Провайдери»."],
  [/^Copilot model not enabled$/, "Модель не ввімкнено в Copilot"],
  [/^Failed after (\d+) attempts\. (.*)$/s, (n, rest) => `Невдалих спроб: ${n}. ${ukrainian(rest)}`],
  [/^User canceled request$/, "Ви зупинили роботу"],
  [/^Interrupted$/, "Роботу перервано: Kremo закрили, поки Кемчик працював."],
  [/^Unauthorized$/i, "Немає доступу"],
  [/^Forbidden$/i, "Доступ заборонено"],
  [/^Bad request$/i, "Провайдер не прийняв запит"],
  [/^Not found$/i, "Не знайдено"],
  [/^found$/, "знайдено"],
  [/^Too many requests$/i, "Забагато запитів"],
  [/^Payment required$/i, "Потрібна оплата"],
  [/^(Internal server error|Server error)$/i, "Помилка на боці сервера"],
  [/^(Service unavailable|Bad gateway|Gateway timeout)$/i, "Сервіс тимчасово недоступний"],
  [/^Overloaded\.?$/i, "Сервіс перевантажено."],
  [/^Stream transport error$/i, "З’єднання обірвалося"],
  [/^(invalid x-api-key|incorrect api key provided.*|invalid api key.*)$/i, "Неправильний API-ключ."],

  // Dangerous commands.
  [/^(\S+) is a dangerous command$/, "$1 — небезпечна команда"],
  [/^(.+) are dangerous commands$/, "$1 — небезпечні команди"],
  [/^(\S+) hides the command it runs$/, "$1 приховує команду, яку запускає"],
  [/^the directory is in a bare repository or one found by discovery$/, "тека лежить у репозиторії Git, якому не можна довіряти без перевірки"],
  [/^(\S+) is set, so git may load config the check did not read$/, "задано $1, тож git може взяти налаштування, яких перевірка не бачила"],
  [/^(.+): (\S+) git config sets (\S+)$/, "$1: налаштування git ($2) задають $3"],
  [/^could not check the git config$/, "не вдалося перевірити налаштування git"],
  [/^could not read the git config$/, "не вдалося прочитати налаштування git"],
  [
    /^Blood Browser has no formal security audit.*$/s,
    "Blood Browser не проходив аудиту безпеки, і його процеси не ізольовані. Використовуйте окремий профіль. У Windows його MCP-сервер працює лише через WSL.",
  ],

  // Adding servers, providers and skills.
  [/^name is required$/, "Введіть назву"],
  [/^text is required$/, "Введіть текст"],
  [/^provider ID is required$/, "Введіть ID провайдера"],
  [/^base_url is required$/, "Введіть адресу"],
  [/^base_url must start with http:\/\/ or https:\/\/$/, "Адреса має починатися з http:// або https://"],
  [/^invalid MCP server name.*$/, "У назві сервера можна вживати латинські літери, цифри, крапку, _ і -"],
  [/^invalid provider id.*$/, "В ID провайдера можна вживати латинські літери, цифри, крапку, _ і -"],
  [/^invalid skill name.*$/, "У назві навички можна вживати малі латинські літери, цифри й дефіс"],
  [/^command is required for stdio MCP server$/, "Введіть команду, яка запускає сервер"],
  [/^valid http:\/\/ or https:\/\/ url is required for http\/sse MCP server$/, "Введіть адресу сервера, що починається з http:// або https://"],
  [/^this provider needs an API key$/, "Цьому провайдеру потрібен API-ключ"],
  [/^no models could be discovered; add at least one model ID$/, "Сервер не повернув жодної моделі. Впишіть хоча б одну самі"],
  [/^skill not found$/, "Навичку не знайдено"],
  [/^session not found$/, "Чат не знайдено"],
  [/^request body is too large$/, "Запит завеликий"],
  [/^(.*) is not a directory$/, "$1 — не тека"],
  [
    /^(connect a provider and choose a model first|agent coordinator not initialized|(large |small )?model not selected|(\S+ )?model provider not configured)$/,
    "Спершу підключіть провайдера й виберіть модель",
  ],
  [/^context deadline exceeded$/, "час очікування вичерпано"],
  [/^context canceled$/, "роботу перервано"],
  [/^exec$/, "запуск"],
  [/^executable file not found in .*$/, "програму не знайдено"],
  [/^(?:dial|read|connect|get|post|error sending)\b.*refused.*$/is, "сервер не відповідає"],
  [/^(?:dial|lookup|get|post)\b.*no such host.*$/is, "такої адреси немає"],
  [/^failed to open$/i, "не вдалося відкрити"],
  [/^failed to read$/i, "не вдалося прочитати"],

  // The native part.
  [/^Request to the Kremo core failed$/, "Ядро Kremo не відповіло"],
  [/^Failed to read the response$/, "Не вдалося прочитати відповідь"],
  [/^(Core|Stream) state is unavailable\.$/, "Ядро Kremo ще не готове."],
  [/^Invalid address$/, "Неправильна адреса"],
  [/^This address cannot be opened here\.$/, "Цю адресу тут відкрити не можна."],
  [/^The main window is gone\.$/, "Головне вікно вже закрито."],
  [/^This browser is not on the list\.$/, "Цього браузера немає в списку."],
  [/^Only web pages open in a browser\.$/, "У браузері відкриваються лише вебсторінки."],
  [/^Could not start the browser$/, "Не вдалося запустити браузер"],
  [/^The Kremo core binary was not found next to the app\.$/, "Поруч із програмою немає файлу ядра Kremo. Перевстановіть програму."],
  [/^Failed to start the Kremo core .*$/s, "Не вдалося запустити ядро Kremo"],
  [/^The Kremo core was stopped\.$/, "Ядро Kremo зупинено."],
  [/^The Kremo core exited \((.*)\)\. See the Kremo log for details\.$/, "Ядро Kremo завершило роботу ($1). Подробиці в журналі Kremo."],
  [/^Failed to (?:bind a|read the) loopback port$/, "Не вдалося відкрити локальний порт"],
];

function whole(text: string): string | null {
  for (const [pattern, uk] of rules) {
    const found = pattern.exec(text);
    if (found) return typeof uk === "string" ? text.replace(pattern, uk) : uk(...found.slice(1));
  }
  return null;
}

/** Says text in Ukrainian where it is known. Causes are chained with ": ". */
export function ukrainian(text: string): string {
  const known = whole(text);
  if (known !== null) return known;
  for (const mark of [": ", "; "]) {
    const at = text.indexOf(mark);
    if (at > 0) return (whole(text.slice(0, at)) ?? text.slice(0, at)) + mark + ukrainian(text.slice(at + mark.length));
  }
  return text;
}

/** Text from outside the interface, in its language where that is known. */
export const say = (text: string): string => (uiLang() === "uk" ? ukrainian(text) : text);

const skills: Record<string, string> = {
  "blood-browser": "Читає вебсторінки, шукає на них, робить знімки й витягує дані через Blood Browser. Надто коли сторінок багато або їх малює JavaScript.",
  "bug-bounty": "Дозволене тестування безпеки: баг-баунті, пентест або власна програма. Від меж дозволеного й розвідки до перевірки знахідки та звіту.",
  "code-review": "Перевіряє код, зміни, гілку або пул-реквест перед комітом.",
  debugging: "Шукає причину, коли щось падає, зависає, гальмує або дає неправильний результат, зокрема в тестах, які падають лише інколи.",
  "fast-work": "Пришвидшує велику роботу: зміни в багатьох файлах, довгі збірки й тести, широкі пошуки. Перевіряє не менше, ніж зазвичай.",
  "interface-design": "Створює та оформлює все, на що дивляться люди: сайти, екрани програм, компоненти й термінальні інтерфейси.",
  jq: "Вибирає, фільтрує та перебудовує дані JSON: відповіді API, файли налаштувань, журнали.",
  "kremo-config": "Допомагає налаштувати Kremo: провайдерів, моделі, LSP, MCP-сервери, хуки, навички й дозволи.",
  "kremo-hooks": "Створює й налагоджує хуки Kremo, які перевіряють, змінюють або зупиняють дії Кемчика.",
};

/** The description of a skill that came with Kremo. */
export const skillText = (name: string, description = ""): string => (uiLang() === "uk" && skills[name]) || description;
