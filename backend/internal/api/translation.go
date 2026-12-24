package api

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"strings"
	"time"
	"unicode/utf8"
)

const (
	maxTextCharacters = 8000
	// A single non-BMP character can use 12 bytes as a JSON surrogate pair.
	translationJSONLimit     = 128 << 10
	translationResponseLimit = 256 << 10
	modelResponseLimit       = 8 << 10

	// The translator has 600 seconds. Allow its timeout to reach the UI before the 610s client deadline.
	translationTimeout = 605 * time.Second
	inventoryTimeout   = 5 * time.Second
	modelActionTimeout = 25 * time.Second
)

func localLLMURL() string {
	port := strings.TrimSpace(os.Getenv("QWQ_LLM_PORT"))
	if port == "" {
		port = "18745"
	}
	return fmt.Sprintf("http://127.0.0.1:%s", port)
}

func (s *Server) handleLocalLLMModels(w http.ResponseWriter, r *http.Request) {
	switch r.Method {
	case http.MethodGet:
		forwardModelRequest(w, r, "/models", nil, inventoryTimeout, modelResponseLimit)
	case http.MethodPost:
		var action struct {
			Model  string `json:"model"`
			Action string `json:"action"`
		}
		if !readJSON(w, r, &action, controlJSONLimit) {
			return
		}
		forwardModelRequest(w, r, "/models", action, modelActionTimeout, modelResponseLimit)
	default:
		methodNotAllowed(w, http.MethodGet, http.MethodPost)
	}
}

func (s *Server) handleTranslate(w http.ResponseWriter, r *http.Request) {
	if !requireMethod(w, r, http.MethodPost) {
		return
	}
	var input struct {
		TranslationStyle string          `json:"translation_style,omitempty"`
		TargetLanguage   string          `json:"target_language,omitempty"`
		SourceLanguage   string          `json:"source_language,omitempty"`
		Model            string          `json:"model"`
		Text             json.RawMessage `json:"text"`
	}
	if !readJSON(w, r, &input, translationJSONLimit) {
		return
	}
	if input.Model != "qwen2.5" && input.Model != "llama3.1" && input.Model != "gemma2" {
		writeError(w, http.StatusBadRequest, "Unknown local model.")
		return
	}
	var text string
	if input.Text == nil {
		ocrResult, available := s.currentResult()
		if !available {
			writeError(w, http.StatusConflict, "No OCR result is available.")
			return
		}
		text = ocrResult.Text
		if len(ocrResult.Lines) > 0 {
			text = strings.Join(ocrResult.Lines, "\n")
		}
	} else if err := json.Unmarshal(input.Text, &text); err != nil {
		writeError(w, http.StatusBadRequest, "Expected text to be a string.")
		return
	}
	text = strings.TrimSpace(text)
	if text == "" {
		writeError(w, http.StatusBadRequest, "No OCR text to translate.")
		return
	}
	if utf8.RuneCountInString(text) > maxTextCharacters {
		writeError(w, http.StatusRequestEntityTooLarge, "Text exceeds 8000 characters.")
		return
	}
	input.Text, _ = json.Marshal(text)
	forwardModelRequest(w, r, "/translate", input, translationTimeout, translationResponseLimit)
}

func forwardModelRequest(w http.ResponseWriter, r *http.Request, path string, input any, timeout time.Duration, limit int64) {
	var body io.Reader
	if input != nil {
		payload, err := json.Marshal(input)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "Could not encode request.")
			return
		}
		body = bytes.NewReader(payload)
	}
	ctx, cancel := context.WithTimeout(r.Context(), timeout)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, r.Method, localLLMURL()+path, body)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Could not create model request.")
		return
	}
	req.Header.Set("Content-Type", "application/json")
	response, err := http.DefaultClient.Do(req)
	if err != nil {
		modelRequestError(w, ctx, err)
		return
	}
	defer response.Body.Close()
	payload, err := io.ReadAll(io.LimitReader(response.Body, limit+1))
	if err != nil {
		modelRequestError(w, ctx, err)
		return
	}
	var result map[string]json.RawMessage
	if int64(len(payload)) > limit || !utf8.Valid(payload) || json.Unmarshal(payload, &result) != nil || result == nil {
		writeError(w, http.StatusBadGateway, "Invalid response from the model service.")
		return
	}
	if response.StatusCode >= 400 {
		var detail string
		if json.Unmarshal(result["detail"], &detail) != nil || detail == "" {
			detail = http.StatusText(response.StatusCode)
		}
		writeError(w, response.StatusCode, detail)
		return
	}
	if response.StatusCode != http.StatusOK || !validModelResult(path, r.Method, result) {
		writeError(w, http.StatusBadGateway, "Invalid response from the model service.")
		return
	}
	w.Header().Set("Content-Type", "application/json")
	_, _ = w.Write(payload)
}

func validModelResult(path, method string, result map[string]json.RawMessage) bool {
	if path == "/translate" {
		var text string
		return json.Unmarshal(result["translation"], &text) == nil && strings.TrimSpace(text) != ""
	}
	if method == http.MethodGet {
		models := result["models"]
		return len(models) > 0 && models[0] == '['
	}
	return string(result["ok"]) == "true"
}

func modelRequestError(w http.ResponseWriter, ctx context.Context, err error) {
	switch {
	case errors.Is(ctx.Err(), context.Canceled):
		return
	case errors.Is(ctx.Err(), context.DeadlineExceeded), errors.Is(err, context.DeadlineExceeded):
		writeError(w, http.StatusGatewayTimeout, "Model service timed out.")
	case errors.Is(err, io.ErrUnexpectedEOF):
		writeError(w, http.StatusBadGateway, "Incomplete response from the model service.")
	default:
		writeError(w, http.StatusServiceUnavailable, "Model service is unavailable.")
	}
}
