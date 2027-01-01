'use strict';

const express = require('express');
const apiKeyAuth = require('../middleware/apiKeyAuth');
const ctrl = require('../controllers/transactionController');
const perkCtrl = require('../controllers/perkController');

// Machine-to-machine write endpoints for an external bookkeeping system,
// authenticated by a self-issued API key (not the browser session) —
// mounted in app.js *before* the session authMiddleware.
const router = express.Router();

router.use(apiKeyAuth);
router.get('/card-transactions/:externalRef', apiKeyAuth.requireScope('read'), ctrl.ingestGet);

router.use(apiKeyAuth.requireScope('full'));
router.post('/card-transactions', ctrl.ingest);
router.post('/card-transactions/batch', ctrl.ingestBatch);
router.put('/card-transactions/:externalRef', ctrl.ingestUpdate);
router.delete('/card-transactions/:externalRef', ctrl.ingestDelete);
router.post('/perks', perkCtrl.importPerks);
router.post('/perk-claims', perkCtrl.ingestClaim);

module.exports = router;
