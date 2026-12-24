package api

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime"
	"net"
	"net/http"
	"os"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"backend/internal/capture"
	"backend/internal/hardware"
)

const (
	defaultAddress   = "127.0.0.1:18743"
	controlJSONLimit = 4 << 10
)

func serverAddress() string {
	if address := strings.TrimSpace(os.Getenv("QWQ_API_ADDR")); address != "" {
		return address
	}
	return defaultAddress
}

type OCRResult struct {
	Revision  uint64    `json:"revision"`
	OK        bool      `json:"ok"`
	Bytes     int       `json:"bytes"`
	Text      string    `json:"text"`
	Lines     []string  `json:"lines"`
	UpdatedAt time.Time `json:"updated_at"`
}

type Server struct {
	capture   *capture.ScreenCapture
	mux       *http.ServeMux
	http      *http.Server
	resultMu  sync.RWMutex
	latest    OCRResult
	hasResult bool
}

func NewServer(sc *capture.ScreenCapture) *Server {
	s := &Server{
		capture: sc,
		mux:     http.NewServeMux(),
	}
	s.setupRoutes()
	s.http = &http.Server{
		Addr:              serverAddress(),
		Handler:           s.mux,
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       10 * time.Second,
		WriteTimeout:      translationTimeout + 25*time.Second,
		IdleTimeout:       60 * time.Second,
	}
	return s
}

func (s *Server) setupRoutes() {
	s.mux.HandleFunc("/health", s.handleHealth)
	s.mux.HandleFunc("/update-bounds", s.handleUpdateBounds)
	s.mux.HandleFunc("/capture", s.handleCapture)
	s.mux.HandleFunc("/capture/settings", s.handleCaptureSettings)
	s.mux.HandleFunc("/system-info", s.handleSystemInfo)
	s.mux.HandleFunc("/ocr-result", s.handleOCRResult)
	s.mux.HandleFunc("/llm/models", s.handleLocalLLMModels)
	s.mux.HandleFunc("/translate", s.handleTranslate)
	s.mux.HandleFunc("/", func(w http.ResponseWriter, _ *http.Request) {
		writeError(w, http.StatusNotFound, "Unknown API endpoint.")
	})
}

func (s *Server) handleHealth(w http.ResponseWriter, r *http.Request) {
	if !requireMethod(w, r, http.MethodGet) {
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (s *Server) handleUpdateBounds(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodDelete {
		s.capture.InvalidateBounds(nil)
		w.WriteHeader(http.StatusNoContent)
		return
	}
	if r.Method != http.MethodPost {
		methodNotAllowed(w, http.MethodPost, http.MethodDelete)
		return
	}
	var bounds capture.Bounds
	if !readJSON(w, r, &bounds, controlJSONLimit) {
		return
	}
	if err := s.capture.UpdateBounds(bounds); err != nil {
		s.capture.InvalidateBounds(err)
		writeError(w, http.StatusBadRequest, "Invalid capture bounds.")
		return
	}

	fmt.Printf("Получены bounds от PyQt: x=%d y=%d w=%d h=%d\n", bounds.X, bounds.Y, bounds.Width, bounds.Height)
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (s *Server) handleCapture(w http.ResponseWriter, r *http.Request) {
	switch r.Method {
	case http.MethodGet:
		writeJSON(w, http.StatusOK, s.capture.State())
	case http.MethodPost:
		var request struct {
			Active *bool `json:"active"`
		}
		if !readJSON(w, r, &request, controlJSONLimit) {
			return
		}
		if request.Active == nil {
			writeError(w, http.StatusBadRequest, "Active is required.")
			return
		}
		state, ok := s.capture.SetEnabled(*request.Active)
		if !ok {
			writeError(w, http.StatusConflict, "Capture cannot restart while the current frame is processing.")
			return
		}
		writeJSON(w, http.StatusOK, state)
	default:
		methodNotAllowed(w, http.MethodGet, http.MethodPost)
	}
}

func (s *Server) handleCaptureSettings(w http.ResponseWriter, r *http.Request) {
	switch r.Method {
	case http.MethodGet:
		writeJSON(w, http.StatusOK, map[string]int{"interval_seconds": s.capture.IntervalSeconds()})
	case http.MethodPost:
		var request struct {
			IntervalSeconds *int `json:"interval_seconds"`
		}
		if !readJSON(w, r, &request, controlJSONLimit) {
			return
		}
		if request.IntervalSeconds == nil {
			writeError(w, http.StatusBadRequest, "interval_seconds is required.")
			return
		}
		if err := s.capture.SetIntervalSeconds(*request.IntervalSeconds); err != nil {
			writeError(w, http.StatusBadRequest, "Invalid capture interval.")
			return
		}
		writeJSON(w, http.StatusOK, map[string]int{"interval_seconds": s.capture.IntervalSeconds()})
	default:
		methodNotAllowed(w, http.MethodGet, http.MethodPost)
	}
}

func (s *Server) handleSystemInfo(w http.ResponseWriter, r *http.Request) {
	if !requireMethod(w, r, http.MethodGet) {
		return
	}
	info, err := hardware.Inspect(r.Context())
	if err != nil {
		if errors.Is(err, context.DeadlineExceeded) {
			writeError(w, http.StatusGatewayTimeout, "System scan timed out.")
		} else {
			writeError(w, http.StatusServiceUnavailable, "Could not read system information.")
		}
		return
	}
	writeJSON(w, http.StatusOK, info)
}

func (s *Server) handleOCRResult(w http.ResponseWriter, r *http.Request) {
	if !requireMethod(w, r, http.MethodGet) {
		return
	}
	result, available := s.currentResult()
	if !available {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (s *Server) currentResult() (OCRResult, bool) {
	s.resultMu.RLock()
	defer s.resultMu.RUnlock()
	return s.latest, s.hasResult && s.latest.Revision == s.capture.State().Revision
}

func decodeOCRResult(body []byte) (OCRResult, error) {
	var result OCRResult
	if err := json.Unmarshal(body, &result); err != nil {
		return OCRResult{}, fmt.Errorf("decode OCR response: %w", err)
	}
	if !result.OK {
		return OCRResult{}, errors.New("OCR service returned ok=false")
	}
	if result.Lines == nil {
		result.Lines = []string{}
	}
	result.UpdatedAt = time.Now().UTC()
	return result, nil
}

func (s *Server) FinishFrame(revision uint64, body []byte, err error) (bool, error) {
	var result OCRResult
	if err == nil {
		result, err = decodeOCRResult(body)
	}
	s.resultMu.Lock()
	defer s.resultMu.Unlock()
	if !s.capture.FinishFrame(revision, err) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	result.Revision = revision
	s.latest = result
	s.hasResult = true
	return true, nil
}

func (s *Server) Start() error {
	listener, err := net.Listen("tcp", s.http.Addr)
	if err != nil {
		return err
	}
	fmt.Printf("HTTP API listening on %s\n", s.http.Addr)
	err = s.http.Serve(listener)
	if errors.Is(err, http.ErrServerClosed) {
		return nil
	}
	return err
}

func (s *Server) Shutdown(ctx context.Context) error {
	return s.http.Shutdown(ctx)
}

func requireMethod(w http.ResponseWriter, r *http.Request, method string) bool {
	if r.Method == method {
		return true
	}
	methodNotAllowed(w, method)
	return false
}

func methodNotAllowed(w http.ResponseWriter, methods ...string) {
	w.Header().Set("Allow", joinMethods(methods))
	writeError(w, http.StatusMethodNotAllowed, "Method not allowed.")
}

func joinMethods(methods []string) string {
	result := ""
	for i, method := range methods {
		if i > 0 {
			result += ", "
		}
		result += method
	}
	return result
}

func readJSON(w http.ResponseWriter, r *http.Request, target any, limit int64) bool {
	contentType, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if err != nil || contentType != "application/json" {
		writeError(w, http.StatusUnsupportedMediaType, "Expected application/json.")
		return false
	}
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, limit))
	var tooLarge *http.MaxBytesError
	if errors.As(err, &tooLarge) {
		writeError(w, http.StatusRequestEntityTooLarge, "Request body too large.")
		return false
	}
	body = bytes.TrimSpace(body)
	if err != nil || len(body) == 0 || body[0] != '{' || !utf8.Valid(body) || !json.Valid(body) {
		writeError(w, http.StatusBadRequest, "Expected one JSON object.")
		return false
	}
	decoder := json.NewDecoder(bytes.NewReader(body))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(target); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid request parameters.")
		return false
	}
	return true
}

func writeError(w http.ResponseWriter, status int, detail string) {
	writeJSON(w, status, map[string]string{"detail": detail})
}

func writeJSON(w http.ResponseWriter, status int, value any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(value)
}
