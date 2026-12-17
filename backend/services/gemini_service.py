import logging
import time

from google import genai
from google.genai import errors as genai_errors
from google.genai import types
from pydantic import ValidationError

from config import GEMINI_API_KEY, GEMINI_MODEL, GEMINI_TIMEOUT_SECONDS
from schemas import AppError, ExtractedDocument

logger = logging.getLogger("paper2app.gemini")

_EXTRACTION_PROMPT = """You are transcribing a handwritten Indian kirana shop khata (credit register) page into structured JSON.

Rules:
1. Transcribe verbatim. NEVER infer, guess, or invent missing values. If an amount, date, or customer name is unreadable or absent, return null.
2. List every uncertain or blurry field path in `uncertain_fields` (for example: "rows[0].items[1].amount", "rows[0].customer_name_raw", "rows[0].entry_date_raw").
3. Return all amounts as written text (for example "₹ 340" or "160"). Never compute or correct totals.
4. `written_total_text` must be the verbatim total written on paper, or null if none is written.
5. If a single date heads the page and clearly applies to entries below it, copy that date string to those rows' `entry_date_raw`.
6. If an entry looks like a repayment (for example "jama", "paid", "received"), set `is_repayment_like` to true.
"""


def _is_timeout_error(exc: Exception) -> bool:
    if isinstance(exc, TimeoutError):
        return True
    if isinstance(exc, genai_errors.APIError) and getattr(exc, "code", None) == 504:
        return True
    name = type(exc).__name__.lower()
    return "timeout" in name


def _map_api_error(exc: Exception) -> AppError:
    if _is_timeout_error(exc):
        return AppError(
            status_code=504,
            code="GEMINI_TIMEOUT",
            message=f"Gemini Vision request timed out after {GEMINI_TIMEOUT_SECONDS}s.",
        )

    if isinstance(exc, genai_errors.APIError):
        status = getattr(exc, "code", None)
        if status == 429 or "RESOURCE_EXHAUSTED" in str(exc).upper():
            return AppError(
                status_code=429,
                code="GEMINI_RATE_LIMITED",
                message="Gemini API rate limit reached. Please retry shortly.",
            )
        if status in (401, 403):
            return AppError(
                status_code=502,
                code="GEMINI_UNAVAILABLE",
                message="Gemini API authentication failed. Check GEMINI_API_KEY.",
            )
        if status == 404:
            return AppError(
                status_code=502,
                code="GEMINI_UNAVAILABLE",
                message=f"Configured Gemini model '{GEMINI_MODEL}' was not found.",
            )
        if status == 503:
            return AppError(
                status_code=502,
                code="GEMINI_UNAVAILABLE",
                message="Gemini Vision model is temporarily overloaded (503 UNAVAILABLE). Please retry or use the offline sample.",
            )

    return AppError(
        status_code=502,
        code="GEMINI_UNAVAILABLE",
        message="Gemini Vision service is currently unavailable.",
    )


def extract_khata_from_image(image_bytes: bytes, mime_type: str) -> ExtractedDocument:
    """Call Gemini Vision once, with one automatic retry on invalid JSON/schema."""
    if not GEMINI_API_KEY:
        raise AppError(
            status_code=502,
            code="GEMINI_UNAVAILABLE",
            message="GEMINI_API_KEY is not configured.",
        )

    client = genai.Client(
        api_key=GEMINI_API_KEY,
        http_options=types.HttpOptions(timeout=GEMINI_TIMEOUT_SECONDS * 1000),
    )

    config = types.GenerateContentConfig(
        temperature=0.1,
        response_mime_type="application/json",
        response_schema=ExtractedDocument,
    )

    contents = [
        types.Part.from_bytes(data=image_bytes, mime_type=mime_type),
        _EXTRACTION_PROMPT,
    ]

    last_validation_error: Exception | None = None
    for attempt in range(1, 3):
        t0 = time.monotonic()
        try:
            response = client.models.generate_content(
                model=GEMINI_MODEL,
                contents=contents,
                config=config,
            )
            elapsed = round(time.monotonic() - t0, 2)
            logger.info("Gemini call succeeded model=%s attempt=%s elapsed_s=%s", GEMINI_MODEL, attempt, elapsed)
        except Exception as exc:
            elapsed = round(time.monotonic() - t0, 2)
            logger.error(
                "Gemini call failed model=%s attempt=%s elapsed_s=%s exc_type=%s code=%s error=%s",
                GEMINI_MODEL,
                attempt,
                elapsed,
                type(exc).__name__,
                getattr(exc, "code", None),
                str(exc)[:300],
            )
            raise _map_api_error(exc) from exc

        raw_text = getattr(response, "text", None)
        if not raw_text:
            last_validation_error = ValueError("Empty response from Gemini.")
            logger.warning("Gemini returned empty text model=%s attempt=%s", GEMINI_MODEL, attempt)
            continue

        try:
            return ExtractedDocument.model_validate_json(raw_text)
        except (ValidationError, ValueError) as exc:
            last_validation_error = exc
            logger.warning(
                "Gemini schema validation failed model=%s attempt=%s exc_type=%s",
                GEMINI_MODEL,
                attempt,
                type(exc).__name__,
            )
            continue

    raise AppError(
        status_code=422,
        code="EXTRACTION_INVALID",
        message=f"Gemini output failed schema validation after retry: {last_validation_error}",
    )
