"""Payment gateway adapter interface, sandbox mock, and provider registry.

Task T-020 (PH-05 / WS-BILLING-WALLET / ARCH-005):
- Narrow adapter interface isolating provider request/response mapping from domain services.
- Standard Iranian IPG authority flow: initiate -> authority + redirect URL -> verify by authority.
- SandboxGatewayAdapter: zero-network mock configurable for success, failure, and timeout.
- Provider choice is OPEN: provider specifics remain strictly inside adapters.
"""
from __future__ import annotations

import json
import logging
import urllib.error
import urllib.request
import uuid
from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import Any
from urllib.parse import urlencode

from django.conf import settings

from core.exceptions import PaymentGatewayError, PaymentGatewayTimeoutError

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class PaymentInitiateRequest:
    """Standardized payment initiation request."""

    amount_toman: int
    callback_url: str
    description: str
    order_id: str
    customer_phone: str = ""
    customer_email: str = ""
    metadata: dict[str, Any] = field(default_factory=dict)


@dataclass(frozen=True)
class PaymentInitiateResult:
    """Standardized payment initiation result."""

    success: bool
    authority: str
    redirect_url: str
    raw_status: str = ""
    error_message: str = ""


@dataclass(frozen=True)
class PaymentVerifyRequest:
    """Standardized payment verification request."""

    authority: str
    amount_toman: int
    callback_params: dict[str, Any] = field(default_factory=dict)


@dataclass(frozen=True)
class PaymentVerifyResult:
    """Standardized payment verification result."""

    success: bool
    status: str  # "SUCCESS", "FAILED", "ALREADY_VERIFIED"
    tracking_code: str = ""
    card_pan_masked: str = ""
    amount_toman: int = 0
    raw_status: str = ""
    error_message: str = ""


@dataclass(frozen=True)
class PaymentStatusResult:
    """Standardized transaction inquiry result."""

    status: str
    amount_toman: int = 0
    tracking_code: str = ""
    card_pan_masked: str = ""
    raw_data: dict[str, Any] = field(default_factory=dict)


class PaymentGatewayAdapter(ABC):
    """Narrow interface isolating payment gateway mechanics from domain logic (ARCH-005)."""

    @abstractmethod
    def initiate(self, request: PaymentInitiateRequest) -> PaymentInitiateResult:
        """Request payment initiation and obtain gateway authority and redirect URL."""
        ...

    @abstractmethod
    def verify(self, request: PaymentVerifyRequest) -> PaymentVerifyResult:
        """Verify transaction server-to-server with the payment gateway."""
        ...

    @abstractmethod
    def get_status(self, authority: str) -> PaymentStatusResult:
        """Query transaction status by gateway authority."""
        ...

    @abstractmethod
    def extract_reference(self, callback_params: dict[str, Any]) -> str:
        """Extract unguessable provider reference from incoming callback parameters."""
        ...


class SandboxGatewayAdapter(PaymentGatewayAdapter):
    """Zero-network deterministic sandbox mock IPG adapter for development and testing.

    Configurable modes:
    - "success": normal successful initiation and verification
    - "failure": simulates gateway rejection
    - "timeout": simulates gateway network timeout (raising PaymentGatewayTimeoutError)
    """

    def __init__(self, mode: str = "success") -> None:
        self.mode = mode
        self._records: dict[str, dict[str, Any]] = {}

    def set_mode(self, mode: str) -> None:
        """Configure simulation mode ('success', 'failure', 'timeout')."""
        valid_modes = {"success", "failure", "timeout"}
        if mode not in valid_modes:
            raise ValueError(f"Invalid mode '{mode}'. Must be one of {valid_modes}")
        self.mode = mode

    def reset(self) -> None:
        """Reset mode to 'success' and clear stored records."""
        self.mode = "success"
        self._records.clear()

    def initiate(self, request: PaymentInitiateRequest) -> PaymentInitiateResult:
        """Simulate payment initiation."""
        if self.mode == "timeout":
            raise PaymentGatewayTimeoutError("Sandbox gateway initiate timed out (simulated 8.0s timeout).")

        if self.mode == "failure":
            return PaymentInitiateResult(
                success=False,
                authority="",
                redirect_url="",
                raw_status="-1",
                error_message="Sandbox gateway simulated initiation failure.",
            )

        authority = f"SBX-{uuid.uuid4().hex[:16].upper()}"
        base_url = getattr(settings, "SANDBOX_BASE_URL", "https://sandbox.mizban.local").rstrip("/")
        if base_url == "https://sandbox.mizban.local":
            redirect_url = f"{base_url}/pg/startpay/{authority}"
        else:
            redirect_url = f"{base_url}/billing/sandbox/pay/{authority}/"
            if request.callback_url:
                redirect_url = f"{redirect_url}?{urlencode({'callback_url': request.callback_url})}"
        self._records[authority] = {
            "amount_toman": request.amount_toman,
            "order_id": request.order_id,
            "callback_url": request.callback_url,
            "tracking_code": f"TRK-{uuid.uuid4().hex[:10].upper()}",
            "card_pan_masked": "603799******1234",
            "verified": False,
        }
        return PaymentInitiateResult(
            success=True,
            authority=authority,
            redirect_url=redirect_url,
            raw_status="100",
            error_message="",
        )

    def verify(self, request: PaymentVerifyRequest) -> PaymentVerifyResult:
        """Simulate server-to-server payment verification."""
        if self.mode == "timeout":
            raise PaymentGatewayTimeoutError("Sandbox gateway verify timed out (simulated 8.0s timeout).")

        if self.mode == "failure":
            return PaymentVerifyResult(
                success=False,
                status="FAILED",
                raw_status="-2",
                error_message="Sandbox gateway simulated verification failure.",
            )

        outcome = str(request.callback_params.get("outcome", "")).strip().lower()
        status_param = str(request.callback_params.get("Status", "")).strip().upper()
        if outcome in {"fail", "failed", "cancel"} or status_param == "NOK":
            return PaymentVerifyResult(
                success=False,
                status="FAILED",
                raw_status="-2",
                error_message="Sandbox gateway simulated verification failure.",
            )

        record = self._records.get(request.authority)
        if record:
            if record["amount_toman"] != request.amount_toman:
                return PaymentVerifyResult(
                    success=False,
                    status="FAILED",
                    amount_toman=record["amount_toman"],
                    raw_status="-3",
                    error_message=(
                        f"Amount mismatch: requested {request.amount_toman}, "
                        f"expected {record['amount_toman']}"
                    ),
                )

            if record["verified"]:
                return PaymentVerifyResult(
                    success=True,
                    status="ALREADY_VERIFIED",
                    tracking_code=record["tracking_code"],
                    card_pan_masked=record["card_pan_masked"],
                    amount_toman=record["amount_toman"],
                    raw_status="101",
                )

            record["verified"] = True
            return PaymentVerifyResult(
                success=True,
                status="SUCCESS",
                tracking_code=record["tracking_code"],
                card_pan_masked=record["card_pan_masked"],
                amount_toman=record["amount_toman"],
                raw_status="100",
            )

        # Authority not in in-memory state (e.g. test fixture created authority directly)
        tracking_code = f"TRK-{uuid.uuid4().hex[:10].upper()}"
        card_pan_masked = "603799******1234"
        return PaymentVerifyResult(
            success=True,
            status="SUCCESS",
            tracking_code=tracking_code,
            card_pan_masked=card_pan_masked,
            amount_toman=request.amount_toman,
            raw_status="100",
        )

    def get_status(self, authority: str) -> PaymentStatusResult:
        """Query status of transaction."""
        record = self._records.get(authority)
        if not record:
            return PaymentStatusResult(status="NOT_FOUND")

        return PaymentStatusResult(
            status="SUCCESS" if record["verified"] else "PENDING",
            amount_toman=record["amount_toman"],
            tracking_code=record["tracking_code"],
            card_pan_masked=record["card_pan_masked"],
            raw_data=record,
        )

    def extract_reference(self, callback_params: dict[str, Any]) -> str:
        """Extract provider reference from sandbox callback parameters.

        Accepts standard provider-agnostic keys: 'provider_reference', 'reference', 'authority'.
        """
        for key in ("provider_reference", "reference", "authority"):
            val = callback_params.get(key)
            if val is not None and str(val).strip():
                return str(val).strip()
        return ""


def _mask_card_pan(raw_pan: Any) -> str:
    """Return a safely masked card PAN string without exposing full card numbers."""
    pan = str(raw_pan or "").strip()
    if not pan:
        return ""
    if "*" in pan:
        return pan
    digits = "".join(ch for ch in pan if ch.isdigit())
    if len(digits) >= 10:
        return f"{digits[:6]}******{digits[-4:]}"
    return "****"


def _extract_zarinpal_error(payload: dict[str, Any]) -> tuple[str, str]:
    """Extract (code, message) from a Zarinpal v4 response without leaking sensitive fields."""
    errors = payload.get("errors")
    if isinstance(errors, dict) and errors:
        code = str(errors.get("code", ""))
        message = str(errors.get("message") or "Zarinpal gateway rejected the request.")
        return code, message
    data = payload.get("data")
    if isinstance(data, dict) and data:
        code = str(data.get("code", ""))
        message = str(data.get("message") or "Zarinpal gateway rejected the request.")
        return code, message
    return "", "Zarinpal gateway returned an unexpected response."


class ZarinpalGatewayAdapter(PaymentGatewayAdapter):
    """Zarinpal REST v4 Iranian payment gateway adapter (T-020 / ARCH-005).

    Supports both Zarinpal sandbox and production endpoints controlled by
    ``settings.ZARINPAL_SANDBOX``. Amounts are sent as integer Toman with
    ``currency="IRT"`` (never floats, never mutated).
    """

    PRODUCTION_API_BASE = "https://payment.zarinpal.com/pg/v4/payment"
    PRODUCTION_STARTPAY_BASE = "https://payment.zarinpal.com/pg/StartPay"
    SANDBOX_API_BASE = "https://sandbox.zarinpal.com/pg/v4/payment"
    SANDBOX_STARTPAY_BASE = "https://sandbox.zarinpal.com/pg/StartPay"
    DEFAULT_TIMEOUT_SECONDS = 10.0

    def __init__(
        self,
        *,
        merchant_id: str | None = None,
        sandbox: bool | None = None,
        timeout: float | None = None,
    ) -> None:
        self._merchant_id = merchant_id
        self._sandbox = sandbox
        self._timeout = timeout

    def _get_merchant_id(self) -> str:
        raw = self._merchant_id if self._merchant_id is not None else getattr(settings, "ZARINPAL_MERCHANT_ID", "")
        merchant_id = str(raw or "").strip()
        if not merchant_id:
            raise PaymentGatewayError("Zarinpal merchant ID is not configured (ZARINPAL_MERCHANT_ID is missing).")
        return merchant_id

    def _is_sandbox(self) -> bool:
        if self._sandbox is not None:
            return bool(self._sandbox)
        return bool(getattr(settings, "ZARINPAL_SANDBOX", True))

    def _get_timeout(self) -> float:
        if self._timeout is not None:
            return float(self._timeout)
        configured = getattr(settings, "PAYMENT_GATEWAY_TIMEOUT_SECONDS", self.DEFAULT_TIMEOUT_SECONDS)
        return float(configured or self.DEFAULT_TIMEOUT_SECONDS)

    def _api_base(self) -> str:
        return self.SANDBOX_API_BASE if self._is_sandbox() else self.PRODUCTION_API_BASE

    def _startpay_base(self) -> str:
        return self.SANDBOX_STARTPAY_BASE if self._is_sandbox() else self.PRODUCTION_STARTPAY_BASE

    @staticmethod
    def _validate_amount_toman(amount_toman: int) -> int:
        if isinstance(amount_toman, bool) or not isinstance(amount_toman, int) or amount_toman <= 0:
            raise ValueError("amount_toman must be a positive integer.")
        return amount_toman

    def _post_json(self, endpoint: str, payload: dict[str, Any], *, operation: str) -> dict[str, Any]:
        url = f"{self._api_base()}/{endpoint}"
        body_bytes = json.dumps(payload).encode("utf-8")
        req = urllib.request.Request(
            url,
            data=body_bytes,
            method="POST",
            headers={
                "Content-Type": "application/json",
                "Accept": "application/json",
            },
        )
        timeout = self._get_timeout()
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                raw_body = resp.read().decode("utf-8", errors="replace")
        except urllib.error.HTTPError as exc:
            err_body = exc.read().decode("utf-8", errors="replace")
            if exc.code < 500:
                try:
                    parsed_err = json.loads(err_body)
                    if isinstance(parsed_err, dict) and ("errors" in parsed_err or "data" in parsed_err):
                        return parsed_err
                except json.JSONDecodeError:
                    pass
            logger.warning("Zarinpal gateway %s HTTP error status=%s", operation, exc.code)
            raise PaymentGatewayError(f"Zarinpal gateway {operation} failed with HTTP {exc.code}.") from exc
        except TimeoutError as exc:
            logger.warning("Zarinpal gateway %s timed out after %ss", operation, timeout)
            raise PaymentGatewayTimeoutError(f"Zarinpal gateway {operation} timed out.") from exc
        except urllib.error.URLError as exc:
            if isinstance(exc.reason, TimeoutError):
                logger.warning("Zarinpal gateway %s timed out after %ss", operation, timeout)
                raise PaymentGatewayTimeoutError(f"Zarinpal gateway {operation} timed out.") from exc
            logger.warning("Zarinpal gateway %s network error: %s", operation, type(exc).__name__)
            raise PaymentGatewayError(f"Zarinpal gateway {operation} network error.") from exc
        except OSError as exc:
            logger.warning("Zarinpal gateway %s transport error: %s", operation, type(exc).__name__)
            raise PaymentGatewayError(f"Zarinpal gateway {operation} transport error.") from exc

        try:
            parsed = json.loads(raw_body)
        except json.JSONDecodeError as exc:
            logger.warning("Zarinpal gateway %s returned invalid JSON", operation)
            raise PaymentGatewayError(f"Zarinpal gateway {operation} returned invalid JSON.") from exc

        if not isinstance(parsed, dict):
            logger.warning("Zarinpal gateway %s returned non-object JSON", operation)
            raise PaymentGatewayError(f"Zarinpal gateway {operation} returned unexpected JSON structure.")
        return parsed

    def initiate(self, request: PaymentInitiateRequest) -> PaymentInitiateResult:
        """Initiate a Zarinpal v4 payment session in IRT (Toman)."""
        merchant_id = self._get_merchant_id()
        amount_toman = self._validate_amount_toman(request.amount_toman)

        payload: dict[str, Any] = {
            "merchant_id": merchant_id,
            "amount": amount_toman,
            "currency": "IRT",
            "callback_url": request.callback_url,
            "description": request.description or f"Miz Ban payment #{request.order_id}",
        }
        metadata: dict[str, str] = {}
        if request.customer_phone:
            metadata["mobile"] = request.customer_phone
        if request.customer_email:
            metadata["email"] = request.customer_email
        if request.order_id:
            metadata["order_id"] = str(request.order_id)
        if metadata:
            payload["metadata"] = metadata

        response = self._post_json("request.json", payload, operation="initiate")
        data = response.get("data")
        if isinstance(data, dict) and data.get("code") == 100:
            authority = str(data.get("authority") or "").strip()
            if not authority:
                return PaymentInitiateResult(
                    success=False,
                    authority="",
                    redirect_url="",
                    raw_status="100",
                    error_message="Zarinpal gateway returned code 100 without an authority token.",
                )
            return PaymentInitiateResult(
                success=True,
                authority=authority,
                redirect_url=f"{self._startpay_base()}/{authority}",
                raw_status="100",
                error_message="",
            )

        err_code, err_msg = _extract_zarinpal_error(response)
        logger.warning("Zarinpal initiate rejected with code=%s", err_code or "unknown")
        return PaymentInitiateResult(
            success=False,
            authority="",
            redirect_url="",
            raw_status=err_code,
            error_message=err_msg,
        )

    def verify(self, request: PaymentVerifyRequest) -> PaymentVerifyResult:
        """Verify a Zarinpal v4 transaction server-to-server using stored amount_toman."""
        merchant_id = self._get_merchant_id()
        amount_toman = self._validate_amount_toman(request.amount_toman)
        authority = str(request.authority or "").strip()
        if not authority:
            return PaymentVerifyResult(
                success=False,
                status="FAILED",
                raw_status="",
                error_message="Missing payment authority.",
            )

        payload = {
            "merchant_id": merchant_id,
            "amount": amount_toman,
            "authority": authority,
        }
        response = self._post_json("verify.json", payload, operation="verify")
        data = response.get("data")
        if isinstance(data, dict):
            code = data.get("code")
            if code in (100, 101):
                tracking_code = str(data.get("ref_id") or "").strip()
                card_pan_masked = _mask_card_pan(data.get("card_pan"))
                return PaymentVerifyResult(
                    success=True,
                    status="SUCCESS" if code == 100 else "ALREADY_VERIFIED",
                    tracking_code=tracking_code,
                    card_pan_masked=card_pan_masked,
                    amount_toman=amount_toman,
                    raw_status=str(code),
                    error_message="",
                )

        err_code, err_msg = _extract_zarinpal_error(response)
        logger.warning("Zarinpal verify rejected with code=%s", err_code or "unknown")
        return PaymentVerifyResult(
            success=False,
            status="FAILED",
            raw_status=err_code,
            error_message=err_msg,
        )

    def get_status(self, authority: str) -> PaymentStatusResult:
        """Query transaction status from Zarinpal v4 inquiry endpoint."""
        merchant_id = self._get_merchant_id()
        response = self._post_json(
            "inquiry.json",
            {"merchant_id": merchant_id, "authority": str(authority or "").strip()},
            operation="inquiry",
        )
        data = response.get("data")
        if isinstance(data, dict) and data.get("code") == 100:
            return PaymentStatusResult(status=str(data.get("status") or "UNKNOWN"))
        return PaymentStatusResult(status="UNKNOWN")

    def extract_reference(self, callback_params: dict[str, Any]) -> str:
        """Extract Zarinpal Authority token from incoming callback parameters."""
        for key in ("Authority", "authority", "provider_reference", "reference"):
            val = callback_params.get(key)
            if val is not None and str(val).strip():
                return str(val).strip()
        return ""


_GATEWAY_REGISTRY: dict[str, type[PaymentGatewayAdapter]] = {
    "sandbox": SandboxGatewayAdapter,
    "zarinpal": ZarinpalGatewayAdapter,
}

_GATEWAY_INSTANCES: dict[str, PaymentGatewayAdapter] = {}


def register_gateway(name: str, adapter_cls: type[PaymentGatewayAdapter]) -> None:
    """Register a new payment gateway adapter class by provider name."""
    _GATEWAY_REGISTRY[name.lower()] = adapter_cls


def get_gateway(provider_name: str | None = None) -> PaymentGatewayAdapter:
    """Factory function returning the singleton adapter instance for the specified provider."""
    name = (provider_name or str(getattr(settings, "PAYMENT_GATEWAY_PROVIDER", "sandbox") or "sandbox")).lower()
    if name not in _GATEWAY_INSTANCES:
        adapter_cls = _GATEWAY_REGISTRY.get(name)
        if not adapter_cls:
            raise ValueError(
                f"Unknown payment gateway provider '{name}'. Registered providers: {list(_GATEWAY_REGISTRY.keys())}"
            )
        _GATEWAY_INSTANCES[name] = adapter_cls()
    return _GATEWAY_INSTANCES[name]


def reset_sandbox_gateway() -> SandboxGatewayAdapter:
    """Reset sandbox adapter singleton to default mode and clear in-memory state."""
    adapter = get_gateway("sandbox")
    if not isinstance(adapter, SandboxGatewayAdapter):
        raise TypeError(f"Expected SandboxGatewayAdapter for 'sandbox', got {type(adapter).__name__}")
    adapter.reset()
    return adapter
