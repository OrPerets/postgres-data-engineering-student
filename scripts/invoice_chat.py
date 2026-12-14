"""OpenAI chat for the local invoice workshop preview."""
import json
import os
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

PATH = "/api/invoice-chat"
MODEL = "gpt-6-luna"
INSTRUCTIONS = """You tutor students in the ETL & DWH workshop. Use PostgreSQL syntax.
The fictional raw table invoices(id integer, payload jsonb) contains repeated deliveries.
Payload keys are ACCOUNT_CODE, ACCOUNT_NAME, ACCOUNT_COUNTRY_NAME, ACCOUNT_TERMS,
COMPANY_CODE, COMPANY_COUNTRY, PROJECT_CODE, INVOICE_NUMBER, INVOICE_POSTING_DATE,
INVOICE_DUE_DATE, CLEARING_DATE and INVOICE_AMOUNT. Amounts are USD. Terms normalize
to IMMEDIATELY PAY, +30 or +60. A null clearing date means open at 2025-12-31.
The exercise reconciles partial USD payments across payments_a, payments_b and payments_c.
Each raw payment table has id and payload with PAYMENT_ID, INVOICE_NUMBER, PAYMENT_DATE,
PAYMENT_AMOUNT. Deduplicate payments by (source, PAYMENT_ID). Aggregate payments before
joining to distinct invoices; include unpaid invoices and preserve unknown invoice amounts.
The goal is total collected by source and total paid and outstanding by invoice at cutoff.
Offer concise explanations and runnable SQL when useful. You cannot see or run editor
contents. Only the messages in this conversation are available."""


def reply(messages):
    if not isinstance(messages, list) or not 1 <= len(messages) <= 15:
        return 400, {"error": "Enter a question to send."}
    for i, item in enumerate(messages):
        role = "user" if i % 2 == 0 else "assistant"
        if not isinstance(item, dict) or item.get("role") != role:
            return 400, {"error": "Invalid chat history."}
        content = item.get("content")
        if not isinstance(content, str) or not content.strip() or len(content) > (4000 if role == "user" else 16000):
            return 400, {"error": "Message is empty or too long."}
    if messages[-1]["role"] != "user":
        return 400, {"error": "Enter a question to send."}
    key = os.environ.get("OPENAI_API_KEY")
    if not key:
        return 503, {"error": "Set OPENAI_API_KEY on the preview server to enable chat."}
    payload = {"model": MODEL, "instructions": INSTRUCTIONS, "input": messages,
               "store": False, "max_output_tokens": 1400}
    request = Request("https://api.openai.com/v1/responses", data=json.dumps(payload).encode(),
                      headers={"Authorization": "Bearer " + key, "Content-Type": "application/json"})
    try:
        with urlopen(request, timeout=65) as response:
            result = json.load(response)
    except HTTPError as exc:
        message = {401: "Check the preview server’s OpenAI API key.",
                   403: "The API key does not have access to this model.",
                   404: "The requested chat model is unavailable.",
                   429: "OpenAI quota or rate limit reached. Try again later."}
        return 502, {"error": message.get(exc.code, "OpenAI could not complete the request. Try again.")}
    except (OSError, URLError, ValueError):
        return 502, {"error": "Could not reach OpenAI. Try again."}
    parts = [part.get("text") or part.get("refusal") for item in result.get("output", [])
             if item.get("type") == "message" for part in item.get("content", [])]
    text = "\n".join(part for part in parts if part)
    if not text:
        return 502, {"error": "No reply was returned. Try a shorter question."}
    return 200, {"reply": text}
