import io
import re
import uuid
from pathlib import Path

from PIL import Image, ImageOps, UnidentifiedImageError

from config import MAX_UPLOAD_SIZE_MB, UPLOAD_DIR
from schemas import AppError

_ALLOWED_FORMATS: dict[str, tuple[str, str]] = {
    "JPEG": ("jpg", "image/jpeg"),
    "PNG": ("png", "image/png"),
    "WEBP": ("webp", "image/webp"),
}


def sanitize_filename(filename: str | None, fallback_ext: str = "jpg") -> str:
    """Sanitize a user-supplied filename for display only (never used on disk)."""
    if not filename:
        return f"upload.{fallback_ext}"
    base = Path(filename.replace("\\", "/")).name
    cleaned = re.sub(r"[^A-Za-z0-9._ -]", "_", base).strip(" .")
    if not cleaned:
        return f"upload.{fallback_ext}"
    return cleaned[:120]


def validate_and_inspect_image(raw_bytes: bytes) -> tuple[str, str]:
    """Validate file size and actual image format via Pillow.

    Returns (extension, mime_type).
    """
    max_bytes = MAX_UPLOAD_SIZE_MB * 1024 * 1024
    if len(raw_bytes) > max_bytes:
        raise AppError(
            status_code=413,
            code="FILE_TOO_LARGE",
            message=f"File exceeds maximum allowed size of {MAX_UPLOAD_SIZE_MB} MB.",
        )

    if not raw_bytes:
        raise AppError(
            status_code=415,
            code="UNSUPPORTED_FILE_TYPE",
            message="Empty file is not a valid image.",
        )

    try:
        with Image.open(io.BytesIO(raw_bytes)) as img:
            img.verify()
        with Image.open(io.BytesIO(raw_bytes)) as img:
            fmt = (img.format or "").upper()
    except (UnidentifiedImageError, OSError, ValueError) as exc:
        raise AppError(
            status_code=415,
            code="UNSUPPORTED_FILE_TYPE",
            message="Uploaded file is not a valid JPEG, PNG, or WebP image.",
        ) from exc

    if fmt not in _ALLOWED_FORMATS:
        raise AppError(
            status_code=415,
            code="UNSUPPORTED_FILE_TYPE",
            message="Only JPEG, PNG, and WebP images are supported.",
        )

    return _ALLOWED_FORMATS[fmt]


def save_original_image(raw_bytes: bytes, ext: str) -> str:
    """Persist unmodified image bytes under a UUID4 filename in UPLOAD_DIR."""
    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    stored_filename = f"{uuid.uuid4().hex}.{ext}"
    dest = UPLOAD_DIR / stored_filename
    dest.write_bytes(raw_bytes)
    return stored_filename


def make_gemini_image_bytes(raw_bytes: bytes, max_dim: int = 1600) -> tuple[bytes, str]:
    """Return an in-memory downscaled copy (max dimension 1600px) for Gemini."""
    with Image.open(io.BytesIO(raw_bytes)) as img:
        fmt = (img.format or "JPEG").upper()
        transposed = ImageOps.exif_transpose(img)
        if max(transposed.size) > max_dim:
            transposed.thumbnail((max_dim, max_dim), Image.Resampling.LANCZOS)

        buf = io.BytesIO()
        if fmt == "PNG":
            transposed.save(buf, format="PNG", optimize=True)
            return buf.getvalue(), "image/png"
        if fmt == "WEBP":
            transposed.save(buf, format="WEBP", quality=85)
            return buf.getvalue(), "image/webp"

        if transposed.mode not in ("RGB", "L"):
            transposed = transposed.convert("RGB")
        transposed.save(buf, format="JPEG", quality=85)
        return buf.getvalue(), "image/jpeg"


def get_stored_image_path(stored_filename: str) -> Path:
    """Resolve stored image path safely inside UPLOAD_DIR."""
    return (UPLOAD_DIR / Path(stored_filename).name).resolve()
