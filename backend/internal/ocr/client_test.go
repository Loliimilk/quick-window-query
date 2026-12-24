package ocr

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestSendFrame(t *testing.T) {
	const frame = "\x89PNG\r\n\x1a\n"
	const reply = `{"ok":true,"lines":["Example 42"]}`
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, err := io.ReadAll(r.Body)
		if err != nil || r.Method != "POST" || r.Header.Get("Content-Type") != "image/png" || string(body) != frame {
			t.Error("unexpected frame request")
		}
		io.WriteString(w, reply)
	}))
	defer server.Close()
	client := NewOCRClient(server.URL)
	body, err := client.SendFrame(t.Context(), []byte(frame))
	if err != nil || string(body) != reply {
		t.Fatalf("got %s, %v", body, err)
	}
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	if _, err := client.SendFrame(ctx, []byte(frame)); !errors.Is(err, context.Canceled) {
		t.Fatalf("expected cancellation, got %v", err)
	}
}

func TestRejectFailedOrOversizedOCRResponses(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/busy" {
			w.WriteHeader(http.StatusServiceUnavailable)
			return
		}
		io.WriteString(w, strings.Repeat("x", maxOCRResponseBytes+1))
	}))
	defer server.Close()
	for _, path := range []string{"/busy", "/large"} {
		if _, err := NewOCRClient(server.URL+path).SendFrame(t.Context(), []byte("frame")); err == nil {
			t.Errorf("accepted response from %s", path)
		}
	}
}
