-- =====================================================================
--  Migration 0006 — exact totals on purchase lines
--  Buyers now type the TOTAL they paid and the price per unit is worked out
--  from it. With 4 decimals, 100 for 7000 g came back as 100.10, so unit_price
--  keeps 10 decimals. line_total is generated from it and has to be re-created
--  for the type change; existing totals are recomputed to the same values.
--  Safe to re-run.
-- =====================================================================
DO $$
BEGIN
    IF (SELECT numeric_scale FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'purchase_lines'
           AND column_name = 'unit_price') < 10 THEN
        ALTER TABLE purchase_lines DROP COLUMN line_total;
        ALTER TABLE purchase_lines ALTER COLUMN unit_price TYPE numeric(22,10);
        ALTER TABLE purchase_lines ADD COLUMN line_total numeric(14,2)
            GENERATED ALWAYS AS (qty * unit_price) STORED;
    END IF;
END $$;
