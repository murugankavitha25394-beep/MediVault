"""Reliable SMTP email sender for MediVault OTP verification."""

import logging
import smtplib
import ssl
from email.message import EmailMessage
from email.utils import formataddr
from html import escape

from config import get_settings

logger = logging.getLogger("medivault.email")


def send_otp_email(
    to_email: str,
    recipient_name: str,
    otp_code: str,
    expire_minutes: int,
) -> bool:
    """Send a password reset OTP email via configured SMTP server.

    Never logs the OTP value. Returns True on success, False if SMTP is not
    configured or sending fails.
    """
    settings = get_settings()

    if not settings.smtp_configured:
        logger.error("SMTP is not configured. Check backend/.env")
        return False

    if not settings.SMTP_USER or not settings.SMTP_PASSWORD:
        logger.error("SMTP username or password is missing")
        return False

    msg = EmailMessage()
    msg["Subject"] = "MediVault Password Reset Verification Code"
    msg["From"] = formataddr((
        settings.SMTP_FROM_NAME or "MediVault Security",
        settings.SMTP_FROM_EMAIL or settings.SMTP_USER,
    ))
    msg["To"] = to_email

    safe_name = escape(recipient_name or "User")

    plain_body = (
        f"Hello {recipient_name or 'User'},\n\n"
        f"Your MediVault password reset OTP is: {otp_code}\n\n"
        f"This code expires in {expire_minutes} minutes.\n"
        f"If you did not request this, ignore this email.\n\n"
        f"— MediVault Security Team\n"
    )

    html_body = f"""
    <!DOCTYPE html>
    <html>
    <body style="font-family:Arial,sans-serif;background:#f4f2fc;padding:25px;">
      <div style="max-width:500px;margin:auto;background:#ffffff;
                  padding:30px;border-radius:15px;text-align:center;">
        <h2 style="color:#5b21b6;">MediVault Security</h2>
        <p>Hello <b>{safe_name}</b>,</p>
        <p>Your password reset verification code is:</p>
        <h1 style="color:#5b21b6;letter-spacing:10px;">
          {escape(str(otp_code))}
        </h1>
        <p>This code expires in <b>{int(expire_minutes)} minutes</b>.</p>
        <p>If you did not request this, ignore this email.</p>
      </div>
    </body>
    </html>
    """

    msg.set_content(plain_body)
    msg.add_alternative(html_body, subtype="html")

    try:
        context = ssl.create_default_context()

        if settings.SMTP_USE_SSL or settings.SMTP_PORT == 465:
            with smtplib.SMTP_SSL(
                settings.SMTP_HOST,
                settings.SMTP_PORT,
                context=context,
                timeout=30,
            ) as server:
                server.login(settings.SMTP_USER, settings.SMTP_PASSWORD)
                server.send_message(msg)
        else:
            with smtplib.SMTP(
                settings.SMTP_HOST,
                settings.SMTP_PORT,
                timeout=30,
            ) as server:
                server.ehlo()
                if settings.SMTP_USE_TLS:
                    server.starttls(context=context)
                    server.ehlo()
                server.login(settings.SMTP_USER, settings.SMTP_PASSWORD)
                server.send_message(msg)

        logger.info("OTP email successfully sent to %s", to_email)
        return True

    except smtplib.SMTPAuthenticationError:
        logger.exception("Gmail authentication failed. Check Google App Password.")
        return False
    except smtplib.SMTPException:
        logger.exception("SMTP server rejected the email")
        return False
    except (OSError, ssl.SSLError):
        logger.exception("SMTP network or SSL connection failed")
        return False
    except Exception:
        logger.exception("Unexpected OTP email sending error")
        return False
