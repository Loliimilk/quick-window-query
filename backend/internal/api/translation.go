package api

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"strings"
	"time"
)

var localLLMClient = &http.Client{Timeout: 600 * time.Second}
var localLLMProbeClient = &http.Client{Timeout: 5 * time.Second}

func localLLMURL() string {
	port := strings.TrimSpace(os.Getenv("QWQ_LLM_PORT"))
	if port == "" {
		port = "18745"
	}
	return fmt.Sprintf("http://127.0.0.1:%s/translate", port)
}

func localLLMModelsURL() string {
	return strings.TrimSuffix(localLLMURL(), "/translate") + "/models"
}

func (s *Server) handleLocalLLMModels(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost && !requireMethod(w, r, http.MethodGet) {
		return
	}
	var body io.Reader
	client := localLLMProbeClient
	if r.Method == http.MethodPost {
		contentType, _, _ := strings.Cut(r.Header.Get("Content-Type"), ";")
		if !strings.EqualFold(strings.TrimSpace(contentType), "application/json") {
			http.Error(w, "expected application/json", http.StatusUnsupportedMediaType)
			return
		}
		var action struct {
			Model  string `json:"model"`
			Action string `json:"action"`
		}
		if err := decodeJSON(w, r, &action); err != nil {
			http.Error(w, "bad model request", http.StatusBadRequest)
			return
		}
		payload, _ := json.Marshal(action)
		body = bytes.NewReader(payload)
		client = localLLMClient
	}
	request, err := http.NewRequestWithContext(r.Context(), r.Method, localLLMModelsURL(), body)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"detail": "Could not create local model request."})
		return
	}
	request.Header.Set("Content-Type", "application/json")
	response, err := client.Do(request)
	if err != nil {
		writeJSON(w, http.StatusServiceUnavailable, map[string]string{"detail": "Local LLM is unavailable."})
		return
	}
	defer response.Body.Close()
	payload, err := io.ReadAll(io.LimitReader(response.Body, 8*1024+1))
	if err != nil || len(payload) > 8*1024 || !json.Valid(payload) {
		writeJSON(w, http.StatusBadGateway, map[string]string{"detail": "Local LLM returned an invalid model list."})
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(response.StatusCode)
	_, _ = w.Write(payload)
}

func (s *Server) handleTranslate(w http.ResponseWriter, r *http.Request) {
	if !requireMethod(w, r, http.MethodPost) {
		return
	}
	var input struct {
		TranslationStyle string `json:"translation_style,omitempty"`
		TargetLanguage   string `json:"target_language,omitempty"`
		SourceLanguage   string `json:"source_language,omitempty"`
		Model            string `json:"model"`
		Text             string `json:"text"`
	}
	if err := decodeJSON(w, r, &input); err != nil {
		http.Error(w, "bad translation request", http.StatusBadRequest)
		return
	}
	if input.Model != "qwen2.5" && input.Model != "llama3.1" && input.Model != "gemma2" {
		http.Error(w, "unknown local model", http.StatusBadRequest)
		return
	}
	text := input.Text
	if text == "" {
		s.resultMu.RLock()
		ocrResult, available := s.latest, s.hasResult
		s.resultMu.RUnlock()
		if !available {
			http.Error(w, "no OCR result is available", http.StatusConflict)
			return
		}
		text = ocrResult.Text
		if len(ocrResult.Lines) > 0 {
			text = strings.Join(ocrResult.Lines, "\n")
		}
	}
	text = strings.TrimSpace(text)
	if text == "" || len(text) > 8000 {
		http.Error(w, "OCR text must contain 1 to 8000 bytes", http.StatusBadRequest)
		return
	}
	input.Text = text
	body, err := json.Marshal(input)
	if err != nil {
		http.Error(w, "could not encode translation request", http.StatusInternalServerError)
		return
	}
	request, err := http.NewRequestWithContext(r.Context(), http.MethodPost, localLLMURL(), bytes.NewReader(body))
	if err != nil {
		http.Error(w, "could not create translation request", http.StatusInternalServerError)
		return
	}
	request.Header.Set("Content-Type", "application/json")
	response, err := localLLMClient.Do(request)
	if err != nil {
		writeJSON(w, http.StatusServiceUnavailable, map[string]string{"detail": "Local LLM is unavailable. Run scripts/start.bat after installing the LLM dependency."})
		return
	}
	defer response.Body.Close()
	payload, err := io.ReadAll(io.LimitReader(response.Body, 256*1024+1))
	if err != nil || len(payload) > 256*1024 || !json.Valid(payload) {
		writeJSON(w, http.StatusBadGateway, map[string]string{"detail": "Local LLM returned an invalid response."})
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(response.StatusCode)
	_, _ = w.Write(payload)
}
