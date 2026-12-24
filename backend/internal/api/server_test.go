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
	if err := s.capture.UpdateBounds(capture.Bounds{Width: 1, Height: 1}); err != nil {
		if err.Error() == "no active displays" {
			t.Skip(err)
		}
		t.Fatal(err)
	}
	request(t, s, "POST", "/capture", `{"active":true}`, http.StatusOK)
	rev := s.capture.State().Revision
	if !s.capture.BeginFrame(rev) {
		t.Fatal("could not begin first frame")
	}
	request(t, s, "POST", "/capture", `{"active":true}`, http.StatusConflict)
	if ok, err := s.FinishFrame(rev, []byte(`{"ok":true,"text":"First"}`), nil); !ok || err != nil {
		t.Fatal("first frame not accepted", err)
	}
	for _, bad := range []string{`{"ok":false}`, `{`} {
		if !s.capture.BeginFrame(rev) {
			t.Fatal("processing was not cleared")
		}
		if _, err := s.FinishFrame(rev, []byte(bad), nil); err == nil {
			t.Errorf("accepted invalid OCR response: %q", bad)
		}
	}
	if !s.capture.BeginFrame(rev) {
		t.Fatal("could not begin last frame")
	}
	request(t, s, "POST", "/capture", `{"active":false}`, http.StatusOK)
	if ok, err := s.FinishFrame(rev, []byte(`{"ok":true,"text":"Late"}`), nil); ok || err != nil {
		t.Fatal("late frame not discarded")
	}
	var latest OCRResult
	body := request(t, s, "GET", "/ocr-result", "", http.StatusOK)
	if err := json.Unmarshal([]byte(body), &latest); err != nil || latest.Text != "First" || latest.UpdatedAt.IsZero() {
		t.Fatalf("last successful result was lost: %s", body)
	}
	request(t, s, "POST", "/capture", `{"active":true}`, http.StatusOK)
	request(t, s, "GET", "/ocr-result", "", http.StatusNoContent)
	if !s.capture.State().Active {
		t.Fatal("capture did not start")
	}
	rev = s.capture.State().Revision
	s.capture.BeginFrame(rev)
	request(t, s, "DELETE", "/update-bounds", "", http.StatusNoContent)
	if ok, err := s.FinishFrame(rev, []byte(`{"ok":true,"text":"Moved"}`), nil); ok || err != nil {
		t.Fatal("published OCR after the drag started")
	}
	request(t, s, "GET", "/ocr-result", "", http.StatusNoContent)
	request(t, s, "POST", "/translate", `{"model":"qwen2.5"}`, http.StatusConflict)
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
