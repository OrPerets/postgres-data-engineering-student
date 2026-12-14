"""Optional local review delivery via authenticated SMTP over TLS.

Set WORKSHOP_SMTP_HOST, WORKSHOP_SMTP_USER (sender email), and
WORKSHOP_SMTP_PASSWORD in the preview server environment. Uses port 465.
"""
from email.message import EmailMessage
import os
import re
import smtplib
import ssl

PATH = "/api/invoice-review"
RECIPIENT = "orperets11@gmail.com"


def enabled():
    return all(os.getenv("WORKSHOP_SMTP_" + key) for key in ("HOST", "USER", "PASSWORD"))


def submit(body):
    if not enabled():
        return 503, {"error": "Email delivery is unavailable."}
    if not isinstance(body, dict):
        return 400, {"error": "Invalid submission."}
    email, sql = body.get("email"), body.get("sql")
    if (not isinstance(email, str) or len(email) > 254
            or not re.fullmatch(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}", email)
            or not isinstance(sql, str) or not sql.strip()):
        return 400, {"error": "Check your email address and SQL."}
    sender = os.environ["WORKSHOP_SMTP_USER"]
    message = EmailMessage()
    message["From"] = sender
    message["To"] = RECIPIENT
    message["Reply-To"] = email
    message["Subject"] = f"ETL & DWH workshop review — {email}"
    message.set_content(f"Student email: {email}\n\n{sql}")
    try:
        with smtplib.SMTP_SSL(os.environ["WORKSHOP_SMTP_HOST"], 465,
                              context=ssl.create_default_context(), timeout=15) as smtp:
            smtp.login(sender, os.environ["WORKSHOP_SMTP_PASSWORD"])
            smtp.send_message(message)
    except (OSError, smtplib.SMTPException):
        return 502, {"error": "Could not confirm delivery. You can email the SQL file manually."}
    return 200, {"sent": True}
