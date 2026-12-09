'use strict';

const express = require('express');
const asyncHandler = require('./asyncHandler');
const validate = require('../middleware/validate');
const authorize = require('../middleware/authorize');
const ApiError = require('./ApiError');
const { idParam, pagination } = require('./schemas');

/**
 * Build a tenant-scoped CRUD router for a table whose primary key is a single
 * `id` uuid column and which has a `restaurant_id` column. All queries run
 * inside the request's tenant transaction, so Row-Level Security applies.
 *
 * @param {object} cfg
 * @param {string}   cfg.table         - table name
 * @param {string[]} cfg.insertable    - columns a client may set on create
 * @param {string[]} cfg.updatable     - columns a client may change on update
 * @param {string}   [cfg.selectColumns='*']
 * @param {string}   [cfg.orderBy='created_at DESC']
 * @param {string[]} [cfg.filters=[]]   - query params usable as equality filters
 * @param {{create: import('zod').ZodTypeAny, update: import('zod').ZodTypeAny, query?: import('zod').ZodTypeAny}} cfg.schemas
 * @param {string[]} [cfg.writeRoles]   - roles allowed to create/update/delete (default: all members)
 * @returns {import('express').Router}
 */
module.exports = function crudFactory(cfg) {
  const {
    table,
    insertable,
    updatable,
    selectColumns = '*',
    orderBy = 'created_at DESC',
    filters = [],
    schemas,
    writeRoles,
  } = cfg;

  const router = express.Router();
  const writeGuards = writeRoles ? [authorize(...writeRoles)] : [];

  const listQuerySchema = (schemas.query || pagination);

  // LIST
  router.get(
    '/',
    validate({ query: listQuerySchema }),
    asyncHandler(async (req, res) => {
      const where = ['restaurant_id = current_setting(\'app.restaurant_id\')::uuid'];
      const params = [];
      for (const f of filters) {
        if (req.query[f] !== undefined) {
          params.push(req.query[f]);
          where.push(`${f} = $${params.length}`);
        }
      }
      const limit = req.query.limit ?? 100;
      const offset = req.query.offset ?? 0;
      params.push(limit, offset);

      const sql = `SELECT ${selectColumns} FROM ${table}
                    WHERE ${where.join(' AND ')}
                    ORDER BY ${orderBy}
                    LIMIT $${params.length - 1} OFFSET $${params.length}`;

      const rows = await req.tenant((c) => c.query(sql, params)).then((r) => r.rows);
      res.json({ data: rows });
    })
  );

  // GET ONE
  router.get(
    '/:id',
    validate({ params: idParam }),
    asyncHandler(async (req, res) => {
      const { rows } = await req.tenant((c) =>
        c.query(`SELECT ${selectColumns} FROM ${table} WHERE id = $1`, [req.params.id])
      );
      if (rows.length === 0) throw ApiError.notFound(`${table} not found`);
      res.json({ data: rows[0] });
    })
  );

  // CREATE
  router.post(
    '/',
    ...writeGuards,
    validate({ body: schemas.create }),
    asyncHandler(async (req, res) => {
      const cols = ['restaurant_id'];
      const values = ["current_setting('app.restaurant_id')::uuid"];
      const params = [];
      for (const col of insertable) {
        if (req.body[col] !== undefined) {
          params.push(req.body[col]);
          cols.push(col);
          values.push(`$${params.length}`);
        }
      }
      const sql = `INSERT INTO ${table} (${cols.join(', ')})
                   VALUES (${values.join(', ')})
                   RETURNING ${selectColumns}`;
      const { rows } = await req.tenant((c) => c.query(sql, params));
      res.status(201).json({ data: rows[0] });
    })
  );

  // UPDATE (partial)
  router.patch(
    '/:id',
    ...writeGuards,
    validate({ params: idParam, body: schemas.update }),
    asyncHandler(async (req, res) => {
      const sets = [];
      const params = [];
      for (const col of updatable) {
        if (req.body[col] !== undefined) {
          params.push(req.body[col]);
          sets.push(`${col} = $${params.length}`);
        }
      }
      if (sets.length === 0) throw ApiError.badRequest('No updatable fields provided');
      params.push(req.params.id);
      const sql = `UPDATE ${table} SET ${sets.join(', ')}
                   WHERE id = $${params.length}
                   RETURNING ${selectColumns}`;
      const { rows } = await req.tenant((c) => c.query(sql, params));
      if (rows.length === 0) throw ApiError.notFound(`${table} not found`);
      res.json({ data: rows[0] });
    })
  );

  // DELETE
  router.delete(
    '/:id',
    ...writeGuards,
    validate({ params: idParam }),
    asyncHandler(async (req, res) => {
      const { rowCount } = await req.tenant((c) =>
        c.query(`DELETE FROM ${table} WHERE id = $1`, [req.params.id])
      );
      if (rowCount === 0) throw ApiError.notFound(`${table} not found`);
      res.status(204).send();
    })
  );

  return router;
};
