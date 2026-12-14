-- Fictional raw invoice feed, 2024–2025. All amounts are denominated in USD.
-- A null clearing date means the invoice was open at the 2025-12-31 snapshot.
CREATE TABLE invoices (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    payload jsonb NOT NULL
);

CREATE TEMP TABLE invoice_seed AS
WITH accounts AS (
    SELECT account_no,
           (ARRAY['Juniper', 'Indigo', 'Cedar', 'Copper', 'Amber', 'Moss',
                  'Silver', 'Coral', 'Willow', 'Ochre'])[(account_no - 1) / 12 + 1]
           || ' ' ||
           (ARRAY['Loom Studio', 'Orchard Works', 'Fern Systems', 'Quarry Design',
                  'Kite Supply', 'Lantern Textiles', 'Harbor Instruments', 'Finch Lighting',
                  'Field Ceramics', 'Pine Packaging', 'Grove Hardware', 'Peak Fixtures'])[(account_no - 1) % 12 + 1]
               AS account_name,
           (ARRAY['Israel', 'France', 'Germany', 'Portugal', 'Netherlands',
                  'Belgium', 'Denmark', 'Italy', 'Spain', 'Austria'])[(account_no - 1) % 10 + 1]
               AS account_country,
           (ARRAY[0, 30, 60])[(account_no - 1) % 3 + 1] AS term_days,
           (ARRAY['IL', 'NL', 'DE'])[((account_no - 1) / 4) % 3 + 1] AS company_id
    FROM generate_series(1, 120) AS a(account_no)
), posted AS (
    SELECT a.*,
           m * 600 + (batch_no - 1) * 120 + account_no AS invoice_id,
           -- Five billing runs per month, with a small account-specific day offset.
           make_date(2024 + m / 12, m % 12 + 1, 1 + (batch_no - 1) * 5 + account_no % 5) AS posted_on,
           'PR-' || lpad(account_no::text, 3, '0') || '-' ||
               (ARRAY['A', 'B', 'C'])[(batch_no + m) % 3 + 1] AS project_code
    FROM accounts AS a CROSS JOIN generate_series(0, 23) AS months(m)
                       CROSS JOIN generate_series(1, 5) AS batches(batch_no)
), billing AS (
    SELECT posted.*,
           posted_on + term_days AS due_on,
           CASE term_days WHEN 0 THEN 'IMMEDIATELY PAY' WHEN 30 THEN '+30' ELSE '+60' END AS terms,
           (125 + account_no * 11 + (invoice_id * 71 % 120000) / 100.0)::numeric(12,2) AS amount
    FROM posted
), payments AS (
    SELECT billing.*,
           greatest(posted_on, due_on + (ARRAY[-6, -2, 0, 0, 1, 5, 12, 26, 42])[1 + (invoice_id / 7) % 9])
               AS paid_on
    FROM billing
)
SELECT * FROM payments;

WITH feed AS (
    SELECT invoice_id, jsonb_build_object(
        'ACCOUNT_CODE', 'AC-' || lpad(account_no::text, 3, '0'),
        'ACCOUNT_NAME', CASE WHEN invoice_id % 173 <> 0 THEN account_name END,
        'ACCOUNT_COUNTRY_NAME', CASE WHEN invoice_id % 37 = 0 THEN ' ' || lower(account_country) || ' '
                                     ELSE account_country END,
        'ACCOUNT_TERMS', CASE WHEN invoice_id % 41 = 0 THEN ' ' || lower(terms) || ' ' ELSE terms END,
        'COMPANY_CODE', 'CO-' || company_id,
        'COMPANY_COUNTRY', CASE company_id WHEN 'IL' THEN 'Israel' WHEN 'NL' THEN 'Netherlands' ELSE 'Germany' END,
        'PROJECT_CODE', project_code,
        'INVOICE_NUMBER', 'INV-' || extract(year FROM posted_on)::integer || '-' || lpad(invoice_id::text, 5, '0'),
        'INVOICE_POSTING_DATE', to_char(posted_on, 'YYYY-MM-DD'),
        'INVOICE_DUE_DATE', to_char(due_on, 'YYYY-MM-DD'),
        'CLEARING_DATE', CASE WHEN paid_on <= DATE '2025-12-31' AND invoice_id % 97 <> 0
                              THEN to_char(paid_on, 'YYYY-MM-DD') END,
        'INVOICE_AMOUNT', CASE WHEN invoice_id % 199 = 0 THEN NULL
                               WHEN invoice_id % 23 = 0 THEN to_jsonb(amount::text)
                               ELSE to_jsonb(amount) END
    ) AS payload
    FROM invoice_seed
)
-- Replayed source messages preserve the original fields, including any source defects.
INSERT INTO invoices (payload)
SELECT payload FROM feed
UNION ALL
SELECT payload FROM feed WHERE invoice_id % 211 = 0;

-- Independent source feeds. PAYMENT_ID is unique only within its source.
CREATE TABLE payments_a (id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY, payload jsonb NOT NULL);
CREATE TABLE payments_b (LIKE payments_a INCLUDING ALL);
CREATE TABLE payments_c (LIKE payments_a INCLUDING ALL);

CREATE TEMP TABLE payment_deliveries AS
WITH schedule AS (
    SELECT invoice_seed.*, 1 + ((invoice_id + 1) % 3) AS installments
    FROM invoice_seed
), events AS (
    SELECT invoice_id, part, installments,
           (ARRAY['A', 'B', 'C'])[1 + (invoice_id + part - 2) % 3] AS source,
           posted_on + ((paid_on - posted_on) * part / installments) AS payment_date,
           round(amount * part / installments, 2) -
               round(amount * (part - 1) / installments, 2) AS payment_amount,
           'INV-' || extract(year FROM posted_on)::integer || '-' || lpad(invoice_id::text, 5, '0') AS invoice_number
    FROM schedule CROSS JOIN LATERAL generate_series(1, installments) AS parts(part)
    WHERE invoice_id % 97 <> 0 OR part < installments
), receipts AS (
    SELECT source, invoice_id, part, jsonb_build_object(
        'PAYMENT_ID', 'TX-' || lpad(invoice_id::text, 5, '0'),
        'INVOICE_NUMBER', invoice_number,
        'PAYMENT_DATE', to_char(payment_date, 'YYYY-MM-DD'),
        'PAYMENT_AMOUNT', payment_amount
    ) AS payload
    FROM events WHERE payment_date <= DATE '2025-12-31'
)
SELECT source, payload FROM receipts
UNION ALL
SELECT source, payload FROM receipts WHERE invoice_id % 211 = 0 AND part = 1;

INSERT INTO payments_a (payload) SELECT payload FROM payment_deliveries WHERE source = 'A';
INSERT INTO payments_b (payload) SELECT payload FROM payment_deliveries WHERE source = 'B';
INSERT INTO payments_c (payload) SELECT payload FROM payment_deliveries WHERE source = 'C';
DROP TABLE payment_deliveries, invoice_seed;
