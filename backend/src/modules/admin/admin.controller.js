'use strict';

const db = require('../../db');
const ApiError = require('../../utils/ApiError');
const { hashPassword } = require('../../utils/password');

// Platform-wide counts for the admin dashboard header.
async function stats(_req, res) {
  const { rows } = await db.query(
    `SELECT
        (SELECT count(*) FROM restaurants)                       AS restaurants,
        (SELECT count(*) FROM restaurants WHERE is_active)       AS active_restaurants,
        (SELECT count(*) FROM app_users)                         AS users,
        (SELECT count(*) FROM app_users WHERE is_admin)          AS admins`
  );
  res.json({ data: rows[0] });
}

// Every restaurant with its owner and a member count.
async function listRestaurants(_req, res) {
  const { rows } = await db.query(
    `SELECT r.id, r.name, r.phone, r.address, r.currency, r.timezone,
            r.vat_percent, r.service_charge_percent, r.is_active, r.created_at,
            o.id        AS owner_id,
            o.full_name AS owner_name,
            o.email     AS owner_email,
            o.phone     AS owner_phone,
            (SELECT count(*) FROM restaurant_users ru WHERE ru.restaurant_id = r.id) AS member_count
       FROM restaurants r
       LEFT JOIN LATERAL (
            SELECT u.id, u.full_name, u.email, u.phone
              FROM restaurant_users ru
              JOIN app_users u ON u.id = ru.user_id
             WHERE ru.restaurant_id = r.id AND ru.role = 'owner'
             ORDER BY u.full_name
             LIMIT 1
       ) o ON true
      ORDER BY r.created_at DESC`
  );
  res.json({ data: rows });
}

/**
 * Create a restaurant together with its owner, in one transaction. If a login
 * with the given email/phone already exists it is linked as the owner instead
 * of creating a duplicate (and the supplied password is ignored).
 */
async function createRestaurant(req, res) {
  const { restaurant, owner } = req.body;

  const result = await db.withTransaction(async (c) => {
    // Find or create the owner login.
    let userId;
    let ownerRow;
    const existing = await c.query(
      `SELECT ${'id, full_name, email, phone'} FROM app_users
        WHERE ($1::text IS NOT NULL AND email = $1)
           OR ($2::text IS NOT NULL AND phone = $2)
        LIMIT 1`,
      [owner.email ?? null, owner.phone ?? null]
    );
    if (existing.rows.length) {
      ownerRow = existing.rows[0];
      userId = ownerRow.id;
    } else {
      if (!owner.password) {
        throw ApiError.badRequest('A password is required to create a new owner login');
      }
      const password_hash = await hashPassword(owner.password);
      const u = await c.query(
        `INSERT INTO app_users (full_name, email, phone, password_hash)
         VALUES ($1, $2, $3, $4)
         RETURNING id, full_name, email, phone`,
        [owner.full_name, owner.email ?? null, owner.phone ?? null, password_hash]
      );
      ownerRow = u.rows[0];
      userId = ownerRow.id;
    }

    const r = await c.query(
      `INSERT INTO restaurants (name, phone, address, currency, timezone, vat_percent, service_charge_percent)
       VALUES ($1, $2, $3, COALESCE($4,'ETB'), COALESCE($5,'Africa/Addis_Ababa'), COALESCE($6,0), COALESCE($7,0))
       RETURNING id, name, phone, address, currency, timezone, vat_percent, service_charge_percent, is_active, created_at`,
      [
        restaurant.name,
        restaurant.phone ?? null,
        restaurant.address ?? null,
        restaurant.currency ?? null,
        restaurant.timezone ?? null,
        restaurant.vat_percent ?? null,
        restaurant.service_charge_percent ?? null,
      ]
    );
    const rest = r.rows[0];

    await c.query(
      `INSERT INTO restaurant_users (restaurant_id, user_id, role) VALUES ($1, $2, 'owner')
       ON CONFLICT (restaurant_id, user_id) DO UPDATE SET role = 'owner'`,
      [rest.id, userId]
    );

    return {
      ...rest,
      owner_name: ownerRow.full_name,
      owner_email: ownerRow.email,
      owner_phone: ownerRow.phone,
      member_count: 1,
      reused_owner: existing.rows.length > 0,
    };
  });

  res.status(201).json({ data: result });
}

/**
 * Reset any user's login password. Platform super-admins use this to help an
 * owner (or any member) who has forgotten or lost access to their password.
 */
async function resetUserPassword(req, res) {
  const password_hash = await hashPassword(req.body.password);
  const { rows } = await db.query(
    `UPDATE app_users SET password_hash = $2 WHERE id = $1
     RETURNING id, full_name, email, phone, is_admin, is_active`,
    [req.params.userId, password_hash]
  );
  if (rows.length === 0) throw ApiError.notFound('User not found');
  res.json({ data: rows[0] });
}

// Activate / deactivate a restaurant (a deactivated one disappears from its
// members' sign-in, since restaurantsForUser filters on r.is_active).
async function setActive(req, res) {
  const { rows } = await db.query(
    `UPDATE restaurants SET is_active = $2 WHERE id = $1
     RETURNING id, name, is_active`,
    [req.params.id, req.body.is_active]
  );
  if (rows.length === 0) throw ApiError.notFound('Restaurant not found');
  res.json({ data: rows[0] });
}

module.exports = { stats, listRestaurants, createRestaurant, setActive, resetUserPassword };
