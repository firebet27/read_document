"""Lệnh ghi từ trang web lạ phải bị chặn trước khi tới API."""
import http.client
import threading
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path

import server


class ForeignRequestTest(unittest.TestCase):
    def setUp(self):
        handler = lambda *args, **kwargs: server.DocAtlasHandler(*args, static_dir=Path("."), **kwargs)  # noqa: E731
        self.httpd = ThreadingHTTPServer(("127.0.0.1", 0), handler)
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()
        self.addCleanup(self.httpd.server_close)
        self.addCleanup(self.httpd.shutdown)

    def status(self, method, **headers):
        connection = http.client.HTTPConnection("127.0.0.1", self.httpd.server_port, timeout=10)
        self.addCleanup(connection.close)
        # Đường dẫn không tồn tại: yêu cầu hợp lệ nhận 404, không đụng dữ liệu.
        connection.request(method, "/api/khong-ton-tai", b"{}" if method == "POST" else None, headers)
        return connection.getresponse().status

    def test_foreign_request_is_rejected(self):
        for method in ("POST", "DELETE"):
            self.assertEqual(self.status(method, Origin="https://evil.example"), 403)
            self.assertEqual(self.status(method, Origin="null"), 403)
            self.assertEqual(self.status(method, Host="evil.example:8765"), 403)

    def test_local_request_still_works(self):
        for method in ("POST", "DELETE"):
            self.assertEqual(self.status(method), 404)
            self.assertEqual(self.status(method, Origin="http://localhost:8765"), 404)
            self.assertEqual(self.status(method, Origin="http://127.0.0.1:8765"), 404)


if __name__ == "__main__":
    unittest.main()
