package cmd

import (
	"bytes"
	"encoding/json"
	"io"
	"os"
	"regexp"
	"strings"
	"unicode"
	"unicode/utf8"

	"charm.land/fang/v2"
	"github.com/Altumptic/Kremo/internal/config"
	"github.com/Altumptic/Kremo/internal/i18n"
	"github.com/charmbracelet/x/term"
	"github.com/spf13/cobra"
	"github.com/spf13/pflag"
)

var (
	jsonLanguage  = regexp.MustCompile(`"language"\s*:\s*"(auto|en|uk)"`)
	shellLanguage = regexp.MustCompile(`(?m)^\s*option\s+language\s+["']?(auto|en|uk)\b`)
)

// savedLanguage reads the language option straight from the files of the user,
// because help and early errors are printed before the configuration loads.
// Settings encrypted by a passcode say nothing here, which leaves the language
// of the system.
func savedLanguage() string {
	if data, err := os.ReadFile(config.GlobalConfigData()); err == nil {
		var saved struct {
			Options struct {
				Language string `json:"language"`
			} `json:"options"`
		}
		if json.Unmarshal(data, &saved) == nil && saved.Options.Language != "" {
			return saved.Options.Language
		}
	}
	path := config.GlobalConfig()
	if data, err := os.ReadFile(path); err == nil {
		if m := jsonLanguage.FindSubmatch(data); m != nil {
			return string(m[1])
		}
	}
	for _, file := range config.GlobalShellConfigs() {
		data, err := os.ReadFile(file)
		if err != nil {
			continue
		}
		if m := shellLanguage.FindSubmatch(data); m != nil {
			return string(m[1])
		}
	}
	return ""
}

// speakUkrainian puts the help of root and of every command below it in
// Ukrainian.
func speakUkrainian(root *cobra.Command) {
	root.InitDefaultHelpCmd()
	root.InitDefaultCompletionCmd()
	root.InitDefaultVersionFlag()
	translateCommand(root)
	if out, ok := root.OutOrStdout().(*os.File); ok {
		root.SetOut(ukrainianHelp{out})
	}
}

func translateCommand(c *cobra.Command) {
	c.InitDefaultHelpFlag()
	if text, ok := ukCommands[c.CommandPath()]; ok {
		c.Short, c.Long = text.short, text.long
	}
	translate := func(f *pflag.Flag) {
		switch usage, ok := ukFlags[f.Usage]; {
		case ok:
			f.Usage = usage
		case f.Name == "help":
			f.Usage = "Довідка"
		case f.Name == "version":
			f.Usage = "Показати версію"
		}
	}
	c.LocalFlags().VisitAll(translate)
	c.PersistentFlags().VisitAll(translate)

	lines := strings.Split(c.Example, "\n")
	for i, line := range lines {
		text := strings.TrimSpace(line)
		if uk, ok := ukComments[text]; ok {
			lines[i] = strings.Replace(line, text, uk, 1)
		}
	}
	c.Example = strings.Join(lines, "\n")
	for _, sub := range c.Commands() {
		translateCommand(sub)
	}
}

// ukrainianFiles is "файл" in the form that follows count.
func ukrainianFiles(count int) string {
	switch {
	case count%10 == 1 && count%100 != 11:
		return "файл"
	case count%10 >= 2 && count%10 <= 4 && (count%100 < 12 || count%100 > 14):
		return "файли"
	}
	return "файлів"
}

// ukrainianHelp is standard output that says the words of the help page fang
// has built in in Ukrainian. It stays a terminal file, so colors keep working.
type ukrainianHelp struct{ *os.File }

var _ term.File = ukrainianHelp{}

var helpTitle = regexp.MustCompile(`^((?:\s|\x1b\[[\d;]*m)*)(USAGE|EXAMPLES|COMMANDS|FLAGS)((?:\s|\x1b\[[\d;]*m)*)$`)

var ukTitles = map[string]string{
	"USAGE":    "ВИКОРИСТАННЯ",
	"EXAMPLES": "ПРИКЛАДИ",
	"COMMANDS": "КОМАНДИ",
	"FLAGS":    "ОПЦІЇ",
}

// ukPlaceholders are as wide as the words they replace, because the block
// around them is already padded.
var ukPlaceholders = strings.NewReplacer("[command]", "[команда]", "[--flags]", "[--опції]")

func (h ukrainianHelp) Write(p []byte) (int, error) {
	text := string(p)
	if m := helpTitle.FindStringSubmatch(text); m != nil {
		text = m[1] + ukTitles[m[2]] + m[3]
	} else if bytes.Contains(p, []byte("[command]")) || bytes.Contains(p, []byte("[--flags]")) {
		text = ukPlaceholders.Replace(text)
	}
	if _, err := io.WriteString(h.File, text); err != nil {
		return 0, err
	}
	return len(p), nil
}

// WriteString keeps [io.WriteString] from going around Write to the file.
func (h ukrainianHelp) WriteString(s string) (int, error) { return h.Write([]byte(s)) }

// printError is [fang.DefaultErrorHandler] in the language of the interface.
func printError(w io.Writer, styles fang.Styles, err error) {
	if !i18n.Ukrainian() {
		fang.DefaultErrorHandler(w, styles, err)
		return
	}
	text := strings.TrimSpace(i18n.Say(strings.TrimSpace(err.Error())))
	if f, ok := w.(term.File); ok && !term.IsTerminal(f.Fd()) {
		_, _ = io.WriteString(w, text+"\n")
		return
	}
	if !strings.HasSuffix(text, ".") && !strings.Contains(text, "\n") {
		text += "."
	}
	_, _ = io.WriteString(w, styles.ErrorHeader.SetString("ПОМИЛКА").String()+"\n"+styles.ErrorText.UnsetTransform().Render(upperFirst(text))+"\n\n")
	if isUsageError(err) {
		hint := styles.ErrorText.UnsetWidth()
		_, _ = io.WriteString(w, hint.Render("Довідка:")+styles.Program.Flag.Render(" kremo --help")+"\n\n")
	}
}

// upperFirst starts a sentence. Fang's own way would also change letters
// after a hyphen and lower the rest of the word: MCP-сервер.
func upperFirst(s string) string {
	r, n := utf8.DecodeRuneInString(s)
	if n == 0 {
		return s
	}
	return string(unicode.ToUpper(r)) + s[n:]
}

// isUsageError reports whether err is about how the command was typed.
func isUsageError(err error) bool {
	for _, prefix := range []string{
		"flag needs an argument:", "unknown flag:", "unknown shorthand flag:", "unknown command", "invalid argument",
	} {
		if strings.HasPrefix(err.Error(), prefix) {
			return true
		}
	}
	return false
}

type ukCommand struct{ short, long string }

// ukCommands holds the Ukrainian descriptions of the commands by their paths.
var ukCommands = map[string]ukCommand{
	"kremo": {
		"Kremo від Altumptic: локальний автономний ШІ-помічник для коду",
		"Kremo від Altumptic: ШІ-помічник для коду, який працює у вас на комп’ютері з вашими ключами. Без акаунтів і без телеметрії.",
	},
	"kremo help": {
		"Довідка про будь-яку команду",
		"Показати довідку про будь-яку команду.\nНаберіть kremo help і назву команди.",
	},
	"kremo acp": {
		"Запустити Kremo як агента Agent Client Protocol для вашого редактора",
		`Запустити Kremo як агента Agent Client Protocol (ACP).

Редактори з підтримкою ACP, як-от Zed, самі запускають цю команду й
спілкуються з нею через stdin і stdout. Кожна розмова в редакторі є чатом
Kremo в проєкті, який відкрито в редакторі, з інструментами, дозволами та
історією Kremo.

У stdout іде лише протокол. Журнал пишеться у файл Kremo, а з --debug ще й
у stderr.`,
	},
	"kremo completion": {
		"Створити скрипт автодоповнення для вашої оболонки",
		`Створити скрипт автодоповнення kremo для вибраної оболонки.
Як ним користуватися, написано в довідці кожної підкоманди.`,
	},
	"kremo completion bash": {
		"Створити скрипт автодоповнення для bash",
		`Створити скрипт автодоповнення для bash.

Для нього потрібен пакет «bash-completion». Якщо його ще немає, встановіть
його через менеджер пакетів вашої системи.

Увімкнути автодоповнення в поточному терміналі:

	source <(kremo completion bash)

Щоб воно працювало в кожному новому терміналі, виконайте один раз:

#### Linux:

	kremo completion bash > /etc/bash_completion.d/kremo

#### macOS:

	kremo completion bash > $(brew --prefix)/etc/bash_completion.d/kremo

Після цього відкрийте новий термінал.`,
	},
	"kremo completion fish": {
		"Створити скрипт автодоповнення для fish",
		`Створити скрипт автодоповнення для fish.

Увімкнути автодоповнення в поточному терміналі:

	kremo completion fish | source

Щоб воно працювало в кожному новому терміналі, виконайте один раз:

	kremo completion fish > ~/.config/fish/completions/kremo.fish

Після цього відкрийте новий термінал.`,
	},
	"kremo completion powershell": {
		"Створити скрипт автодоповнення для PowerShell",
		`Створити скрипт автодоповнення для PowerShell.

Увімкнути автодоповнення в поточному терміналі:

	kremo completion powershell | Out-String | Invoke-Expression

Щоб воно працювало в кожному новому терміналі, додайте вивід цієї команди до
свого профілю PowerShell.`,
	},
	"kremo completion zsh": {
		"Створити скрипт автодоповнення для zsh",
		`Створити скрипт автодоповнення для zsh.

Якщо автодоповнення у вашій системі ще не ввімкнено, виконайте один раз:

	echo "autoload -U compinit; compinit" >> ~/.zshrc

Увімкнути автодоповнення в поточному терміналі:

	source <(kremo completion zsh)

Щоб воно працювало в кожному новому терміналі, виконайте один раз:

#### Linux:

	kremo completion zsh > "${fpath[1]}/_kremo"

#### macOS:

	kremo completion zsh > $(brew --prefix)/share/zsh/site-functions/_kremo

Після цього відкрийте новий термінал.`,
	},
	"kremo dirs": {
		"Показати теки з налаштуваннями та даними",
		`Показати, де Kremo зберігає налаштування й дані, разом із теками налаштувань
проєкту від поточної теки до його кореня.`,
	},
	"kremo logout": {
		"Вийти з акаунта платформи",
		`Вийти з акаунта платформи й видалити збережені дані для входу.
Назвіть платформу після команди. Без назви з’явиться список платформ, де ви
ввійшли.
Доступні платформи: hyper, copilot, openai (chatgpt), grok (xai) і кожен
провайдер, для якого в налаштуваннях описано вхід через OAuth.`,
	},
	"kremo logs": {
		"Показати журнал Kremo",
		"Показати журнал Kremo, щоб знайти причину помилки або стежити за роботою.",
	},
	"kremo models": {
		"Показати всі доступні моделі відомих провайдерів",
		"Показати всі доступні моделі відомих провайдерів: назву провайдера та ID моделей. Провайдерів, яких ще не налаштовано, позначено.",
	},
	"kremo passcode": {
		"Заблокувати Kremo кодом і зашифрувати ваші дані",
		`З кодом доступу Kremo шифрує ваші чати, збережені налаштування та ключі на
цьому комп’ютері й питає код під час запуску. Ctrl+L будь-коли блокує екран,
а Кемчик і далі працює за ним.

Забутий код не можна відновити, як і дані, які він захищає.

Файли, які ви пишете самі (kremorc, kremo.json у теці налаштувань чи в
проєкті, навички), і журнали не шифруються.`,
	},
	"kremo passcode set": {"Встановити або змінити код", ""},
	"kremo passcode off": {"Вимкнути код і розшифрувати дані", ""},
	"kremo mcp": {
		"Підключати MCP-сервери",
		`Підключати MCP-сервери, які дають Кемчику додаткові інструменти.

Сервер можна взяти зі списку рекомендованих, з офіційного реєстру MCP або задати
своєю командою чи адресою. Сервер, що працює на цьому комп’ютері, має ті самі
права, що й ви, тож підключайте лише ті, яким довіряєте.`,
	},
	"kremo mcp list": {"Показати підключені MCP-сервери", ""},
	"kremo mcp search": {
		"Знайти MCP-сервер",
		`Шукати за назвою серед рекомендованих серверів і в офіційному реєстрі MCP.
Без назви показує рекомендовані сервери.`,
	},
	"kremo mcp add": {
		"Підключити MCP-сервер",
		`Підключити MCP-сервер для всіх проєктів.

Сама назва означає рекомендований сервер або повну назву сервера з реєстру. Адреса
чи команда підключає під цією назвою ваш власний сервер.`,
	},
	"kremo mcp remove": {"Відключити MCP-сервер", ""},
	"kremo plugin": {
		"Керувати плагінами (провайдери та інструменти)",
		`Встановити плагіни з GitHub.

Плагін є скриптом Bash, який додає провайдерів та інструменти Кемчика тими
самими командами, що й kremorc, тож нова версія Kremo для цього не потрібна.
Під час встановлення кожен файл *.sh із кореня репозиторію копіюється в теку
плагінів, а Kremo запам’ятовує точний коміт. З ним потім і порівнюється
оновлення.`,
	},
	"kremo plugin install": {
		"Встановити плагіни з репозиторію GitHub",
		`Встановити всі плагіни з репозиторію GitHub.

Плагінами вважаються неприховані файли *.sh у корені репозиторію, решти файлів
Kremo не торкається. Після @ можна вказати гілку, тег або коміт. Якщо нічого
не вказати, береться основна гілка. Точний коміт записується поруч із файлами,
щоб під час оновлення було видно, чи щось змінилося.

Повторне встановлення оновлює плагіни. Встановлене в .kremo/plugins можна
додати до репозиторію проєкту, щоб уся команда мала одну версію. Для
приватного репозиторію задайте змінну GITHUB_TOKEN або GH_TOKEN.`,
	},
	"kremo plugin update": {
		"Оновити один або всі встановлені плагіни",
		`Оновити встановлений репозиторій до останнього коміту гілки чи тегу, за яким він
стежить, або всі встановлені, якщо репозиторій не вказано.

Щоб перейти на іншу гілку чи тег, додайте @ref. Плагінів, які ви змінили,
оновлення не чіпає: прийміть зміни через kremo plugin trust або перезапишіть
їх із --force.`,
	},
	"kremo plugin list": {
		"Показати встановлені репозиторії плагінів",
		`Показати всі репозиторії плагінів, встановлені з GitHub: гілку й коміт, теку та
чи збігаються файли з встановленими.
Для виводу, який читають програми, додайте --json.`,
	},
	"kremo plugin uninstall": {
		"Видалити встановлений репозиторій плагінів",
		`Видалити встановлений репозиторій разом із записом про його коміт. Репозиторій,
встановлений і для всіх проєктів, і для цього, видаляється в обох місцях, якщо
не вказати одне з них.`,
	},
	"kremo plugin trust": {
		"Прийняти файли плагіна такими, як вони є",
		`Запам’ятати файли встановленого репозиторію такими, як вони є на диску.

Це для плагінів, які ви змінили після встановлення. Інакше kremo plugin list і
далі позначатиме їх зміненими, а kremo plugin update не перезапише ваші зміни.
Плагін у будь-якому разі є скриптом Bash і може все, що може ваш термінал.`,
	},
	"kremo projects": {
		"Показати теки проєктів",
		"Показати теки, у яких є дані проєктів Kremo.",
	},
	"kremo run": {
		"Виконати один запит без інтерфейсу",
		`Виконати один запит без інтерфейсу й завершити роботу.
Запит можна написати після команди або передати через stdin.`,
	},
	"kremo server": {
		"Запустити локальний сервер Kremo",
		`Запустити локальний сервер Kremo.

Використання:

  # Через HTTP
  kremo server --host http://127.0.0.1:8080

  # Через TCP
  kremo server --host tcp://127.0.0.1:8080

  # Через сокет Unix (типово)
  kremo server --host unix:///tmp/kremo.sock

  # Через TCP лише для клієнтів, які мають токен
  KREMO_SERVER_AUTH_TOKEN=<token> kremo server --host tcp://127.0.0.1:8080

  # Підключитися до мосту самому, а не чекати на підключення. Токен береться
  # зі змінної $KREMO_SERVER_DIAL_TOKEN
  kremo server --dial wss://bridge.example.com/tunnel/team/key

До сокета Unix або іменованого каналу можете підключитися лише ви. Через TCP
кожен, хто підключиться, зможе виконувати команди від вашого імені. Щоб
пускати лише клієнтів із токеном, задайте KREMO_SERVER_AUTH_TOKEN з однаковим
значенням для сервера та клієнтів.

Дані передаються без шифрування, токен теж, тому адреса TCP має бути
локальною, якщо не вказано --allow-remote.

Поки сервер працює, документація HTTP API доступна за адресою /v1/docs/
(наприклад, http://127.0.0.1:8080/v1/docs/), а специфікація OpenAPI 3.1 за
адресою /v1/docs/openapi.json.

Сервер працює, доки його не зупинять (Ctrl+C, SIGTERM або запит на
завершення), а його проєкти залишаються відкритими й після відключення
клієнтів. Щоб закрити проєкт, видаліть його явно. Сервер, запущений так, не
завершується сам, коли простоює, на відміну від того, який запускає клієнт.`,
	},
	"kremo session": {
		"Керувати чатами",
		"Керувати чатами Kremo. Для виводу, який читають програми, додайте --json.",
	},
	"kremo session list": {
		"Показати всі чати",
		"Показати всі чати. Для виводу, який читають програми, додайте --json.",
	},
	"kremo session show": {
		"Показати чат",
		"Показати чат. Підійде UUID, повний хеш або його початок. Для виводу, який читають програми, додайте --json.",
	},
	"kremo session last": {
		"Показати останній чат",
		"Показати чат, у якому писали останнім. Для виводу, який читають програми, додайте --json.",
	},
	"kremo session delete": {
		"Видалити чат",
		"Видалити чат. Підійде UUID, повний хеш або його початок. Для виводу, який читають програми, додайте --json.",
	},
	"kremo session rename": {
		"Перейменувати чат",
		"Перейменувати чат. Підійде UUID, повний хеш або його початок. Для виводу, який читають програми, додайте --json.",
	},
	"kremo session vacuum": {
		"Стиснути базу даних проєкту",
		`Стиснути базу даних проєкту й повернути диску місце видалених чатів.

Бази, створені старішими версіями, один раз переписуються, щоб далі місце
видалених чатів звільнялося саме. Для великої бази це може тривати довго й
потребує вільного місця на диску для її копії. Запускайте, коли проєкт не
відкрито в іншому Kremo.`,
	},
	"kremo activity": {
		"Показати календар токенів і витрат за днями",
		"Показати календар: скільки використано кожного дня, які моделі й проєкти найактивніші. Витрати видалених чатів теж враховано.",
	},
	"kremo memory": {
		"Показати, що Кемчик пам’ятає між чатами",
		"Показати нотатки, які Кемчик зберігає від чату до чату: про вас, вони діють усюди, і про цей проєкт.",
	},
	"kremo memory add": {
		"Додати нотатку",
		"",
	},
	"kremo memory forget": {
		"Забути нотатку, вказану її текстом",
		"",
	},
	"kremo stats": {
		"Показати статистику використання",
		"Створити й показати статистику використання: токени, вартість і активність.",
	},
	"kremo update-providers": {
		"Оновити список провайдерів",
		"Оновити дані про провайдерів із файлу або за посиланням.",
	},
	"kremo usage": {
		"Показати, скільки залишилося за планом провайдера",
		`Показати, скільки ще можна використати, для провайдерів, які це повідомляють.

Звідки брати ці дані, описує блок usage у плагіні або kremorc, тому залишок за
підпискою видно без жодних змін у Kremo:

  provider add example --usage-url "https://api.example.com/quota" \
    --usage-groups groups --usage-meters buckets

Провайдерів без такої адреси команда пропускає.`,
	},
}

// ukFlags holds the Ukrainian descriptions of the flags by the English ones.
var ukFlags = map[string]string{
	"A note about you, for every project":                                                                  "Нотатка про вас, для кожного проєкту",
	"address of a hosted server":                                                                           "адреса сервера в мережі",
	"value the server asks for, as NAME=value":                                                             "значення, якого потребує сервер, у вигляді НАЗВА=значення",
	"Do routine work in the project without asking and ask about the rest":                                 "Звичну роботу в проєкті робити без запитань, про решту питати",
	"Start without reading any config, plugins, skills, context files, custom commands, or saved sessions": "Почати з чистого аркуша: без налаштувань, плагінів, навичок, файлів контексту, власних команд і збережених чатів",
	"Output format: text, json (one object at the end) or stream-json (one event per line)":                "Формат виводу: text, json (один об’єкт наприкінці) або stream-json (подія на рядок)",
	"Continue the most recent session":                                                                     "Продовжити останній чат",
	"Current working directory":                                                                            "Тека, у якій працювати",
	"Custom kremo data directory":                                                                          "Інша тека для даних Kremo",
	"Debug":                                                                                                "Докладний журнал для пошуку помилок",
	"Help":                                                                                                 "Довідка",
	"Connect to a specific kremo server host (for advanced users)":                                         "Підключитися до вказаного сервера Kremo (для досвідчених)",
	"Ask before running commands that need permission, overriding another default_mode":                                 "Питати перед діями, які потребують дозволу, хоч би який режим задано в default_mode",
	"Replace a built-in prompt for this run (repeatable), e.g. --prompt coder=./coder.md.tpl":                           "Замінити вбудований промпт на цей запуск (можна кілька разів), наприклад --prompt coder=./coder.md.tpl",
	"Continue a previous session by ID":                                                                                 "Продовжити чат за його ID",
	"Skip permission prompts and allow dangerous commands, same as -yy":                                                 "Не питати дозволу й дозволити небезпечні команди, те саме, що -yy",
	"Skip permission prompts: -y to stop being asked and block dangerous commands, -yy or --sysadmin to allow them too": "Не питати дозволу: -y блокує небезпечні команди, -yy або --sysadmin дозволяє і їх",
	"disable completion descriptions":                                                                                   "Без описів в автодоповненні",
	"Skip logout confirmation prompt":                                                                                   "Вийти без підтвердження",
	"Follow log output":                                                                                                 "Стежити за новими записами",
	"Show only the last N lines default: 1000 for performance":                                                          "Показати лише останні N рядків",
	"overwrite local changes instead of leaving an install alone":                                                       "Перезаписати ваші зміни у файлах плагіна",
	"install into .kremo/plugins instead of the user-wide directory":                                                    "Встановити в .kremo/plugins цього проєкту, а не для всіх проєктів",
	"act on the user-wide plugins directory only":                                                                       "Лише плагіни для всіх проєктів",
	"act on .kremo/plugins only":                                                                                        "Лише плагіни цього проєкту з .kremo/plugins",
	"output in JSON format":                                                                                             "Вивести у форматі JSON",
	"Output as JSON":                                                                                                    "Вивести у форматі JSON",
	"Model to use. Accepts 'model' or 'provider/model' to disambiguate models with the same name across providers":      "Модель. Пишіть «модель» або «провайдер/модель», якщо в кількох провайдерів є модель з однією назвою",
	"Hide spinner": "Сховати індикатор роботи",
	"Strata level for this prompt: base, ridge, peak, summit, or off. Without it the level from the settings runs":                                         "Рівень Strata для цього запиту: base, ridge, peak, summit або off. Без нього працює рівень із налаштувань",
	"Reasoning effort for the model (e.g. low, medium, high). Levels depend on the model; unsupported values are rejected with the accepted values listed": "Скільки моделі думати (наприклад, low, medium, high). Рівні залежать від моделі, для хибного значення Kremo покаже доступні",
	"Small model to use. If not provided, uses the default small model for the provider":                                                                   "Мала модель. Якщо не вказати, береться типова мала модель провайдера",
	"Show logs": "Показувати журнал",
	"Allow a TCP host other machines can reach, or a ws:// bridge on another machine (traffic is not encrypted)": "Дозволити адресу TCP, доступну з інших комп’ютерів, або міст ws:// на іншому комп’ютері (дані не шифруються)",
	"Dial out to a bridge tunnel URL (ws or wss) instead of listening":                                           "Самому підключитися до мосту за адресою ws або wss, а не чекати на підключення",
	"Server host  (HTTP, TCP or Unix socket)":                                                                    "Адреса сервера (HTTP, TCP або сокет Unix)",
	"Count every project opened with Kremo":                                                                      "Врахувати всі проєкти, які відкривали в Kremo",
	"How many days back to look":                                                                                 "За скільки останніх днів показати",
	"Show this calendar year":                                                                                    "Показати цей календарний рік",
	"What to measure days by: tokens, cost or requests":                                                          "Чим міряти дні: tokens (токени), cost (витрати) чи requests (запити)",
	"Print the data as JSON":                                                                                     "Вивести дані у форматі JSON",
	"Aggregate stats from all known projects (from projects.json)":                                               "Статистика всіх відомих проєктів (з projects.json)",
	"Crawl a directory recursively for all kremo projects and aggregate stats":                                   "Знайти всі проєкти Kremo в теці та її підтеках і скласти спільну статистику",
}

// ukComments holds the Ukrainian comments of the examples.
var ukComments = map[string]string{
	"# This project over the last year":         "# Цей проєкт за останній рік",
	"# What he remembers here":                  "# Що він тут пам’ятає",
	"# Add a note about this project":           "# Додати нотатку про цей проєкт",
	"# Add a note about you, for every project": "# Додати нотатку про вас, для кожного проєкту",
	"# Forget a note, named by its text":        "# Забути нотатку, вказану її текстом",
	"# An earlier year":                         "# Один із минулих років",
	"# Every project, by cost":                  "# Усі проєкти, за витратами",
	"# As data for a script":                    "# Дані для скрипту",
	"# See what is connected":                   "# Показати, що підключено",
	"# Find a server":                           "# Знайти сервер",
	"# Connect a recommended one, or one from the registry by its full name":  "# Підключити рекомендований або сервер з реєстру за повною назвою",
	"# Connect a server of your own":                                          "# Підключити власний сервер",
	"# Disconnect a server":                                                   "# Відключити сервер",
	"# Run in interactive mode":                                               "# Відкрити інтерфейс у терміналі",
	"# Run non-interactively":                                                 "# Виконати один запит без інтерфейсу",
	"# Run non-interactively with pipes and redirection":                      "# Передати файл на вхід і зберегти відповідь у файл",
	"# Run with debug logging in a specific directory":                        "# Працювати в іншій теці з докладним журналом",
	"# Run in yolo mode (skip permission prompts, block dangerous commands)":  "# Режим «Турбо»: не питати дозволу, але блокувати небезпечні команди",
	"# Run in sysadmin mode (skip prompts and allow dangerous commands too)":  "# Повний доступ: не питати й дозволити навіть небезпечні команди",
	"# Ask for permission again, even when default_mode is yolo or sysadmin":  "# Знову питати дозволу, хоч би який режим задано в default_mode",
	"# Run with custom data directory":                                        "# Інша тека для даних",
	"# Start fresh, without reading any config, plugins, skills, or sessions": "# Почати з чистого аркуша, без налаштувань, плагінів, навичок і чатів",
	"# Continue a previous session":                                           "# Продовжити чат за його ID",
	"# Continue the most recent session":                                      "# Продовжити останній чат",
	"# Start the agent the way an editor does":                                "# Запустити агента так, як це робить редактор",
	"# Ask before every change, whatever options.default_mode says":           "# Питати перед кожною зміною, хоч би який режим задано в options.default_mode",
	"# Also log to stderr, which most editors show in their agent logs":       "# Писати журнал ще й у stderr, більшість редакторів його показує",
	"# Show all directories":                                                  "# Показати всі теки",
	"# Sign out from Charm Hyper":                                             "# Вийти з Charm Hyper",
	"# Sign out from GitHub Copilot":                                          "# Вийти з GitHub Copilot",
	"# Sign out from your ChatGPT (OpenAI) account":                           "# Вийти з акаунта ChatGPT (OpenAI)",
	"# Sign out from your Grok (xAI) account":                                 "# Вийти з акаунта Grok (xAI)",
	"# List all available models":                                             "# Показати всі доступні моделі",
	"# Search models":                                                         "# Знайти моделі за назвою",
	"# Set a passcode, or change it":                                          "# Встановити або змінити код",
	"# Turn it off and decrypt everything":                                    "# Вимкнути код і все розшифрувати",
	"# Without a terminal":                                                    "# Без термінала",
	"# Install every plugin in a repository, user-wide":                       "# Встановити всі плагіни з репозиторію для всіх проєктів",
	"# Install from a tag, into this project's .kremo/plugins":                "# Встановити версію за тегом у .kremo/plugins цього проєкту",
	"# Update one repository, or everything installed":                        "# Оновити один репозиторій або все встановлене",
	"# See what is installed and which commit it pins":                        "# Показати встановлені плагіни та їхні коміти",
	"# Delete an install":                                                     "# Видалити плагіни",
	"# List all projects in a table":                                          "# Показати всі проєкти таблицею",
	"# Output projects data as JSON":                                          "# Вивести проєкти у форматі JSON",
	"# Run a simple prompt":                                                   "# Простий запит",
	"# Pipe input from stdin":                                                 "# Передати текст через stdin",
	"# Read from a file":                                                      "# Передати вміст файлу",
	"# Redirect output to a file":                                             "# Зберегти відповідь у файл",
	"# Print the result as JSON, for scripts":                                 "# Вивести результат у форматі JSON, для скриптів",
	"# Run in quiet mode (hide the spinner)":                                  "# Без індикатора роботи",
	"# Run in verbose mode (show logs)":                                       "# З журналом роботи",
	"# Use a specific reasoning effort":                                       "# Вказати, скільки моделі думати",
	"# Choose a Strata level: base, ridge, peak, summit, or off":              "# Вибрати рівень Strata: base, ridge, peak, summit або off",
	"# Levels depend on the model, unsupported values are rejected":           "# Рівні залежать від моделі, для хибного значення",
	"# with the accepted values listed":                                       "# Kremo покаже доступні",
	"# Update Catwalk providers remotely (default)":                           "# Оновити список провайдерів Catwalk з інтернету (типово)",
	"# Update Catwalk providers from a custom URL":                            "# Оновити список провайдерів Catwalk за своїм посиланням",
	"# Update Catwalk providers from a local file":                            "# Оновити список провайдерів Catwalk із файлу",
	"# Update Catwalk providers from embedded version":                        "# Повернути вбудований список провайдерів Catwalk",
	"# Show the quota for every provider that reports one":                    "# Показати залишок для всіх провайдерів, які його повідомляють",
	"# Show it for a single provider":                                         "# Показати залишок для одного провайдера",
}
