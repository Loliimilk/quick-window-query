import sys
import os
import threading
import requests
from PyQt5.QtWidgets import QApplication, QWidget
from PyQt5.QtCore import Qt, QRect, QTimer, pyqtSignal, pyqtSlot
from PyQt5.QtGui import QRegion, QPainter, QPen

class SmoothOverlay(QWidget):
    bounds_request_finished = pyqtSignal(object)
    capture_state_received = pyqtSignal(bool, bool)

    def __init__(self):
        super().__init__()
        
        self.setWindowFlags(Qt.WindowStaysOnTopHint | Qt.FramelessWindowHint)
        self.setAttribute(Qt.WA_TranslucentBackground)
        
        self.border_width = 5
        self.setMinimumSize(100, 100)
        self.resize(600, 400)
        self.setMouseTracking(True)
        
        self.current_action = None 
        self.start_pos = None
        self.start_geometry = None
        self.last_sent_data = None
        self.rejected_bounds = None
        self.dragging = False
        self.request_in_flight = False
        api_address = os.environ.get("QWQ_API_ADDR", "127.0.0.1:18743")
        self.bounds_url = f"http://{api_address}/update-bounds"
        self.capture_url = f"http://{api_address}/capture"
        self.capture_poll_in_flight = False
        self.capture_state_received.connect(self.apply_capture_visibility)
        self.bounds_request_finished.connect(self.handle_bounds_request_finished)

        self.capture_timer = QTimer(self)
        self.capture_timer.setInterval(200)
        self.capture_timer.timeout.connect(self.poll_capture_state)
        self.capture_timer.start()
        QTimer.singleShot(0, self.poll_capture_state)

        self.retry_timer = QTimer(self)
        self.retry_timer.setSingleShot(True)
        self.retry_timer.setInterval(1000)
        self.retry_timer.timeout.connect(self.send_bounds_to_go)

        QTimer.singleShot(100, self.send_bounds_to_go)

    def poll_capture_state(self):
        if self.capture_poll_in_flight:
            return
        self.capture_poll_in_flight = True

        def request_state():
            active = False
            bounds_ready = True
            try:
                response = requests.get(self.capture_url, timeout=(1.0, 2.0))
                response.raise_for_status()
                state = response.json()
                active = state.get("active") is True
                bounds_ready = state.get("bounds_ready") is not False
            except (requests.exceptions.RequestException, ValueError):
                pass
            self.capture_state_received.emit(active, bounds_ready)

        threading.Thread(target=request_state, daemon=True).start()

    @pyqtSlot(bool, bool)
    def apply_capture_visibility(self, active, bounds_ready):
        self.capture_poll_in_flight = False
        if not bounds_ready:
            self.last_sent_data = None
        if active and not self.isVisible():
            self.show()
            self.send_bounds_to_go()
        elif not active and self.isVisible():
            self.current_action = None
            self.dragging = False
            self.hide()
        if not bounds_ready and not self.dragging and not self.retry_timer.isActive():
            self.send_bounds_to_go()

    def paintEvent(self, event):
        painter = QPainter(self)
        offset = self.border_width // 2
        rect = self.rect().adjusted(offset, offset, -offset - 1, -offset - 1)
        
        painter.setPen(QPen(Qt.red, self.border_width))
        painter.drawRect(rect)

    def resizeEvent(self, event):
        super().resizeEvent(event)
        outer = QRegion(self.rect())
        inner_rect = QRect(
            self.border_width, 
            self.border_width, 
            self.width() - 2 * self.border_width, 
            self.height() - 2 * self.border_width
        )
        self.setMask(outer.subtracted(QRegion(inner_rect)))

    def current_bounds(self):
        return {
            "x": self.x(),
            "y": self.y(),
            "width": self.width(),
            "height": self.height()
        }

    def send_bounds_to_go(self):
        if self.request_in_flight:
            return
        current_data = None if self.dragging else self.current_bounds()
        if current_data == self.last_sent_data or (current_data is not None and current_data == self.rejected_bounds):
            return
        self.request_in_flight = True

        def background_request():
            try:
                if current_data is None:
                    response = requests.delete(self.bounds_url, timeout=(1.0, 2.0))
                else:
                    response = requests.post(self.bounds_url, json=current_data, timeout=(1.0, 2.0))
                self.bounds_request_finished.emit(
                    (current_data, response.status_code, response.text, None)
                )
            except requests.exceptions.RequestException as e:
                self.bounds_request_finished.emit((current_data, None, "", str(e)))

        threading.Thread(target=background_request, daemon=True).start()

    @pyqtSlot(object)
    def handle_bounds_request_finished(self, result):
        current_data, status_code, response_text, error = result
        self.request_in_flight = False

        if status_code is not None and 200 <= status_code < 300:
            self.last_sent_data = current_data
            self.rejected_bounds = None
        elif status_code is not None and status_code < 500:
            self.last_sent_data = None
            self.rejected_bounds = current_data
            print(f"ERROR: backend rejected bounds ({status_code}): {response_text.strip()}")
        else:
            message = error or f"backend returned HTTP {status_code}"
            print(f"ERROR: could not send capture bounds: {message}")
            if not self.dragging:
                self.last_sent_data = None
            self.retry_timer.start()
            return
        # A drag may have started or ended while this request was in flight.
        self.send_bounds_to_go()

    def get_action_region(self, pos):
        x, y = pos.x(), pos.y()
        w, h = self.width(), self.height()
        corner_len = 20 

        if x < corner_len and y < corner_len: return "top_left"
        if x > w - corner_len and y < corner_len: return "top_right"
        if x < corner_len and y > h - corner_len: return "bottom_left"
        if x > w - corner_len and y > h - corner_len: return "bottom_right"
        return "move"

    def update_cursor(self, action):
        if action in ["top_left", "bottom_right"]:
            self.setCursor(Qt.SizeFDiagCursor)
        elif action in ["top_right", "bottom_left"]:
            self.setCursor(Qt.SizeBDiagCursor)
        else:
            self.setCursor(Qt.SizeAllCursor)

    def mousePressEvent(self, event):
        if event.button() == Qt.LeftButton:
            self.current_action = self.get_action_region(event.pos())
            self.start_pos = event.globalPos()
            self.start_geometry = self.geometry()

    def mouseMoveEvent(self, event):
        if event.buttons() == Qt.NoButton:
            self.update_cursor(self.get_action_region(event.pos()))
            return

        if self.current_action and self.start_pos:
            delta = event.globalPos() - self.start_pos
            rect = QRect(self.start_geometry)

            if self.current_action == "move":
                self.move(self.start_geometry.topLeft() + delta)
            else:
                if "left" in self.current_action: rect.setLeft(rect.left() + delta.x())
                if "right" in self.current_action: rect.setRight(rect.right() + delta.x())
                if "top" in self.current_action: rect.setTop(rect.top() + delta.y())
                if "bottom" in self.current_action: rect.setBottom(rect.bottom() + delta.y())

                if rect.width() >= self.minimumWidth() and rect.height() >= self.minimumHeight():
                    self.setGeometry(rect)

            if not self.dragging:
                self.dragging = True
                self.send_bounds_to_go()

    def mouseReleaseEvent(self, event):
        self.current_action = None
        self.update_cursor(self.get_action_region(event.pos()))
        
        self.dragging = False
        self.send_bounds_to_go()

if __name__ == '__main__':
    app = QApplication(sys.argv)
    app.setQuitOnLastWindowClosed(False)
    overlay = SmoothOverlay()
    sys.exit(app.exec_())
