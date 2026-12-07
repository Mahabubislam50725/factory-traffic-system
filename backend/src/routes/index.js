const express = require('express');
const router = express.Router();

const junctionCtrl = require('../controllers/junctionController');
const telemetryCtrl = require('../controllers/telemetryController');
const controllerCtrl = require('../controllers/controllerController');

// Junction routes
router.post('/junctions', junctionCtrl.createJunction);
router.get('/junctions', junctionCtrl.listJunctions);
router.get('/junctions/:id', junctionCtrl.getJunction);
router.post('/junctions/:id/commands', junctionCtrl.sendCommand);
router.get('/junctions/:id/history', junctionCtrl.getHistory);

// Telemetry
router.post('/telemetry/events', telemetryCtrl.ingestEvent);

// Controller simulation
router.post('/controller/ack', controllerCtrl.handleControllerResponse);
router.get('/controller/pending', controllerCtrl.getPendingCommands);

module.exports = router;
