package api

import (
	"context"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
	"unicode/utf8"

	"backend/internal/capture"
)

func serveModels(t *testing.T, handler http.HandlerFunc) {
	t.Helper()
	upstream := httptest.NewServer(handler)
	t.Cleanup(upstream.Close)
	_, port, err := net.SplitHostPort(upstream.Listener.Addr().String())
	if err != nil {
		t.Fatal(err)
	}
	t.Setenv("QWQ_LLM_PORT", port)
}

func TestTranslatePreservesOCRLinesAndOptions(t *testing.T) {
	const reply = `{"translation":"Первая\nВторая"}`
	serveModels(t, func(w http.ResponseWriter, r *http.Request) {
		if r.Method != "POST" || r.URL.Path != "/translate" {
			t.Errorf("unexpected request %s %s", r.Method, r.URL.Path)
		}
		var input map[string]string
		if err := json.NewDecoder(r.Body).Decode(&input); err != nil {
			t.Error(err)
		}
		if input["text"] != "First\nSecond" || input["translation_style"] != "literary" ||
			input["target_language"] != "ru" || input["model"] != "qwen2.5" {
			t.Errorf("unexpected payload: %v", input)
		}
		io.WriteString(w, reply)
	})
	s := NewServer(capture.NewScreenCapture())
	s.latest = OCRResult{OK: true, Text: "First Second", Lines: []string{"First", "Second"}}
	s.hasResult = true
	body := request(t, s, "POST", "/translate", `{"model":"qwen2.5","translation_style":"literary","target_language":"ru"}`, http.StatusOK)
	if body != reply {
		t.Fatalf("unexpected translation: %s", body)
	}
}

func TestTranslationCancellationReachesModelService(t *testing.T) {
	started, stopped := make(chan struct{}), make(chan struct{})
	serveModels(t, func(w http.ResponseWriter, r *http.Request) {
		io.Copy(io.Discard, r.Body)
		close(started)
		select {
		case <-r.Context().Done():
			close(stopped)
		case <-time.After(5 * time.Second):
			t.Error("model service still running after cancellation")
		}
	})
	s := NewServer(capture.NewScreenCapture())
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	req := httptest.NewRequest("POST", "/translate", strings.NewReader(`{"model":"qwen2.5","text":"Hi"}`)).WithContext(ctx)
	req.Header.Set("Content-Type", "application/json")
	done := make(chan struct{})
	go func() {
		defer close(done)
		s.mux.ServeHTTP(httptest.NewRecorder(), req)
	}()
	select {
	case <-started:
		cancel()
	case <-time.After(2 * time.Second):
		t.Fatal("translation did not reach service")
	}
	for _, signal := range []chan struct{}{stopped, done} {
		select {
		case <-signal:
		case <-time.After(2 * time.Second):
			t.Fatal("translation did not stop")
		}
	}
}

func TestModelServiceErrors(t *testing.T) {
	serveModels(t, func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/models" && r.Method == "POST" {
			w.WriteHeader(http.StatusInsufficientStorage)
			io.WriteString(w, `{"detail":"disk full"}`)
			return
		}
		io.WriteString(w, "not JSON")
	})
	s := NewServer(capture.NewScreenCapture())
	request(t, s, "POST", "/llm/models", `{"action":"download","model":"gemma2"}`, http.StatusInsufficientStorage)
	request(t, s, "GET", "/llm/models", "", http.StatusBadGateway)
	request(t, s, "POST", "/translate", `{"model":"qwen2.5","text":"Hi"}`, http.StatusBadGateway)
}

func TestTranslationTextAndTransportLimits(t *testing.T) {
	serveModels(t, func(w http.ResponseWriter, r *http.Request) {
		var input struct{ Text string }
		if err := json.NewDecoder(r.Body).Decode(&input); err != nil || utf8.RuneCountInString(input.Text) != 8000 {
			t.Error("expected exactly 8000 characters", err)
		}
		io.WriteString(w, `{"translation":"OK"}`)
	})
	s := NewServer(capture.NewScreenCapture())
	for _, unit := range []string{"a", "я", "日", "😀", `\ud83d\ude00`} {
		body := `{"model":"qwen2.5","text":"  ` + strings.Repeat(unit, 8000)
		request(t, s, "POST", "/translate", body+` "}`, 200)
		request(t, s, "POST", "/translate", body+`x"}`, 413)
	}
	s.hasResult = true
	s.latest.Lines = []string{strings.Repeat("日", 4000), strings.Repeat("a", 3999)}
	request(t, s, "POST", "/translate", `{"model":"qwen2.5"}`, 200)
	s.latest.Lines[1] += "x"
	request(t, s, "POST", "/translate", `{"model":"qwen2.5"}`, 413)
	for _, value := range []string{`""`, `"  "`, "null", "false"} {
		request(t, s, "POST", "/translate", `{"model":"qwen2.5","text":`+value+"}", 400)
	}
	request(t, s, "POST", "/translate", strings.Repeat(" ", 128<<10)+"{}", 413)
	request(t, s, "POST", "/llm/models", strings.Repeat(" ", 4096)+"{}", 413)
}

func TestAPIErrorsHaveJSONDetail(t *testing.T) {
	s := NewServer(capture.NewScreenCapture())
	for _, tc := range []struct {
		path, contentType, body string
		status                  int
	}{
		{"/translate", "text/plain", "Hello", 415},
		{"/translate", "application/json", `{"text":"sensitive","extra":true}`, 400},
		{"/translate", "application/json", `{"model":"qwen2.5"}`, 409},
		{"/capture", "application/json", strings.Repeat(" ", 4097), 413},
		{"/capture/settings", "application/json", "{} {}", 400},
		{"/health", "application/json", "{}", 405},
		{"/unknown", "application/json", "{}", 404},
	} {
		req := httptest.NewRequest("POST", tc.path, strings.NewReader(tc.body))
		req.Header.Set("Content-Type", tc.contentType)
		w := httptest.NewRecorder()
		s.mux.ServeHTTP(w, req)
		var result struct{ Detail string }
		if w.Code != tc.status || w.Header().Get("Content-Type") != "application/json" ||
			json.Unmarshal(w.Body.Bytes(), &result) != nil || result.Detail == "" || strings.Contains(result.Detail, "sensitive") {
			t.Errorf("%s: %d %s", tc.path, w.Code, w.Body)
		}
	}
}

func TestModelRequestTimeoutIncludesReadingResponse(t *testing.T) {
	serveModels(t, func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/translate" {
			io.WriteString(w, "{")
			w.(http.Flusher).Flush()
		}
		select {
		case <-r.Context().Done():
		case <-time.After(2 * time.Second):
			t.Error("upstream request not cancelled")
		}
	})
	for _, path := range []string{"/translate", "/models"} {
		w := httptest.NewRecorder()
		forwardModelRequest(w, httptest.NewRequest("GET", path, nil), path, nil, 100*time.Millisecond, 1024)
		if w.Code != 504 || !json.Valid(w.Body.Bytes()) {
			t.Fatalf("%s: %d %s", path, w.Code, w.Body)
		}
	}
}
