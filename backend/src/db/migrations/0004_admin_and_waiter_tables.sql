-- =====================================================================
--  Migration 0004 — platform admin + waitress/table assignment
--   • app_users.is_admin   : a platform super-admin that creates owners &
--                            their restaurants and can see every restaurant.
--   • dining_tables.waiter_id : which waitress (staff) serves this table, so
--                            new dine-in orders can be stamped with her name.
--  Safe to re-run.
-- =====================================================================

ALTER TABLE app_users     ADD COLUMN IF NOT EXISTS is_admin  boolean NOT NULL DEFAULT false;
ALTER TABLE dining_tables ADD COLUMN IF NOT EXISTS waiter_id uuid;

-- Composite FK keeps the waitress in the SAME restaurant as the table.
-- (No ON DELETE action — same as orders.waiter_id; deactivate staff instead
--  of deleting one that is still assigned.)
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'dining_tables_waiter_fk') THEN
        ALTER TABLE dining_tables
            ADD CONSTRAINT dining_tables_waiter_fk
            FOREIGN KEY (restaurant_id, waiter_id)
            REFERENCES staff(restaurant_id, id);
    END IF;
END $$;
