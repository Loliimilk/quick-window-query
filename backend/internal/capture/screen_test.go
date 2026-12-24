package capture

import (
	"errors"
	"image"
	"math"
	"testing"
)

func TestRejectInvalidBoundsBeforeScreenAccess(t *testing.T) {
	s := NewScreenCapture()
	for _, b := range []Bounds{
		{Width: 0, Height: 10}, {Width: 10, Height: -1},
		{Width: 10000, Height: 10000}, {X: math.MaxInt, Width: 1, Height: 1},
	} {
		if s.UpdateBounds(b) == nil || s.State().BoundsReady {
			t.Errorf("accepted invalid bounds: %+v", b)
		}
	}
}

func TestOnlyCurrentFrameCanBecomePending(t *testing.T) {
	s := NewScreenCapture()
	rect := image.Rect(10, 10, 110, 110)
	s.setBounds(rect, nil)
	if s.BeginFrame(s.State().Revision) {
		t.Fatal("accepted frame while disabled")
	}
	start, _ := s.SetEnabled(true)
	s.setBounds(rect.Add(image.Pt(1, 0)), nil)
	s.setBounds(rect, nil)
	if s.BeginFrame(start.Revision) || s.State().Processing {
		t.Fatal("accepted frame after moving away and back")
	}
	revision := s.State().Revision
	if !s.BeginFrame(revision) || !s.State().Processing || s.BeginFrame(revision) {
		t.Fatal("current frame not pending")
	}
	s.setBounds(rect, nil)
	if !s.FinishFrame(revision, nil) || s.State().Processing {
		t.Fatal("duplicate coordinates discarded a valid frame")
	}
}

func TestOldFrameCannotOverwriteNewCaptureState(t *testing.T) {
	s := NewScreenCapture()
	rect := image.Rect(10, 10, 110, 110)
	s.setBounds(rect, nil)
	first, _ := s.SetEnabled(true)
	if !s.BeginFrame(first.Revision) {
		t.Fatal("failed to start frame")
	}
	s.InvalidateBounds(nil)
	s.setBounds(rect, nil)
	if s.FinishFrame(first.Revision, errors.New("late")) || s.State().LastError != "" || s.State().Processing {
		t.Fatal("old OCR failure affected the new area")
	}
	revision := s.State().Revision
	if !s.BeginFrame(revision) {
		t.Fatal("new area blocked by old frame")
	}
	s.SetEnabled(false)
	if s.FinishFrame(revision, nil) {
		t.Fatal("accepted a response after capture stopped")
	}
	restarted, ok := s.SetEnabled(true)
	if !ok || restarted.Revision == revision || s.BeginFrame(revision) {
		t.Fatal("restart reused the previous session")
	}
}
