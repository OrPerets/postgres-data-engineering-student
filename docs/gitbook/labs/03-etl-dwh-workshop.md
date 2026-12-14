---
hide:
  - toc
---

# ETL & DWH workshop

## Use case

A customer can pay one invoice in installments through systems A, B, and C. Finance needs to know how much each system collected, how much has been paid toward each invoice across all three systems, and how much is still outstanding on 31 December 2025. All amounts are in USD.

### Invoice columns

| Column | Description |
| --- | --- |
| `ACCOUNT_CODE` | Code identifying the account associated with the invoice. |
| `ACCOUNT_NAME` | Business name recorded for the account. |
| `ACCOUNT_COUNTRY_NAME` | Country recorded for the account associated with the invoice. |
| `ACCOUNT_TERMS` | Agreed payment terms. `IMMEDIATELY PAY` means payment is due on the posting date. `+30` and `+60` mean payment is due 30 or 60 days after posting. |
| `COMPANY_CODE` | Code identifying the company within the organization that issued the invoice. |
| `COMPANY_COUNTRY` | Country of the company that issued the invoice. |
| `PROJECT_CODE` | Code linking the invoice to a project. |
| `INVOICE_NUMBER` | Invoice identifier. |
| `INVOICE_POSTING_DATE` | Date the company sent the customer the request for payment. |
| `INVOICE_DUE_DATE` | Date payment was due. |
| `CLEARING_DATE` | Actual date the invoice was paid in full. A `NULL` value means it was still open at the reporting cutoff. |
| `INVOICE_AMOUNT` | Invoice amount in USD. |

### Payment feeds

Each source has its own raw table: `payments_a`, `payments_b`, and `payments_c`. Like `invoices`, each table has a delivery `id` and a JSONB `payload`. The payment payload contains four fields.

| Field | Description |
| --- | --- |
| `PAYMENT_ID` | Payment identifier within the source. The same ID can occur in another system for a different installment. |
| `INVOICE_NUMBER` | Invoice to which this installment applies. |
| `PAYMENT_DATE` | Date the source recorded the installment. |
| `PAYMENT_AMOUNT` | USD received in this installment. |

## Datalake

<div id="invoice-datalake-notebook" class="invoice-notebook"></div>
<noscript>Enable JavaScript to run the SQL notebook in your browser.</noscript>

## DWH

<div id="invoice-dwh-notebook" class="invoice-notebook"></div>
