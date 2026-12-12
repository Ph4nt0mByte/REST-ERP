'use strict';

const db = require('../../db');
const ApiError = require('../../utils/ApiError');
const { hashPassword } = require('../../utils/password');

const REST_COLS =
  'id, name, phone, address, currency, timezone, vat_percent, service_charge_percent, is_active, created_at';

async function get(req, res) {
  const { rows } = await db.query(`SELECT ${REST_COLS} FROM restaurants WHERE id = $1`, [
    req.restaurantId,
  ]);
  if (rows.length === 0) throw ApiError.notFound('Restaurant not found');
  res.json({ data: rows[0] });
}

async function update(req, res) {
  const allowed = [
    'name',
    'phone',
    'address',
    'currency',
    'timezone',
    'vat_percent',
    'service_charge_percent',
    'is_active',
  ];
  const sets = [];
  const params = [];
  for (const col of allowed) {
    if (req.body[col] !== undefined) {
      params.push(req.body[col]);
      sets.push(`${col} = $${params.length}`);
    }
  }
  if (sets.length === 0) throw ApiError.badRequest('No updatable fields provided');
  params.push(req.restaurantId);
  const { rows } = await db.query(
    `UPDATE restaurants SET ${sets.join(', ')} WHERE id = $${params.length} RETURNING ${REST_COLS}`,
    params
  );
  res.json({ data: rows[0] });
}

// ---- members (restaurant_users) ----

async function listMembers(req, res) {
  const { rows } = await db.query(
    `SELECT u.id AS user_id, u.full_name, u.email, u.phone, u.is_active, ru.role
       FROM restaurant_users ru
       JOIN app_users u ON u.id = ru.user_id
      WHERE ru.restaurant_id = $1
      ORDER BY u.full_name`,
    [req.restaurantId]
  );
  res.json({ data: rows });
}

/**
 * Add a member. If `user_id` is given, link an existing login. Otherwise
 * create a new login from the provided details, then link it.
 */
async function addMember(req, res) {
  const { role } = req.body;

  const result = await db.withTransaction(async (c) => {
    let userId = req.body.user_id;

    if (!userId) {
      const { full_name, email, phone, password } = req.body;
      if (!full_name || !password) {
        throw ApiError.badRequest('full_name and password are required to create a new user');
      }
      const password_hash = await hashPassword(password);
      const u = await c.query(
        `INSERT INTO app_users (full_name, email, phone, password_hash)
         VALUES ($1, $2, $3, $4) RETURNING id`,
        [full_name, email ?? null, phone ?? null, password_hash]
      );
      userId = u.rows[0].id;
    } else {
      const exists = await c.query('SELECT 1 FROM app_users WHERE id = $1', [userId]);
      if (exists.rows.length === 0) throw ApiError.notFound('User not found');
    }

    await c.query(
      `INSERT INTO restaurant_users (restaurant_id, user_id, role)
       VALUES ($1, $2, $3)
       ON CONFLICT (restaurant_id, user_id) DO UPDATE SET role = EXCLUDED.role`,
      [req.restaurantId, userId, role]
    );

    const { rows } = await c.query(
      `SELECT u.id AS user_id, u.full_name, u.email, u.phone, ru.role
         FROM restaurant_users ru JOIN app_users u ON u.id = ru.user_id
        WHERE ru.restaurant_id = $1 AND ru.user_id = $2`,
      [req.restaurantId, userId]
    );
    return rows[0];
  });

  res.status(201).json({ data: result });
}

async function updateMemberRole(req, res) {
  const { rows } = await db.query(
    `UPDATE restaurant_users SET role = $1
      WHERE restaurant_id = $2 AND user_id = $3
      RETURNING user_id, role`,
    [req.body.role, req.restaurantId, req.params.userId]
  );
  if (rows.length === 0) throw ApiError.notFound('Member not found');
  res.json({ data: rows[0] });
}

/**
 * Reset a member's login password. Owners/managers use this when one of their
 * staff forgets a password. Scoped to this restaurant: the target must be a
 * member here, and platform super-admin accounts cannot be reset this way.
 */
async function resetMemberPassword(req, res) {
  const { userId } = req.params;

  const { rows: members } = await db.query(
    `SELECT u.is_admin
       FROM restaurant_users ru
       JOIN app_users u ON u.id = ru.user_id
      WHERE ru.restaurant_id = $1 AND ru.user_id = $2`,
    [req.restaurantId, userId]
  );
  if (members.length === 0) throw ApiError.notFound('Member not found');
  if (members[0].is_admin) {
    throw ApiError.forbidden('You cannot reset a platform administrator password');
  }

  const password_hash = await hashPassword(req.body.password);
  await db.query(`UPDATE app_users SET password_hash = $2 WHERE id = $1`, [userId, password_hash]);
  res.json({ data: { user_id: userId } });
}

async function removeMember(req, res) {
  if (req.params.userId === req.user.id) {
    throw ApiError.badRequest('You cannot remove yourself');
  }
  const { rowCount } = await db.query(
    `DELETE FROM restaurant_users WHERE restaurant_id = $1 AND user_id = $2`,
    [req.restaurantId, req.params.userId]
  );
  if (rowCount === 0) throw ApiError.notFound('Member not found');
  res.status(204).send();
}

// ---- order type settings (RLS table) ----

async function listOrderTypeSettings(req, res) {
  const { rows } = await req.tenant((c) =>
    c.query(
      `SELECT order_type, is_enabled, extra_fee FROM order_type_settings ORDER BY order_type`
    )
  );
  res.json({ data: rows });
}

async function upsertOrderTypeSetting(req, res) {
  const { order_type } = req.params;
  const { is_enabled, extra_fee } = req.body;
  const { rows } = await req.tenant((c) =>
    c.query(
      `INSERT INTO order_type_settings (restaurant_id, order_type, is_enabled, extra_fee)
       VALUES (current_setting('app.restaurant_id')::uuid, $1, COALESCE($2, true), COALESCE($3, 0))
       ON CONFLICT (restaurant_id, order_type)
       DO UPDATE SET is_enabled = COALESCE($2, order_type_settings.is_enabled),
                     extra_fee  = COALESCE($3, order_type_settings.extra_fee)
       RETURNING order_type, is_enabled, extra_fee`,
      [order_type, is_enabled ?? null, extra_fee ?? null]
    )
  );
  res.json({ data: rows[0] });
}

module.exports = {
  get,
  update,
  listMembers,
  addMember,
  updateMemberRole,
  resetMemberPassword,
  removeMember,
  listOrderTypeSettings,
  upsertOrderTypeSetting,
};
