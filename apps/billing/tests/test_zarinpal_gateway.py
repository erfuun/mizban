"""Mocked unit tests for ZarinpalGatewayAdapter (MIZBAN-53 / T-020 / ARCH-005).

All HTTP traffic is mocked at urllib.request.urlopen — zero live network calls.
"""
from __future__ import annotations

import io
import json
import urllib.error
import urllib.request
from typing import Any
from unittest.mock import patch

import pytest
from django.test import override_settings

from apps.billing.services.gateway import (
    PaymentInitiateRequest,
    PaymentVerifyRequest,
    ZarinpalGatewayAdapter,
    get_gateway,
)
from core.exceptions import PaymentGatewayError, PaymentGatewayTimeoutError


class _FakeHttpResponse:
    """Minimal context-manager HTTP response stub for urllib.request.urlopen."""

    def __init__(self, payload: dict[str, Any] | str, status: int = 200) -> None:
        self.status = status
        raw = payload if isinstance(payload, str) else json.dumps(payload)
        self._body = raw.encode("utf-8")

    def read(self) -> bytes:
        return self._body

    def __enter__(self) -> _FakeHttpResponse:
        return self

    def __exit__(self, exc_type: Any, exc: Any, tb: Any) -> None:
        return None


def _decode_request_body(req: urllib.request.Request) -> dict[str, Any]:
    assert isinstance(req.data, bytes)
    parsed: dict[str, Any] = json.loads(req.data.decode("utf-8"))
    return parsed


def _make_initiate_request(**overrides: Any) -> PaymentInitiateRequest:
    defaults: dict[str, Any] = {
        "amount_toman": 120_000,
        "callback_url": "https://mizban.ir/api/v1/billing/callback/",
        "description": "Table reservation #42",
        "order_id": "42",
        "customer_phone": "09123456789",
    }
    defaults.update(overrides)
    return PaymentInitiateRequest(**defaults)


class TestZarinpalGatewayRegistryAndConfig:
    def test_registry_returns_zarinpal_adapter(self) -> None:
        adapter = get_gateway("zarinpal")
        assert isinstance(adapter, ZarinpalGatewayAdapter)

    @override_settings(ZARINPAL_MERCHANT_ID="")
    def test_missing_merchant_id_raises_gateway_error_on_initiate(self) -> None:
        adapter = ZarinpalGatewayAdapter()
        with pytest.raises(PaymentGatewayError, match="ZARINPAL_MERCHANT_ID"):
            adapter.initiate(_make_initiate_request())

    @override_settings(ZARINPAL_MERCHANT_ID="   ")
    def test_blank_merchant_id_raises_gateway_error_on_verify(self) -> None:
        adapter = ZarinpalGatewayAdapter()
        with pytest.raises(PaymentGatewayError, match="ZARINPAL_MERCHANT_ID"):
            adapter.verify(PaymentVerifyRequest(authority="A00000000000000000000000000000000000", amount_toman=50_000))

    def test_extract_reference_handles_zarinpal_and_generic_keys(self) -> None:
        adapter = ZarinpalGatewayAdapter()
        assert adapter.extract_reference({"Authority": "A000123", "Status": "OK"}) == "A000123"
        assert adapter.extract_reference({"authority": "A000456"}) == "A000456"
        assert adapter.extract_reference({"provider_reference": "A000789"}) == "A000789"
        assert adapter.extract_reference({"Status": "NOK"}) == ""


class TestZarinpalInitiate:
    @override_settings(
        ZARINPAL_MERCHANT_ID="test-merchant-uuid-value",
        ZARINPAL_SANDBOX=True,
        PAYMENT_GATEWAY_TIMEOUT_SECONDS=10.0,
    )
    def test_initiate_success_sandbox(self) -> None:
        captured: dict[str, Any] = {}

        def fake_urlopen(req: urllib.request.Request, timeout: float = 0.0) -> _FakeHttpResponse:
            captured["url"] = req.full_url
            captured["timeout"] = timeout
            captured["body"] = _decode_request_body(req)
            return _FakeHttpResponse(
                {
                    "data": {
                        "code": 100,
                        "message": "Success",
                        "authority": "S00000000000000000000000000000012345",
                    },
                    "errors": [],
                }
            )

        adapter = ZarinpalGatewayAdapter()
        with patch("urllib.request.urlopen", side_effect=fake_urlopen):
            result = adapter.initiate(_make_initiate_request(amount_toman=150_000))

        assert result.success is True
        assert result.authority == "S00000000000000000000000000000012345"
        assert (
            result.redirect_url
            == "https://sandbox.zarinpal.com/pg/StartPay/S00000000000000000000000000000012345"
        )
        assert result.raw_status == "100"
        assert captured["url"] == "https://sandbox.zarinpal.com/pg/v4/payment/request.json"
        assert captured["timeout"] == 10.0
        assert captured["body"]["merchant_id"] == "test-merchant-uuid-value"
        assert captured["body"]["amount"] == 150_000
        assert isinstance(captured["body"]["amount"], int)
        assert captured["body"]["currency"] == "IRT"
        assert captured["body"]["callback_url"] == "https://mizban.ir/api/v1/billing/callback/"
        assert captured["body"]["metadata"]["mobile"] == "09123456789"
        assert captured["body"]["metadata"]["order_id"] == "42"

    @override_settings(
        ZARINPAL_MERCHANT_ID="prod-merchant-uuid-value",
        ZARINPAL_SANDBOX=False,
    )
    def test_initiate_success_production_urls(self) -> None:
        captured: dict[str, Any] = {}

        def fake_urlopen(req: urllib.request.Request, timeout: float = 0.0) -> _FakeHttpResponse:
            captured["url"] = req.full_url
            captured["body"] = _decode_request_body(req)
            return _FakeHttpResponse(
                {
                    "data": {
                        "code": 100,
                        "message": "Success",
                        "authority": "A00000000000000000000000000000099999",
                    },
                    "errors": [],
                }
            )

        adapter = ZarinpalGatewayAdapter()
        with patch("urllib.request.urlopen", side_effect=fake_urlopen):
            result = adapter.initiate(_make_initiate_request(amount_toman=250_000))

        assert result.success is True
        assert captured["url"] == "https://payment.zarinpal.com/pg/v4/payment/request.json"
        assert (
            result.redirect_url
            == "https://payment.zarinpal.com/pg/StartPay/A00000000000000000000000000000099999"
        )
        assert captured["body"]["amount"] == 250_000
        assert captured["body"]["currency"] == "IRT"

    @override_settings(ZARINPAL_MERCHANT_ID="test-merchant-uuid-value", ZARINPAL_SANDBOX=True)
    def test_initiate_rejected_by_zarinpal_error_code(self) -> None:
        adapter = ZarinpalGatewayAdapter()
        error_payload = {
            "data": [],
            "errors": {"code": -9, "message": "Validation error"},
        }
        with patch("urllib.request.urlopen", return_value=_FakeHttpResponse(error_payload)):
            result = adapter.initiate(_make_initiate_request())

        assert result.success is False
        assert result.authority == ""
        assert result.redirect_url == ""
        assert result.raw_status == "-9"
        assert "Validation error" in result.error_message

    @override_settings(ZARINPAL_MERCHANT_ID="test-merchant-uuid-value", ZARINPAL_SANDBOX=True)
    def test_initiate_http_400_structured_zarinpal_error(self) -> None:
        adapter = ZarinpalGatewayAdapter()
        body = json.dumps({"data": [], "errors": {"code": -10, "message": "Invalid terminal"}}).encode("utf-8")
        http_err = urllib.error.HTTPError(
            url="https://sandbox.zarinpal.com/pg/v4/payment/request.json",
            code=400,
            msg="Bad Request",
            hdrs=None,  # type: ignore[arg-type]
            fp=io.BytesIO(body),
        )
        with patch("urllib.request.urlopen", side_effect=http_err):
            result = adapter.initiate(_make_initiate_request())

        assert result.success is False
        assert result.raw_status == "-10"
        assert "Invalid terminal" in result.error_message

    @override_settings(ZARINPAL_MERCHANT_ID="test-merchant-uuid-value", ZARINPAL_SANDBOX=True)
    def test_initiate_http_502_raises_gateway_error(self) -> None:
        adapter = ZarinpalGatewayAdapter()
        http_err = urllib.error.HTTPError(
            url="https://sandbox.zarinpal.com/pg/v4/payment/request.json",
            code=502,
            msg="Bad Gateway",
            hdrs=None,  # type: ignore[arg-type]
            fp=io.BytesIO(b"upstream failure"),
        )
        with patch("urllib.request.urlopen", side_effect=http_err):
            with pytest.raises(PaymentGatewayError, match="HTTP 502"):
                adapter.initiate(_make_initiate_request())

    @override_settings(ZARINPAL_MERCHANT_ID="test-merchant-uuid-value", ZARINPAL_SANDBOX=True)
    def test_initiate_timeout_raises_payment_gateway_timeout_error(self) -> None:
        adapter = ZarinpalGatewayAdapter()
        with patch("urllib.request.urlopen", side_effect=TimeoutError("timed out")):
            with pytest.raises(PaymentGatewayTimeoutError):
                adapter.initiate(_make_initiate_request())

    @override_settings(ZARINPAL_MERCHANT_ID="test-merchant-uuid-value", ZARINPAL_SANDBOX=True)
    def test_initiate_urlerror_wrapping_timeout_raises_timeout_error(self) -> None:
        adapter = ZarinpalGatewayAdapter()
        with patch("urllib.request.urlopen", side_effect=urllib.error.URLError(TimeoutError("read timed out"))):
            with pytest.raises(PaymentGatewayTimeoutError):
                adapter.initiate(_make_initiate_request())

    @override_settings(ZARINPAL_MERCHANT_ID="test-merchant-uuid-value", ZARINPAL_SANDBOX=True)
    def test_initiate_network_error_raises_gateway_error(self) -> None:
        adapter = ZarinpalGatewayAdapter()
        with patch("urllib.request.urlopen", side_effect=urllib.error.URLError("DNS lookup failed")):
            with pytest.raises(PaymentGatewayError, match="network error"):
                adapter.initiate(_make_initiate_request())


class TestZarinpalVerify:
    @override_settings(ZARINPAL_MERCHANT_ID="test-merchant-uuid-value", ZARINPAL_SANDBOX=True)
    def test_verify_success_code_100(self) -> None:
        captured: dict[str, Any] = {}

        def fake_urlopen(req: urllib.request.Request, timeout: float = 0.0) -> _FakeHttpResponse:
            captured["url"] = req.full_url
            captured["body"] = _decode_request_body(req)
            return _FakeHttpResponse(
                {
                    "data": {
                        "code": 100,
                        "message": "Verified",
                        "card_pan": "502229******5995",
                        "ref_id": 987654321,
                    },
                    "errors": [],
                }
            )

        adapter = ZarinpalGatewayAdapter()
        with patch("urllib.request.urlopen", side_effect=fake_urlopen):
            result = adapter.verify(
                PaymentVerifyRequest(
                    authority="S00000000000000000000000000000012345",
                    amount_toman=120_000,
                )
            )

        assert result.success is True
        assert result.status == "SUCCESS"
        assert result.tracking_code == "987654321"
        assert result.card_pan_masked == "502229******5995"
        assert result.amount_toman == 120_000
        assert result.raw_status == "100"
        assert captured["url"] == "https://sandbox.zarinpal.com/pg/v4/payment/verify.json"
        assert captured["body"] == {
            "merchant_id": "test-merchant-uuid-value",
            "amount": 120_000,
            "authority": "S00000000000000000000000000000012345",
        }

    @override_settings(ZARINPAL_MERCHANT_ID="prod-merchant-uuid-value", ZARINPAL_SANDBOX=False)
    def test_verify_already_verified_code_101_is_idempotent(self) -> None:
        adapter = ZarinpalGatewayAdapter()
        response = _FakeHttpResponse(
            {
                "data": {
                    "code": 101,
                    "message": "Verified",
                    "card_pan": "6037991234567890",  # unmasked input must be masked defensively
                    "ref_id": 555666777,
                },
                "errors": [],
            }
        )
        with patch("urllib.request.urlopen", return_value=response):
            result = adapter.verify(
                PaymentVerifyRequest(
                    authority="A00000000000000000000000000000099999",
                    amount_toman=80_000,
                )
            )

        assert result.success is True
        assert result.status == "ALREADY_VERIFIED"
        assert result.tracking_code == "555666777"
        assert result.card_pan_masked == "603799******7890"
        assert result.amount_toman == 80_000
        assert result.raw_status == "101"

    @override_settings(ZARINPAL_MERCHANT_ID="test-merchant-uuid-value", ZARINPAL_SANDBOX=True)
    def test_verify_rejected_amount_or_session_error(self) -> None:
        adapter = ZarinpalGatewayAdapter()
        response = _FakeHttpResponse(
            {
                "data": [],
                "errors": {"code": -50, "message": "Session is not valid, amounts values is not the same."},
            }
        )
        with patch("urllib.request.urlopen", return_value=response):
            result = adapter.verify(
                PaymentVerifyRequest(
                    authority="S00000000000000000000000000000012345",
                    amount_toman=120_000,
                )
            )

        assert result.success is False
        assert result.status == "FAILED"
        assert result.raw_status == "-50"
        assert "amounts values is not the same" in result.error_message

    @override_settings(ZARINPAL_MERCHANT_ID="test-merchant-uuid-value", ZARINPAL_SANDBOX=True)
    def test_verify_timeout_raises_payment_gateway_timeout_error(self) -> None:
        adapter = ZarinpalGatewayAdapter()
        with patch("urllib.request.urlopen", side_effect=TimeoutError("verify timed out")):
            with pytest.raises(PaymentGatewayTimeoutError):
                adapter.verify(
                    PaymentVerifyRequest(
                        authority="S00000000000000000000000000000012345",
                        amount_toman=120_000,
                    )
                )

    @override_settings(ZARINPAL_MERCHANT_ID="test-merchant-uuid-value", ZARINPAL_SANDBOX=True)
    def test_verify_invalid_json_raises_gateway_error(self) -> None:
        adapter = ZarinpalGatewayAdapter()
        with patch("urllib.request.urlopen", return_value=_FakeHttpResponse("not-json")):
            with pytest.raises(PaymentGatewayError, match="invalid JSON"):
                adapter.verify(
                    PaymentVerifyRequest(
                        authority="S00000000000000000000000000000012345",
                        amount_toman=120_000,
                    )
                )
