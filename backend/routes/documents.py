import json
import re
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, File, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from config import GEMINI_MODEL, PROJECT_ROOT
from database import get_db
from models import ConfirmedTransaction, Customer, Document, ExtractedTransaction
from schemas import (
    AppError,
    ConfirmDocumentRequest,
    ExtractedDocument,
    VerifyDocumentRequest,
)
from services.gemini_service import extract_khata_from_image
from services.matching_service import normalize_name, suggest_matches
from services.upload_service import (
    get_stored_image_path,
    make_gemini_image_bytes,
    sanitize_filename,
    save_original_image,
    validate_and_inspect_image,
)
from services.verification_service import parse_amount_to_paise, parse_date, verify_row

router = APIRouter(prefix="/documents", tags=["documents"])

_MEDIA_TYPES = {
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
}


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _stage_extracted_document(
    db: Session,
    doc: Document,
    extracted_doc: ExtractedDocument,
) -> None:
    """Validate, verify, match, and persist ExtractedTransaction staging rows."""
    customers = db.execute(
        select(Customer).where(
            Customer.business_id == doc.business_id,
            Customer.archived_at.is_(None),
        )
    ).scalars().all()

    active_txs = db.execute(
        select(ConfirmedTransaction).where(ConfirmedTransaction.status == "active")
    ).scalars().all()

    # Pre-compute sibling metadata for same-document duplicate detection.
    sibling_rows: list[dict] = []
    row_matches: list[dict] = []
    row_items_list: list[list[dict]] = []

    for idx, row in enumerate(extracted_doc.rows):
        matches = suggest_matches(row.customer_name_raw, customers)
        row_matches.append(matches)
        exact = matches["exact_match"]
        matched_customer_id = exact["id"] if exact else None

        items_with_paise = [
            {
                "description": item.description,
                "amount_text": item.amount_text,
                "amount_paise": parse_amount_to_paise(item.amount_text),
            }
            for item in row.items
        ]
        row_items_list.append(items_with_paise)

        valid_sum = sum(
            item["amount_paise"]
            for item in items_with_paise
            if item["amount_paise"] is not None
        )
        sibling_rows.append(
            {
                "row_index": idx,
                "customer_name": row.customer_name_raw,
                "customer_id": matched_customer_id,
                "entry_date": parse_date(row.entry_date_raw),
                "verified_total_paise": valid_sum,
            }
        )

    now_iso = _now_iso()
    for idx, row in enumerate(extracted_doc.rows):
        exact = row_matches[idx]["exact_match"]
        matched_customer_id = exact["id"] if exact else None
        items_with_paise = row_items_list[idx]

        hist_amounts: list[int] = []
        if matched_customer_id is not None:
            for tx in active_txs:
                if tx.customer_id == matched_customer_id:
                    for tx_item in json.loads(tx.items_json):
                        amt = tx_item.get("amount_paise")
                        if isinstance(amt, int) and amt > 0:
                            hist_amounts.append(amt)

        verification = verify_row(
            customer_name=row.customer_name_raw,
            entry_date_raw=row.entry_date_raw,
            items=items_with_paise,
            written_total_text=row.written_total_text,
            uncertain_fields=row.uncertain_fields,
            is_repayment_like=row.is_repayment_like,
            customer_id=matched_customer_id,
            existing_confirmed_txs=active_txs,
            sibling_rows=sibling_rows,
            row_index=idx,
            historical_item_amounts_paise=hist_amounts,
        )

        staged = ExtractedTransaction(
            document_id=doc.id,
            row_index=idx,
            origin="extracted",
            status="pending",
            customer_name_raw=row.customer_name_raw,
            entry_date_raw=row.entry_date_raw,
            entry_date=verification["entry_date"],
            items_json=json.dumps(items_with_paise),
            written_total_paise=verification["written_total_paise"],
            verified_total_paise=verification["verified_total_paise"],
            uncertain_fields_json=json.dumps(row.uncertain_fields),
            warnings_json=json.dumps(verification["warnings"]),
            original_json=row.model_dump_json(),
            created_at=now_iso,
        )
        db.add(staged)

    doc.status = "pending_review"


def _serialize_document(db: Session, doc: Document) -> dict:
    customers = db.execute(
        select(Customer).where(
            Customer.business_id == doc.business_id,
            Customer.archived_at.is_(None),
        )
    ).scalars().all()

    staged_rows = db.execute(
        select(ExtractedTransaction)
        .where(ExtractedTransaction.document_id == doc.id)
        .order_by(ExtractedTransaction.row_index.asc(), ExtractedTransaction.id.asc())
    ).scalars().all()

    rows_payload: list[dict] = []
    for row in staged_rows:
        original_data = json.loads(row.original_json) if row.original_json else {}
        rows_payload.append(
            {
                "id": row.id,
                "document_id": row.document_id,
                "row_index": row.row_index,
                "origin": row.origin,
                "status": row.status,
                "customer_name_raw": row.customer_name_raw,
                "entry_date_raw": row.entry_date_raw,
                "entry_date": row.entry_date,
                "items": json.loads(row.items_json),
                "written_total_paise": row.written_total_paise,
                "verified_total_paise": row.verified_total_paise,
                "uncertain_fields": json.loads(row.uncertain_fields_json),
                "warnings": json.loads(row.warnings_json),
                "is_repayment_like": bool(original_data.get("is_repayment_like", False)),
                "suggested_matches": suggest_matches(row.customer_name_raw, customers),
                "created_at": row.created_at,
            }
        )

    return {
        "document": {
            "id": doc.id,
            "business_id": doc.business_id,
            "doc_type": doc.doc_type,
            "source": doc.source,
            "is_sample": doc.source == "sample",
            "original_filename": doc.original_filename,
            "status": doc.status,
            "model_name": doc.model_name,
            "error_code": doc.error_code,
            "created_at": doc.created_at,
        },
        "rows": rows_payload,
    }


@router.post("/upload")
async def upload_document(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
):
    """Validate and store an uploaded khata image, extract rows via Gemini, and stage for review."""
    raw_bytes = await file.read()
    ext, _mime = validate_and_inspect_image(raw_bytes)
    stored_filename = save_original_image(raw_bytes, ext)

    doc = Document(
        business_id=1,
        doc_type="khata",
        source="upload",
        stored_filename=stored_filename,
        original_filename=sanitize_filename(file.filename, ext),
        status="extracting",
        model_name=GEMINI_MODEL,
        created_at=_now_iso(),
    )
    db.add(doc)
    db.commit()
    db.refresh(doc)

    try:
        gemini_bytes, gemini_mime = make_gemini_image_bytes(raw_bytes)
        extracted_doc = extract_khata_from_image(gemini_bytes, gemini_mime)
    except AppError as exc:
        doc.status = "extraction_failed"
        doc.error_code = exc.code
        db.commit()
        raise

    _stage_extracted_document(db, doc, extracted_doc)
    db.commit()
    db.refresh(doc)
    return _serialize_document(db, doc)


@router.post("/sample")
def load_sample_document(db: Session = Depends(get_db)):
    """Load the offline demo sample dataset without calling Gemini."""
    sample_json_path = PROJECT_ROOT / "docs" / "sample_fallback.json"
    sample_img_path = PROJECT_ROOT / "docs" / "sample_khata.jpg"

    if not sample_json_path.exists() or not sample_img_path.exists():
        raise AppError(
            status_code=500,
            code="SAMPLE_NOT_FOUND",
            message="Demo sample files are missing from docs/.",
        )

    raw_bytes = sample_img_path.read_bytes()
    ext, _mime = validate_and_inspect_image(raw_bytes)
    stored_filename = save_original_image(raw_bytes, ext)

    extracted_doc = ExtractedDocument.model_validate_json(
        sample_json_path.read_text(encoding="utf-8")
    )

    doc = Document(
        business_id=1,
        doc_type="khata",
        source="sample",
        stored_filename=stored_filename,
        original_filename="sample_khata.jpg",
        status="extracting",
        model_name=None,
        created_at=_now_iso(),
    )
    db.add(doc)
    db.commit()
    db.refresh(doc)

    _stage_extracted_document(db, doc, extracted_doc)
    db.commit()
    db.refresh(doc)
    return _serialize_document(db, doc)


@router.get("/{document_id}")
def get_document(document_id: int, db: Session = Depends(get_db)):
    """Return document metadata, staged rows, warnings, and customer match suggestions."""
    doc = db.get(Document, document_id)
    if doc is None:
        raise AppError(
            status_code=404,
            code="DOCUMENT_NOT_FOUND",
            message=f"Document {document_id} not found.",
        )
    return _serialize_document(db, doc)


@router.get("/{document_id}/image")
def get_document_image(document_id: int, db: Session = Depends(get_db)):
    """Stream the original image by document id."""
    doc = db.get(Document, document_id)
    if doc is None:
        raise AppError(
            status_code=404,
            code="DOCUMENT_NOT_FOUND",
            message=f"Document {document_id} not found.",
        )

    image_path = get_stored_image_path(doc.stored_filename)
    if not image_path.is_file():
        raise AppError(
            status_code=404,
            code="IMAGE_NOT_FOUND",
            message=f"Image for document {document_id} not found.",
        )

    media_type = _MEDIA_TYPES.get(image_path.suffix.lower(), "application/octet-stream")
    return FileResponse(path=str(image_path), media_type=media_type)


_ITEM_INDEX_RE = re.compile(r"items\[(\d+)\]")


def _resolve_edited_items(staged: ExtractedTransaction, edited_items) -> list[dict]:
    if edited_items is None:
        return json.loads(staged.items_json)
    resolved = []
    for item in edited_items:
        paise = (
            item.amount_paise
            if item.amount_paise is not None
            else parse_amount_to_paise(item.amount_text)
        )
        resolved.append(
            {
                "description": item.description,
                "amount_text": item.amount_text,
                "amount_paise": paise,
            }
        )
    return resolved


def _resolve_written_total(
    staged: ExtractedTransaction,
    edited_written_total_paise: int | None,
    edited_written_total_text: str | None,
) -> tuple[int | None, str | None]:
    if edited_written_total_paise is not None:
        return edited_written_total_paise, None
    if edited_written_total_text is not None:
        trimmed = edited_written_total_text.strip()
        return (None, None) if not trimmed else (None, trimmed)
    return staged.written_total_paise, None


def _remaining_uncertain_fields(
    staged: ExtractedTransaction,
    final_customer_name: str | None,
    final_date_input: str | None,
    final_items: list[dict],
    final_written_paise: int | None,
) -> list[str]:
    """Return only uncertain_fields that have NOT been edited or deleted."""
    raw_uncertain = json.loads(staged.uncertain_fields_json) if staged.uncertain_fields_json else []
    if not raw_uncertain:
        return []

    original_items = json.loads(staged.items_json) if staged.items_json else []
    orig_name = (staged.customer_name_raw or "").strip()
    orig_date = (staged.entry_date or staged.entry_date_raw or "").strip()

    remaining: list[str] = []
    for path in raw_uncertain:
        if "customer_name" in path:
            if (final_customer_name or "").strip() == orig_name:
                remaining.append(path)
            continue

        if "entry_date" in path:
            if (final_date_input or "").strip() == orig_date:
                remaining.append(path)
            continue

        if "written_total" in path:
            if final_written_paise == staged.written_total_paise:
                remaining.append(path)
            continue

        match = _ITEM_INDEX_RE.search(path)
        if match:
            idx = int(match.group(1))
            if idx >= len(final_items) or idx >= len(original_items):
                continue
            orig_item = original_items[idx]
            curr_item = final_items[idx]
            if (
                (curr_item.get("description") or "").strip()
                == (orig_item.get("description") or "").strip()
                and curr_item.get("amount_paise") == orig_item.get("amount_paise")
            ):
                remaining.append(path)
            continue

        remaining.append(path)

    return remaining


@router.post("/{document_id}/verify")
def verify_document_draft(
    document_id: int,
    payload: VerifyDocumentRequest,
    db: Session = Depends(get_db),
):
    """Statelessly re-run verification on edited review rows without writing to the DB."""
    doc = db.get(Document, document_id)
    if doc is None:
        raise AppError(
            status_code=404,
            code="DOCUMENT_NOT_FOUND",
            message=f"Document {document_id} not found.",
        )

    staged_map = {
        row.id: row
        for row in db.execute(
            select(ExtractedTransaction).where(
                ExtractedTransaction.document_id == doc.id
            )
        )
        .scalars()
        .all()
    }
    active_txs = db.execute(
        select(ConfirmedTransaction).where(ConfirmedTransaction.status == "active")
    ).scalars().all()

    sibling_rows: list[dict] = []
    prepared: list[dict] = []
    for row_in in payload.rows:
        staged = staged_map.get(row_in.extracted_transaction_id)
        if staged is None:
            continue
        if row_in.action == "reject":
            prepared.append({"row_in": row_in, "staged": staged, "rejected": True})
            continue

        final_name = (
            row_in.edited_customer_name
            if row_in.edited_customer_name is not None
            else staged.customer_name_raw
        )
        final_date = (
            row_in.edited_date
            if row_in.edited_date is not None
            else (staged.entry_date or staged.entry_date_raw)
        )
        final_items = _resolve_edited_items(staged, row_in.edited_items)
        written_paise, written_text = _resolve_written_total(
            staged, row_in.edited_written_total_paise, row_in.edited_written_total_text
        )
        resolved_written_paise = (
            written_paise
            if written_paise is not None
            else (parse_amount_to_paise(written_text) if written_text else None)
        )
        remaining_uncertain = _remaining_uncertain_fields(
            staged, final_name, final_date, final_items, resolved_written_paise
        )
        valid_sum = sum(
            it["amount_paise"]
            for it in final_items
            if isinstance(it.get("amount_paise"), int) and it["amount_paise"] > 0
        )
        sibling_rows.append(
            {
                "row_index": staged.row_index,
                "customer_name": final_name,
                "customer_id": row_in.customer_id,
                "entry_date": parse_date(final_date),
                "verified_total_paise": valid_sum,
            }
        )
        prepared.append(
            {
                "row_in": row_in,
                "staged": staged,
                "rejected": False,
                "final_name": final_name,
                "final_date": final_date,
                "final_items": final_items,
                "written_paise": written_paise,
                "written_text": written_text,
                "remaining_uncertain": remaining_uncertain,
            }
        )

    results: list[dict] = []
    for entry in prepared:
        staged = entry["staged"]
        row_in = entry["row_in"]
        if entry["rejected"]:
            results.append(
                {
                    "extracted_transaction_id": staged.id,
                    "verified_total_paise": 0,
                    "written_total_paise": staged.written_total_paise,
                    "entry_date": staged.entry_date,
                    "warnings": [],
                    "uncertain_fields": [],
                }
            )
            continue

        hist_amounts: list[int] = []
        if row_in.customer_id is not None:
            for tx in active_txs:
                if tx.customer_id == row_in.customer_id:
                    for tx_item in json.loads(tx.items_json):
                        amt = tx_item.get("amount_paise")
                        if isinstance(amt, int) and amt > 0:
                            hist_amounts.append(amt)

        verification = verify_row(
            customer_name=entry["final_name"],
            entry_date=entry["final_date"],
            items=entry["final_items"],
            written_total_paise=entry["written_paise"],
            written_total_text=entry["written_text"],
            uncertain_fields=entry["remaining_uncertain"],
            customer_id=row_in.customer_id,
            existing_confirmed_txs=active_txs,
            sibling_rows=sibling_rows,
            row_index=staged.row_index,
            historical_item_amounts_paise=hist_amounts,
        )
        results.append(
            {
                "extracted_transaction_id": staged.id,
                "verified_total_paise": verification["verified_total_paise"],
                "written_total_paise": verification["written_total_paise"],
                "entry_date": verification["entry_date"],
                "warnings": verification["warnings"],
                "uncertain_fields": entry["remaining_uncertain"],
            }
        )

    return {"rows": results}


@router.post("/{document_id}/confirm")
def confirm_document(
    document_id: int,
    payload: ConfirmDocumentRequest,
    db: Session = Depends(get_db),
):
    """Re-verify and atomically confirm or reject staged rows for a document."""
    doc = db.get(Document, document_id)
    if doc is None:
        raise AppError(
            status_code=404,
            code="DOCUMENT_NOT_FOUND",
            message=f"Document {document_id} not found.",
        )

    if doc.status == "confirmed":
        raise AppError(
            status_code=409,
            code="ALREADY_CONFIRMED",
            message=f"Document {document_id} has already been confirmed.",
        )

    if doc.status != "pending_review":
        raise AppError(
            status_code=422,
            code="VALIDATION_ERROR",
            message=f"Document {document_id} is in status '{doc.status}' and cannot be confirmed.",
        )

    seen_ids: set[int] = set()
    for row_action in payload.rows:
        if row_action.extracted_transaction_id in seen_ids:
            raise AppError(
                status_code=422,
                code="VALIDATION_ERROR",
                message=f"Duplicate extracted_transaction_id {row_action.extracted_transaction_id} in request.",
            )
        seen_ids.add(row_action.extracted_transaction_id)

    now_iso = _now_iso()
    try:
        active_txs = db.execute(
            select(ConfirmedTransaction).where(ConfirmedTransaction.status == "active")
        ).scalars().all()

        for row_action in payload.rows:
            staged = db.execute(
                select(ExtractedTransaction).where(
                    ExtractedTransaction.id == row_action.extracted_transaction_id,
                    ExtractedTransaction.document_id == doc.id,
                )
            ).scalar_one_or_none()

            if staged is None:
                raise AppError(
                    status_code=422,
                    code="VALIDATION_ERROR",
                    message=f"Staged row {row_action.extracted_transaction_id} does not belong to document {document_id}.",
                )

            if staged.status == "confirmed":
                raise AppError(
                    status_code=409,
                    code="ALREADY_CONFIRMED",
                    message=f"Row {staged.id} is already confirmed.",
                )

            if staged.status != "pending":
                raise AppError(
                    status_code=422,
                    code="VALIDATION_ERROR",
                    message=f"Row {staged.id} is in status '{staged.status}' and cannot be processed.",
                )

            if row_action.action == "reject":
                staged.status = "rejected"
                continue

            # action == "approve"
            final_customer_name = (
                row_action.edited_customer_name
                if row_action.edited_customer_name is not None
                else staged.customer_name_raw
            )
            final_date_input = (
                row_action.edited_date
                if row_action.edited_date is not None
                else (staged.entry_date or staged.entry_date_raw)
            )

            if row_action.edited_items is not None:
                if len(row_action.edited_items) == 0:
                    raise AppError(
                        status_code=422,
                        code="VALIDATION_ERROR",
                        message=f"Row {staged.id} must have at least one item to be approved.",
                    )
                final_items_raw = _resolve_edited_items(staged, row_action.edited_items)
            else:
                final_items_raw = json.loads(staged.items_json)

            if not final_items_raw:
                raise AppError(
                    status_code=422,
                    code="VALIDATION_ERROR",
                    message=f"Row {staged.id} must have at least one item to be approved.",
                )

            written_paise_arg, written_text_arg = _resolve_written_total(
                staged,
                row_action.edited_written_total_paise,
                row_action.edited_written_total_text,
            )

            # Resolve or create customer explicitly (never auto-merge).
            if row_action.customer_id is not None:
                customer = db.execute(
                    select(Customer).where(
                        Customer.id == row_action.customer_id,
                        Customer.business_id == doc.business_id,
                    )
                ).scalar_one_or_none()
                if customer is None:
                    raise AppError(
                        status_code=404,
                        code="CUSTOMER_NOT_FOUND",
                        message=f"Customer {row_action.customer_id} not found.",
                    )
            elif row_action.create_customer:
                if not final_customer_name or not final_customer_name.strip():
                    raise AppError(
                        status_code=422,
                        code="VALIDATION_ERROR",
                        message="Customer name is required to create a new customer.",
                    )
                norm_name = normalize_name(final_customer_name)
                if not norm_name:
                    raise AppError(
                        status_code=422,
                        code="VALIDATION_ERROR",
                        message="Customer name is invalid.",
                    )
                existing_customer = db.execute(
                    select(Customer).where(
                        Customer.business_id == doc.business_id,
                        Customer.normalized_name == norm_name,
                    )
                ).scalar_one_or_none()
                if existing_customer is not None:
                    raise AppError(
                        status_code=409,
                        code="CUSTOMER_EXISTS",
                        message=f"Customer '{existing_customer.name}' already exists.",
                    )
                customer = Customer(
                    business_id=doc.business_id,
                    name=final_customer_name.strip(),
                    normalized_name=norm_name,
                    phone=row_action.customer_phone,
                    opening_balance_paise=row_action.opening_balance_paise,
                    created_at=now_iso,
                )
                db.add(customer)
                db.flush()
            else:
                raise AppError(
                    status_code=422,
                    code="VALIDATION_ERROR",
                    message="Approval requires customer_id or create_customer=True.",
                )

            hist_amounts: list[int] = []
            for tx in active_txs:
                if tx.customer_id == customer.id:
                    for tx_item in json.loads(tx.items_json):
                        amt = tx_item.get("amount_paise")
                        if isinstance(amt, int) and amt > 0:
                            hist_amounts.append(amt)

            resolved_written_paise = (
                written_paise_arg
                if written_paise_arg is not None
                else (parse_amount_to_paise(written_text_arg) if written_text_arg else None)
            )
            remaining_uncertain = _remaining_uncertain_fields(
                staged,
                final_customer_name,
                final_date_input,
                final_items_raw,
                resolved_written_paise,
            )

            verification = verify_row(
                customer_name=customer.name,
                entry_date=final_date_input,
                items=final_items_raw,
                written_total_paise=written_paise_arg,
                written_total_text=written_text_arg,
                uncertain_fields=remaining_uncertain,
                customer_id=customer.id,
                existing_confirmed_txs=active_txs,
                historical_item_amounts_paise=hist_amounts,
            )

            confirmed_date = verification["entry_date"]
            if confirmed_date is None:
                raise AppError(
                    status_code=422,
                    code="VALIDATION_ERROR",
                    message=f"Row {staged.id} requires a valid non-future date.",
                )

            warning_codes = [w["code"] for w in verification["warnings"]]
            if "INVALID_AMOUNT" in warning_codes:
                raise AppError(
                    status_code=422,
                    code="VALIDATION_ERROR",
                    message=f"Row {staged.id} contains invalid item amounts.",
                )

            confirmed_total_paise = verification["verified_total_paise"]
            if confirmed_total_paise <= 0:
                raise AppError(
                    status_code=422,
                    code="VALIDATION_ERROR",
                    message=f"Row {staged.id} confirmed total must be greater than 0 paise.",
                )

            ack_set = set(row_action.acknowledged_warnings)
            unacknowledged = [c for c in warning_codes if c not in ack_set]
            if unacknowledged:
                raise AppError(
                    status_code=422,
                    code="VALIDATION_ERROR",
                    message=f"Unacknowledged warnings for row {staged.id}: {', '.join(unacknowledged)}.",
                )

            original_items = json.loads(staged.items_json)
            changed_fields: list[str] = []
            if (
                row_action.edited_customer_name is not None
                and row_action.edited_customer_name.strip() != (staged.customer_name_raw or "").strip()
            ):
                changed_fields.append("customer_name")
            if row_action.edited_date is not None and confirmed_date != staged.entry_date:
                changed_fields.append("date")
            if (
                verification["written_total_paise"] != staged.written_total_paise
            ):
                changed_fields.append("written_total")
            if row_action.edited_items is not None and final_items_raw != original_items:
                changed_fields.append("items")

            was_edited = int(bool(changed_fields))

            audit_parts = [f"confirmed_total_paise={confirmed_total_paise}"]
            if verification["written_total_paise"] is not None:
                audit_parts.append(f"written_total_paise={verification['written_total_paise']}")
            if row_action.acknowledged_warnings:
                audit_parts.append(f"acknowledged={','.join(row_action.acknowledged_warnings)}")
            if changed_fields:
                audit_parts.append(f"edited_fields={','.join(changed_fields)}")
            if row_action.audit_note:
                audit_parts.append(row_action.audit_note.strip())
            audit_note = "; ".join(audit_parts)

            confirmed_items = [
                {
                    "description": item.get("description"),
                    "amount_paise": (
                        item.get("amount_paise")
                        if item.get("amount_paise") is not None
                        else parse_amount_to_paise(item.get("amount_text"))
                    ),
                }
                for item in final_items_raw
            ]

            staged.status = "confirmed"
            staged.entry_date = confirmed_date
            staged.items_json = json.dumps(final_items_raw)
            staged.written_total_paise = verification["written_total_paise"]
            staged.verified_total_paise = confirmed_total_paise

            confirmed_tx = ConfirmedTransaction(
                extracted_transaction_id=staged.id,
                document_id=doc.id,
                customer_id=customer.id,
                transaction_date=confirmed_date,
                items_json=json.dumps(confirmed_items),
                written_total_paise=verification["written_total_paise"],
                confirmed_total_paise=confirmed_total_paise,
                audit_note=audit_note,
                was_edited=was_edited,
                status="active",
                created_at=now_iso,
            )
            db.add(confirmed_tx)
            db.flush()
            active_txs.append(confirmed_tx)

        doc.status = "confirmed"
        db.commit()
    except Exception:
        db.rollback()
        raise

    db.refresh(doc)
    return _serialize_document(db, doc)
