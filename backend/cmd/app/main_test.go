package main

import "testing"

func TestOCRServerURL(t *testing.T) {
	for port, want := range map[string]string{"": "18744", "  ": "18744", " 19001 ": "19001"} {
		t.Setenv("QWQ_OCR_PORT", port)
		if got := ocrServerURL(); got != "http://127.0.0.1:"+want+"/binary" {
			t.Errorf("port %q gave %q", port, got)
		}
	}
}
