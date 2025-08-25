const express = require('express');
const router = express.Router();
const { body, validationResult } = require('express-validator');
const Inventory = require('../models/Inventory');
const { getCachedData, setCachedData, invalidatePattern } = require('../utils/redis');
const logger = require('../utils/logger');

/**
 * @swagger
 * /api/inventory:
 *   get:
 *     summary: Get inventory items
 *     security:
 *       - bearerAuth: []
 */
router.get('/', async (req, res) => {
  try {
    const { warehouse, category, lowStock } = req.query;
    const cacheKey = `inventory:${warehouse || 'all'}:${category || 'all'}:${lowStock || 'false'}`;
    
    const cached = await getCachedData(cacheKey);
    if (cached) {
      return res.json(cached);
    }
    
    let query = {};
    if (warehouse) {
      query['warehouses.warehouseId'] = warehouse;
    }
    if (category) {
      query.category = category;
    }
    
    let inventory = await Inventory.find(query).lean();
    
    if (lowStock === 'true') {
      inventory = inventory.filter(item => {
        return item.warehouses.some(w => w.availableQuantity <= w.reorderPoint);
      });
    }
    
    await setCachedData(cacheKey, inventory, 120);
    res.json(inventory);
  } catch (error) {
    logger.error('Error fetching inventory:', error);
    res.status(500).json({ error: 'Failed to fetch inventory' });
  }
});

/**
 * @swagger
 * /api/inventory/optimize:
 *   post:
 *     summary: Optimize inventory levels
 *     security:
 *       - bearerAuth: []
 */
router.post('/optimize', async (req, res) => {
  try {
    const inventory = await Inventory.find();
    const optimizations = [];
    
    for (const item of inventory) {
      const avgDemand = item.demandForecast.daily || 10;
      const leadTime = item.leadTime.days || 7;
      
      for (const warehouse of item.warehouses) {
        const optimalReorderPoint = item.calculateOptimalReorderPoint(leadTime, avgDemand);
        const currentReorderPoint = warehouse.reorderPoint;
        
        if (Math.abs(optimalReorderPoint - currentReorderPoint) > 5) {
          warehouse.reorderPoint = optimalReorderPoint;
          warehouse.reorderQuantity = Math.ceil(optimalReorderPoint * 2);
          
          optimizations.push({
            sku: item.sku,
            warehouse: warehouse.warehouseId,
            previousReorderPoint: currentReorderPoint,
            newReorderPoint: optimalReorderPoint,
            reason: 'Demand pattern analysis'
          });
        }
      }
      
      await item.calculateTotalQuantities();
    }
    
    await invalidatePattern('inventory:*');
    
    res.json({
      optimized: true,
      changes: optimizations.length,
      optimizations
    });
  } catch (error) {
    logger.error('Error optimizing inventory:', error);
    res.status(500).json({ error: 'Failed to optimize inventory' });
  }
});

/**
 * @swagger
 * /api/inventory/reorder:
 *   post:
 *     summary: Check and create reorder suggestions
 *     security:
 *       - bearerAuth: []
 */
router.post('/reorder', async (req, res) => {
  try {
    const inventory = await Inventory.find();
    const reorderSuggestions = [];
    
    for (const item of inventory) {
      const alerts = item.checkReorderPoint();
      
      if (alerts.length > 0) {
        reorderSuggestions.push({
          sku: item.sku,
          name: item.name,
          warehouses: alerts,
          supplier: item.suppliers[0],
          urgency: alerts.some(a => a.currentStock === 0) ? 'critical' : 'normal'
        });
      }
    }
    
    res.json({
      totalSuggestions: reorderSuggestions.length,
      suggestions: reorderSuggestions
    });
  } catch (error) {
    logger.error('Error generating reorder suggestions:', error);
    res.status(500).json({ error: 'Failed to generate reorder suggestions' });
  }
});

/**
 * @swagger
 * /api/inventory/{sku}/movement:
 *   post:
 *     summary: Record inventory movement
 *     security:
 *       - bearerAuth: []
 */
router.post('/:sku/movement', [
  body('type').isIn(['in', 'out', 'transfer', 'adjustment', 'return']),
  body('quantity').isInt({ min: 1 }),
  body('warehouseId').notEmpty()
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ errors: errors.array() });
  }
  
  try {
    const item = await Inventory.findOne({ sku: req.params.sku });
    if (!item) {
      return res.status(404).json({ error: 'Item not found' });
    }
    
    const warehouse = item.warehouses.find(w => w.warehouseId === req.body.warehouseId);
    if (!warehouse) {
      return res.status(404).json({ error: 'Warehouse not found' });
    }
    
    const movement = {
      type: req.body.type,
      quantity: req.body.quantity,
      warehouseId: req.body.warehouseId,
      reason: req.body.reason,
      reference: req.body.reference,
      timestamp: new Date(),
      performedBy: req.user.id
    };
    
    if (req.body.type === 'in') {
      warehouse.quantity += req.body.quantity;
    } else if (req.body.type === 'out') {
      if (warehouse.availableQuantity < req.body.quantity) {
        return res.status(400).json({ error: 'Insufficient stock' });
      }
      warehouse.quantity -= req.body.quantity;
    }
    
    item.stockMovements.push(movement);
    await item.calculateTotalQuantities();
    
    await invalidatePattern(`inventory:*`);
    
    res.json({
      success: true,
      movement,
      newQuantity: warehouse.quantity,
      availableQuantity: warehouse.availableQuantity
    });
  } catch (error) {
    logger.error('Error recording movement:', error);
    res.status(500).json({ error: 'Failed to record movement' });
  }
});

/**
 * @swagger
 * /api/inventory/balance:
 *   post:
 *     summary: Balance inventory across warehouses
 *     security:
 *       - bearerAuth: []
 */
router.post('/balance', async (req, res) => {
  try {
    const { sku } = req.body;
    const item = await Inventory.findOne({ sku });
    
    if (!item) {
      return res.status(404).json({ error: 'Item not found' });
    }
    
    const totalQuantity = item.totalAvailable;
    const warehouseCount = item.warehouses.length;
    const targetQuantity = Math.floor(totalQuantity / warehouseCount);
    
    const transfers = [];
    const surplus = [];
    const deficit = [];
    
    item.warehouses.forEach(w => {
      const diff = w.availableQuantity - targetQuantity;
      if (diff > 10) {
        surplus.push({ warehouse: w, excess: diff });
      } else if (diff < -10) {
        deficit.push({ warehouse: w, needed: Math.abs(diff) });
      }
    });
    
    surplus.forEach(s => {
      deficit.forEach(d => {
        if (s.excess > 0 && d.needed > 0) {
          const transferQty = Math.min(s.excess, d.needed);
          transfers.push({
            from: s.warehouse.warehouseId,
            to: d.warehouse.warehouseId,
            quantity: transferQty
          });
          s.excess -= transferQty;
          d.needed -= transferQty;
        }
      });
    });
    
    res.json({
      sku,
      currentDistribution: item.warehouses.map(w => ({
        warehouse: w.warehouseId,
        quantity: w.availableQuantity
      })),
      targetQuantity,
      suggestedTransfers: transfers
    });
  } catch (error) {
    logger.error('Error balancing inventory:', error);
    res.status(500).json({ error: 'Failed to balance inventory' });
  }
});

module.exports = router;