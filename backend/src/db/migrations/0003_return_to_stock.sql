-- =====================================================================
--  Migration 0003 — "return into stock" movement type
--  Stock is storage: quantities are ADDED only by purchases (and a one-time
--  opening balance). The only other way stock goes UP by hand is a return of
--  items back into storage (e.g. unused items a waiter brings back). This adds
--  the ledger movement type for that so it is distinct from a supplier return
--  (which takes stock OUT).
--  Safe to re-run.
-- =====================================================================

ALTER TYPE movement_type ADD VALUE IF NOT EXISTS 'return_to_stock';
