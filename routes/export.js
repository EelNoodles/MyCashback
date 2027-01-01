'use strict';

const express = require('express');
const ctrl = require('../controllers/exportController');

const router = express.Router();
router.get('/transactions.csv', ctrl.transactionsCsv);
router.get('/backup.json', ctrl.backup);

module.exports = router;
