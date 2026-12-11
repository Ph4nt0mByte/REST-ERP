-- =====================================================================
--  RESTAURANT ERP  -  Database schema (PostgreSQL 14+)
--  Multi-restaurant, recipe-based stock, dine-in / takeaway / delivery
-- =====================================================================
--  How it works (simple):
--   1. Each restaurant has its own stock, menu, recipes, staff, orders.
--   2. A recipe says what one menu item uses (e.g. 1 patty, 20 g cheese).
--   3. When an order is COMPLETED, complete_order() takes the recipe
--      amounts (+ waste %) and the takeaway packaging out of stock.
--   4. Every stock change is one row in stock_movements (the "ledger").
--      stock_items.current_qty is kept up to date by a trigger.
--   5. Packaging used for takeaway is costed and shows as an expense
--      in the daily report (v_daily_summary).
-- =====================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;   -- for gen_random_uuid()

-- ---------------------------------------------------------------------
-- 0. ENUM TYPES
-- ---------------------------------------------------------------------
CREATE TYPE user_role       AS ENUM ('owner','manager','cashier','waiter','kitchen','storekeeper');
CREATE TYPE order_type      AS ENUM ('dine_in','takeaway','delivery');
CREATE TYPE order_status    AS ENUM ('open','completed','cancelled');
CREATE TYPE movement_type   AS ENUM ('opening','purchase','sale','packaging','waste',
                                     'count_adjust','manual_adjust','return_to_supplier',
                                     'return_to_stock','sale_reversal');
CREATE TYPE item_kind       AS ENUM ('ingredient','packaging','drink','other');

-- ---------------------------------------------------------------------
-- 1. RESTAURANTS (tenants) & USERS
-- ---------------------------------------------------------------------
CREATE TABLE restaurants (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name            text NOT NULL,
    phone           text,
    address         text,
    currency        char(3) NOT NULL DEFAULT 'ETB',
    timezone        text    NOT NULL DEFAULT 'Africa/Addis_Ababa',
    vat_percent     numeric(5,2) NOT NULL DEFAULT 0,
    service_charge_percent numeric(5,2) NOT NULL DEFAULT 0,  -- dine-in only
    is_active       boolean NOT NULL DEFAULT true,
    created_at      timestamptz NOT NULL DEFAULT now()
);

-- One login can work in many restaurants (useful for owners with branches)
CREATE TABLE app_users (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    full_name       text NOT NULL,
    phone           text UNIQUE,
    email           text UNIQUE,
    password_hash   text NOT NULL,
    is_active       boolean NOT NULL DEFAULT true,
    created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE restaurant_users (
    restaurant_id   uuid NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
    user_id         uuid NOT NULL REFERENCES app_users(id)   ON DELETE CASCADE,
    role            user_role NOT NULL,
    PRIMARY KEY (restaurant_id, user_id)
);

-- ---------------------------------------------------------------------
-- 2. UNITS (shared by all restaurants)
--    Each unit belongs to a base unit so grams -> kg etc. convert safely.
-- ---------------------------------------------------------------------
CREATE TABLE units (
    code            text PRIMARY KEY,           -- 'kg','g','l','ml','pcs'
    name            text NOT NULL,
    base_code       text NOT NULL REFERENCES units(code),
    to_base_factor  numeric(14,6) NOT NULL CHECK (to_base_factor > 0)
);
INSERT INTO units VALUES
 ('kg','Kilogram','kg',1),   ('g','Gram','kg',0.001),
 ('l','Litre','l',1),        ('ml','Millilitre','l',0.001),
 ('pcs','Piece','pcs',1);

-- ---------------------------------------------------------------------
-- 3. STOCK ITEMS (ingredients, drinks, takeaway kits)
-- ---------------------------------------------------------------------
CREATE TABLE stock_categories (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    restaurant_id   uuid NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
    name            text NOT NULL,
    UNIQUE (restaurant_id, name)
);

CREATE TABLE stock_items (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    restaurant_id   uuid NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
    category_id     uuid REFERENCES stock_categories(id) ON DELETE SET NULL,
    name            text NOT NULL,
    kind            item_kind NOT NULL DEFAULT 'ingredient',  -- 'packaging' = takeaway kit
    unit_code       text NOT NULL REFERENCES units(code),     -- stock is ALWAYS kept in this unit
    min_qty         numeric(14,3) NOT NULL DEFAULT 0,         -- low-stock alert level
    current_qty     numeric(14,3) NOT NULL DEFAULT 0,         -- kept by trigger, do not edit by hand
    avg_unit_cost   numeric(14,4) NOT NULL DEFAULT 0,         -- weighted average, updated on purchase
    is_active       boolean NOT NULL DEFAULT true,
    created_at      timestamptz NOT NULL DEFAULT now(),
    UNIQUE (restaurant_id, name),                             -- stops "Cheese" vs "Slice Cheese" duplicates per name
    UNIQUE (restaurant_id, id)
);

-- ---------------------------------------------------------------------
-- 4. MENU
-- ---------------------------------------------------------------------
CREATE TABLE menu_categories (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    restaurant_id   uuid NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
    name            text NOT NULL,
    sort_order      int  NOT NULL DEFAULT 0,
    UNIQUE (restaurant_id, name)
);

CREATE TABLE menu_items (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    restaurant_id   uuid NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
    category_id     uuid REFERENCES menu_categories(id) ON DELETE SET NULL,
    name            text NOT NULL,
    price           numeric(12,2) NOT NULL CHECK (price >= 0),
    takeaway_price  numeric(12,2),                -- takeaway ADD-ON (packaging); takeaway sell = price + this. NULL/0 = no add-on
    is_available    boolean NOT NULL DEFAULT true,
    created_at      timestamptz NOT NULL DEFAULT now(),
    UNIQUE (restaurant_id, name),
    UNIQUE (restaurant_id, id)
);

-- Keep old prices so past reports stay correct
CREATE TABLE menu_price_history (
    id              bigserial PRIMARY KEY,
    menu_item_id    uuid NOT NULL REFERENCES menu_items(id) ON DELETE CASCADE,
    old_price       numeric(12,2),
    new_price       numeric(12,2) NOT NULL,
    changed_by      uuid REFERENCES app_users(id),
    changed_at      timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------
-- 5. RECIPES  (what 1 menu item uses)
--    Composite FKs make sure the ingredient belongs to the SAME restaurant.
-- ---------------------------------------------------------------------
CREATE TABLE recipe_lines (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    restaurant_id   uuid NOT NULL,
    menu_item_id    uuid NOT NULL,
    stock_item_id   uuid NOT NULL,
    qty             numeric(14,4) NOT NULL CHECK (qty > 0),
    unit_code       text NOT NULL REFERENCES units(code),   -- can be 'g' even if stock is in 'kg'
    waste_percent   numeric(5,2) NOT NULL DEFAULT 0 CHECK (waste_percent BETWEEN 0 AND 100),
    FOREIGN KEY (restaurant_id, menu_item_id)  REFERENCES menu_items(restaurant_id, id)  ON DELETE CASCADE,
    FOREIGN KEY (restaurant_id, stock_item_id) REFERENCES stock_items(restaurant_id, id),
    UNIQUE (menu_item_id, stock_item_id)
);

-- ---------------------------------------------------------------------
-- 6. TAKEAWAY / DELIVERY PACKAGING RULES
--    a) per menu item:  1 Burger takeaway -> 1 burger box + 1 napkin
--    b) per order:      every takeaway order -> 1 carry bag
-- ---------------------------------------------------------------------
CREATE TABLE packaging_rules_item (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    restaurant_id   uuid NOT NULL,
    menu_item_id    uuid NOT NULL,
    order_type      order_type NOT NULL CHECK (order_type <> 'dine_in'),
    stock_item_id   uuid NOT NULL,
    qty             numeric(10,3) NOT NULL CHECK (qty > 0),   -- in the stock item's unit
    FOREIGN KEY (restaurant_id, menu_item_id)  REFERENCES menu_items(restaurant_id, id)  ON DELETE CASCADE,
    FOREIGN KEY (restaurant_id, stock_item_id) REFERENCES stock_items(restaurant_id, id),
    UNIQUE (menu_item_id, order_type, stock_item_id)
);

CREATE TABLE packaging_rules_order (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    restaurant_id   uuid NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
    order_type      order_type NOT NULL CHECK (order_type <> 'dine_in'),
    stock_item_id   uuid NOT NULL,
    qty             numeric(10,3) NOT NULL CHECK (qty > 0),
    FOREIGN KEY (restaurant_id, stock_item_id) REFERENCES stock_items(restaurant_id, id),
    UNIQUE (restaurant_id, order_type, stock_item_id)
);

-- Optional fee charged to the customer for takeaway / delivery
CREATE TABLE order_type_settings (
    restaurant_id   uuid NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
    order_type      order_type NOT NULL,
    is_enabled      boolean NOT NULL DEFAULT true,
    extra_fee       numeric(12,2) NOT NULL DEFAULT 0,   -- e.g. 20 ETB packaging fee
    PRIMARY KEY (restaurant_id, order_type)
);

-- ---------------------------------------------------------------------
-- 7. STAFF & SALARY
-- ---------------------------------------------------------------------
CREATE TABLE staff (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    restaurant_id   uuid NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
    user_id         uuid REFERENCES app_users(id),     -- if they also log in
    full_name       text NOT NULL,
    phone           text,
    position        text,                               -- waiter, chef, cashier...
    monthly_salary  numeric(12,2) NOT NULL DEFAULT 0,
    pay_day         smallint CHECK (pay_day BETWEEN 1 AND 31),
    hired_on        date,
    is_active       boolean NOT NULL DEFAULT true,
    notes           text,                               -- e.g. "3000 + 5% bonus"
    UNIQUE (restaurant_id, id)
);

CREATE TABLE salary_payments (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    restaurant_id   uuid NOT NULL,
    staff_id        uuid NOT NULL,
    period_month    date NOT NULL,                      -- first day of month paid for
    base_amount     numeric(12,2) NOT NULL DEFAULT 0,
    bonus           numeric(12,2) NOT NULL DEFAULT 0,
    deduction       numeric(12,2) NOT NULL DEFAULT 0,   -- advances, penalties
    paid_amount     numeric(12,2) GENERATED ALWAYS AS (base_amount + bonus - deduction) STORED,
    paid_on         date NOT NULL DEFAULT current_date,
    FOREIGN KEY (restaurant_id, staff_id) REFERENCES staff(restaurant_id, id)
);

-- ---------------------------------------------------------------------
-- 8. PAYMENT METHODS (cash, Telebirr, CBE Birr, bank, card ...)
-- ---------------------------------------------------------------------
CREATE TABLE payment_methods (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    restaurant_id   uuid NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
    name            text NOT NULL,
    is_cash         boolean NOT NULL DEFAULT false,
    is_active       boolean NOT NULL DEFAULT true,
    UNIQUE (restaurant_id, name),
    UNIQUE (restaurant_id, id)
);

-- ---------------------------------------------------------------------
-- 9. ORDERS
-- ---------------------------------------------------------------------
CREATE TABLE dining_tables (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    restaurant_id   uuid NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
    label           text NOT NULL,                       -- 'T1', 'Garden 3'
    UNIQUE (restaurant_id, label),
    UNIQUE (restaurant_id, id)
);

CREATE TABLE orders (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    restaurant_id   uuid NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
    ticket_no       int  NOT NULL,                       -- resets every day
    business_date   date NOT NULL DEFAULT current_date,
    order_type      order_type NOT NULL DEFAULT 'dine_in',
    pack_leftovers  boolean NOT NULL DEFAULT false,  -- dine-in: also use takeaway packaging for leftovers
    status          order_status NOT NULL DEFAULT 'open',
    table_id        uuid,
    customer_name   text,
    customer_phone  text,
    delivery_address text,
    waiter_id       uuid,                                -- staff.id
    subtotal        numeric(12,2) NOT NULL DEFAULT 0,
    extra_fee       numeric(12,2) NOT NULL DEFAULT 0,    -- takeaway/delivery fee
    service_charge  numeric(12,2) NOT NULL DEFAULT 0,
    discount        numeric(12,2) NOT NULL DEFAULT 0,
    vat             numeric(12,2) NOT NULL DEFAULT 0,
    total           numeric(12,2) NOT NULL DEFAULT 0,
    tip             numeric(12,2) NOT NULL DEFAULT 0,    -- kept apart from sales
    food_cost       numeric(12,2) NOT NULL DEFAULT 0,    -- filled on completion
    packaging_cost  numeric(12,2) NOT NULL DEFAULT 0,    -- filled on completion
    cancel_reason   text,
    created_by      uuid REFERENCES app_users(id),
    created_at      timestamptz NOT NULL DEFAULT now(),
    completed_at    timestamptz,
    FOREIGN KEY (restaurant_id, table_id)  REFERENCES dining_tables(restaurant_id, id),
    FOREIGN KEY (restaurant_id, waiter_id) REFERENCES staff(restaurant_id, id),
    UNIQUE (restaurant_id, business_date, ticket_no),
    UNIQUE (restaurant_id, id)
);
CREATE INDEX ON orders (restaurant_id, business_date);

CREATE TABLE order_items (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    restaurant_id   uuid NOT NULL,
    order_id        uuid NOT NULL,
    menu_item_id    uuid NOT NULL,
    qty             numeric(8,2) NOT NULL CHECK (qty > 0),
    unit_price      numeric(12,2) NOT NULL,              -- price AT the time of sale
    line_total      numeric(12,2) GENERATED ALWAYS AS (qty * unit_price) STORED,
    note            text,                                -- "no onion"
    FOREIGN KEY (restaurant_id, order_id)     REFERENCES orders(restaurant_id, id) ON DELETE CASCADE,
    FOREIGN KEY (restaurant_id, menu_item_id) REFERENCES menu_items(restaurant_id, id)
);

CREATE TABLE order_payments (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    restaurant_id   uuid NOT NULL,
    order_id        uuid NOT NULL,
    payment_method_id uuid NOT NULL,
    amount          numeric(12,2) NOT NULL CHECK (amount > 0),
    reference       text,                                -- Telebirr transaction id
    paid_at         timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (restaurant_id, order_id)          REFERENCES orders(restaurant_id, id) ON DELETE CASCADE,
    FOREIGN KEY (restaurant_id, payment_method_id) REFERENCES payment_methods(restaurant_id, id)
);

-- ---------------------------------------------------------------------
-- 10. SUPPLIERS & PURCHASES (adds to stock)
-- ---------------------------------------------------------------------
CREATE TABLE suppliers (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    restaurant_id   uuid NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
    name            text NOT NULL,
    phone           text,
    UNIQUE (restaurant_id, name),
    UNIQUE (restaurant_id, id)
);

CREATE TABLE purchases (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    restaurant_id   uuid NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
    supplier_id     uuid,
    purchase_date   date NOT NULL DEFAULT current_date,
    invoice_no      text,
    payment_method_id uuid,
    total           numeric(12,2) NOT NULL DEFAULT 0,
    is_posted       boolean NOT NULL DEFAULT false,      -- true = stock already added
    created_by      uuid REFERENCES app_users(id),
    created_at      timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (restaurant_id, supplier_id)       REFERENCES suppliers(restaurant_id, id),
    FOREIGN KEY (restaurant_id, payment_method_id) REFERENCES payment_methods(restaurant_id, id),
    UNIQUE (restaurant_id, id)
);

CREATE TABLE purchase_lines (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    restaurant_id   uuid NOT NULL,
    purchase_id     uuid NOT NULL,
    stock_item_id   uuid NOT NULL,
    qty             numeric(14,3) NOT NULL CHECK (qty > 0),
    unit_code       text NOT NULL REFERENCES units(code),
    unit_price      numeric(14,4) NOT NULL CHECK (unit_price >= 0),  -- price per unit_code
    line_total      numeric(14,2) GENERATED ALWAYS AS (qty * unit_price) STORED,
    FOREIGN KEY (restaurant_id, purchase_id)   REFERENCES purchases(restaurant_id, id) ON DELETE CASCADE,
    FOREIGN KEY (restaurant_id, stock_item_id) REFERENCES stock_items(restaurant_id, id)
);

-- ---------------------------------------------------------------------
-- 11. STOCK LEDGER  (every + / - of stock is one row)
-- ---------------------------------------------------------------------
CREATE TABLE stock_movements (
    id              bigserial PRIMARY KEY,
    restaurant_id   uuid NOT NULL,
    stock_item_id   uuid NOT NULL,
    movement        movement_type NOT NULL,
    qty             numeric(14,4) NOT NULL,              -- + in, - out (stock item's unit)
    unit_cost       numeric(14,4) NOT NULL DEFAULT 0,
    total_cost      numeric(14,2) GENERATED ALWAYS AS (qty * unit_cost) STORED,
    order_id        uuid,
    purchase_id     uuid,
    stock_count_id  uuid,
    reason          text,                                -- for waste / manual changes
    created_by      uuid REFERENCES app_users(id),
    created_at      timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (restaurant_id, stock_item_id) REFERENCES stock_items(restaurant_id, id)
);
CREATE INDEX ON stock_movements (restaurant_id, stock_item_id, created_at);
CREATE INDEX ON stock_movements (order_id);

-- ---------------------------------------------------------------------
-- 12. STOCK COUNT (weekly real count vs system estimate)
-- ---------------------------------------------------------------------
CREATE TABLE stock_counts (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    restaurant_id   uuid NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
    count_date      date NOT NULL DEFAULT current_date,
    is_posted       boolean NOT NULL DEFAULT false,
    counted_by      uuid REFERENCES app_users(id),
    note            text,
    UNIQUE (restaurant_id, id)
);

CREATE TABLE stock_count_lines (
    restaurant_id   uuid NOT NULL,
    stock_count_id  uuid NOT NULL,
    stock_item_id   uuid NOT NULL,
    system_qty      numeric(14,3) NOT NULL,              -- what system expected
    counted_qty     numeric(14,3) NOT NULL,              -- what staff really found
    difference      numeric(14,3) GENERATED ALWAYS AS (counted_qty - system_qty) STORED,
    PRIMARY KEY (stock_count_id, stock_item_id),
    FOREIGN KEY (restaurant_id, stock_count_id) REFERENCES stock_counts(restaurant_id, id) ON DELETE CASCADE,
    FOREIGN KEY (restaurant_id, stock_item_id)  REFERENCES stock_items(restaurant_id, id)
);

-- ---------------------------------------------------------------------
-- 13. EXPENSES (rent, gas, electricity, transport ... NOT stock buys)
-- ---------------------------------------------------------------------
CREATE TABLE expense_categories (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    restaurant_id   uuid NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
    name            text NOT NULL,
    UNIQUE (restaurant_id, name),
    UNIQUE (restaurant_id, id)
);

CREATE TABLE expenses (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    restaurant_id   uuid NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
    category_id     uuid,
    expense_date    date NOT NULL DEFAULT current_date,
    description     text,
    amount          numeric(12,2) NOT NULL CHECK (amount > 0),
    payment_method_id uuid,
    created_by      uuid REFERENCES app_users(id),
    created_at      timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (restaurant_id, category_id)       REFERENCES expense_categories(restaurant_id, id),
    FOREIGN KEY (restaurant_id, payment_method_id) REFERENCES payment_methods(restaurant_id, id)
);

-- ---------------------------------------------------------------------
-- 14. DAILY CLOSING (cash drawer check at end of day)
-- ---------------------------------------------------------------------
CREATE TABLE daily_closings (
    restaurant_id   uuid NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
    business_date   date NOT NULL,
    opening_cash    numeric(12,2) NOT NULL DEFAULT 0,
    expected_cash   numeric(12,2) NOT NULL DEFAULT 0,   -- filled by app from payments - cash expenses
    counted_cash    numeric(12,2) NOT NULL DEFAULT 0,
    difference      numeric(12,2) GENERATED ALWAYS AS (counted_cash - expected_cash) STORED,
    closed_by       uuid REFERENCES app_users(id),
    closed_at       timestamptz NOT NULL DEFAULT now(),
    note            text,
    PRIMARY KEY (restaurant_id, business_date)
);

-- ---------------------------------------------------------------------
-- 15. AUDIT LOG (who changed what)
-- ---------------------------------------------------------------------
CREATE TABLE audit_log (
    id              bigserial PRIMARY KEY,
    restaurant_id   uuid REFERENCES restaurants(id) ON DELETE CASCADE,
    user_id         uuid REFERENCES app_users(id),
    action          text NOT NULL,                       -- 'order.cancel', 'price.change'
    entity          text,
    entity_id       text,
    details         jsonb,
    created_at      timestamptz NOT NULL DEFAULT now()
);

-- =====================================================================
--  FUNCTIONS & TRIGGERS
-- =====================================================================

-- Convert qty from one unit to another (must share same base unit)
CREATE FUNCTION convert_qty(p_qty numeric, p_from text, p_to text)
RETURNS numeric LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE f units; t units;
BEGIN
    IF p_from = p_to THEN RETURN p_qty; END IF;
    SELECT * INTO f FROM units WHERE code = p_from;
    SELECT * INTO t FROM units WHERE code = p_to;
    IF f.base_code <> t.base_code THEN
        RAISE EXCEPTION 'Cannot convert % to %', p_from, p_to;
    END IF;
    RETURN p_qty * f.to_base_factor / t.to_base_factor;
END $$;

-- Keep stock_items.current_qty in sync with the ledger
CREATE FUNCTION trg_stock_movement_apply() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    UPDATE stock_items SET current_qty = current_qty + NEW.qty
     WHERE id = NEW.stock_item_id;
    RETURN NEW;
END $$;
CREATE TRIGGER stock_movement_apply AFTER INSERT ON stock_movements
FOR EACH ROW EXECUTE FUNCTION trg_stock_movement_apply();

-- Ledger rows are never edited or deleted; fix mistakes with a new adjustment row
CREATE FUNCTION trg_block_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'stock_movements is append-only. Add an adjustment instead.'; END $$;
CREATE TRIGGER stock_movement_no_update BEFORE UPDATE OR DELETE ON stock_movements
FOR EACH ROW EXECUTE FUNCTION trg_block_change();

-- Record price changes
CREATE FUNCTION trg_menu_price_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.price IS DISTINCT FROM OLD.price THEN
        INSERT INTO menu_price_history(menu_item_id, old_price, new_price)
        VALUES (NEW.id, OLD.price, NEW.price);
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER menu_price_history AFTER UPDATE OF price ON menu_items
FOR EACH ROW EXECUTE FUNCTION trg_menu_price_history();

-- Next ticket number for today (per restaurant)
CREATE FUNCTION next_ticket_no(p_restaurant uuid, p_date date DEFAULT current_date)
RETURNS int LANGUAGE sql AS $$
    SELECT COALESCE(MAX(ticket_no),0) + 1
      FROM orders WHERE restaurant_id = p_restaurant AND business_date = p_date;
$$;

-- ---------------------------------------------------------------------
-- POST A PURCHASE: add stock + update average cost
-- ---------------------------------------------------------------------
CREATE FUNCTION post_purchase(p_purchase uuid, p_user uuid DEFAULT NULL)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE p purchases; l record; v_qty numeric; v_cost numeric; s stock_items;
BEGIN
    SELECT * INTO p FROM purchases WHERE id = p_purchase FOR UPDATE;
    IF p.is_posted THEN RAISE EXCEPTION 'Purchase already posted'; END IF;

    FOR l IN SELECT * FROM purchase_lines WHERE purchase_id = p_purchase LOOP
        SELECT * INTO s FROM stock_items WHERE id = l.stock_item_id FOR UPDATE;
        v_qty  := convert_qty(l.qty, l.unit_code, s.unit_code);
        v_cost := l.line_total / v_qty;                         -- cost per stock unit
        -- weighted average cost
        UPDATE stock_items
           SET avg_unit_cost = CASE WHEN GREATEST(s.current_qty,0) + v_qty = 0 THEN v_cost
                 ELSE (GREATEST(s.current_qty,0) * s.avg_unit_cost + v_qty * v_cost)
                      / (GREATEST(s.current_qty,0) + v_qty) END
         WHERE id = s.id;
        INSERT INTO stock_movements(restaurant_id, stock_item_id, movement, qty, unit_cost, purchase_id, created_by)
        VALUES (p.restaurant_id, s.id, 'purchase', v_qty, v_cost, p.id, p_user);
    END LOOP;

    UPDATE purchases
       SET is_posted = true,
           total = (SELECT COALESCE(SUM(line_total),0) FROM purchase_lines WHERE purchase_id = p_purchase)
     WHERE id = p_purchase;
END $$;

-- ---------------------------------------------------------------------
-- COMPLETE AN ORDER: deduct recipe + packaging, save costs
-- ---------------------------------------------------------------------
CREATE FUNCTION complete_order(p_order uuid, p_user uuid DEFAULT NULL)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE o orders; r record; v_food numeric := 0; v_pack numeric := 0; v_sub numeric;
        st order_type_settings; rs restaurants; v_pack_type order_type;
BEGIN
    SELECT * INTO o FROM orders WHERE id = p_order FOR UPDATE;
    IF o.status <> 'open' THEN RAISE EXCEPTION 'Order is not open'; END IF;
    SELECT * INTO rs FROM restaurants WHERE id = o.restaurant_id;

    -- 1) ingredients from recipes (with waste %)
    FOR r IN
        SELECT rl.stock_item_id, si.avg_unit_cost,
               SUM( oi.qty * convert_qty(rl.qty, rl.unit_code, si.unit_code)
                    * (1 + rl.waste_percent/100) ) AS used
          FROM order_items oi
          JOIN recipe_lines rl ON rl.menu_item_id = oi.menu_item_id
          JOIN stock_items  si ON si.id = rl.stock_item_id
         WHERE oi.order_id = p_order
         GROUP BY rl.stock_item_id, si.avg_unit_cost
    LOOP
        INSERT INTO stock_movements(restaurant_id, stock_item_id, movement, qty, unit_cost, order_id, created_by)
        VALUES (o.restaurant_id, r.stock_item_id, 'sale', -r.used, r.avg_unit_cost, p_order, p_user);
        v_food := v_food + r.used * r.avg_unit_cost;
    END LOOP;

    -- 2) packaging: for takeaway/delivery, OR a dine-in that packs leftovers.
    --    A dine-in that packs leftovers uses the TAKEAWAY packaging rules.
    v_pack_type := CASE WHEN o.order_type = 'dine_in' THEN 'takeaway' ELSE o.order_type END;
    IF o.order_type <> 'dine_in' OR o.pack_leftovers THEN
        FOR r IN
            SELECT stock_item_id, SUM(used) AS used, MAX(avg_unit_cost) AS avg_unit_cost FROM (
                SELECT pr.stock_item_id, oi.qty * pr.qty AS used, si.avg_unit_cost
                  FROM order_items oi
                  JOIN packaging_rules_item pr ON pr.menu_item_id = oi.menu_item_id
                                              AND pr.order_type   = v_pack_type
                  JOIN stock_items si ON si.id = pr.stock_item_id
                 WHERE oi.order_id = p_order
                UNION ALL
                SELECT po.stock_item_id, po.qty, si.avg_unit_cost
                  FROM packaging_rules_order po
                  JOIN stock_items si ON si.id = po.stock_item_id
                 WHERE po.restaurant_id = o.restaurant_id AND po.order_type = v_pack_type
            ) x GROUP BY stock_item_id
        LOOP
            INSERT INTO stock_movements(restaurant_id, stock_item_id, movement, qty, unit_cost, order_id, created_by)
            VALUES (o.restaurant_id, r.stock_item_id, 'packaging', -r.used, r.avg_unit_cost, p_order, p_user);
            v_pack := v_pack + r.used * r.avg_unit_cost;
        END LOOP;
    END IF;

    -- 3) totals
    SELECT COALESCE(SUM(line_total),0) INTO v_sub FROM order_items WHERE order_id = p_order;
    SELECT * INTO st FROM order_type_settings
     WHERE restaurant_id = o.restaurant_id
       AND order_type = CASE WHEN o.order_type = 'dine_in' AND o.pack_leftovers
                             THEN 'takeaway' ELSE o.order_type END;

    UPDATE orders SET
        subtotal       = v_sub,
        extra_fee      = COALESCE(st.extra_fee, 0),
        service_charge = CASE WHEN o.order_type = 'dine_in'
                              THEN round(v_sub * rs.service_charge_percent/100, 2) ELSE 0 END,
        vat            = round((v_sub - o.discount) * rs.vat_percent/100, 2),
        food_cost      = round(v_food, 2),
        packaging_cost = round(v_pack, 2),
        status         = 'completed',
        completed_at   = now()
    WHERE id = p_order;

    UPDATE orders SET total = subtotal + extra_fee + service_charge + vat - discount
     WHERE id = p_order;
END $$;

-- ---------------------------------------------------------------------
-- CANCEL AN ORDER: give stock back if it was already deducted
-- ---------------------------------------------------------------------
CREATE FUNCTION cancel_order(p_order uuid, p_reason text, p_user uuid DEFAULT NULL)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE o orders;
BEGIN
    SELECT * INTO o FROM orders WHERE id = p_order FOR UPDATE;
    IF o.status = 'cancelled' THEN RAISE EXCEPTION 'Already cancelled'; END IF;
    IF o.status = 'completed' THEN
        INSERT INTO stock_movements(restaurant_id, stock_item_id, movement, qty, unit_cost, order_id, reason, created_by)
        SELECT restaurant_id, stock_item_id, 'sale_reversal', -qty, unit_cost, order_id, p_reason, p_user
          FROM stock_movements
         WHERE order_id = p_order AND movement IN ('sale','packaging');
    END IF;
    UPDATE orders SET status = 'cancelled', cancel_reason = p_reason WHERE id = p_order;
    INSERT INTO audit_log(restaurant_id, user_id, action, entity, entity_id, details)
    VALUES (o.restaurant_id, p_user, 'order.cancel', 'orders', p_order::text,
            jsonb_build_object('reason', p_reason, 'total', o.total));
END $$;

-- ---------------------------------------------------------------------
-- POST A STOCK COUNT: fix system stock to the real counted amount
-- ---------------------------------------------------------------------
CREATE FUNCTION post_stock_count(p_count uuid, p_user uuid DEFAULT NULL)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE c stock_counts;
BEGIN
    SELECT * INTO c FROM stock_counts WHERE id = p_count FOR UPDATE;
    IF c.is_posted THEN RAISE EXCEPTION 'Count already posted'; END IF;
    INSERT INTO stock_movements(restaurant_id, stock_item_id, movement, qty, unit_cost, stock_count_id, reason, created_by)
    SELECT l.restaurant_id, l.stock_item_id, 'count_adjust', l.difference, si.avg_unit_cost, p_count,
           'Stock count difference', p_user
      FROM stock_count_lines l JOIN stock_items si ON si.id = l.stock_item_id
     WHERE l.stock_count_id = p_count AND l.difference <> 0;
    UPDATE stock_counts SET is_posted = true WHERE id = p_count;
END $$;

-- =====================================================================
--  REPORT VIEWS
-- =====================================================================

-- Low stock alerts
CREATE VIEW v_low_stock AS
SELECT restaurant_id, id AS stock_item_id, name, kind, unit_code, current_qty, min_qty
  FROM stock_items
 WHERE is_active AND current_qty <= min_qty;

-- Cost of each menu item from its recipe (food cost %)
CREATE VIEW v_menu_cost AS
SELECT mi.restaurant_id, mi.id AS menu_item_id, mi.name, mi.price,
       round(COALESCE(SUM(convert_qty(rl.qty, rl.unit_code, si.unit_code)
                          * (1 + rl.waste_percent/100) * si.avg_unit_cost),0), 2) AS recipe_cost,
       CASE WHEN mi.price > 0 THEN round(100 * COALESCE(SUM(convert_qty(rl.qty, rl.unit_code, si.unit_code)
                          * (1 + rl.waste_percent/100) * si.avg_unit_cost),0) / mi.price, 1) END AS food_cost_percent
  FROM menu_items mi
  LEFT JOIN recipe_lines rl ON rl.menu_item_id = mi.id
  LEFT JOIN stock_items  si ON si.id = rl.stock_item_id
 GROUP BY mi.restaurant_id, mi.id, mi.name, mi.price;

-- Daily summary (replaces the DASHBOARD sheet)
CREATE VIEW v_daily_summary AS
WITH s AS (
    SELECT restaurant_id, business_date,
           COUNT(*)                                             AS orders_count,
           COUNT(*) FILTER (WHERE order_type = 'dine_in')       AS dine_in_orders,
           COUNT(*) FILTER (WHERE order_type = 'takeaway')      AS takeaway_orders,
           COUNT(*) FILTER (WHERE order_type = 'delivery')      AS delivery_orders,
           SUM(total)          AS sales,
           SUM(tip)            AS tips,
           SUM(food_cost)      AS food_cost,
           SUM(packaging_cost) AS packaging_cost
      FROM orders WHERE status = 'completed'
     GROUP BY restaurant_id, business_date
), e AS (
    SELECT restaurant_id, expense_date AS business_date, SUM(amount) AS expenses
      FROM expenses GROUP BY 1,2
), p AS (
    SELECT restaurant_id, purchase_date AS business_date, SUM(total) AS purchases
      FROM purchases WHERE is_posted GROUP BY 1,2
)
SELECT COALESCE(s.restaurant_id, e.restaurant_id, p.restaurant_id) AS restaurant_id,
       COALESCE(s.business_date, e.business_date, p.business_date) AS business_date,
       COALESCE(orders_count,0)    AS orders_count,
       COALESCE(dine_in_orders,0)  AS dine_in_orders,
       COALESCE(takeaway_orders,0) AS takeaway_orders,
       COALESCE(delivery_orders,0) AS delivery_orders,
       COALESCE(sales,0)           AS sales,
       COALESCE(tips,0)            AS tips,
       COALESCE(food_cost,0)       AS food_cost,
       COALESCE(packaging_cost,0)  AS packaging_cost,      -- takeaway kits = expense
       COALESCE(expenses,0)        AS other_expenses,
       COALESCE(purchases,0)       AS purchases,
       COALESCE(sales,0) - COALESCE(food_cost,0) - COALESCE(packaging_cost,0)
                         - COALESCE(expenses,0)            AS estimated_profit
  FROM s
  FULL JOIN e ON e.restaurant_id = s.restaurant_id AND e.business_date = s.business_date
  FULL JOIN p ON p.restaurant_id = COALESCE(s.restaurant_id, e.restaurant_id)
             AND p.business_date = COALESCE(s.business_date, e.business_date);

-- Sales by payment method per day
CREATE VIEW v_daily_payments AS
SELECT o.restaurant_id, o.business_date, pm.name AS method, SUM(op.amount) AS amount
  FROM order_payments op
  JOIN orders o           ON o.id  = op.order_id AND o.status = 'completed'
  JOIN payment_methods pm ON pm.id = op.payment_method_id
 GROUP BY 1,2,3;

-- Best sellers
CREATE VIEW v_item_sales AS
SELECT o.restaurant_id, o.business_date, mi.name, SUM(oi.qty) AS qty, SUM(oi.line_total) AS revenue
  FROM order_items oi
  JOIN orders o      ON o.id = oi.order_id AND o.status = 'completed'
  JOIN menu_items mi ON mi.id = oi.menu_item_id
 GROUP BY 1,2,3;

-- =====================================================================
--  MULTI-RESTAURANT SAFETY (Row Level Security)
--  The app runs:  SET app.restaurant_id = '<uuid>';  after login.
--  Then each restaurant only sees its own rows, even if the app has a bug.
-- =====================================================================
DO $$
DECLARE t text;
BEGIN
    FOREACH t IN ARRAY ARRAY[
        'stock_categories','stock_items','menu_categories','menu_items','recipe_lines',
        'packaging_rules_item','packaging_rules_order','order_type_settings','staff',
        'salary_payments','payment_methods','dining_tables','orders','order_items',
        'order_payments','suppliers','purchases','purchase_lines','stock_movements',
        'stock_counts','stock_count_lines','expense_categories','expenses','daily_closings']
    LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format($p$CREATE POLICY tenant_isolation ON %I
            USING (restaurant_id = current_setting('app.restaurant_id', true)::uuid)
            WITH CHECK (restaurant_id = current_setting('app.restaurant_id', true)::uuid)$p$, t);
    END LOOP;
END $$;
-- Note: RLS does not apply to the table owner / superuser.
-- Connect the app with a normal role (e.g. "erp_app") so the rules apply.
