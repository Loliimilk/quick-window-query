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
	if err := s.PublishOCRResult([]byte(`{"ok":true,"text":"First Second","lines":["First","Second"]}`)); err != nil {
		t.Fatal(err)
	}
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
