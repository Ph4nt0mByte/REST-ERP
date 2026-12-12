'use strict';

const db = require('../../db');
const ApiError = require('../../utils/ApiError');
const { hashPassword, verifyPassword } = require('../../utils/password');
const { signToken } = require('../../utils/jwt');

const PUBLIC_USER = 'id, full_name, phone, email, is_active, is_admin, created_at';

async function restaurantsForUser(userId) {
  const { rows } = await db.query(
    `SELECT r.id, r.name, r.currency, r.timezone, ru.role
       FROM restaurant_users ru
       JOIN restaurants r ON r.id = ru.restaurant_id
      WHERE ru.user_id = $1 AND r.is_active = true
      ORDER BY r.name`,
    [userId]
  );
  return rows;
}

function issue(user) {
  return signToken({ sub: user.id, name: user.full_name });
}

/**
 * Sign up a new owner together with their first restaurant, in one
 * transaction. This is the only way to bootstrap a tenant.
 */
async function signup(req, res) {
  const { full_name, email, phone, password, restaurant } = req.body;

  const result = await db.withTransaction(async (c) => {
    const password_hash = await hashPassword(password);

    const userRes = await c.query(
      `INSERT INTO app_users (full_name, email, phone, password_hash)
       VALUES ($1, $2, $3, $4)
       RETURNING ${PUBLIC_USER}`,
      [full_name, email ?? null, phone ?? null, password_hash]
    );
    const user = userRes.rows[0];

    const restRes = await c.query(
      `INSERT INTO restaurants (name, phone, address, currency, timezone, vat_percent, service_charge_percent)
       VALUES ($1, $2, $3, COALESCE($4,'ETB'), COALESCE($5,'Africa/Addis_Ababa'), COALESCE($6,0), COALESCE($7,0))
       RETURNING id, name, currency, timezone, vat_percent, service_charge_percent`,
      [
        restaurant.name,
        restaurant.phone ?? null,
        restaurant.address ?? null,
        restaurant.currency,
        restaurant.timezone,
        restaurant.vat_percent,
        restaurant.service_charge_percent,
      ]
    );
    const rest = restRes.rows[0];

    await c.query(
      `INSERT INTO restaurant_users (restaurant_id, user_id, role) VALUES ($1, $2, 'owner')`,
      [rest.id, user.id]
    );

    return { user, rest };
  });

  const token = issue(result.user);
  res.status(201).json({
    token,
    user: result.user,
    restaurants: [{ ...result.rest, role: 'owner' }],
  });
}

async function login(req, res) {
  const { identifier, password } = req.body;

  const { rows } = await db.query(
    `SELECT id, full_name, phone, email, password_hash, is_active, is_admin
       FROM app_users
      WHERE (email = $1 OR phone = $1)`,
    [identifier]
  );
  const user = rows[0];
  if (!user || !user.is_active) throw ApiError.unauthorized('Invalid credentials');

  const ok = await verifyPassword(password, user.password_hash);
  if (!ok) throw ApiError.unauthorized('Invalid credentials');

  delete user.password_hash;
  const token = issue(user);
  const restaurants = await restaurantsForUser(user.id);
  res.json({ token, user, restaurants });
}

async function me(req, res) {
  const { rows } = await db.query(`SELECT ${PUBLIC_USER} FROM app_users WHERE id = $1`, [
    req.user.id,
  ]);
  if (rows.length === 0) throw ApiError.notFound('User not found');
  const restaurants = await restaurantsForUser(req.user.id);
  res.json({ user: rows[0], restaurants });
}

/**
 * Change the signed-in user's own password. Requires the current password so a
 * stolen/forgotten session cannot silently take over the account.
 */
async function changePassword(req, res) {
  const { current_password, new_password } = req.body;

  const { rows } = await db.query(
    `SELECT password_hash FROM app_users WHERE id = $1 AND is_active = true`,
    [req.user.id]
  );
  if (rows.length === 0) throw ApiError.notFound('User not found');

  const ok = await verifyPassword(current_password, rows[0].password_hash);
  if (!ok) throw ApiError.badRequest('Your current password is incorrect');

  const password_hash = await hashPassword(new_password);
  await db.query(`UPDATE app_users SET password_hash = $2 WHERE id = $1`, [
    req.user.id,
    password_hash,
  ]);
  res.json({ data: { ok: true } });
}

module.exports = { signup, login, me, changePassword };
