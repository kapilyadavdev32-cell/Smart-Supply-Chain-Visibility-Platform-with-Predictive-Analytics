const express = require('express');
const router = express.Router();
const AuditTrail = require('../models/AuditTrail');
const logger = require('../utils/logger');

/**
 * @swagger
 * /api/audit:
 *   get:
 *     summary: Get audit trail entries
 *     security:
 *       - bearerAuth: []
 */
router.get('/', async (req, res) => {
  try {
    const { entityId, eventType, startDate, endDate, limit = 100 } = req.query;
    
    const query = {};
    if (entityId) query.entityId = entityId;
    if (eventType) query.eventType = eventType;
    if (startDate || endDate) {
      query.timestamp = {};
      if (startDate) query.timestamp.$gte = new Date(startDate);
      if (endDate) query.timestamp.$lte = new Date(endDate);
    }
    
    const entries = await AuditTrail.find(query)
      .sort({ blockNumber: -1 })
      .limit(parseInt(limit))
      .lean();
    
    res.json(entries);
  } catch (error) {
    logger.error('Error fetching audit trail:', error);
    res.status(500).json({ error: 'Failed to fetch audit trail' });
  }
});

/**
 * @swagger
 * /api/audit/verify/{transactionId}:
 *   get:
 *     summary: Verify audit entry integrity
 *     security:
 *       - bearerAuth: []
 */
router.get('/verify/:transactionId', async (req, res) => {
  try {
    const entry = await AuditTrail.findOne({ 
      transactionId: req.params.transactionId 
    });
    
    if (!entry) {
      return res.status(404).json({ error: 'Audit entry not found' });
    }
    
    const integrity = await entry.verifyIntegrity();
    
    res.json({
      transactionId: entry.transactionId,
      blockNumber: entry.blockNumber,
      hash: entry.hash,
      integrity
    });
  } catch (error) {
    logger.error('Error verifying audit entry:', error);
    res.status(500).json({ error: 'Failed to verify audit entry' });
  }
});

/**
 * @swagger
 * /api/audit/verify-chain:
 *   post:
 *     summary: Verify blockchain integrity
 *     security:
 *       - bearerAuth: []
 */
router.post('/verify-chain', async (req, res) => {
  try {
    const { startBlock, endBlock } = req.body;
    const verification = await AuditTrail.verifyChain(startBlock, endBlock);
    
    res.json(verification);
  } catch (error) {
    logger.error('Error verifying chain:', error);
    res.status(500).json({ error: 'Failed to verify chain' });
  }
});

/**
 * @swagger
 * /api/audit/custody-chain/{shipmentId}:
 *   get:
 *     summary: Get custody chain for shipment
 *     security:
 *       - bearerAuth: []
 */
router.get('/custody-chain/:shipmentId', async (req, res) => {
  try {
    const entries = await AuditTrail.find({
      entityId: req.params.shipmentId,
      eventType: { $in: ['shipment_created', 'custody_transfer', 'shipment_updated'] }
    })
    .sort({ blockNumber: 1 })
    .lean();
    
    const custodyChain = entries.map(entry => ({
      blockNumber: entry.blockNumber,
      timestamp: entry.timestamp,
      event: entry.eventType,
      custody: entry.custody,
      actor: entry.actor,
      verified: entry.verified,
      hash: entry.hash
    }));
    
    res.json({
      shipmentId: req.params.shipmentId,
      chainLength: custodyChain.length,
      chain: custodyChain
    });
  } catch (error) {
    logger.error('Error fetching custody chain:', error);
    res.status(500).json({ error: 'Failed to fetch custody chain' });
  }
});

module.exports = router;