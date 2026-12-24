import os
import unittest
from unittest.mock import Mock, patch

from python.overlay import main as overlay


class OverlayTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        with patch.dict(os.environ, {"QT_QPA_PLATFORM": "offscreen"}):
            cls.app = overlay.QApplication.instance() or overlay.QApplication([])

    def setUp(self):
        with patch.object(overlay.QTimer, "singleShot"):
            self.window = overlay.SmoothOverlay()
        self.window.capture_timer.stop()
        self.addCleanup(self.window.close)
        self.window.last_sent_data = self.window.current_bounds()
        self.window.show()
        self.tasks = []
        threads = patch.object(overlay.threading, "Thread", side_effect=self.thread)
        threads.start()
        self.addCleanup(threads.stop)

    def thread(self, *, target, daemon):
        return Mock(start=lambda: self.tasks.append(target))

    def run_request(self):
        self.assertEqual(len(self.tasks), 1)
        self.tasks.pop()()

    def test_backend_lost_bounds_without_moving_window(self):
        state = Mock(json=lambda: {"active": True, "bounds_ready": False})
        with patch.object(overlay.requests, "get", return_value=state), patch.object(
            overlay.requests, "post", return_value=Mock(status_code=200)
        ) as post:
            self.window.poll_capture_state()
            self.run_request()
            self.run_request()
            self.assertEqual(post.call_args.kwargs["json"], self.window.current_bounds())
            self.window.apply_capture_visibility(True, True)
            self.assertFalse(self.tasks)

    def test_release_while_invalidation_is_in_flight_sends_only_final_bounds(self):
        with patch.object(overlay.requests, "delete", return_value=Mock(status_code=204)) as delete, patch.object(
            overlay.requests, "post", return_value=Mock(status_code=200)
        ) as post:
            self.window.dragging = True
            self.window.send_bounds_to_go()
            self.window.move(30, 40)
            self.window.move(50, 60)
            self.window.dragging = False
            self.window.send_bounds_to_go()
            self.run_request()
            delete.assert_called_once()
            self.run_request()
            post.assert_called_once()
            self.assertEqual(post.call_args.kwargs["json"], self.window.current_bounds())
            self.assertFalse(self.tasks)

    def test_rejected_bounds_do_not_loop_while_waiting_for_new_position(self):
        with patch.object(overlay.requests, "post", return_value=Mock(status_code=400, text="invalid")):
            self.window.apply_capture_visibility(True, False)
            self.run_request()
            self.window.apply_capture_visibility(True, False)
            self.assertFalse(self.tasks)
            self.window.move(60, 80)
            self.window.apply_capture_visibility(True, False)
            self.assertEqual(len(self.tasks), 1)
