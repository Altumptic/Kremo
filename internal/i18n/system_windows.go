package i18n

import "golang.org/x/sys/windows"

func systemLanguage() string {
	if language := environmentLanguage(); isUkrainian(language) {
		return language
	}
	languages, err := windows.GetUserPreferredUILanguages(windows.MUI_LANGUAGE_NAME)
	if err != nil || len(languages) == 0 {
		return environmentLanguage()
	}
	return languages[0]
}
