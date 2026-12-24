package api

import (
	"encoding/json"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"testing"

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
