"""SMS sender interface, dev/test adapters, and factory (Task T-006 / TD-006).

Provider decision (2026-11-20, Decision 4): SMS.ir is the chosen OTP SMS
provider, to be plugged in post-MVP once the domain exists. No real provider
SDK, endpoint, or credentials exist here; OTP logic talks strictly to the
SmsSender protocol resolved via get_sms_sender().
"""
from __future__ import annotations

import json
import logging
import sys
import urllib.error
import urllib.request
from dataclasses import dataclass
from typing import Protocol, runtime_checkable

from django.conf import settings

from core.exceptions import SmsDeliveryError

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class SentOtpMessage:
    """In-memory record of an OTP message dispatched through FakeSmsSender."""

    phone: str
    code: str


@runtime_checkable
class SmsSender(Protocol):
    """Narrow SMS sender contract isolating OTP delivery from domain services."""

    def send_otp(self, phone: str, code: str) -> None:
        """Deliver an OTP code to a canonical Iranian mobile number."""
        ...


class ConsoleSmsSender:
    """Local development SMS sender.

    Writes the OTP code to stdout ONLY when settings.DEBUG is True.
    Never prints or logs anything when DEBUG is False, and never writes
    to Python's logging module.
    """

    def send_otp(self, phone: str, code: str) -> None:
        if not getattr(settings, "DEBUG", False) and not getattr(settings, "ALLOW_DEV_SMS_STDOUT", False):
            return
        masked = f"***{phone[-4:]}" if len(phone) >= 4 else "****"
        sys.stdout.write(f"[DEV SMS] OTP for {masked}: {code}\n")
        sys.stdout.flush()


class FakeSmsSender:
    """In-memory SMS sender for automated tests (zero network, zero logs)."""

    def __init__(self) -> None:
        self.sent_messages: list[SentOtpMessage] = []

    def send_otp(self, phone: str, code: str) -> None:
        self.sent_messages.append(SentOtpMessage(phone=phone, code=code))

    def reset(self) -> None:
        self.sent_messages.clear()

    def last_code_for(self, phone: str) -> str | None:
        for msg in reversed(self.sent_messages):
            if msg.phone == phone:
                return msg.code
        return None


class SmsIrSender:
    """SMS.ir v1 Verify REST API adapter for Iranian OTP delivery."""

    VERIFY_URL = "https://api.sms.ir/v1/send/verify"
    TIMEOUT_SECONDS = 8.0

    def send_otp(self, phone: str, code: str) -> None:
        api_key = str(getattr(settings, "SMS_API_KEY", "") or "").strip()
        template_raw = str(getattr(settings, "SMS_OTP_TEMPLATE", "") or "").strip()
        param_name = str(getattr(settings, "SMS_OTP_PARAM_NAME", "Code") or "Code").strip()
        if not api_key or not template_raw:
            raise SmsDeliveryError("SMS provider configuration is incomplete.")
        try:
            template_id = int(template_raw)
        except ValueError as exc:
            raise SmsDeliveryError("SMS OTP template ID must be an integer.") from exc

        payload = json.dumps(
            {
                "mobile": phone,
                "templateId": template_id,
                "parameters": [{"name": param_name, "value": code}],
            }
        ).encode("utf-8")
        req = urllib.request.Request(
            self.VERIFY_URL,
            data=payload,
            method="POST",
            headers={
                "Content-Type": "application/json",
                "Accept": "application/json",
                "x-api-key": api_key,
            },
        )
        try:
            with urllib.request.urlopen(req, timeout=self.TIMEOUT_SECONDS) as resp:
                raw_body = resp.read().decode("utf-8", errors="replace")
        except urllib.error.HTTPError as exc:
            err_body = exc.read().decode("utf-8", errors="replace")[:300]
            logger.error("SMS.ir HTTP error status=%s body=%s", exc.code, err_body)
            raise SmsDeliveryError() from exc
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            logger.error("SMS.ir network error: %s", type(exc).__name__)
            raise SmsDeliveryError() from exc

        try:
            data = json.loads(raw_body)
        except json.JSONDecodeError as exc:
            logger.error("SMS.ir returned invalid JSON response.")
            raise SmsDeliveryError() from exc

        if data.get("status") != 1:
            logger.error(
                "SMS.ir rejected verify send: status=%s message=%s",
                data.get("status"),
                str(data.get("message") or "")[:200],
            )
            raise SmsDeliveryError()


_SMS_SENDERS: dict[str, type[SmsSender]] = {
    "console": ConsoleSmsSender,
    "fake": FakeSmsSender,
    "sms_ir": SmsIrSender,
    "smsir": SmsIrSender,
}

_SMS_INSTANCES: dict[str, SmsSender] = {}


def register_sms_sender(name: str, sender_cls: type[SmsSender]) -> None:
    """Register an SMS sender adapter class by name."""
    key = name.lower()
    _SMS_SENDERS[key] = sender_cls
    _SMS_INSTANCES.pop(key, None)


def get_sms_sender(sender_name: str | None = None) -> SmsSender:
    """Factory returning the singleton SMS sender configured via settings.SMS_SENDER."""
    name = (sender_name or str(getattr(settings, "SMS_SENDER", "console") or "console")).lower()
    if name not in _SMS_INSTANCES:
        sender_cls = _SMS_SENDERS.get(name)
        if not sender_cls:
            raise ValueError(
                f"Unknown SMS sender '{name}'. Registered senders: {list(_SMS_SENDERS.keys())}"
            )
        _SMS_INSTANCES[name] = sender_cls()
    return _SMS_INSTANCES[name]


def reset_fake_sms_sender() -> FakeSmsSender:
    """Reset the fake SMS sender singleton and clear recorded messages."""
    sender = get_sms_sender("fake")
    if not isinstance(sender, FakeSmsSender):
        raise TypeError(f"Expected FakeSmsSender for 'fake', got {type(sender).__name__}")
    sender.reset()
    return sender
