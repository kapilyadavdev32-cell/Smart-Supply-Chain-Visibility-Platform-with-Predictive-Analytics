const express = require('express');
const router = express.Router();
const Shipment = require('../models/Shipment');
const Inventory = require('../models/Inventory');
const logger = require('../utils/logger');

/**
 * @swagger
 * /api/alerts:
 *   get:
 *     summary: Get all active alerts
 *     security:
 *       - bearerAuth: []
 */
router.get('/', async (req, res) => {
  try {
    const { severity, resolved = 'false' } = req.query;
    
    const shipmentAlerts = await Shipment.aggregate([
      { $unwind: '$alerts' },
      {
        $match: {
          'alerts.resolved': resolved === 'true',
          ...(severity && { 'alerts.severity': severity })
        }
      },
      {
        $project: {
          type: 'shipment',
          entityId: '$_id',
          trackingNumber: '$trackingNumber',
          alert: '$alerts'
        }
      },
      { $sort: { 'alert.timestamp': -1 } },
      { $limit: 50 }
    ]);
    
    const inventoryAlerts = await Inventory.aggregate([
      { $unwind: '$alerts' },
      {
        $match: {
          'alerts.resolved': resolved === 'true',
          ...(severity && { 'alerts.severity': severity })
        }
      },
      {
        $project: {
          type: 'inventory',
          entityId: '$_id',
          sku: '$sku',
          name: '$name',
          alert: '$alerts'
        }
      },
      { $sort: { 'alert.timestamp': -1 } },
      { $limit: 50 }
    ]);
    
    const allAlerts = [...shipmentAlerts, ...inventoryAlerts]
      .sort((a, b) => b.alert.timestamp - a.alert.timestamp);
    
    res.json({
      total: allAlerts.length,
      alerts: allAlerts
    });
  } catch (error) {
    logger.error('Error fetching alerts:', error);
    res.status(500).json({ error: 'Failed to fetch alerts' });
  }
});

/**
 * @swagger
 * /api/alerts/{id}/resolve:
 *   put:
 *     summary: Resolve an alert
 *     security:
 *       - bearerAuth: []
 */
router.put('/:type/:entityId/:alertId/resolve', async (req, res) => {
  try {
    const { type, entityId, alertId } = req.params;
    
    let Model;
    if (type === 'shipment') {
      Model = Shipment;
    } else if (type === 'inventory') {
      Model = Inventory;
    } else {
      return res.status(400).json({ error: 'Invalid alert type' });
    }
    
    const entity = await Model.findById(entityId);
    if (!entity) {
      return res.status(404).json({ error: 'Entity not found' });
    }
    
    const alert = entity.alerts.id(alertId);
    if (!alert) {
      return res.status(404).json({ error: 'Alert not found' });
    }
    
    alert.resolved = true;
    alert.resolvedAt = new Date();
    await entity.save();
    
    res.json({
      success: true,
      alert
    });
  } catch (error) {
    logger.error('Error resolving alert:', error);
    res.status(500).json({ error: 'Failed to resolve alert' });
  }
});

/**
 * @swagger
 * /api/alerts/subscribe:
 *   post:
 *     summary: Subscribe to alert notifications
 *     security:
 *       - bearerAuth: []
 */
router.post('/subscribe', async (req, res) => {
  try {
    const { alertTypes, severities, entities } = req.body;
    
    global.io.to(`alerts-${req.user.id}`).emit('subscription-updated', {
      alertTypes,
      severities,
      entities
    });
    
    res.json({
      success: true,
      subscription: {
        userId: req.user.id,
        alertTypes,
        severities,
        entities
      }
    });
  } catch (error) {
    logger.error('Error subscribing to alerts:', error);
    res.status(500).json({ error: 'Failed to subscribe to alerts' });
  }
});

module.exports = router;