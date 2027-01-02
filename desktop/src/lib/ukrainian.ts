// What the core, the native part and the model services say in English, for the
// Ukrainian interface. Anything not listed is shown as it came.
import { uiLang } from "./i18n";

type Rule = [RegExp, string | ((...parts: string[]) => string)];

const rules: Rule[] = [
  [
    /^(?:.*: )?data directory already in use by another iskro process.*$/s,
    "Цю теку вже відкрито в іншому вікні Iskro або в терміналі. Закрийте його або виберіть іншу теку.",
  ],
  [
    /^.*an older Iskro, still called Kremo, is open.*$/s,
    "У цій теці ще працює старіша версія, яка називалася Kremo. Закрийте її та відкрийте теку знову.",
  ],
  // Why a run stopped.
  [/^Provider Error$/i, "Помилка провайдера"],
  [/^Provider Request Failed$/i, "Провайдер не виконав запит"],
  [/^Provider stopped the response$/, "Провайдер обірвав відповідь"],
  [/^The provider ended this response before it was complete.*$/, "Провайдер завершив відповідь завчасно. Спробуйте ще раз або виберіть іншу модель."],
  [/^context window of (\d+) tokens too small to continue after compacting$/, "Контекстного вікна на $1 токенів замало, навіть після стискання чату."],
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
  [/^Interrupted$/, "Роботу перервано: Iskro закрили, поки Ватра працювала."],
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

  // Another attempt.
  [/^(.+)\. Retrying in (\d+)s\.$/, (why, sec) => `${ukrainian(why)}. Спробую ще раз через ${sec} с`],
  [/^(.+)\. Retrying in (\d+)m(\d+)s\.$/, (why, min, sec) => `${ukrainian(why)}. Спробую ще раз через ${min} хв ${sec} с`],

  // MCP servers.
  [/^Current documentation and code examples for libraries$/, "Свіжа документація і приклади коду для бібліотек"],
  [/^Answers questions about any public GitHub repository$/, "Відповідає на запитання про будь-який відкритий репозиторій GitHub"],
  [/^Searches the code of a million GitHub repositories$/, "Шукає в коді мільйона репозиторіїв GitHub"],
  [/^Searches the web and reads pages$/, "Шукає в інтернеті й читає сторінки"],
  [/^Official Microsoft and Azure documentation$/, "Офіційна документація Microsoft і Azure"],
  [/^Finds models, datasets and papers$/, "Знаходить моделі, набори даних і статті"],
  [/^Cloudflare documentation$/, "Документація Cloudflare"],
  [/^Repositories, issues, pull requests and Actions$/, "Репозиторії, задачі, запити на злиття та Actions"],
  [/^Create one in the GitHub settings$/, "Створіть його в налаштуваннях GitHub"],
  [/^Projects, issues and merge requests$/, "Проєкти, задачі та запити на злиття"],
  [/^Issues, projects and cycles$/, "Задачі, проєкти й цикли"],
  [/^Pages and databases of your workspace$/, "Сторінки й бази вашого простору"],
  [/^Errors your application reports$/, "Помилки, про які повідомляє ваша програма"],
  [/^Databases, migrations and logs of your projects$/, "Бази даних, міграції та журнали ваших проєктів"],
  [/^Serverless Postgres databases$/, "Хмарні бази даних Postgres"],
  [/^Workers, storage and DNS of your account$/, "Workers, сховища та DNS вашого акаунта"],
  [/^Creates and edits designs$/, "Створює й редагує дизайни"],
  [/^Sites, pages and collections$/, "Сайти, сторінки й колекції"],
  [/^Boards, items and updates$/, "Дошки, завдання й оновлення"],
  [/^Product analytics and feature flags$/, "Аналітика продукту і прапорці функцій"],
  [/^Web search made for agents$/, "Вебпошук для ШІ-агентів"],
  [/^A browser for security research\. It must be installed already$/, "Браузер для досліджень безпеки. Його треба встановити заздалегідь"],
  [/^Opens pages in a browser, clicks and fills in forms$/, "Відкриває сторінки в браузері, натискає кнопки й заповнює форми"],
  [/^Finds errors and slow places in a page$/, "Знаходить помилки й повільні місця на сторінці"],
  [/^Reads and changes files in one folder$/, "Читає і змінює файли в одній теці"],
  [/^A dot is the open project$/, "Крапка означає відкритий проєкт"],
  [/^Remembers facts between chats$/, "Пам’ятає факти між чатами"],
  [/^Breaks a hard task into steps$/, "Розбиває складне завдання на кроки"],
  [/^Reads web pages as text$/, "Читає вебсторінки як текст"],
  [/^Reads and changes a SQLite database$/, "Читає і змінює базу даних SQLite"],
  [/^Web security proxy\. It must be running on this computer$/, "Проксі для вебтестування безпеки. Має працювати на цьому комп’ютері"],
  [/^Personal access token$/, "Особистий токен доступу"],
  [/^Folder$/, "Тека"],
  [/^Database file$/, "Файл бази даних"],
  [/^fill in (.+)$/, (what) => `Заповніть поле «${what}»`],
  [/^(.+) must be one of: (.+)$/, "Поле «$1» приймає лише такі значення: $2"],
  [/^could not reach the MCP registry$/, "Реєстр MCP недоступний. Перевірте з’єднання з інтернетом"],

  // Adding servers, providers and skills.
  [/^name is required$/, "Введіть назву"],
  [/^text is required$/, "Введіть текст"],
  [/^provider ID is required$/, "Введіть ID провайдера"],
  [/^base_url is required$/, "Введіть адресу"],
  [/^base_url must start with http:\/\/ or https:\/\/$/, "Адреса має починатися з http:// або https://"],
  [/^invalid MCP server name.*$/, "У назві сервера можна вживати латинські літери, цифри, _ і -"],
  [/^invalid provider id.*$/, "В ID провайдера можна вживати латинські літери, цифри, _ і -"],
  [/^invalid skill name.*$/, "У назві навички можна вживати малі латинські літери, цифри й дефіс"],
  [/^the server answers$/, "Сервер відповідає"],
  [/^the server answers and asks for a sign-in or a key$/, "Сервер відповідає і просить увійти або дати ключ"],
  [/^there is no MCP server at this address \(HTTP (\d+)\)$/, "За цією адресою немає MCP-сервера (HTTP $1)"],
  [/^found: (.+)$/, "Програму знайдено: $1"],
  [/^executable "?(.+?)"? not found in PATH$/, "Програму $1 не знайдено на цьому комп’ютері"],
  [/^url must start with http:\/\/ or https:\/\/$/, "Адреса має починатися з http:// або https://"],
  [/^command is required for stdio MCP server$/, "Введіть команду, яка запускає сервер"],
  [/^valid http:\/\/ or https:\/\/ url is required for http\/sse MCP server$/, "Введіть адресу сервера, що починається з http:// або https://"],
  [/^this provider needs an API key$/, "Цьому провайдеру потрібен API-ключ"],
  [/^no models could be discovered; add at least one model ID$/, "Сервер не повернув жодної моделі. Впишіть хоча б одну самі"],
  [/^there is nothing to undo in this chat$/, "У цьому чаті немає чого відкочувати"],
  [/^this part of the chat is compacted; bring back the full chat first$/, "Цю частину чату стиснуто. Спершу поверніть повний чат"],
  [/^(failed to (?:restore|remove) (.+?): .*)$/, "Не вдалося повернути файл $2"],
  [/^this session has nothing to compact yet.*$/, "У цьому чаті ще немає чого стискати"],
  [/^this session has no compaction to undo.*$/, "Цей чат не стискали"],
  [/^(agent is busy with a run|session is currently processing another request)$/, "Ватра ще працює. Дочекайтеся відповіді або зупиніть її"],
  [/^agent not found.*$/, "Помічника не знайдено"],
  [/^command not found$/, "Команду не знайдено"],
  [/^invalid (agent|command) name.*$/, "У назві можна вживати латинські літери, цифри, _ і -"],
  [/^an agent needs instructions$/, "Помічнику потрібні інструкції"],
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
  [/^Request to the Iskro core failed$/, "Ядро Iskro не відповіло"],
  [/^Failed to read the response$/, "Не вдалося прочитати відповідь"],
  [/^(Core|Stream) state is unavailable\.$/, "Ядро Iskro ще не готове."],
  [/^Invalid address$/, "Неправильна адреса"],
  [/^This address cannot be opened here\.$/, "Цю адресу тут відкрити не можна."],
  [/^The main window is gone\.$/, "Головне вікно вже закрито."],
  [/^This browser is not on the list\.$/, "Цього браузера немає в списку."],
  [/^Only web pages open in a browser\.$/, "У браузері відкриваються лише вебсторінки."],
  [/^Could not start the browser$/, "Не вдалося запустити браузер"],
  [/^The Iskro core binary was not found next to the app\.$/, "Поруч із програмою немає файлу ядра Iskro. Перевстановіть програму."],
  [/^Failed to start the Iskro core .*$/s, "Не вдалося запустити ядро Iskro"],
  [/^This program is not an Iskro core\.$/, "Ця програма не є ядром Iskro."],
  [/^The port must be from 1024 to 65535\.$/, "Порт має бути від 1024 до 65535."],
  [/^The Iskro core was stopped\.$/, "Ядро Iskro зупинено."],
  [/^The Iskro core exited \((.*)\)\. See the Iskro log for details\.$/, "Ядро Iskro завершило роботу ($1). Подробиці в журналі Iskro."],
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
  "iskro-config": "Допомагає налаштувати Iskro: провайдерів, моделі, LSP, MCP-сервери, хуки, навички й дозволи.",
  "iskro-hooks": "Створює й налагоджує хуки Iskro, які перевіряють, змінюють або зупиняють дії Ватри.",
};

/** The description of a skill that came with Iskro. */
export const skillText = (name: string, description = ""): string => (uiLang() === "uk" && skills[name]) || description;
