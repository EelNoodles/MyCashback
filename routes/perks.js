'use strict';

const express = require('express');
const ctrl = require('../controllers/perkController');

const router = express.Router();

router.get('/', ctrl.list);
router.post('/', ctrl.create);
// Fixed paths before '/:id'
router.get('/catalog', ctrl.catalog);
router.post('/catalog', ctrl.addFromCatalog);
router.post('/import', ctrl.importPerks);
router.get('/brief', ctrl.brief);
router.get('/calendar', ctrl.getCalendar);
router.post('/calendar', ctrl.resetCalendar);
router.delete('/calendar', ctrl.removeCalendar);

router.get('/:id', ctrl.get);
router.put('/:id', ctrl.update);
router.delete('/:id', ctrl.remove);
router.post('/:id/claims', ctrl.addClaim);
router.put('/:id/claims/:cid', ctrl.updateClaim);
router.delete('/:id/claims/:cid', ctrl.removeClaim);

module.exports = router;
