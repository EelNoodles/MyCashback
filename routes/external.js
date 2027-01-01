'use strict';

const express = require('express');
const apiKeyAuth = require('../middleware/apiKeyAuth');
const ctrl = require('../controllers/externalController');

// Read-only endpoints for the user's own external tools, authenticated by
// the same self-issued API key as /api/ingest — mounted in app.js *before*
// the session authMiddleware so no browser login is needed.
const router = express.Router();
const read = apiKeyAuth.requireScope('read');

// Browser-based tools on other sites may call these: the key travels in a
// header and no cookie is involved, so any origin is fine.
router.use((req, res, next) => {
  res.set({ 'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': 'ETag, X-RateLimit-Remaining, Retry-After' });
  if (req.method !== 'OPTIONS') return next();
  res.set({ 'Access-Control-Allow-Methods': 'GET', 'Access-Control-Allow-Headers': 'Authorization, X-API-Key, If-None-Match', 'Access-Control-Max-Age': '86400' });
  return res.sendStatus(204);
});

router.use(apiKeyAuth);
// The lists other tools copy instead of keeping their own; any key may read them.
router.get('/lists', ctrl.lists);
router.get('/payment-methods', ctrl.listPaymentMethods);
router.get('/cards', ctrl.listCardsSummary);

router.use(read);
router.get('/events', ctrl.listEvents);
router.get('/recommend', ctrl.recommend);
router.get('/summary', ctrl.summary);
router.get('/transactions', ctrl.listTransactions);
router.get('/points', ctrl.listPoints);
router.get('/perks', ctrl.listPerks);
router.get('/cheatsheet', ctrl.cheatsheet);
router.get('/card-review', ctrl.cardReview);

module.exports = router;
