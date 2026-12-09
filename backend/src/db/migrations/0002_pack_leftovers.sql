-- =====================================================================
--  Migration 0002 — "pack leftovers to go" for dine-in orders
--  Adds orders.pack_leftovers and updates complete_order() so a dine-in
--  order can also consume TAKEAWAY packaging (boxes + carry bag) and carry
--  the takeaway fee, while remaining a dine-in order.
--  Safe to re-run.
-- =====================================================================

ALTER TABLE orders ADD COLUMN IF NOT EXISTS pack_leftovers boolean NOT NULL DEFAULT false;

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
