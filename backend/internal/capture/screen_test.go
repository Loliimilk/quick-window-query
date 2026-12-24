package capture

import (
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
		if s.UpdateBounds(b) == nil || s.HasBounds() {
			t.Errorf("accepted invalid bounds: %+v", b)
		}
	}
}

func TestOnlyCurrentFrameCanBecomePending(t *testing.T) {
	s := NewScreenCapture()
	rect := image.Rect(10, 10, 110, 110)
	s.hasCustomRect = true
	s.customBounds = rect
	if s.BeginFrame(rect) {
		t.Fatal("accepted frame while disabled")
	}
	s.SetEnabled(true)
	if s.BeginFrame(rect.Add(image.Pt(1, 0))) || s.IsFramePending() {
		t.Fatal("accepted frame from a previous screen area")
	}
	if !s.BeginFrame(rect) || !s.IsFramePending() {
		t.Fatal("current frame not pending")
	}
	s.ClearFramePending()
	if s.IsFramePending() {
		t.Fatal("pending flag not cleared")
	}
}
