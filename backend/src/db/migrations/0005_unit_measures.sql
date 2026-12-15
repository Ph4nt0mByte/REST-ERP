-- =====================================================================
--  Migration 0005 — buy in one kind of unit, use in another
--  Lets an item be bought in kg, used in recipes as pieces, and stocked in
--  either. Weight, volume and count have no fixed relation, so every stock item
--  carries its own bridge between them:
--      grams_per_piece : 1 pc  weighs N g     (pcs <-> kg/g)
--      ml_per_piece    : 1 pc  holds  N ml    (pcs <-> l/ml)
--      grams_per_ml    : 1 ml  weighs N g     (l/ml <-> kg/g)
--  A common ingredient gets a general estimate by name; a value typed by the
--  restaurant (the *_custom flag) always wins and is never overwritten. An
--  unknown ingredient is NOT guessed: the conversion is refused until someone
--  says how much one piece weighs.
--  Safe to re-run.
-- =====================================================================

-- ---------------------------------------------------------------------
-- General estimates, shared by all restaurants.
-- Weights are for the WHOLE item as bought (with peel, shell, stone), because
-- that is what the supplier's scale weighs.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS general_measures (
    name            text PRIMARY KEY,                    -- lower case, singular
    grams_per_piece numeric(14,4) CHECK (grams_per_piece > 0),
    grams_per_ml    numeric(10,4) CHECK (grams_per_ml > 0)
);

INSERT INTO general_measures (name, grams_per_piece, grams_per_ml) VALUES
 -- fruit
 ('apple',180,NULL), ('avocado',200,NULL), ('banana',180,NULL), ('coconut',700,NULL),
 ('grapefruit',350,NULL), ('kiwi',75,NULL), ('lemon',100,NULL), ('lime',65,NULL),
 ('mandarin',100,NULL), ('mango',300,NULL), ('orange',200,NULL), ('papaya',1000,NULL),
 ('peach',150,NULL), ('pear',180,NULL), ('pineapple',1500,NULL), ('plum',65,NULL),
 ('pomegranate',280,NULL), ('strawberry',15,NULL), ('tangerine',100,NULL),
 ('watermelon',5000,NULL),
 -- vegetables
 ('aubergine',450,NULL), ('beetroot',130,NULL), ('bell pepper',150,NULL),
 ('broccoli',500,NULL), ('cabbage',1000,NULL), ('capsicum',150,NULL), ('carrot',70,NULL),
 ('cauliflower',900,NULL), ('cherry tomato',17,NULL), ('chili',10,NULL),
 ('cucumber',300,NULL), ('eggplant',450,NULL), ('garlic bulb',50,NULL),
 ('garlic clove',5,NULL), ('garlic head',50,NULL), ('green onion',15,NULL),
 ('green pepper',150,NULL), ('jalapeno',15,NULL), ('lettuce',500,NULL),
 ('mushroom',18,NULL), ('onion',150,NULL), ('potato',170,NULL), ('shallot',30,NULL),
 ('spring onion',15,NULL), ('sweet potato',200,NULL), ('tomato',120,NULL),
 ('zucchini',200,NULL),
 -- protein, dairy, bakery
 ('beef patty',115,NULL), ('burger patty',115,NULL), ('cheese slice',20,NULL),
 ('slice cheese',20,NULL), ('chicken breast',200,NULL), ('egg',55,NULL),
 ('whole chicken',1400,NULL), ('bread slice',30,NULL), ('burger bun',55,NULL),
 ('croissant',57,NULL), ('hot dog bun',45,NULL), ('tortilla',45,NULL),
 -- liquids and powders
 ('butter',NULL,0.95), ('cooking oil',NULL,0.92), ('cream',NULL,1.00), ('flour',NULL,0.53),
 ('honey',NULL,1.42), ('ketchup',NULL,1.15), ('mayonnaise',NULL,0.95), ('milk',NULL,1.03),
 ('oil',NULL,0.92), ('olive oil',NULL,0.92), ('palm oil',NULL,0.92), ('rice',NULL,0.85),
 ('salt',NULL,1.20), ('soy sauce',NULL,1.15), ('sugar',NULL,0.85),
 ('sunflower oil',NULL,0.92), ('tomato paste',NULL,1.10), ('tomato sauce',NULL,1.05),
 ('vegetable oil',NULL,0.92), ('vinegar',NULL,1.01), ('water',NULL,1.00),
 ('yogurt',NULL,1.03)
ON CONFLICT (name) DO UPDATE
   SET grams_per_piece = EXCLUDED.grams_per_piece,
       grams_per_ml    = EXCLUDED.grams_per_ml;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'erp_app') THEN
        GRANT SELECT ON general_measures TO erp_app;
    END IF;
END $$;

-- 'Fresh Tomatoes ' -> 'fresh tomato': lower case, letters only, singular words.
CREATE OR REPLACE FUNCTION measure_key(p_name text)
RETURNS text LANGUAGE sql IMMUTABLE AS $$
    SELECT string_agg(
               CASE WHEN w ~ 'ies$' AND length(w) > 4 THEN regexp_replace(w, 'ies$', 'y')
                    WHEN w ~ '(o|ch|sh)es$'           THEN regexp_replace(w, 'es$', '')
                    WHEN w ~ '[^s]s$' AND length(w) > 3 THEN left(w, -1)
                    ELSE w END, ' ' ORDER BY n)
      FROM regexp_split_to_table(
               btrim(regexp_replace(lower(p_name), '[^a-z]+', ' ', 'g')), ' '
           ) WITH ORDINALITY AS t(w, n);
$$;

-- The estimate for an item name. The whole name has to match (apart from words
-- such as "fresh" or "red"), so "Banana Bread" never gets a banana's weight.
CREATE OR REPLACE FUNCTION find_general_measure(p_name text)
RETURNS general_measures LANGUAGE sql STABLE AS $$
    SELECT g.*
      FROM general_measures g
     WHERE measure_key(g.name) IN (
               measure_key(p_name),
               btrim(regexp_replace(measure_key(p_name),
                   '\m(fresh|ripe|raw|local|imported|organic|red|green|yellow|white|brown)\M *', '', 'g')))
     ORDER BY (measure_key(g.name) = measure_key(p_name)) DESC
     LIMIT 1;
$$;

-- ---------------------------------------------------------------------
-- The bridge lives on the stock item
-- ---------------------------------------------------------------------
ALTER TABLE stock_items
    ADD COLUMN IF NOT EXISTS grams_per_piece        numeric(14,4) CHECK (grams_per_piece > 0),
    ADD COLUMN IF NOT EXISTS ml_per_piece           numeric(14,4) CHECK (ml_per_piece > 0),
    ADD COLUMN IF NOT EXISTS grams_per_ml           numeric(10,4) CHECK (grams_per_ml > 0),
    ADD COLUMN IF NOT EXISTS grams_per_piece_custom boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS grams_per_ml_custom    boolean NOT NULL DEFAULT false;

-- Convert an amount of one stock item into the unit its stock is kept in.
-- Every deduction, purchase and cost goes through here, so they always agree.
CREATE OR REPLACE FUNCTION to_stock_qty(p_item stock_items, p_qty numeric, p_from text)
RETURNS numeric LANGUAGE plpgsql STABLE AS $$
DECLARE f units; t units; v_small numeric;
BEGIN
    IF p_qty IS NULL OR p_from IS NULL THEN RETURN NULL; END IF;
    IF p_from = p_item.unit_code THEN RETURN p_qty; END IF;
    SELECT * INTO f FROM units WHERE code = p_from;
    SELECT * INTO t FROM units WHERE code = p_item.unit_code;
    IF f.base_code = t.base_code THEN
        RETURN p_qty * f.to_base_factor / t.to_base_factor;
    END IF;

    -- Amount in the small unit of its own kind: g, ml or pcs ...
    v_small := p_qty * f.to_base_factor * CASE WHEN f.base_code = 'pcs' THEN 1 ELSE 1000 END;
    -- ... then across to the small unit of the stock's kind.
    v_small := CASE f.base_code || '>' || t.base_code
        WHEN 'pcs>kg' THEN v_small * p_item.grams_per_piece
        WHEN 'kg>pcs' THEN v_small / p_item.grams_per_piece
        WHEN 'pcs>l'  THEN v_small * p_item.ml_per_piece
        WHEN 'l>pcs'  THEN v_small / p_item.ml_per_piece
        WHEN 'l>kg'   THEN v_small * p_item.grams_per_ml
        WHEN 'kg>l'   THEN v_small / p_item.grams_per_ml
    END;
    IF v_small IS NULL THEN
        RAISE EXCEPTION '"%" is stocked in % and cannot be converted from % yet. Set % for this item first.',
            p_item.name, p_item.unit_code, p_from,
            CASE WHEN 'pcs' NOT IN (f.base_code, t.base_code) THEN 'how much 1 litre weighs'
                 WHEN 'kg' IN (f.base_code, t.base_code)      THEN 'how much 1 piece weighs'
                 ELSE 'how much 1 piece holds' END;
    END IF;
    RETURN v_small / t.to_base_factor / CASE WHEN t.base_code = 'pcs' THEN 1 ELSE 1000 END;
END $$;

-- Fill in general estimates and remember which values are the restaurant's own.
-- Clearing a value (NULL) goes back to the general estimate.
CREATE OR REPLACE FUNCTION trg_stock_item_measures() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE g general_measures; v_piece_set boolean; v_ml_set boolean; v_unit text;
BEGIN
    IF TG_OP = 'INSERT' THEN
        v_piece_set := NEW.grams_per_piece IS NOT NULL;
        v_ml_set    := NEW.grams_per_ml IS NOT NULL;
    ELSE
        v_piece_set := NEW.grams_per_piece IS DISTINCT FROM OLD.grams_per_piece;
        v_ml_set    := NEW.grams_per_ml IS DISTINCT FROM OLD.grams_per_ml;
    END IF;
    IF v_piece_set THEN NEW.grams_per_piece_custom := NEW.grams_per_piece IS NOT NULL; END IF;
    IF v_ml_set    THEN NEW.grams_per_ml_custom    := NEW.grams_per_ml IS NOT NULL;    END IF;

    -- COALESCE keeps the old estimate when a renamed item is no longer recognised.
    g := find_general_measure(NEW.name);
    IF NOT NEW.grams_per_piece_custom THEN
        NEW.grams_per_piece := COALESCE(g.grams_per_piece, NEW.grams_per_piece);
    END IF;
    IF NOT NEW.grams_per_ml_custom THEN
        NEW.grams_per_ml := COALESCE(g.grams_per_ml, NEW.grams_per_ml);
    END IF;

    -- A recipe or draft purchase that needs a value must not lose it: the order
    -- or purchase would fail later, when it is too late to fix calmly.
    IF TG_OP = 'UPDATE' AND (NEW.unit_code <> OLD.unit_code
        OR (OLD.grams_per_piece IS NOT NULL AND NEW.grams_per_piece IS NULL)
        OR (OLD.ml_per_piece    IS NOT NULL AND NEW.ml_per_piece    IS NULL)
        OR (OLD.grams_per_ml    IS NOT NULL AND NEW.grams_per_ml    IS NULL)) THEN
        FOR v_unit IN
            SELECT unit_code FROM recipe_lines WHERE stock_item_id = NEW.id
            UNION
            SELECT pl.unit_code FROM purchase_lines pl JOIN purchases p ON p.id = pl.purchase_id
             WHERE pl.stock_item_id = NEW.id AND NOT p.is_posted
        LOOP
            PERFORM to_stock_qty(NEW, 1, v_unit);
        END LOOP;
    END IF;
    RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS stock_item_measures ON stock_items;
CREATE TRIGGER stock_item_measures
BEFORE INSERT OR UPDATE OF name, unit_code, grams_per_piece, ml_per_piece, grams_per_ml ON stock_items
FOR EACH ROW EXECUTE FUNCTION trg_stock_item_measures();

-- Existing items: touching the name makes the trigger look up the estimates.
UPDATE stock_items SET name = name
 WHERE grams_per_piece IS NULL OR grams_per_ml IS NULL;

-- Refuse a recipe / purchase line that could not be converted later.
CREATE OR REPLACE FUNCTION trg_line_convertible() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE s stock_items;
BEGIN
    SELECT * INTO s FROM stock_items WHERE id = NEW.stock_item_id;
    IF FOUND THEN PERFORM to_stock_qty(s, NEW.qty, NEW.unit_code); END IF;
    RETURN NEW;                       -- an unknown item is left to the foreign key
END $$;

DROP TRIGGER IF EXISTS recipe_line_convertible ON recipe_lines;
CREATE TRIGGER recipe_line_convertible
BEFORE INSERT OR UPDATE OF stock_item_id, unit_code ON recipe_lines
FOR EACH ROW EXECUTE FUNCTION trg_line_convertible();

DROP TRIGGER IF EXISTS purchase_line_convertible ON purchase_lines;
CREATE TRIGGER purchase_line_convertible
BEFORE INSERT OR UPDATE OF stock_item_id, unit_code ON purchase_lines
FOR EACH ROW EXECUTE FUNCTION trg_line_convertible();

-- ---------------------------------------------------------------------
-- Same functions and view as before, now converting with to_stock_qty()
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION post_purchase(p_purchase uuid, p_user uuid DEFAULT NULL)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE p purchases; l record; v_qty numeric; v_cost numeric; s stock_items;
BEGIN
    SELECT * INTO p FROM purchases WHERE id = p_purchase FOR UPDATE;
    IF p.is_posted THEN RAISE EXCEPTION 'Purchase already posted'; END IF;

    FOR l IN SELECT * FROM purchase_lines WHERE purchase_id = p_purchase LOOP
        SELECT * INTO s FROM stock_items WHERE id = l.stock_item_id FOR UPDATE;
        v_qty  := to_stock_qty(s, l.qty, l.unit_code);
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

CREATE OR REPLACE FUNCTION complete_order(p_order uuid, p_user uuid DEFAULT NULL)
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
               SUM( oi.qty * to_stock_qty(si, rl.qty, rl.unit_code)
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

CREATE OR REPLACE VIEW v_menu_cost AS
SELECT mi.restaurant_id, mi.id AS menu_item_id, mi.name, mi.price,
       round(COALESCE(SUM(to_stock_qty(si, rl.qty, rl.unit_code)
                          * (1 + rl.waste_percent/100) * si.avg_unit_cost),0), 2) AS recipe_cost,
       CASE WHEN mi.price > 0 THEN round(100 * COALESCE(SUM(to_stock_qty(si, rl.qty, rl.unit_code)
                          * (1 + rl.waste_percent/100) * si.avg_unit_cost),0) / mi.price, 1) END AS food_cost_percent
  FROM menu_items mi
  LEFT JOIN recipe_lines rl ON rl.menu_item_id = mi.id
  LEFT JOIN stock_items  si ON si.id = rl.stock_item_id
 GROUP BY mi.restaurant_id, mi.id, mi.name, mi.price;
