"""Public workshop gateway. Only the approved Pages origin can read responses."""
from collections import deque
import hmac
from http.server import BaseHTTPRequestHandler
import json
import os
from threading import Lock
from time import monotonic

from api._invoice_chat import reply

ORIGIN = "https://orperets.github.io"
# Per warm instance, shared across the class. Students may share a campus IP.
requests = deque()
lock = Lock()


def allow_request():
    with lock:
        now = monotonic()
        while requests and requests[0] <= now - 3600:
            requests.popleft()
        if len(requests) >= 300 or (len(requests) >= 40 and requests[-40] > now - 60):
            return False
        requests.append(now)
        return True


class handler(BaseHTTPRequestHandler):
    def respond(self, status, data):
        self.send_response(status)
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Type", "application/json")
        if self.headers.get("Origin") == ORIGIN:
            self.send_header("Access-Control-Allow-Origin", ORIGIN)
            self.send_header("Access-Control-Allow-Methods", "POST, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "Content-Type, X-Workshop-Code")
        self.end_headers()
        if data is not None:
            self.wfile.write(json.dumps(data).encode())

    def do_OPTIONS(self):
        self.respond(204 if self.headers.get("Origin") == ORIGIN else 403, None)

    def do_POST(self):
        if self.headers.get("Origin") != ORIGIN:
            return self.respond(403, {"error": "Open chat from the course website."})
        expected = os.getenv("WORKSHOP_CODE")
        if not expected or not os.getenv("OPENAI_API_KEY"):
            return self.respond(503, {"error": "Workshop chat is not configured."})
        code = self.headers.get("X-Workshop-Code", "")
        if not hmac.compare_digest(code.encode(), expected.encode()):
            return self.respond(401, {"error": "Check the class code and try again."})
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if self.headers.get_content_type() != "application/json" or not 0 < size <= 100000:
                raise ValueError()
            messages = json.loads(self.rfile.read(size))["messages"]
            if not isinstance(messages, list) or not 1 <= len(messages) <= 15:
                raise ValueError()
            # Discard any client-supplied fields outside the text chat protocol.
            clean = [{"role": item["role"], "content": item["content"]} for item in messages]
            if any(not isinstance(item["content"], str) for item in clean):
                raise ValueError()
            if sum(len(item["content"]) for item in clean) > 24000:
                raise ValueError()
        except (KeyError, TypeError, ValueError, RecursionError):
            return self.respond(400, {"error": "Invalid message or chat history too long."})
        if not allow_request():
            return self.respond(429, {"error": "The class chat is busy. Please try again later."})
        self.respond(*reply(clean))
