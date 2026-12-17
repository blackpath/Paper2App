from typing import Optional

from sqlalchemy import (
    CheckConstraint,
    ForeignKey,
    Index,
    Integer,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column

from database import Base


class Business(Base):
    """Single-business configuration seeded at startup."""

    __tablename__ = "businesses"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(Text, nullable=False)
    upi_id: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[str] = mapped_column(Text, nullable=False)


class Customer(Base):
    """Customer credit account with integer-paise opening balance."""

    __tablename__ = "customers"
    __table_args__ = (
        CheckConstraint(
            "opening_balance_paise >= 0",
            name="ck_customers_opening_balance_non_negative",
        ),
        UniqueConstraint(
            "business_id",
            "normalized_name",
            name="uq_customers_business_normalized_name",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    business_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("businesses.id", ondelete="RESTRICT"),
        nullable=False,
    )
    name: Mapped[str] = mapped_column(Text, nullable=False)
    normalized_name: Mapped[str] = mapped_column(Text, nullable=False)
    phone: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    opening_balance_paise: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0
    )
    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    archived_at: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[str] = mapped_column(Text, nullable=False)


class Document(Base):
    """Uploaded or sample khata document metadata."""

    __tablename__ = "documents"
    __table_args__ = (
        CheckConstraint(
            "source IN ('upload', 'sample')",
            name="ck_documents_source",
        ),
        CheckConstraint(
            "status IN ('extracting', 'pending_review', 'confirmed', 'extraction_failed')",
            name="ck_documents_status",
        ),
        Index("ix_documents_business_status", "business_id", "status"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    business_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("businesses.id", ondelete="RESTRICT"),
        nullable=False,
    )
    doc_type: Mapped[str] = mapped_column(Text, nullable=False, default="khata")
    source: Mapped[str] = mapped_column(Text, nullable=False)
    stored_filename: Mapped[str] = mapped_column(Text, nullable=False, unique=True)
    original_filename: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(Text, nullable=False)
    model_name: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    error_code: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[str] = mapped_column(Text, nullable=False)


class ExtractedTransaction(Base):
    """Staging row from Gemini or manual entry; never read by balance calculations."""

    __tablename__ = "extracted_transactions"
    __table_args__ = (
        CheckConstraint(
            "row_index >= 0",
            name="ck_extracted_transactions_row_index",
        ),
        CheckConstraint(
            "origin IN ('extracted', 'manual')",
            name="ck_extracted_transactions_origin",
        ),
        CheckConstraint(
            "status IN ('pending', 'confirmed', 'rejected')",
            name="ck_extracted_transactions_status",
        ),
        CheckConstraint(
            "written_total_paise IS NULL OR written_total_paise >= 0",
            name="ck_extracted_transactions_written_total",
        ),
        CheckConstraint(
            "verified_total_paise IS NULL OR verified_total_paise >= 0",
            name="ck_extracted_transactions_verified_total",
        ),
        Index("ix_extracted_transactions_document_status", "document_id", "status"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    document_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("documents.id", ondelete="RESTRICT"),
        nullable=False,
    )
    row_index: Mapped[int] = mapped_column(Integer, nullable=False)
    origin: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(Text, nullable=False)
    customer_name_raw: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    entry_date_raw: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    entry_date: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    items_json: Mapped[str] = mapped_column(Text, nullable=False)
    written_total_paise: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    verified_total_paise: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    uncertain_fields_json: Mapped[str] = mapped_column(Text, nullable=False, default="[]")
    warnings_json: Mapped[str] = mapped_column(Text, nullable=False, default="[]")
    original_json: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[str] = mapped_column(Text, nullable=False)


class ConfirmedTransaction(Base):
    """Confirmed credit sale ledger entry."""

    __tablename__ = "confirmed_transactions"
    __table_args__ = (
        CheckConstraint(
            "confirmed_total_paise > 0",
            name="ck_confirmed_transactions_total_positive",
        ),
        CheckConstraint(
            "written_total_paise IS NULL OR written_total_paise >= 0",
            name="ck_confirmed_transactions_written_total",
        ),
        CheckConstraint(
            "was_edited IN (0, 1)",
            name="ck_confirmed_transactions_was_edited",
        ),
        CheckConstraint(
            "status IN ('active', 'voided')",
            name="ck_confirmed_transactions_status",
        ),
        CheckConstraint(
            "extracted_transaction_id IS NOT NULL OR corrects_transaction_id IS NOT NULL",
            name="ck_confirmed_transactions_source_or_correction",
        ),
        CheckConstraint(
            "status != 'voided' OR (void_reason IS NOT NULL AND length(trim(void_reason)) > 0 AND voided_at IS NOT NULL)",
            name="ck_confirmed_transactions_void_fields",
        ),
        Index("ix_confirmed_transactions_customer_status", "customer_id", "status"),
        Index("ix_confirmed_transactions_customer_date", "customer_id", "transaction_date"),
        Index("ix_confirmed_transactions_document", "document_id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    extracted_transaction_id: Mapped[Optional[int]] = mapped_column(
        Integer,
        ForeignKey("extracted_transactions.id", ondelete="RESTRICT"),
        nullable=True,
        unique=True,
    )
    document_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("documents.id", ondelete="RESTRICT"),
        nullable=False,
    )
    customer_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("customers.id", ondelete="RESTRICT"),
        nullable=False,
    )
    transaction_date: Mapped[str] = mapped_column(Text, nullable=False)
    items_json: Mapped[str] = mapped_column(Text, nullable=False)
    written_total_paise: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    confirmed_total_paise: Mapped[int] = mapped_column(Integer, nullable=False)
    audit_note: Mapped[str] = mapped_column(Text, nullable=False, default="")
    was_edited: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    status: Mapped[str] = mapped_column(Text, nullable=False, default="active")
    void_reason: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    voided_at: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    corrects_transaction_id: Mapped[Optional[int]] = mapped_column(
        Integer,
        ForeignKey("confirmed_transactions.id", ondelete="RESTRICT"),
        nullable=True,
    )
    created_at: Mapped[str] = mapped_column(Text, nullable=False)


class Payment(Base):
    """Customer payment record in integer paise."""

    __tablename__ = "payments"
    __table_args__ = (
        CheckConstraint(
            "amount_paise > 0",
            name="ck_payments_amount_positive",
        ),
        CheckConstraint(
            "payment_method IN ('cash', 'upi', 'other')",
            name="ck_payments_method",
        ),
        CheckConstraint(
            "status IN ('active', 'voided')",
            name="ck_payments_status",
        ),
        CheckConstraint(
            "status != 'voided' OR (void_reason IS NOT NULL AND length(trim(void_reason)) > 0 AND voided_at IS NOT NULL)",
            name="ck_payments_void_fields",
        ),
        Index("ix_payments_customer_status", "customer_id", "status"),
        Index("ix_payments_business_date", "business_id", "payment_date"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    business_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("businesses.id", ondelete="RESTRICT"),
        nullable=False,
    )
    customer_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("customers.id", ondelete="RESTRICT"),
        nullable=False,
    )
    amount_paise: Mapped[int] = mapped_column(Integer, nullable=False)
    payment_date: Mapped[str] = mapped_column(Text, nullable=False)
    payment_method: Mapped[str] = mapped_column(Text, nullable=False)
    note: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(Text, nullable=False, default="active")
    void_reason: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    voided_at: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    corrects_payment_id: Mapped[Optional[int]] = mapped_column(
        Integer,
        ForeignKey("payments.id", ondelete="RESTRICT"),
        nullable=True,
    )
    created_at: Mapped[str] = mapped_column(Text, nullable=False)
