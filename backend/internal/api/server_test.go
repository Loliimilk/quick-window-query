package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"backend/internal/capture"
)

func request(t *testing.T, s *Server, method, path, body string, status int) string {
	t.Helper()
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	w := httptest.NewRecorder()
	s.mux.ServeHTTP(w, req)
	if w.Code != status {
		t.Fatalf("%s %s: got %d (%s), want %d", method, path, w.Code, w.Body, status)
	}
	return w.Body.String()
}

func TestCaptureSession(t *testing.T) {
	s := NewServer(capture.NewScreenCapture())
	request(t, s, "GET", "/ocr-result", "", http.StatusNoContent)
	if err := s.PublishOCRResult([]byte(`{"ok":true,"text":"First"}`)); err != nil {
		t.Fatal(err)
	}
	for _, bad := range []string{`{"ok":false}`, `{`} {
		if s.PublishOCRResult([]byte(bad)) == nil {
			t.Errorf("accepted invalid OCR response: %q", bad)
		}
	}
	s.SetProcessing(true)
	request(t, s, "POST", "/capture", `{"active":true}`, http.StatusConflict)
	var latest OCRResult
	body := request(t, s, "GET", "/ocr-result", "", http.StatusOK)
	if err := json.Unmarshal([]byte(body), &latest); err != nil || latest.Text != "First" || latest.UpdatedAt.IsZero() {
		t.Fatalf("last successful result was lost: %s", body)
	}
	s.SetProcessing(false)
	request(t, s, "POST", "/capture", `{"active":true}`, http.StatusOK)
	request(t, s, "GET", "/ocr-result", "", http.StatusNoContent)
	if !s.capture.IsEnabled() {
		t.Fatal("capture did not start")
	}
	request(t, s, "POST", "/capture", `{"active":false}`, http.StatusOK)
	if s.capture.IsEnabled() {
		t.Fatal("capture did not stop")
	}
}

func TestInvalidSettingsLeaveIntervalUnchanged(t *testing.T) {
	s := NewServer(capture.NewScreenCapture())
	request(t, s, "POST", "/capture/settings", `{"interval_seconds":3}`, http.StatusOK)
	for _, body := range []string{
		`{}`, `{"interval_seconds":-1}`, `{"interval_seconds":11}`,
		`{"interval_seconds":1,"extra":2}`, `{"interval_seconds":2} {}`,
	} {
		request(t, s, "POST", "/capture/settings", body, http.StatusBadRequest)
		if got := s.capture.IntervalSeconds(); got != 3 {
			t.Fatalf("%s changed the interval to %d", body, got)
		}
	}
}

func TestInvalidRequestsRejectedBeforeForwarding(t *testing.T) {
	s := NewServer(capture.NewScreenCapture())
	t.Setenv("QWQ_LLM_PORT", "invalid")
	request(t, s, "GET", "/translate", "", http.StatusMethodNotAllowed)
	request(t, s, "POST", "/translate", `{"model":"unknown","text":"Hello"}`, http.StatusBadRequest)
	request(t, s, "POST", "/translate", `{"model":"qwen2.5"}`, http.StatusConflict)
	request(t, s, "POST", "/capture", `{}`, http.StatusBadRequest)
	w := httptest.NewRecorder()
	s.mux.ServeHTTP(w, httptest.NewRequest("POST", "/llm/models", strings.NewReader(`{}`)))
	if w.Code != http.StatusUnsupportedMediaType {
		t.Fatalf("expected 415 without JSON content type, got %d", w.Code)
	}
}
