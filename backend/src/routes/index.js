'use strict';

const express = require('express');
const authenticate = require('../middleware/auth');
const tenant = require('../middleware/tenant');
const requireAdmin = require('../middleware/requireAdmin');

const authRoutes = require('../modules/auth/auth.routes');
const adminRoutes = require('../modules/admin/admin.routes');
const restaurantRoutes = require('../modules/restaurants/restaurants.routes');
const unitRoutes = require('../modules/units/units.routes');

const stockCategoryRoutes = require('../modules/stock/stockCategories.routes');
const stockItemRoutes = require('../modules/stock/stockItems.routes');
const stockMovementRoutes = require('../modules/stock/stockMovements.routes');
const stockCountRoutes = require('../modules/stock/stockCounts.routes');

const menuCategoryRoutes = require('../modules/menu/menuCategories.routes');
const menuItemRoutes = require('../modules/menu/menuItems.routes');
const recipeRoutes = require('../modules/menu/recipes.routes');
const packagingRoutes = require('../modules/menu/packaging.routes');

const supplierRoutes = require('../modules/suppliers/suppliers.routes');
const purchaseRoutes = require('../modules/purchases/purchases.routes');
const orderRoutes = require('../modules/orders/orders.routes');

const staffRoutes = require('../modules/staff/staff.routes');
const salaryRoutes = require('../modules/staff/salaryPayments.routes');

const paymentMethodRoutes = require('../modules/finance/paymentMethods.routes');
const expenseCategoryRoutes = require('../modules/finance/expenseCategories.routes');
const expenseRoutes = require('../modules/finance/expenses.routes');
const dailyClosingRoutes = require('../modules/finance/dailyClosings.routes');

const diningTableRoutes = require('../modules/tables/diningTables.routes');
const reportRoutes = require('../modules/reports/reports.routes');

const webhookRoutes = require('../modules/webhook/webhook.routes');

const router = express.Router();

// GitHub webhook endpoint (public, authenticated via signature verification).
router.use('/webhook', webhookRoutes);

// Public auth endpoints (signup / login) + /auth/me (auth inside the module).
router.use('/auth', authRoutes);

// Platform super-admin endpoints. Authenticated but NOT tenant-scoped — they
// act across every restaurant, so they run requireAdmin instead of tenant.
router.use('/admin', authenticate, requireAdmin, adminRoutes);

// Everything below requires a valid token AND a restaurant context header.
const secured = express.Router();
secured.use(authenticate, tenant);

secured.use('/units', unitRoutes);
secured.use('/restaurant', restaurantRoutes);

secured.use('/stock-categories', stockCategoryRoutes);
secured.use('/stock-items', stockItemRoutes);
secured.use('/stock-movements', stockMovementRoutes);
secured.use('/stock-counts', stockCountRoutes);

secured.use('/menu-categories', menuCategoryRoutes);
secured.use('/menu-items', menuItemRoutes);
secured.use('/recipes', recipeRoutes);
secured.use('/packaging-rules', packagingRoutes);

secured.use('/suppliers', supplierRoutes);
secured.use('/purchases', purchaseRoutes);
secured.use('/orders', orderRoutes);

secured.use('/staff', staffRoutes);
secured.use('/salary-payments', salaryRoutes);

secured.use('/payment-methods', paymentMethodRoutes);
secured.use('/expense-categories', expenseCategoryRoutes);
secured.use('/expenses', expenseRoutes);
secured.use('/daily-closings', dailyClosingRoutes);

secured.use('/dining-tables', diningTableRoutes);
secured.use('/reports', reportRoutes);

router.use(secured);

module.exports = router;
