'use strict';

const express = require('express');
const asyncHandler = require('../../utils/asyncHandler');
const db = require('../../db');

const router = express.Router();

// Units are shared by all restaurants and read-only through the API.
router.get(
  '/',
  asyncHandler(async (_req, res) => {
    const { rows } = await db.query(
      'SELECT code, name, base_code, to_base_factor FROM units ORDER BY base_code, to_base_factor DESC'
    );
    res.json({ data: rows });
  })
);

module.exports = router;
