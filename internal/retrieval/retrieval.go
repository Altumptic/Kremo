// Package retrieval finds the pieces of a project that a request is about, so
// a model starts from them instead of searching.
//
// It ranks passages with BM25 in one pass over the files, without an index:
// nothing is written to disk, nothing goes stale, and a project that changed a
// second ago is searched as it is now.
package retrieval

import (
	"bytes"
	"context"
	"io/fs"
	"math"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"sync"
	"unicode"
	"unicode/utf8"

	"github.com/charlievieth/fastwalk"

	"github.com/Altumptic/Kremo/internal/fsext"
	"github.com/Altumptic/Kremo/internal/home"
)

const (
	// passageLines is how many lines one passage has.
	passageLines = 40
	// maxFileBytes skips files that are data rather than source.
	maxFileBytes = 256 << 10
	// maxFiles bounds the pass over a huge tree.
	maxFiles = 6000
	// maxTerms bounds what a long request is searched for.
	maxTerms = 32
	// perFile keeps one file from taking every place.
	perFile = 2

	k1 = 1.2
	b  = 0.75
)

// Options bound what Search returns.
type Options struct {
	// Passages is how many passages to return at most.
	Passages int
	// Bytes is how much text they may have together.
	Bytes int
}

// Passage is a run of lines of a file.
type Passage struct {
	// Path is relative to the root searched, with forward slashes.
	Path string
	// Start and End are the first and the last line, counted from one.
	Start, End int
	Text       string
	Score      float64
}

type candidate struct {
	path       string
	start, end int
	length     int
	hits       []int
	score      float64
}

// Search returns the passages under root that fit the query best, the best
// first. It returns what it has when ctx ends, and nothing for a root that is
// not a project: a whole disk or a home folder.
func Search(ctx context.Context, root, query string, opts Options) []Passage {
	terms := queryTerms(query)
	if len(terms) < 2 || opts.Passages <= 0 || opts.Bytes <= 0 || !Searchable(root) {
		return nil
	}
	index := make(map[string]int, len(terms))
	for i, term := range terms {
		index[term] = i
	}

	paths := make(chan string, 64)
	var (
		mu         sync.Mutex
		candidates []candidate
		total      int
		count      int
		wg         sync.WaitGroup
	)
	for range min(4, max(1, runtime.NumCPU()/2)) {
		wg.Go(func() {
			for path := range paths {
				if ctx.Err() != nil {
					continue
				}
				found, words, passages := scan(root, path, index)
				mu.Lock()
				candidates = append(candidates, found...)
				total += words
				count += passages
				mu.Unlock()
			}
		})
	}
	walk(ctx, root, paths)
	close(paths)
	wg.Wait()
	if len(candidates) == 0 {
		return nil
	}

	rank(candidates, len(terms), count, float64(total)/float64(max(count, 1)))
	return pick(root, candidates, opts)
}

// Searchable reports whether root is a folder worth searching.
func Searchable(root string) bool {
	root = filepath.Clean(root)
	if root == "." || root == "" || filepath.Dir(root) == root {
		return false
	}
	return !strings.EqualFold(root, filepath.Clean(home.Dir()))
}

func walk(ctx context.Context, root string, paths chan<- string) {
	walker := fsext.NewFastGlobWalker(root)
	var (
		mu   sync.Mutex
		seen int
	)
	conf := fastwalk.Config{Follow: false}
	_ = fastwalk.Walk(&conf, root, func(path string, d fs.DirEntry, err error) error {
		if ctx.Err() != nil {
			return filepath.SkipAll
		}
		if err != nil || path == root {
			return nil
		}
		if d.IsDir() {
			if walker.ShouldSkipDir(path) {
				return filepath.SkipDir
			}
			return nil
		}
		if !d.Type().IsRegular() || !readable(d.Name()) || walker.ShouldSkip(path) {
			return nil
		}
		if info, err := d.Info(); err != nil || info.Size() == 0 || info.Size() > maxFileBytes {
			return nil
		}
		mu.Lock()
		seen++
		full := seen > maxFiles
		mu.Unlock()
		if full {
			return filepath.SkipAll
		}
		select {
		case paths <- path:
		case <-ctx.Done():
			return filepath.SkipAll
		}
		return nil
	})
}

// skippedExtensions are generated, binary or secret.
var skippedExtensions = []string{
	".lock", ".sum", ".map", ".snap", ".golden", ".min.js", ".min.css", ".svg", ".csv", ".tsv", ".log",
	".pem", ".key", ".p12", ".pfx", ".jks", ".keystore", ".kdbx", ".crt", ".cer", ".gpg", ".asc",
}

// secretNames mark files that hold credentials.
var secretNames = []string{"secret", "credential", "password", "passwd", "id_rsa", "id_ed25519", "id_ecdsa", "token"}

// sourceExtensions are searched even under a name that mentions a secret:
// token.go is code about tokens.
var sourceExtensions = []string{
	".go", ".ts", ".tsx", ".js", ".jsx", ".py", ".rs", ".java", ".kt", ".swift", ".c", ".h", ".cc", ".cpp", ".hpp",
	".cs", ".rb", ".php", ".scala", ".vue", ".svelte", ".sql", ".sh", ".ps1", ".md", ".css", ".scss", ".html",
}

// readable reports whether a file of this name may be shown to a model
// without being asked for.
func readable(name string) bool {
	name = strings.ToLower(name)
	// Every dot file may be a private setting, and .env certainly is one.
	if strings.HasPrefix(name, ".") || strings.HasSuffix(name, ".env") || strings.Contains(name, ".env.") || name == "package-lock.json" {
		return false
	}
	for _, ext := range skippedExtensions {
		if strings.HasSuffix(name, ext) {
			return false
		}
	}
	if slices.Contains(sourceExtensions, filepath.Ext(name)) {
		return true
	}
	return !slices.ContainsFunc(secretNames, func(s string) bool { return strings.Contains(name, s) })
}

// scan reads one file and returns its passages that have any of the terms,
// with the number of words and passages it has in all.
func scan(root, path string, index map[string]int) (found []candidate, words, passages int) {
	data, err := os.ReadFile(path)
	if err != nil || bytes.IndexByte(data[:min(len(data), 8000)], 0) >= 0 || !utf8.Valid(data) {
		return nil, 0, 0
	}
	rel, err := filepath.Rel(root, path)
	if err != nil {
		return nil, 0, 0
	}
	rel = filepath.ToSlash(rel)
	// A file's path says what it is about, so it counts in every passage.
	inPath := make([]int, len(index))
	eachTerm(rel, func(term string) {
		if i, ok := index[term]; ok {
			inPath[i]++
		}
	})

	line := 0
	for len(data) > 0 {
		end, lines := 0, 0
		for lines < passageLines && end < len(data) {
			next := bytes.IndexByte(data[end:], '\n')
			lines++
			if next < 0 {
				end = len(data)
				break
			}
			end += next + 1
		}
		hits, length, any := slices.Clone(inPath), 0, false
		eachTerm(string(data[:end]), func(term string) {
			length++
			if i, ok := index[term]; ok {
				hits[i]++
				any = true
			}
		})
		passages++
		words += length
		if any {
			found = append(found, candidate{path: rel, start: line + 1, end: line + lines, length: length, hits: hits})
		}
		line += lines
		data = data[end:]
	}
	return found, words, passages
}

// rank scores the candidates with BM25 and sorts them. A passage that has only
// one of the terms is about something else, so it scores nothing.
func rank(candidates []candidate, terms, passages int, average float64) {
	idf := make([]float64, terms)
	for i := range idf {
		with := 0
		for _, c := range candidates {
			if c.hits[i] > 0 {
				with++
			}
		}
		idf[i] = math.Log(1 + (float64(passages-with)+0.5)/(float64(with)+0.5))
	}
	for n := range candidates {
		c := &candidates[n]
		matched := 0
		for i, hits := range c.hits {
			if hits == 0 {
				continue
			}
			matched++
			tf := float64(hits)
			c.score += idf[i] * tf * (k1 + 1) / (tf + k1*(1-b+b*float64(c.length)/max(average, 1)))
		}
		if matched < 2 {
			c.score = 0
		}
	}
	slices.SortFunc(candidates, func(a, b candidate) int {
		switch {
		case a.score > b.score:
			return -1
		case a.score < b.score:
			return 1
		case a.path != b.path:
			return strings.Compare(a.path, b.path)
		}
		return a.start - b.start
	})
}

// pick reads the best passages back, within the limits.
func pick(root string, candidates []candidate, opts Options) []Passage {
	var (
		out  []Passage
		used = make(map[string]int)
		size int
	)
	best := candidates[0].score
	for _, c := range candidates {
		// What is far behind the best is there by chance.
		if len(out) == opts.Passages || c.score <= 0 || c.score < best*0.4 {
			break
		}
		if used[c.path] == perFile {
			continue
		}
		text := readLines(filepath.Join(root, filepath.FromSlash(c.path)), c.start, c.end)
		if text == "" || size+len(text) > opts.Bytes {
			continue
		}
		used[c.path]++
		size += len(text)
		out = append(out, Passage{Path: c.path, Start: c.start, End: c.end, Text: text, Score: c.score})
	}
	return out
}

func readLines(path string, start, end int) string {
	data, err := os.ReadFile(path)
	if err != nil {
		return ""
	}
	lines := strings.Split(strings.ReplaceAll(string(data), "\r\n", "\n"), "\n")
	if start > len(lines) {
		return ""
	}
	return strings.TrimRight(strings.Join(lines[start-1:min(end, len(lines))], "\n"), "\n ")
}

// queryTerms returns the distinct words of a request worth searching for.
func queryTerms(query string) []string {
	var terms []string
	eachTerm(query, func(term string) {
		if len(terms) < maxTerms && !stopWords[term] && !slices.Contains(terms, term) {
			terms = append(terms, term)
		}
	})
	return terms
}

// eachTerm splits text into words and calls fn with each in the form it is
// compared in. A name in camelCase or snake_case gives its parts and itself.
func eachTerm(text string, fn func(term string)) {
	start := -1
	flush := func(end int) {
		if start < 0 {
			return
		}
		word := text[start:end]
		start = -1
		parts := splitWord(word)
		for _, part := range parts {
			emit(part, fn)
		}
		if len(parts) > 1 {
			emit(strings.ReplaceAll(word, "_", ""), fn)
		}
	}
	for i, r := range text {
		if r == '_' || unicode.IsLetter(r) || unicode.IsDigit(r) {
			if start < 0 {
				start = i
			}
			continue
		}
		flush(i)
	}
	flush(len(text))
}

func emit(word string, fn func(term string)) {
	word = strings.ToLower(word)
	if utf8.RuneCountInString(word) < 3 {
		return
	}
	fn(stem(word))
}

// stem drops the commonest English endings, so "tests" finds "test".
func stem(word string) string {
	for _, suffix := range []string{"ing", "ies", "es", "ed", "s"} {
		if rest, ok := strings.CutSuffix(word, suffix); ok && len(rest) >= 4 {
			return rest
		}
	}
	return word
}

// splitWord cuts an identifier into its parts.
func splitWord(word string) []string {
	var parts []string
	runes := []rune(word)
	start := 0
	cut := func(end int) {
		if end > start {
			parts = append(parts, string(runes[start:end]))
		}
	}
	for i, r := range runes {
		switch {
		case r == '_':
			cut(i)
			start = i + 1
		case i > start && unicode.IsUpper(r) && (!unicode.IsUpper(runes[i-1]) || i+1 < len(runes) && unicode.IsLower(runes[i+1])):
			cut(i)
			start = i
		}
	}
	cut(len(runes))
	return parts
}

// stopWords say nothing about what a request is about, in the two languages
// people write in here.
var stopWords = func() map[string]bool {
	words := make(map[string]bool)
	eachTerm(`the and for that this with from into have has had was were are not but you your our can could should
would will just please make made does did done use using used want need let get got how what when where which why who
all any some only also then than there here them they its it's out about more most very new old add added file files
code function project change changes changed fix fixed work works working help show tell write read update check
або але без був була були буде бути вже все всі вона вони воно від він вони для його коли крім мені може можна
навіщо нам нас наш ним нього нова нове новий ось них при про так та там твій тебе того той тому тут тільки цей
це цього цьому ця чи через чого чому який яка яке які якщо мене треба потрібно зроби зробити додай додати виправ
виправити перевір перевірити покажи файл файли файлу код коду проєкт проєкту проєкті функцію функція будь ласка`,
		func(term string) { words[term] = true })
	return words
}()
