const express = require('express');
const router = express.Router();
const { body, validationResult } = require('express-validator');
const Shipment = require('../models/Shipment');
const AuditTrail = require('../models/AuditTrail');
const { predictDelay } = require('../services/predictiveAnalytics');
const { getCachedData, setCachedData } = require('../utils/redis');
const logger = require('../utils/logger');

/**
 * @swagger
 * /api/shipments:
 *   get:
 *     summary: Get all shipments
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *         description: Filter by status
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *         description: Number of items to return
 *     responses:
 *       200:
 *         description: List of shipments
 */
router.get('/', async (req, res) => {
  try {
    const { status, limit = 100, page = 1 } = req.query;
    const cacheKey = `shipments:${status || 'all'}:${page}:${limit}`;
    
    const cached = await getCachedData(cacheKey);
    if (cached) {
      return res.json(cached);
    }
    
    const query = status ? { status } : {};
    const skip = (page - 1) * limit;
    
    const shipments = await Shipment.find(query)
      .sort({ createdAt: -1 })
      .limit(parseInt(limit))
      .skip(skip)
      .lean();
    
    const total = await Shipment.countDocuments(query);
    
    const response = {
      shipments,
      pagination: {
        total,
        page: parseInt(page),
        pages: Math.ceil(total / limit)
      }
    };
    
    await setCachedData(cacheKey, response, 60);
    res.json(response);
  } catch (error) {
    logger.error('Error fetching shipments:', error);
    res.status(500).json({ error: 'Failed to fetch shipments' });
  }
});

/**
 * @swagger
 * /api/shipments/{id}:
 *   get:
 *     summary: Get shipment by ID
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 */
router.get('/:id', async (req, res) => {
  try {
    const shipment = await Shipment.findById(req.params.id);
    if (!shipment) {
      return res.status(404).json({ error: 'Shipment not found' });
    }
    res.json(shipment);
  } catch (error) {
    logger.error('Error fetching shipment:', error);
    res.status(500).json({ error: 'Failed to fetch shipment' });
  }
});

/**
 * @swagger
 * /api/shipments:
 *   post:
 *     summary: Create new shipment
 *     security:
 *       - bearerAuth: []
 */
router.post('/', [
  body('trackingNumber').notEmpty(),
  body('orderId').notEmpty(),
  body('origin').isObject(),
  body('destination').isObject(),
  body('cargo').isObject()
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ errors: errors.array() });
  }
  
  try {
    const shipment = new Shipment(req.body);
    await shipment.save();
    
    await AuditTrail.createAuditEntry({
      eventType: 'shipment_created',
      entityType: 'shipment',
      entityId: shipment._id.toString(),
      data: {
        trackingNumber: shipment.trackingNumber,
        origin: shipment.origin,
        destination: shipment.destination
      },
      actor: {
        userId: req.user.id,
        name: req.user.name,
        role: req.user.role
      }
    });
    
    const delayPrediction = await predictDelay(shipment);
    if (delayPrediction.delayed) {
      shipment.estimatedDelay = delayPrediction;
      await shipment.save();
    }
    
    global.io.emit('shipment-created', shipment);
    
    res.status(201).json(shipment);
  } catch (error) {
    logger.error('Error creating shipment:', error);
    res.status(500).json({ error: 'Failed to create shipment' });
  }
});

/**
 * @swagger
 * /api/shipments/{id}/location:
 *   put:
 *     summary: Update shipment location
 *     security:
 *       - bearerAuth: []
 */
router.put('/:id/location', [
  body('latitude').isFloat(),
  body('longitude').isFloat()
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ errors: errors.array() });
  }
  
  try {
    const shipment = await Shipment.findById(req.params.id);
    if (!shipment) {
      return res.status(404).json({ error: 'Shipment not found' });
    }
    
    const location = {
      latitude: req.body.latitude,
      longitude: req.body.longitude,
      timestamp: new Date(),
      address: req.body.address,
      city: req.body.city,
      country: req.body.country
    };
    
    await shipment.updateLocation(location);
    
    await AuditTrail.createAuditEntry({
      eventType: 'location_update',
      entityType: 'shipment',
      entityId: shipment._id.toString(),
      data: {
        trackingNumber: shipment.trackingNumber,
        location
      },
      actor: {
        userId: req.user.id,
        name: req.user.name,
        role: req.user.role
      }
    });
    
    global.io.to(`shipment-${shipment._id}`).emit('location-update', {
      shipmentId: shipment._id,
      location
    });
    
    res.json(shipment);
  } catch (error) {
    logger.error('Error updating location:', error);
    res.status(500).json({ error: 'Failed to update location' });
  }
});

/**
 * @swagger
 * /api/shipments/{id}/sensor-data:
 *   post:
 *     summary: Add sensor data
 *     security:
 *       - bearerAuth: []
 */
router.post('/:id/sensor-data', async (req, res) => {
  try {
    const shipment = await Shipment.findById(req.params.id);
    if (!shipment) {
      return res.status(404).json({ error: 'Shipment not found' });
    }
    
    await shipment.addSensorData(req.body);
    
    global.io.to(`shipment-${shipment._id}`).emit('sensor-update', {
      shipmentId: shipment._id,
      sensorData: req.body
    });
    
    res.json({ success: true });
  } catch (error) {
    logger.error('Error adding sensor data:', error);
    res.status(500).json({ error: 'Failed to add sensor data' });
  }
});

/**
 * @swagger
 * /api/shipments/{id}/transfer-custody:
 *   post:
 *     summary: Transfer shipment custody
 *     security:
 *       - bearerAuth: []
 */
router.post('/:id/transfer-custody', [
  body('toEntity').notEmpty(),
  body('verificationCode').notEmpty()
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ errors: errors.array() });
  }
  
  try {
    const shipment = await Shipment.findById(req.params.id);
    if (!shipment) {
      return res.status(404).json({ error: 'Shipment not found' });
    }
    
    const custodyTransfer = {
      from: {
        entityId: req.body.fromEntity || shipment.carrier.name,
        name: req.body.fromName,
        type: req.body.fromType,
        timestamp: new Date(),
        location: req.body.fromLocation
      },
      to: {
        entityId: req.body.toEntity,
        name: req.body.toName,
        type: req.body.toType,
        timestamp: new Date(),
        location: req.body.toLocation
      },
      verificationCode: req.body.verificationCode,
      verified: true
    };
    
    await AuditTrail.createAuditEntry({
      eventType: 'custody_transfer',
      entityType: 'shipment',
      entityId: shipment._id.toString(),
      data: {
        trackingNumber: shipment.trackingNumber,
        transfer: custodyTransfer
      },
      custody: custodyTransfer,
      actor: {
        userId: req.user.id,
        name: req.user.name,
        role: req.user.role
      }
    });
    
    shipment.carrier.name = req.body.toEntity;
    await shipment.save();
    
    global.io.emit('custody-transfer', {
      shipmentId: shipment._id,
      transfer: custodyTransfer
    });
    
    res.json({ success: true, transfer: custodyTransfer });
  } catch (error) {
    logger.error('Error transferring custody:', error);
    res.status(500).json({ error: 'Failed to transfer custody' });
  }
});

module.exports = router;