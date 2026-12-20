"""Gmail SMTP sender. Every PIGEM email uses one simple layout: red header, short message, one button."""
from email.message import EmailMessage
from email.utils import formataddr, formatdate, make_msgid
import html
import os
import smtplib


def _get_smtp_host() -> str:
    return (os.getenv("SMTP_HOST") or "smtp.gmail.com").strip()


def _get_smtp_port() -> int:
    raw = (os.getenv("SMTP_PORT") or "465").strip()
    try:
        return int(raw)
    except ValueError:
        return 465


def _get_smtp_user() -> str:
    return (os.getenv("SMTP_USER") or os.getenv("GMAIL_USER") or os.getenv("EMAIL_USER") or "").strip()


def _get_smtp_password() -> str:
    raw = os.getenv("SMTP_PASSWORD") or os.getenv("GMAIL_APP_PASSWORD") or os.getenv("EMAIL_PASSWORD") or ""
    return "".join(raw.split())


def _get_sender_name() -> str:
    return (os.getenv("SMTP_FROM_NAME") or "PIGEM Combined Facilities Support Services").strip()


def _get_sender_email(smtp_user: str = "") -> str:
    explicit = (os.getenv("SMTP_FROM_EMAIL") or "").strip()
    if explicit and smtp_user and explicit.split("@")[-1].lower() == smtp_user.split("@")[-1].lower():
        return explicit
    return smtp_user


def _get_app_base_url() -> str:
    prod_domain = (os.getenv("VERCEL_PROJECT_PRODUCTION_URL") or "").strip()
    if prod_domain:
        return f"https://{prod_domain}"
    return (os.getenv("APP_BASE_URL") or "").strip().rstrip("/")


def is_configured() -> bool:
    return bool(_get_smtp_user() and _get_smtp_password())


def is_Allowed_customer_gmail(email_addr: str) -> bool:
    cleaned = str(email_addr or "").strip().lower()
    return "@" in cleaned and cleaned.endswith("@gmail.com")


_CONFIDENTIALITY_NOTICE = (
    "Confidentiality Notice: This message from Combined Facilities Support Services (PIGEM) "
    "is intended solely for the recipient named above under the Data Privacy Act of 2012 (RA 10173). "
    "Registered Office: Dasmariñas City, Cavite, Philippines."
)
_FOOTER = ("This is an automated email from PIGEM Combined Facilities Support Services. Please do not reply. "
           "For help, call (046) 458-0908 or Hotline 101-733. Never share your codes with anyone.")


def render_email(title, message, button_label="", button_url="", code=""):
    """The one shared layout: red header, title, short message, optional code box, at most one button."""
    paragraphs = "".join(
        f'<p style="margin:0 0 12px;">{html.escape(line)}</p>'
        for line in str(message or "").splitlines() if line.strip()
    )
    code_box = ""
    if code:
        code_box = (
            '<div style="border:2px dashed #c8102e;border-radius:8px;padding:16px;margin:18px 0;text-align:center;'
            'font-size:32px;font-weight:700;letter-spacing:8px;color:#111111;">' + html.escape(code) + "</div>"
        )
    button = ""
    if button_label and button_url:
        button = (
            f'<p style="margin:20px 0 6px;"><a href="{html.escape(button_url)}" target="_blank" rel="noopener" '
            'style="display:inline-block;background:#c8102e;color:#ffffff;text-decoration:none;'
            f'padding:12px 22px;border-radius:6px;font-weight:700;">{html.escape(button_label)}</a></p>'
            '<p style="margin:0;font-size:12px;color:#555555;word-break:break-all;">'
            f'Or open this link: {html.escape(button_url)}</p>'
        )
    return f"""<!DOCTYPE html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
<body style="margin:0;padding:24px 12px;background:#f8fafc;font-family:Arial,Helvetica,sans-serif;color:#111111;line-height:1.6;">
  <div style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;">
    <div style="background:#c8102e;color:#ffffff;padding:16px 24px;font-weight:700;letter-spacing:0.3px;">
      PIGEM Combined Facilities Support Services
    </div>
    <div style="padding:24px;">
      <div style="font-size:20px;font-weight:700;margin-bottom:14px;">{html.escape(title)}</div>
      <div style="font-size:14px;">{paragraphs}</div>
      {code_box}
      {button}
      <p style="margin:24px 0 0;padding-top:12px;border-top:1px solid #e2e8f0;font-size:12px;color:#64748b;">{html.escape(_FOOTER)}</p>
      <p style="margin:8px 0 0;font-size:11px;color:#64748b;">{html.escape(_CONFIDENTIALITY_NOTICE)}</p>
    </div>
  </div>
</body></html>"""


def send(to="", subject="", message="", button_label="", button_url="", code="", internal=False):
    """Send one email. Customer emails go only to @gmail.com; internal=True is for the Admin alert."""
    recipient = str(to or "").strip().lower()
    if not recipient or "@" not in recipient:
        return {"sent": False, "error": "Invalid recipient email address"}
    if not internal and not is_Allowed_customer_gmail(recipient):
        return {"sent": False, "skipped_non_gmail": True,
                "reason": "Customer emails are sent only to @gmail.com addresses."}
    smtp_user = _get_smtp_user()
    smtp_password = _get_smtp_password()
    if not smtp_user or not smtp_password:
        return {"sent": False,
                "error": "Gmail SMTP is not configured. Set SMTP_USER and SMTP_PASSWORD in Vercel Environment Variables."}

    subject = subject or "PIGEM Notification"
    sender_name = _get_sender_name()
    sender_email = _get_sender_email(smtp_user)
    plain = (message or subject).strip() + "\n"
    if code:
        plain += f"\nYour code: {code}\n"
    if button_url:
        plain += f"\n{button_label or 'Open'}: {button_url}\n"
    plain += f"\n{_FOOTER}\n\n{_CONFIDENTIALITY_NOTICE}"

    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = formataddr((sender_name, sender_email))
    msg["Reply-To"] = formataddr((sender_name, smtp_user))
    msg["To"] = recipient
    msg["Date"] = formatdate(localtime=True)
    msg["Message-ID"] = make_msgid(domain=sender_email.split("@")[-1] if "@" in sender_email else "gmail.com")
    msg.set_content(plain)
    msg.add_alternative(render_email(subject, message, button_label, button_url, code), subtype="html")

    host = _get_smtp_host()
    port = _get_smtp_port()
    last_exc = None
    attempted_delivery = False
    for try_port in [port, 587 if port == 465 else 465]:
        try:
            if try_port == 465:
                with smtplib.SMTP_SSL(host, 465, timeout=15) as server:
                    server.login(smtp_user, smtp_password)
                    attempted_delivery = True
                    server.send_message(msg, from_addr=smtp_user, to_addrs=[recipient])
            else:
                with smtplib.SMTP(host, try_port, timeout=15) as server:
                    server.ehlo()
                    server.starttls()
                    server.ehlo()
                    server.login(smtp_user, smtp_password)
                    attempted_delivery = True
                    server.send_message(msg, from_addr=smtp_user, to_addrs=[recipient])
            return {"sent": True, "provider": "gmail_smtp", "recipient": recipient}
        except Exception as exc:
            last_exc = exc
            if attempted_delivery:
                return {"sent": False, "provider": "gmail_smtp", "delivery_unknown": True}
    reason = str(last_exc)[:220] if last_exc else "SMTP delivery failed"
    return {"sent": False, "provider": "gmail_smtp", "error": reason, "reason": reason}


def code_email(to, code, purpose):
    """One-time code email. The code is in the subject so Gmail can show "Copy code"."""
    return send(to=to, subject=f"{code} is your PIGEM code", code=code,
                message=f"Use this code to {purpose}.\nIt expires in 10 minutes. Never share it with anyone.")
