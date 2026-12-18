package query

import (
	"strings"
	"unicode"
	"unicode/utf8"

	"transdict/internal/langs"
	"transdict/internal/settings"
)

func withLangs(req Request, cfg settings.Config) Request {
	if req.SourceLang == "" {
		req.SourceLang = cfg.SourceLang
	}
	if req.TargetLang == "" {
		req.TargetLang = cfg.TargetLang
	}
	if req.SourceLang == "" {
		req.SourceLang = langs.Auto
	}
	if req.TargetLang == "" {
		req.TargetLang = "zh-CN"
	}
	return req
}

// samePairTarget catches the half of the pair the user already typed in: a
// 中文 target on 中文 text would translate a language into itself, so the
// answer flips to the other side of 第一语言/第二语言.
func samePairTarget(cfg settings.Config, text, sourceLang, targetLang string) string {
	return samePairTargetDetected(cfg, detectedText(cfg, text), sourceLang, targetLang)
}

// samePairTargetDetected is the same question with the language already named,
// which is how 语种识别 optimization feeds a service's answer in.
func samePairTargetDetected(cfg settings.Config, detected, sourceLang, targetLang string) string {
	if sourceLang != langs.Auto {
		return ""
	}
	first, second := userPair(cfg)
	if !sameLanguage(targetLang, second) {
		return ""
	}
	if sameLanguage(detected, second) {
		return first
	}
	return ""
}

// autoTarget resolves 自动选择 from the pair the user reads: text already in
// 第一语言 answers in 第二语言, and everything else answers in 第一语言. The
// defaults (English and 简体中文) reproduce Easydict's Chinese↔English swap.
func autoTarget(cfg settings.Config, text string) string {
	return autoTargetDetected(cfg, detectedText(cfg, text))
}

// autoTargetDetected resolves 自动选择 from an already named language.
func autoTargetDetected(cfg settings.Config, detected string) string {
	first, second := userPair(cfg)
	if first == second {
		return first
	}
	if sameLanguage(detected, first) {
		return second
	}
	return first
}

// detectedText is what the system recogniser and the reader's pair decide on
// their own, before 语种识别 optimization has a say.
func detectedText(cfg settings.Config, text string) string {
	first, second := userPair(cfg)
	return langs.DetectWithHints(text, first, second)
}

// userPair reads 第一语言/第二语言, filling in the app's usual pair when the
// settings predate them or a field was left blank.
func userPair(cfg settings.Config) (string, string) {
	first := strings.TrimSpace(cfg.FirstLang)
	if first == "" {
		first = "en"
	}
	second := strings.TrimSpace(cfg.SecondLang)
	if second == "" {
		second = "zh-CN"
	}
	return first, second
}

// sameLanguage treats the two Chinese scripts as one language: 繁体 text must
// not decide that a 简体 target is already the language it was written in.
func sameLanguage(a, b string) bool {
	zh := func(c string) bool { return c == "zh-CN" || c == "zh-TW" }
	return a == b || (zh(a) && zh(b))
}

// A Chinese name inside an English paragraph is not a Chinese paragraph: OCR
// output routinely mixes "Submitted by: 全勇陈" into English, and counting any
// single Han character flipped those queries into English→English echoes. Han
// therefore has to carry a real share of the letters before the text counts as
// Chinese.
func looksChinese(s string) bool {
	han, other, kana, hangul := 0, 0, 0, 0
	for _, r := range s {
		switch {
		case unicode.Is(unicode.Han, r):
			han++
		case unicode.In(r, unicode.Hiragana, unicode.Katakana):
			kana++
		case unicode.Is(unicode.Hangul, r):
			hangul++
		case unicode.IsLetter(r):
			other++
		}
	}
	return han > 0 && kana == 0 && hangul == 0 && han*5 >= han+other
}

// A dictionary entry is a word or a short phrase. Past these bounds the text is
// a sentence, and asking a dictionary about it spends a round trip on an answer
// no card can use.
const (
	headwordMaxRunes = 24
	headwordMaxWords = 4
)

// headword reports whether a query still looks like something a dictionary
// could hold. Trailing sentence punctuation is trimmed first — a copied word
// often carries the period that ended the sentence around it.
func headword(text string) bool {
	text = strings.TrimSpace(text)
	text = strings.TrimRight(text, ".。!！?？")
	if text == "" || utf8.RuneCountInString(text) > headwordMaxRunes {
		return false
	}
	// Internal punctuation means the text was assembled into a sentence.
	if strings.ContainsAny(text, "，,；;：:、。！？!?…\n\r\t") {
		return false
	}
	return len(strings.Fields(text)) <= headwordMaxWords
}
