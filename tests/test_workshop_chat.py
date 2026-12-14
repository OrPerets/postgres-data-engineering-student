"""Exercise the public gateway without contacting OpenAI."""
import importlib.util
import json
from io import BytesIO
from http.client import HTTPMessage
import os
from pathlib import Path
import unittest
from unittest.mock import Mock, patch

source = Path(__file__).resolve().parents[1] / "scripts/workshop-api/api/chat.py"
spec = importlib.util.spec_from_file_location("gateway", source)
gateway = importlib.util.module_from_spec(spec)
with patch.dict("sys.modules", {"api._invoice_chat": Mock()}):
    spec.loader.exec_module(gateway)


class ChatTests(unittest.TestCase):
    def setUp(self):
        gateway.requests.clear()
        gateway.reply.reset_mock()
        gateway.reply.return_value = (200, {"reply": "OK"})

    @patch.dict(os.environ, WORKSHOP_CODE="TEST", OPENAI_API_KEY="test")
    def submit(self, origin=gateway.ORIGIN, code="TEST", content="SQL?"):
        body = json.dumps({"messages": [{"role": "user", "content": content, "extra": True}]}).encode()
        request = object.__new__(gateway.handler)
        request.headers = HTTPMessage()
        request.headers["Origin"] = origin
        request.headers["X-Workshop-Code"] = code
        request.headers["Content-Type"] = "application/json"
        request.headers["Content-Length"] = str(len(body))
        request.rfile = BytesIO(body)
        request.respond = Mock()
        request.do_POST()
        return request.respond.call_args.args[0]

    def test_rejections_do_not_call_model(self):
        self.assertEqual(self.submit(origin="https://example.com"), 403)
        self.assertEqual(self.submit(code="wrong"), 401)
        self.assertEqual(self.submit(content="x" * 24001), 400)
        gateway.reply.assert_not_called()

    def test_only_text_chat_forwarded(self):
        self.assertEqual(self.submit(), 200)
        gateway.reply.assert_called_once_with([{"role": "user", "content": "SQL?"}])

    def test_throttle(self):
        for _ in range(40):
            self.assertTrue(gateway.allow_request())
        self.assertEqual(self.submit(), 429)
        gateway.reply.assert_not_called()
