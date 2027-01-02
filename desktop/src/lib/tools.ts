// Says in plain words what a tool call does.
import { tr } from "./i18n";
import { toolSummary } from "./parts";

export type Fields = Record<string, unknown>;

export interface Step {
  /** What is being done: "Command", "Edit". */
  title: string;
  /** What it is done to, on one line. */
  detail: string;
}

export interface Todo {
  content: string;
  status: "pending" | "in_progress" | "completed";
}

const text = (v: unknown): string => (typeof v === "string" ? v : "");

/** The object in a JSON text, or an empty one while it is still streaming. */
export function fieldsOf(json: unknown): Fields {
  if (json && typeof json === "object") return json as Fields;
  try {
    const v: unknown = JSON.parse(text(json));
    return v && typeof v === "object" ? (v as Fields) : {};
  } catch {
    return {};
  }
}

export function todosOf(input: Fields): Todo[] {
  return Array.isArray(input.todos)
    ? input.todos.filter((t): t is Todo => typeof t?.content === "string")
    : [];
}

function titleOf(name: string): string {
  switch (name) {
    case "bash":
      return tr("Command", "Команда");
    case "terminal":
      return tr("Terminal", "Термінал");
    case "job_output":
    case "job_list":
      return tr("Background job", "Фонова команда");
    case "job_kill":
      return tr("Stop a job", "Зупинка команди");
    case "edit":
    case "multiedit":
    case "lsp_replace_symbol":
      return tr("Edit", "Правка");
    case "lsp_rename":
      return tr("Rename", "Перейменування");
    case "write":
      return tr("Write", "Запис");
    case "download":
      return tr("Download", "Завантаження");
    case "view":
    case "read_mcp_resource":
      return tr("Read", "Читання");
    case "ls":
    case "list_mcp_resources":
      return tr("List", "Вміст теки");
    case "glob":
      return tr("Find files", "Пошук файлів");
    case "grep":
      return tr("Search", "Пошук у файлах");
    case "memory":
      return tr("Memory", "Пам’ять");
    case "recall":
      return tr("Search chats", "Пошук у чатах");
    case "sourcegraph":
      return tr("Search public code", "Пошук у відкритому коді");
    case "web_search":
      return tr("Web search", "Пошук в інтернеті");
    case "fetch":
    case "web_fetch":
    case "agentic_fetch":
      return tr("Open a page", "Читання сторінки");
    case "todos":
      return tr("Plan", "План");
    case "question":
      return tr("Question", "Запитання");
    case "agent":
    case "agent_dispatch":
      return tr("Helper", "Помічник");
    case "agent_send":
      return tr("Message to a helper", "Повідомлення помічнику");
    case "agent_status":
      return tr("Helper status", "Стан помічника");
    case "agent_stop":
      return tr("Stop a helper", "Зупинка помічника");
    case "mcp_connect":
      return tr("Connect a server", "Підключення сервера");
    case "iskro_info":
    case "kremo_info":
      return tr("Iskro settings", "Налаштування Iskro");
  }
  if (name.startsWith("lsp_")) return tr("Code check", "Аналіз коду");
  // mcp__<server>__<tool>, or with single underscores in older chats.
  const mcp = /^mcp__(.+?)__(.+)$/.exec(name) ?? /^mcp_([^_]+)_(.+)$/.exec(name);
  if (mcp) return (mcp[1] === "browser" && browserStep(mcp[2])) || `${mcp[1]}: ${mcp[2].replaceAll("_", " ")}`;
  return name;
}

/** What Vatra does in the browser it is allowed to control. */
function browserStep(tool: string): string {
  switch (tool) {
    case "new_page":
    case "navigate_page":
      return tr("Open a page", "Відкриття сторінки");
    case "close_page":
      return tr("Close a page", "Закриття сторінки");
    case "list_pages":
    case "select_page":
      return tr("Browser tabs", "Вкладки браузера");
    case "take_snapshot":
      return tr("Read the page", "Читання сторінки");
    case "take_screenshot":
      return tr("Page picture", "Знімок сторінки");
    case "click":
    case "hover":
    case "drag":
      return tr("Click on the page", "Натискання на сторінці");
    case "fill":
    case "fill_form":
    case "type_text":
    case "press_key":
      return tr("Typing on the page", "Введення на сторінці");
    case "evaluate_script":
      return tr("Script on the page", "Скрипт на сторінці");
    case "wait_for":
      return tr("Wait for the page", "Очікування сторінки");
    case "list_console_messages":
    case "get_console_message":
      return tr("Browser console", "Консоль браузера");
    case "list_network_requests":
    case "get_network_request":
      return tr("Network requests", "Мережеві запити");
  }
  return "";
}

export function describeStep(name: string, input: string): Step {
  const f = fieldsOf(input);
  const title = titleOf(name);
  if (name === "todos") {
    const todos = todosOf(f);
    const now = todos.find((t) => t.status === "in_progress") ?? todos.find((t) => t.status === "pending");
    const done = todos.filter((t) => t.status === "completed").length;
    return { title, detail: todos.length ? [`${done}/${todos.length}`, now?.content].filter(Boolean).join("  ") : "" };
  }
  if (name === "bash" && text(f.description)) return { title, detail: text(f.description) };
  // One of the user's own helpers goes by its name.
  if (title === titleOf("agent") && text(f.agent)) return { title: `${title} ${text(f.agent)}`, detail: toolSummary(input) };
  // Bare JSON says nothing on one line.
  const detail = toolSummary(input);
  return { title, detail: detail.startsWith("{") ? "" : detail };
}

const fileName = (path: string) => path.split(/[\\/]/).pop() ?? path;

/** The question a permission prompt asks. */
export function askTitle(tool: string, f: Fields): string {
  const file = fileName(text(f.file_path));
  switch (tool) {
    case "bash":
      return tr("Run this command?", "Запустити команду?");
    case "edit":
    case "multiedit":
    case "lsp_replace_symbol":
      return file ? tr(`Change ${file}?`, `Змінити ${file}?`) : tr("Change the file?", "Змінити файл?");
    case "write":
      return file ? tr(`Save ${file}?`, `Зберегти ${file}?`) : tr("Save the file?", "Зберегти файл?");
    case "download":
      return tr("Download the file?", "Завантажити файл?");
    case "fetch":
    case "web_fetch":
    case "agentic_fetch":
      return tr("Open this page?", "Відкрити сторінку?");
    case "view":
    case "ls":
      return tr("Look outside the project?", "Прочитати файли поза проєктом?");
  }
  return tr(`Allow “${titleOf(tool)}”?`, `Дозволити «${titleOf(tool)}»?`);
}
