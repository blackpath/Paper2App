# Paper2App

**Keep writing in your notebook. Paper2App turns a photo of the page into verified, connected digital records.**

Built in 24 hours for **HackNorth: Polar Edition**. AI reads the handwriting, deterministic code audits every paise, and a human confirms before anything touches the ledger.

---

## Live Demo

- **Web App (Frontend):** [https://paper2appd.vercel.app](https://paper2appd.vercel.app)
- **Backend API:** [https://paper2app-9bz6.onrender.com](https://paper2app-9bz6.onrender.com) (`GET /api/health`)
- **Demo Access Code:** `P2A`

> **Note:** The Render free tier sleeps after inactivity, so the first request may take ~30–50 seconds to wake up. This deployment is for sample/demo data only. Do not enter real customer or payment details.

## For Judges: Evaluate in 3 Minutes

1. Open the web app and enter the access code `P2A` when asked.
2. Load the **demo sample** (works with no Gemini call, fully offline in the backend flow). You can also upload your own handwritten khata photo to see live Gemini extraction.
3. On the review screen you will see the original page beside the extracted rows:
   - One row is flagged `MATH_MISMATCH` (written ₹620, calculated ₹680, difference ₹60).
   - One blurry digit is highlighted amber as uncertain.
4. Fix the digit, acknowledge the warning, pick or create the customer, and approve. The customer's balance becomes **₹680**.
5. Record a **₹200** partial payment. Outstanding balance: **₹480**.
6. Open the Action Centre for the ₹480 UPI QR and the pre-filled WhatsApp reminder.

**What to look for:** AI output is only ever a *proposal*. Totals are computed by Python in integer paise (never by the model), nothing reaches the ledger without human approval, and confirmed records are corrected by void-and-replace, never silently edited.

### At a Glance

| Question | Answer |
|----------|--------|
| What does it do? | Photo of a handwritten khata page → verified customer ledger with balances, partial payments, UPI QR and WhatsApp reminders |
| Where is AI used? | Only for vision-to-JSON transcription (Gemini). It never calculates, classifies or approves. |
| How is money handled? | Integer paise everywhere. No floating point in the financial path. |
| How is trust enforced? | Pydantic validation, a deterministic verification engine (re-run on confirm), mandatory human approval, full audit trail |
| What is shipped? | All 12 mandatory MVP features (see [section 3](#3-mvp-scope-and-modules)) |
| What is honest about limits? | See [section 22](#22-known-limitations) |

---

## Table of Contents

1. [The Problem](#1-the-problem)
2. [Our Solution](#2-our-solution)
3. [MVP Scope and Modules](#3-mvp-scope-and-modules)
4. [Demo Scenario](#4-demo-scenario)
5. [System Architecture](#5-system-architecture)
6. [Document Processing Workflow](#6-document-processing-workflow)
7. [Gemini Extraction Contract](#7-gemini-extraction-contract)
8. [Database Design](#8-database-design)
9. [Financial Rules](#9-financial-rules)
10. [Auditability and Corrections](#10-auditability-and-corrections)
11. [Verification Engine](#11-verification-engine)
12. [Customer Matching](#12-customer-matching)
13. [Offline Demo Fallback](#13-offline-demo-fallback)
14. [UPI and WhatsApp](#14-upi-and-whatsapp)
15. [API Reference](#15-api-reference)
16. [Tech Stack](#16-tech-stack)
17. [Project Structure](#17-project-structure)
18. [Running Locally](#18-running-locally)
19. [Deployment (Render + Vercel)](#19-deployment-render--vercel)
20. [Testing and Build Order](#20-testing-and-build-order)
21. [Security and Data Handling](#21-security-and-data-handling)
22. [Known Limitations](#22-known-limitations)
23. [Future Scope](#23-future-scope)
24. [Team and License](#24-team-and-license)

---

## 1. The Problem

Neighbourhood kirana stores and small Indian businesses still run on handwritten notebooks: customer credit registers (khata), payment logs, supplier bills and stock sheets. Paper is fast at a busy counter, but it creates real problems:

- Addition mistakes and extra-zero typos go unnoticed.
- A customer's balance is scattered across many notebook pages.
- Finding an old transaction means flipping through physical pages.
- Most bookkeeping apps ask shopkeepers to abandon paper and type every sale by hand, which is a barrier to adoption.

## 2. Our Solution

The shopkeeper keeps writing in the notebook. Paper2App turns a photo of the page into verified, connected digital records:

1. **AI reads the handwriting.** Gemini Vision converts the photo to structured JSON. It never invents values, and unreadable fields are returned as `null` and marked uncertain.
2. **Code audits every paise.** Deterministic Python does all arithmetic. Gemini-generated totals are never trusted.
3. **A human confirms.** Nothing enters the financial ledger until the shopkeeper reviews, corrects if needed, and approves it.

> AI output is a *proposal*, never a financial record. Human verification and correction are part of the workflow, which is why the goal is minimal manual data entry, not zero.

## 3. MVP Scope and Modules

### Mandatory MVP features (all 12 shipped)

| # | Feature | Module |
|---|---------|--------|
| 1 | Handwritten khata scanning (upload / photograph) | A |
| 2 | Gemini Vision | A |
| 3 | Structured JSON extraction (Pydantic-validated) | A |
| 4 | Mathematical verification | B |
| 5 | Editable human review | C |
| 6 | Customer matching | D |
| 7 | Transaction persistence | E |
| 8 | Running balances | E |
| 9 | Partial payments | E |
| 10 | UPI QR generation | F |
| 11 | WhatsApp reminders | F |
| 12 | Basic dashboard | F |

### Modules

| # | Module | Responsibility |
|---|--------|----------------|
| A | **Paper Intelligence** | Validate and store the original image, extract rows with Gemini Vision, validate with Pydantic, flag uncertain handwriting. |
| B | **Verification Engine** | Deterministic checks that attach warnings to rows. It never changes a value. |
| C | **Editable Human Review** | Original image beside extracted rows, amber highlights on uncertain fields, inline editing, approve/reject per row. Only confirmed rows affect balances. |
| D | **Business Memory** | Customer accounts, name normalization, match suggestions, explicit human confirmation, searchable history. |
| E | **Transaction Management** | SQLite via SQLAlchemy, integer-paise balances, confirmed credit sales, partial payments, voiding with reasons, and `document_id` traceability. |
| F | **Action Centre** | Outstanding balances, UPI QR, WhatsApp click-to-chat reminders, and a basic dashboard. |

Supplier, inventory, analytics, voice, multilingual, staff, multi-branch and advanced accounting features are in [Future Scope](#23-future-scope). Nothing in the table above is deferred.

## 4. Demo Scenario

A 3-minute walkthrough (works fully offline with the sample endpoint, see [section 13](#13-offline-demo-fallback)):

1. Upload a handwritten khata page. One entry has an intentional addition mistake (`340 + 160 + 180` written as `620`) and one blurry digit.
2. Paper2App extracts the rows. The engine flags `MATH_MISMATCH` (written ₹620, calculated ₹680, difference ₹60), and the blurry digit is highlighted amber.
3. The shopkeeper fixes the digit, acknowledges the mismatch, picks the customer (link existing or create new) and approves.
4. The customer's balance becomes **₹680** (opening balance ₹0).
5. The shopkeeper records a **₹200** partial payment. Outstanding balance: **₹480**.
6. The Action Centre shows ₹480 due, a UPI QR for ₹480 and a pre-filled WhatsApp reminder.

## 5. System Architecture

```mermaid
flowchart LR
    UI["React + Vite + Tailwind UI"] -->|"Image / JSON"| API["FastAPI Backend"]
    API -->|"Safe-named original"| FS["uploads/ storage (not publicly served)"]
    API -->|"Downscaled copy + schema prompt"| GEM["Gemini Vision API"]
    GEM -->|"Raw JSON, nulls, uncertain_fields"| VER["Pydantic + Deterministic Verification Engine"]
    VER -->|"Staged rows + warnings"| UI
    UI -->|"Human-reviewed rows + decisions"| API
    API -->|"SQLAlchemy ORM (integer paise)"| DB[("SQLite database")]
    API -->|"Base64 PNG"| QR["Python qrcode (UPI URI)"]
```

One frontend, one backend, one database, no microservices. The original image is returned to the UI only through `GET /api/documents/{id}/image`; the `uploads/` folder is never mounted as a public static directory.

## 6. Document Processing Workflow

```mermaid
sequenceDiagram
    participant U as Shopkeeper
    participant F as React Frontend
    participant B as FastAPI Backend
    participant G as Gemini Vision
    participant D as SQLite (SQLAlchemy)

    U->>F: Upload handwritten khata photo
    F->>B: POST /api/documents/upload
    B->>B: Validate type, size and image; save original with safe name
    B->>G: Image + strict schema prompt
    G-->>B: JSON (nulls + uncertain_fields)
    B->>B: Pydantic validation, parse amounts to paise, deterministic audit
    B->>D: Document + ExtractedTransactions (status = pending)
    B-->>F: Staged rows, warnings, suggested customer matches
    U->>F: Fix fields, acknowledge warnings, choose customer, approve or reject rows
    F->>B: POST /api/documents/{id}/confirm
    B->>B: Re-run verification on submitted values (client totals are never trusted)
    B->>D: One DB transaction: ConfirmedTransactions + row status = confirmed
    B-->>F: Updated customer outstanding balance
```

If extraction fails, the document is kept with `status = extraction_failed`. The shopkeeper can retry or add rows manually (see [section 15](#15-api-reference)).

### Customer balance flow

```mermaid
flowchart TD
    O["Opening balance"] --> B["Outstanding balance"]
    A["Confirmed credit sale (+₹680)"] --> B
    C["Payment received (−₹200)"] --> B
    B --> D{"Outstanding > 0?"}
    D -->|Yes| E["Show in Action Centre"]
    E --> F["Generate convenience UPI QR"]
    E --> G["Open pre-filled WhatsApp reminder"]
    D -->|No| H["Settled (₹0 due)"]
```

## 7. Gemini Extraction Contract

Gemini is used **only** for vision-to-JSON transcription. It does not calculate, classify financial risk, or approve anything.

### Rules for the prompt and parsing

1. **Transcribe, never infer.** If an amount, date or customer name is unreadable or absent, return `null`.
2. Every uncertain value is listed in `uncertain_fields` (for example `rows[2].items[1].amount`).
3. Amounts are returned **as written text** (for example `"₹ 340"`). Python parses them into integer paise. Floating-point is never used. Text that cannot be parsed unambiguously becomes `null` + uncertain.
4. `written_total` is a verbatim transcription of the total written on paper. It is for comparison only.
5. **Gemini-computed totals are ignored.** `verified_total_paise` is always computed by Python from item amounts.
6. Only **credit entries** (items sold on credit) are imported. Entries that look like repayments (for example "jama", "paid") are returned with a flag and excluded from import. Payments are recorded through the payment form. See [Known Limitations](#22-known-limitations).
7. Use a low temperature and JSON-schema constrained output.
8. Validate every response with Pydantic (`ExtractedDocument`). The model's output is treated as untrusted input.

### Extracted row fields

| Field | Type | Rule |
|-------|------|------|
| `customer_name_raw` | string or null | As written. `null` if unreadable. |
| `entry_date_raw` | string or null | As written (for example `12/03`). If a single date heads the page and clearly applies to the entries below, copy it to those rows. |
| `items[]` | list of `{description, amount_text}` | `description` may be null. `amount_text` null if unreadable. |
| `written_total_text` | string or null | Verbatim total from paper. |
| `uncertain_fields` | list of field paths | Required for every low-confidence value. |
| `is_repayment_like` | boolean | If true, the row is excluded from import and warned. |

Dates are parsed by Python as `DD/MM[/YY|YYYY]`. Missing or ambiguous dates (for example no year) become `null` + warning. The shopkeeper must fill them in.

### Failure handling

| Situation | Behaviour |
|-----------|-----------|
| Invalid JSON or schema mismatch | One automatic retry, then `422 EXTRACTION_INVALID`. |
| Timeout (default 60 s, configurable via `GEMINI_TIMEOUT_SECONDS`) | `504 GEMINI_TIMEOUT`. |
| Rate limit | `429 GEMINI_RATE_LIMITED`, with the retry delay if the API supplies one. |
| Other API or network failure | `502 GEMINI_UNAVAILABLE`. |

In every failure case the original image and a `documents` row (`extraction_failed`) are kept, and the user can retry, add rows manually, or load the demo sample.

### Model and SDK status (checked 17 Dec 2026)

**Verified from Google's documentation:**

- SDK: `google-genai` (`from google import genai`) is the current Python SDK in Google's docs.
- `gemini-3.8-flash` is documented as accepting image input and supporting structured output. Google's deprecations page recommends **3.5 Flash-Lite or 3.8 Flash** for new projects.
- Google's documentation now promotes the Interactions API, and the structured-output page labels the Generate Content API "(Legacy)". `generate_content` is still documented with current examples.

**Not verified or conflicting:**

- `gemini-2.5-flash` (named in earlier drafts): the Google deprecations snapshots we found disagree (one lists a shutdown no earlier than 16 Oct 2026, a newer one lists no shutdown date). Do not rely on it.
- Free-tier availability, quotas and pricing for `gemini-3.8-flash`.
- Handwriting accuracy on real khata pages (English, Hindi, Tamil, mixed scripts).

**Decision:** default to `gemini-3.5-flash-lite`, configured via `GEMINI_MODEL` so it can be swapped without code changes (`gemini-3.8-flash` returned `503`/`504` overload/deadline errors on our key, and `gemini-2.5-flash` returned `404` not found). All Gemini calls live inside `services/gemini_service.py`, so a move to the Interactions API is a one-file change.

Sources: <https://ai.google.dev/gemini-api/docs/deprecations> · <https://ai.google.dev/gemini-api/docs/models/gemini-3.8-flash>

## 8. Database Design

Six tables. All money is **integer paise** (₹150.50 = `15050`). Dates are stored as `YYYY-MM-DD` text and timestamps as UTC ISO text. SQLite foreign keys are enabled on every connection (`PRAGMA foreign_keys = ON`). Confirmed ledger rows are never deleted; `DELETE /api/customers/{id}` hard-deletes only empty accounts and archives accounts with history (`archived_at`) when `?force=true`. All foreign keys use `RESTRICT`.

```mermaid
erDiagram
    businesses ||--o{ customers : owns
    businesses ||--o{ documents : uploads
    businesses ||--o{ payments : records
    documents ||--o{ extracted_transactions : stages
    documents ||--o{ confirmed_transactions : "source of"
    extracted_transactions ||--o| confirmed_transactions : "confirmed as"
    customers ||--o{ confirmed_transactions : owes
    customers ||--o{ payments : pays
    confirmed_transactions ||--o| confirmed_transactions : corrects

    businesses {
        int id PK
        text name
        text upi_id
        text created_at
    }
    customers {
        int id PK
        int business_id FK
        text name
        text normalized_name
        text phone
        int opening_balance_paise
        text notes
        text archived_at
        text created_at
    }
    documents {
        int id PK
        int business_id FK
        text doc_type
        text source
        text stored_filename UK
        text original_filename
        text status
        text model_name
        text error_code
        text created_at
    }
    extracted_transactions {
        int id PK
        int document_id FK
        int row_index
        text origin
        text status
        text customer_name_raw
        text entry_date_raw
        text entry_date
        text items_json
        int written_total_paise
        int verified_total_paise
        text uncertain_fields_json
        text warnings_json
        text original_json
        text created_at
    }
    confirmed_transactions {
        int id PK
        int extracted_transaction_id FK
        int document_id FK
        int customer_id FK
        text transaction_date
        text items_json
        int written_total_paise
        int confirmed_total_paise
        text audit_note
        int was_edited
        text status
        text void_reason
        text voided_at
        int corrects_transaction_id FK
        text created_at
    }
    payments {
        int id PK
        int business_id FK
        int customer_id FK
        int amount_paise
        text payment_date
        text payment_method
        text note
        text status
        text void_reason
        text voided_at
        int corrects_payment_id FK
        text created_at
    }
```

### Table details

**businesses**: one row (id 1) seeded on first startup from `SHOP_NAME` and `SHOP_UPI_ID`. The MVP is single-business and has no per-user login.

**customers**

| Column | Rule |
|--------|------|
| `business_id` | FK → businesses, NOT NULL |
| `name` | As displayed. |
| `normalized_name` | Output of the normalization function ([section 12](#12-customer-matching)), NOT NULL |
| `phone` | Nullable. Stored as 12 digits `91XXXXXXXXXX` after validation. |
| `opening_balance_paise` | Integer, `>= 0`, default 0. Editable only while the customer has no active transactions or payments (`409 OPENING_BALANCE_LOCKED` otherwise). |
| `notes` | Nullable text note. |
| `archived_at` | Nullable UTC ISO timestamp. Archived customers are hidden from lists, search, dashboard, Action Centre, and match suggestions, while ledger history stays in the DB. |
| `created_at` | NOT NULL |
| Constraints | **UNIQUE (`business_id`, `normalized_name`)**. If two real customers share a name, the shopkeeper adds a qualifier to the name (for example "Ramesh – Gandhi St"). |

**documents**

| Column | Rule |
|--------|------|
| `source` | `upload` or `sample`. Sample documents are always labelled as demo data. |
| `stored_filename` | Server-generated `<uuid4>.<ext>`, UNIQUE. The user-supplied filename is never used on disk. |
| `original_filename` | Sanitized, display only. |
| `status` | `extracting`, `pending_review`, `confirmed`, `extraction_failed` |
| `model_name` | Gemini model used. `NULL` for sample documents. |
| Index | (`business_id`, `status`) |

**extracted_transactions** (staging only, **never read by balance calculations**)

| Column | Rule |
|--------|------|
| `origin` | `extracted` (from Gemini or sample) or `manual` (added by the shopkeeper on the review screen) |
| `status` | `pending`, `confirmed`, `rejected` |
| `items_json` | Current staged items `[{description, amount_paise}]`, editable during review |
| `original_json` | Immutable snapshot of the validated extraction for this row. `NULL` for manual rows. |
| `written_total_paise` / `verified_total_paise` | Written (from paper) vs. Python-calculated |
| Index | (`document_id`, `status`) |

**confirmed_transactions** (the financial ledger of credit sales)

| Column | Rule |
|--------|------|
| `extracted_transaction_id` | **UNIQUE**. This is what prevents confirming the same extracted row twice. Nullable only for correction rows (`corrects_transaction_id` set). |
| `document_id` | FK, NOT NULL. Every transaction traces to its source document. |
| `customer_id` | FK, NOT NULL |
| `transaction_date` | NOT NULL, not in the future |
| `items_json` | Final confirmed items |
| `written_total_paise` | Snapshot of what the paper said (nullable) |
| `confirmed_total_paise` | `> 0`. Always equals the sum of confirmed items, computed server-side. |
| `audit_note` | Auto-generated text: warnings acknowledged, written vs. calculated totals, fields edited |
| `was_edited` | 1 if any value differs from the extracted original |
| `status` | `active` or `voided` |
| `void_reason`, `voided_at` | Required when voided |
| `corrects_transaction_id` | Self-FK, set when this row replaces a voided one |
| Indexes | (`customer_id`, `status`), (`customer_id`, `transaction_date`), (`document_id`) |

**payments**

| Column | Rule |
|--------|------|
| `business_id`, `customer_id` | FKs, NOT NULL |
| `amount_paise` | Integer `> 0` |
| `payment_date` | NOT NULL, not in the future |
| `payment_method` | `cash`, `upi` or `other` |
| `note` | Optional |
| `status`, `void_reason`, `voided_at` | Same voiding rules as transactions |
| `corrects_payment_id` | Self-FK, set when this row replaces a voided payment |
| Indexes | (`customer_id`, `status`), (`business_id`, `payment_date`) |

Enum values and the `> 0` / `>= 0` rules are enforced with database CHECK constraints as well as Pydantic validation.

## 9. Financial Rules

### Outstanding balance

```
Outstanding Balance (paise) =
      customers.opening_balance_paise
    + SUM(confirmed_transactions.confirmed_total_paise  WHERE status = 'active')
    - SUM(payments.amount_paise                         WHERE status = 'active')
```

- Computed by backend Python/SQL on **integers**. Floating-point is never used anywhere in the financial path.
- Only **confirmed, active** transactions count. Staged (`extracted_transactions`), rejected, pending and voided rows never affect a balance.
- The frontend only formats integers into ₹ strings. It may show an integer-paise preview while editing, but the server recomputes and its result is authoritative.

### Partial payments

A payment reduces the outstanding balance by exactly its amount. It is not matched to a particular sale.

Example: opening balance ₹500, confirmed credit sale ₹680, payment ₹200 → outstanding = 500 + 680 − 200 = **₹980**. A further payment of ₹980 brings it to **₹0** (settled).

### Payment rules

- `amount_paise` must be `> 0`.
- A payment larger than the current outstanding balance is rejected with `422 PAYMENT_EXCEEDS_BALANCE`. The balance can only go negative if a sale is voided after payments were recorded. A negative balance is displayed as "credit".
- Recording a UPI payment requires the shopkeeper to tick "I have confirmed receipt in my UPI app". A QR code never records a payment by itself.

## 10. Auditability and Corrections

This is deliberately lightweight, not an enterprise audit system.

1. **Confirmed records are never silently modified.** There is no "edit" endpoint for confirmed transactions or payments.
2. **Corrections use void-and-replace.** The shopkeeper voids a record with a mandatory reason. The row stays in the database with `status = voided`, `void_reason` and `voided_at`, and is excluded from balances. When a transaction needs a corrected value, the void request may include a replacement (date and items). The server creates a new confirmed row with `corrects_transaction_id` pointing at the voided one, on the same `document_id` and customer.
3. **Original files are preserved.** The uploaded image is never overwritten or deleted.
4. **Original extraction is preserved.** `extracted_transactions.original_json` is written once. Edits go to the staging columns, and `was_edited` and `audit_note` on the confirmed row record what changed.
5. **No double confirmation.** A confirm request checks `status = pending`, then updates the row and inserts the confirmed transaction in a single database transaction. `UNIQUE (extracted_transaction_id)` is the safety net. A second attempt returns `409 ALREADY_CONFIRMED`.
6. **Traceability.** Every confirmed transaction links to its `document_id` and to its `extracted_transaction_id` (or to the transaction it corrects). The UI shows the source image beside any transaction.
7. **Warnings must be acknowledged.** Approving a row with warnings requires the shopkeeper to acknowledge each warning code. The acknowledgements are written into `audit_note`.
8. **Customers are never merged automatically**, and there is no merge feature in the MVP.

## 11. Verification Engine

Pure Python in `services/verification_service.py`, independent of the AI model. It runs after extraction **and again on confirm**, against the values the user submitted.

| Warning code | Rule |
|--------------|------|
| `MATH_MISMATCH` | `sum(item amounts) != written_total`. Reports the exact paise difference. |
| `MISSING_VALUE` | Customer name, date, an item amount or an item list is null or empty. |
| `UNCERTAIN_FIELD` | Gemini listed the field in `uncertain_fields`. |
| `INVALID_DATE` | Date missing, unparseable, ambiguous (no year) or in the future. |
| `INVALID_AMOUNT` | Amount unparseable, zero or negative. |
| `REPAYMENT_LIKE_ENTRY` | Row looks like a repayment. Excluded from import. |
| `POSSIBLE_DUPLICATE` | An active confirmed transaction exists with the same `customer_id`, `transaction_date` and `confirmed_total_paise`, or another row in the same document matches. Evaluated once a customer is chosen. |
| `UNUSUAL_PRICE` | An item amount is at least 10× that customer's average active item amount. Skipped if the customer has fewer than 5 historical items. |

### Rules

- Warnings are **attached** to rows. Original paper values are never overwritten.
- **Duplicate detection only warns.** A possible duplicate is never deleted or rejected automatically. Two genuine transactions can share customer, date and amount, so the shopkeeper decides and acknowledges.
- The confirmed total is **always** the Python-computed sum of the confirmed items. The shopkeeper cannot type a free-form total. If the paper total was right and an item is missing or misread, they correct the items.
- `MATH_MISMATCH` stores both numbers in `audit_note`.

## 12. Customer Matching

Implemented in `services/matching_service.py` using the Python standard library only.

**Normalization** (used for storage and comparison): Unicode NFKC, casefold, trim, collapse repeated whitespace, remove `.` and `,`.

**Logic per extracted row:**

| Case | Behaviour |
|------|-----------|
| Normalized name equals an existing customer's | That customer is **pre-selected** and labelled "exact match". The shopkeeper still approves the row. |
| Similar names (similarity ratio ≥ 0.8 as a starting threshold, or one name's words contained in the other's) | Shown as "possible matches". **Nothing is pre-selected.** The shopkeeper must pick one or choose "Create new". |
| No candidates, or name is null | "Create new customer" with the name field editable. |

Rules:

- Approving a row requires an explicit customer decision: *link existing* or *create new*.
- Accounts are **never merged automatically**.
- Creating a new customer whose normalized name already exists returns `409 CUSTOMER_EXISTS`. The UI then offers to link the existing customer or add a qualifier to the name.
- When creating a customer the shopkeeper may enter an optional phone number and an opening balance (the amount already owed from earlier pages or notebooks).
- The 0.8 threshold is a starting point, tuned on the sample data.

## 13. Offline Demo Fallback

`POST /api/documents/sample` loads `docs/sample_fallback.json` and the bundled image `docs/sample_khata.jpg`.

It:

- Creates a `documents` row with `source = sample` and `model_name = NULL`.
- Shows a persistent **"DEMO SAMPLE DATA, not extracted by Gemini"** banner on the review screen, and a "sample" badge wherever its transactions appear.
- **Never** describes sample data as live Gemini output, and never calls Gemini.
- Runs the data through the **same** Pydantic validation, verification engine, matching, confirmation and balance logic as real uploads, so the whole flow (review → confirm → balance → payment → UPI QR → WhatsApp link) works with no Gemini and no internet dependency.
- Contains the demo cases: one `MATH_MISMATCH`, one uncertain digit, and one customer name that exactly matches a seeded customer.

Loading the sample twice will correctly trigger `POSSIBLE_DUPLICATE` warnings. To reset a local demo, stop the server and delete `database/paper2app.db`. On the hosted demo, the Render free tier resets its filesystem on restart, which also resets the data. The sample image is the team's own handwriting or synthetic data, never a real customer's page.

## 14. UPI and WhatsApp

### UPI QR

- URI format: `upi://pay?pa=<upi_id>&pn=<shop_name>&am=<amount>&cu=INR&tn=<note>`
- `pa` is the shop's configured UPI ID (`businesses.upi_id`). It is validated as `name@handle`. If missing, the endpoint returns `422 UPI_ID_NOT_CONFIGURED`.
- `am` defaults to the customer's current outstanding balance, or to an optional `amount_paise` query parameter that must be `> 0` and no larger than the outstanding balance. It is formatted as rupees plus two-digit paise using **integer arithmetic only**.
- `pn` and `tn` are URL-encoded.
- The backend renders the QR as a Base64 PNG with `qrcode[pil]`.
- The UI always states: *"Convenience QR only. Confirm receipt in your UPI app before recording a payment."* Generating a QR does **not** verify payment.
- The URI format follows the common UPI deep-link convention. It was not re-verified against the current NPCI specification, so test the QR with at least two UPI apps.

### WhatsApp reminder

- Uses click-to-chat: `https://wa.me/<phone>?text=<url-encoded message>`. The user taps send. **No automated messaging.**
- The message is pre-filled with the customer name, shop name and outstanding amount.
- Phone validation: strip spaces, dashes and a leading `+`, `0` or `91`. The remainder must be a 10-digit Indian mobile number starting with 6–9. It is stored and used as `91XXXXXXXXXX`. Invalid or missing numbers return `422 INVALID_PHONE`, and the UI prompts for a valid number (saved via `PATCH /api/customers/{id}`).
- A reminder is only offered when the outstanding balance is greater than zero.

## 15. API Reference

All routes are under `/api`. Errors use one shape: `{"error": {"code": "...", "message": "..."}}`. Interactive docs: `http://localhost:8000/docs` locally, or `/docs` on the [live backend](https://paper2app-9bz6.onrender.com). When `APP_ACCESS_CODE` is set, send it as the `X-Access-Code` header on `/api/*` requests (except `/api/health`).

| Method | Endpoint | Purpose |
|--------|----------|---------|
| GET | `/health` | Server and SQLite connectivity. |
| POST | `/documents/upload` | Validate and store the image, run Gemini + verification, return staged rows, warnings and suggested customer matches. |
| POST | `/documents/sample` | Load the labelled demo sample (offline). |
| GET | `/documents/{id}` | Document status, staged rows, warnings and matches. Used to reload the review screen. |
| GET | `/documents/{id}/image` | Stream the original image by document id. No public file URLs. |
| POST | `/documents/{id}/verify` | Statelessly re-verify edited review rows and return updated warnings, uncertain fields, and totals without DB writes. |
| POST | `/documents/{id}/confirm` | Submit reviewed rows: per row `approve` or `reject`, edited fields, acknowledged warning codes, and customer decision (link existing or create new). Re-verifies, then atomically writes confirmed transactions. |
| GET | `/customers?search=` | Search non-archived customers with outstanding balances. |
| POST | `/customers` | Create a customer manually (`name`, optional `phone`, `opening_balance_paise`, `notes`). |
| GET | `/customers/{id}` | Customer detail: opening balance, active and voided transactions with source document ids, payments, outstanding balance. |
| PATCH | `/customers/{id}` | Update `name`, `phone`, `notes`, or `opening_balance_paise` (locked with `409 OPENING_BALANCE_LOCKED` once active history exists). |
| DELETE | `/customers/{id}` | Hard delete if zero transactions/payments; otherwise `409 CUSTOMER_HAS_HISTORY` unless `?force=true`, which archives (`archived_at`) and keeps history. |
| POST | `/payments` | Record a partial or full payment. |
| PUT | `/payments/{id}` | Void-and-replace an active payment in one DB transaction (`corrects_payment_id`, mandatory `reason`). |
| POST | `/payments/{id}/void` | Void a payment (mandatory `reason`). |
| PUT | `/transactions/{id}` | Void-and-replace an active confirmed transaction in one DB transaction (`corrects_transaction_id`, mandatory `reason`). |
| POST | `/transactions/{id}/void` | Void a confirmed transaction (mandatory `reason`). |
| GET | `/customers/{id}/upi-qr` | UPI URI and Base64 PNG QR (optional `amount_paise`). |
| GET | `/customers/{id}/whatsapp-reminder` | `wa.me` link and the pre-filled message. |
| GET | `/customers/{id}/delete-preview` | Counts of transactions, payments, and outstanding balance before deleting/archiving. |
| GET | `/customers/{id}/statement` | Chronological JSON statement with server-computed running balance and voided count. |
| GET | `/exports/customers.csv` | UTF-8 BOM CSV export of non-archived customers (with integer paise and rupee columns). |
| GET | `/exports/customers/{id}/statement.csv` | UTF-8 BOM CSV export of a customer's chronological statement. |
| GET | `/dashboard` | Receivable breakdown (total credit, collected, pending, advance credit, basis points) and top balances. |
| GET | `/settings` | Get shop name and UPI ID from `businesses` `id=1` (with `.env` fallback). |
| PUT | `/settings` | Update shop name (1–60 chars) and UPI ID (`name@handle`). |

"Overdue" is not part of the MVP dashboard because the data model has no due dates.

### Error codes

| HTTP | Code | When |
|------|------|------|
| 409 | `ALREADY_CONFIRMED` | Row already confirmed. |
| 409 | `CUSTOMER_EXISTS` | New customer name collides with an existing one. |
| 413 | `FILE_TOO_LARGE` | Over `MAX_UPLOAD_SIZE_MB`. |
| 415 | `UNSUPPORTED_FILE_TYPE` | Not JPEG, PNG or WebP, or Pillow cannot open it. |
| 422 | `EXTRACTION_INVALID` | Gemini output failed validation after one retry. |
| 422 | `VALIDATION_ERROR` | Bad request payload. |
| 422 | `PAYMENT_EXCEEDS_BALANCE` | Payment above outstanding balance. |
| 422 | `INVALID_PHONE` / `UPI_ID_NOT_CONFIGURED` | See [section 14](#14-upi-and-whatsapp). |
| 429 | `GEMINI_RATE_LIMITED` | Gemini quota hit. |
| 502 | `GEMINI_UNAVAILABLE` | Gemini or network failure. |
| 504 | `GEMINI_TIMEOUT` | Gemini request timed out. |

## 16. Tech Stack

100% free to develop and deploy on free tiers.

| Layer | Technology | Why |
|-------|-----------|-----|
| Frontend | React + Vite + Tailwind CSS (hosted on Vercel) | Fast hot-reload, clean UI |
| Backend | Python + FastAPI + Pydantic (hosted on Render) | Small monolith, auto-generated `/docs`, strict validation |
| Database | SQLite + SQLAlchemy 2.0 | Zero setup, ORM with parameterised queries |
| AI Vision | Gemini via `google-genai`, default model `gemini-3.5-flash-lite` (configurable) | Multimodal extraction with structured JSON output. See [section 7](#7-gemini-extraction-contract) for what is and isn't verified. |
| Images | Pillow | Image validation and downscaling |
| UPI QR | `qrcode[pil]` | QR images generated on the backend |
| Reminders | WhatsApp `wa.me` click-to-chat | No messaging API cost or approval |
| Version control | Git + GitHub | Commit after every working milestone |

## 17. Project Structure

```text
Paper2App/
├── backend/
│   ├── main.py                  # FastAPI app, CORS (ALLOWED_ORIGINS), startup seed
│   ├── config.py                # Env loader (GEMINI_*, DATABASE_URL, UPLOAD_DIR, SHOP_*)
│   ├── database.py              # SQLAlchemy engine, session, foreign_keys=ON
│   ├── models.py                # 6 ORM tables, constraints, indexes
│   ├── schemas.py               # Pydantic models (Gemini output + API payloads)
│   ├── routes/                  # documents.py, customers.py, payments.py,
│   │                            # transactions.py, dashboard.py
│   ├── services/
│   │   ├── gemini_service.py        # all Gemini calls, retry, error mapping
│   │   ├── upload_service.py        # type/size/image validation, safe naming
│   │   ├── verification_service.py  # deterministic checks
│   │   ├── matching_service.py      # normalization + suggestions
│   │   ├── balance_service.py       # outstanding balance (integer paise)
│   │   ├── qr_service.py            # UPI URI + QR PNG
│   │   └── reminder_service.py      # phone validation + wa.me link
│   └── requirements.txt
├── frontend/
│   ├── src/
│   │   ├── pages/               # Dashboard.jsx, UploadReview.jsx, Customers.jsx, ActionCentre.jsx
│   │   ├── components/          # UpiQrModal.jsx, PaymentModal.jsx, VoidDialog.jsx
│   │   ├── api/client.js
│   │   └── utils/format.js      # integer paise -> ₹ display
│   ├── vercel.json
│   └── package.json
├── database/                    # paper2app.db (gitignored)
├── uploads/                     # original images, UUID names (gitignored)
├── docs/
│   ├── sample_fallback.json     # demo dataset (clearly labelled sample)
│   └── sample_khata.jpg         # demo image (own handwriting or synthetic)
├── tests/test_verification.py   # pytest, plus matching and balance tests
├── render.yaml
├── .env.example
├── .gitignore
└── README.md
```

## 18. Running Locally

**Prerequisites:** Python 3.11+, Node.js LTS, Git, and a Gemini API key from Google AI Studio.

```bash
git clone <YOUR_REPOSITORY_URL>
cd Paper2App
```

**Backend**

```bash
cd backend
python -m venv venv
source venv/bin/activate          # Windows: venv\Scripts\activate
pip install -r requirements.txt
cp ../.env.example .env           # then add your GEMINI_API_KEY
uvicorn main:app --reload --port 8000
```

**Frontend**

```bash
cd frontend
npm install
npm run dev
```

App: <http://localhost:5173> · API docs: <http://localhost:8000/docs>

**`.env.example`**

```env
GEMINI_API_KEY=your_api_key_here
GEMINI_MODEL=gemini-3.5-flash-lite
GEMINI_TIMEOUT_SECONDS=60
DATABASE_URL=sqlite:///./database/paper2app.db
UPLOAD_DIR=./uploads
MAX_UPLOAD_SIZE_MB=10
ALLOWED_ORIGINS=http://localhost:5173
SHOP_NAME=Your Shop Name
SHOP_UPI_ID=yourshop@upi
```

Never commit a real API key.

## 19. Deployment (Render + Vercel)

> **Security notice:** The MVP has no real user authentication. The optional `APP_ACCESS_CODE` is a simple shared-secret gate (`X-Access-Code` header), not real authentication. Any public deployment should only hold sample or demo data.

### Deploy order

1. **Deploy the backend on Render** (using [render.yaml](render.yaml)):
   - Build command: `pip install -r backend/requirements.txt`
   - Start command: `cd backend && uvicorn main:app --host 0.0.0.0 --port $PORT`
   - Health check path: `/api/health`
2. **Deploy the frontend on Vercel** (Root Directory: `frontend`, using [frontend/vercel.json](frontend/vercel.json)):
   - Set `VITE_API_BASE_URL` to your Render URL plus `/api` (e.g. `https://paper2app-9bz6.onrender.com/api`).
3. **Update CORS on Render**:
   - Set `ALLOWED_ORIGINS` on Render to your exact Vercel URL (e.g. `https://paper2appd.vercel.app`, no trailing slash) and redeploy the backend.

### Environment variables

| Platform | Variable | Notes |
|----------|----------|-------|
| Render | `GEMINI_API_KEY` | Google AI Studio API key (`sync: false`) |
| Render | `GEMINI_MODEL` | `gemini-3.5-flash-lite` |
| Render | `GEMINI_TIMEOUT_SECONDS` | `60` |
| Render | `MAX_UPLOAD_SIZE_MB` | `10` |
| Render | `SHOP_NAME` | Initial shop name seeded on first startup |
| Render | `SHOP_UPI_ID` | Initial UPI ID (`name@handle`) seeded on first startup |
| Render | `ALLOWED_ORIGINS` | Comma-separated frontend URLs (e.g. Vercel URL) |
| Render | `APP_ACCESS_CODE` | Optional shared-secret gate for `/api/*` (except `/api/health`) |
| Vercel | `VITE_API_BASE_URL` | Required in production (e.g. `https://paper2app-9bz6.onrender.com/api`) |

### Free-tier caveats

- **Ephemeral storage:** On Render's free tier, the filesystem resets on restart/redeploy (uploaded images and SQLite data reset; the offline sample always works). On paid plans, mount a persistent disk and set `DATABASE_URL` and `UPLOAD_DIR` to the mount path.
- **Cold-start sleep:** Free Render instances sleep after inactivity; the first request after sleep may take ~30–60 seconds.

## 20. Testing and Build Order

```bash
pytest tests/
```

| Level | Coverage |
|-------|----------|
| Unit | Integer-paise parsing and sums, `MATH_MISMATCH`, missing and invalid values, duplicate warning (and that it never blocks), normalization and matching, balance formula including opening balance, partial payments and voids, phone validation, UPI amount formatting |
| Integration | Confirm twice returns 409, confirm uses server-recomputed totals, payment above balance rejected, voided rows excluded from balances, sample flow works with Gemini disabled |
| End-to-end | Upload → extract → verify → review → confirm → balance → payment → QR / WhatsApp, run once with live Gemini and once with the sample |

### 24-hour build order

1. **Hours 0–3:** Test Gemini on 3–5 real khata photos (model, quota, accuracy). Scaffold backend, models and the sample dataset.
2. **Hours 3–9:** Upload, validation, extraction, verification engine and tests.
3. **Hours 9–14:** Review screen, customer matching, confirm, balances.
4. **Hours 14–18:** Payments, voiding, customer pages.
5. **Hours 18–21:** UPI QR, WhatsApp, dashboard.
6. **Hours 21–24:** Offline-sample rehearsal, deployment, bug fixing, screenshots, demo.

Design principle under time pressure: simplify the UI, never the financial rules or the safety rules.

## 21. Security and Data Handling

This is a hackathon prototype. It makes **no claim of enterprise-grade or production security**.

- **Secrets:** `GEMINI_API_KEY` exists only in backend environment variables. It is never sent to the frontend or committed. `.env` is in `.gitignore`.
- **Gitignored:** `.env`, `database/`, `uploads/`, `venv/`, `node_modules/`.
- **Upload validation:** allowed types JPEG, PNG and WebP, checked by actually opening the file with Pillow (not only the `Content-Type` header), and a maximum size of `MAX_UPLOAD_SIZE_MB`. Phone-camera HEIC is not supported in the MVP.
- **Safe file naming:** files are saved as `<uuid4>.<ext>` derived from the verified image type. The user's filename is sanitized and kept for display only, which prevents path traversal and overwrites.
- **Original preservation:** the original image is stored unmodified. A downscaled copy may be sent to Gemini to limit upload size.
- **No public file serving:** images are returned only through `GET /api/documents/{id}/image`.
- **SQL safety:** all queries go through SQLAlchemy with parameter binding. No string-built SQL.
- **Logging:** logs contain request ids, document ids, status codes and warning codes. They never contain API keys, image bytes, customer names, phone numbers or amounts.
- **Network:** CORS allows only the origins listed in `ALLOWED_ORIGINS` (local frontend in development, the Vercel URL in the demo). The optional `APP_ACCESS_CODE` gate is a shared secret, not authentication.
- **Data:** real customer photos are personal financial data. Use sample or synthetic data for demos and screenshots.
- **Integrity rules** (no silent changes, no fake payment proof, no GST claims) are in sections 10, 11 and 14.

## 22. Known Limitations

- Handwriting recognition depends on photo quality and Gemini's accuracy. Extraction is never guaranteed. Human confirmation is mandatory.
- Only **credit entries** are imported from paper. Repayments written in the notebook are flagged and excluded. Record them with the payment form.
- Customer matching is string-based. Transliteration variants and nicknames (for example "Ramesh" vs "Ramesh Kumar") may need manual linking.
- Single business, SQLite, no per-user login, no cloud sync. The hosted demo's data resets when the free Render instance restarts.
- Opening balance can only be set at customer creation.
- HEIC images are not supported.
- The UPI QR cannot verify settlement. WhatsApp reminders require the user to tap send.
- The Gemini model, quota and API surface may change. See [section 7](#7-gemini-extraction-contract).
- Not an accounting or GST-compliant system and not audited financial reporting.

## 23. Future Scope

Not part of the 24-hour MVP, and not claimed:

- **Suppliers:** bill scanning, supplier accounts, purchase history, price comparison
- **Inventory:** stock tracking, purchase-to-inventory updates, low-stock and expiry alerts
- **Business intelligence:** sales and purchase analytics, customer insights, historical reports
- **Automation:** voice bookkeeping, multilingual assistant, scheduled reminders, due dates and overdue tracking
- **ERP expansion:** staff and multi-user roles, multi-branch support, GST and formal accounting integrations, cloud sync
- **New users:** hostel messes, small clinics, local service providers

Goal: a reliable 24-hour prototype that can later evolve into a Smart Mini-ERP.

## 24. Team and License

Built in 24 hours for **HackNorth: Polar Edition** by **Team <TEAM NAME>**:

- <Name 1>
- <Name 2>
- <Name 3>

Released under the [MIT License](LICENSE).

---

**Paper2App: turning paper records into business intelligence, without changing how shopkeepers work.**
