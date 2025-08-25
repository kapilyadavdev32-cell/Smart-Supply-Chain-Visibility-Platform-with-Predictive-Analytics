const express = require('express');
const router = express.Router();
const Shipment = require('../models/Shipment');
const Inventory = require('../models/Inventory');
const AuditTrail = require('../models/AuditTrail');
const { getCachedData, setCachedData } = require('../utils/redis');
const logger = require('../utils/logger');

/**
 * @swagger
 * /api/analytics/dashboard:
 *   get:
 *     summary: Get dashboard analytics
 *     security:
 *       - bearerAuth: []
 */
router.get('/dashboard', async (req, res) => {
  try {
    const cacheKey = 'analytics:dashboard';
    const cached = await getCachedData(cacheKey);
    
    if (cached) {
      return res.json(cached);
    }
    
    const [
      totalShipments,
      activeShipments,
      delayedShipments,
      deliveredToday,
      inventoryAlerts,
      lowStockItems
    ] = await Promise.all([
      Shipment.countDocuments(),
      Shipment.countDocuments({ status: 'in-transit' }),
      Shipment.countDocuments({ status: 'delayed' }),
      Shipment.countDocuments({
        status: 'delivered',
        'destination.actualArrival': {
          $gte: new Date(new Date().setHours(0, 0, 0, 0))
        }
      }),
      Inventory.aggregate([
        { $unwind: '$alerts' },
        { $match: { 'alerts.resolved': false } },
        { $count: 'total' }
      ]),
      Inventory.aggregate([
        { $unwind: '$warehouses' },
        { $match: { $expr: { $lte: ['$warehouses.availableQuantity', '$warehouses.reorderPoint'] } } },
        { $count: 'total' }
      ])
    ]);
    
    const analytics = {
      shipments: {
        total: totalShipments,
        active: activeShipments,
        delayed: delayedShipments,
        deliveredToday
      },
      inventory: {
        alerts: inventoryAlerts[0]?.total || 0,
        lowStock: lowStockItems[0]?.total || 0
      },
      timestamp: new Date()
    };
    
    await setCachedData(cacheKey, analytics, 60);
    res.json(analytics);
  } catch (error) {
    logger.error('Error fetching dashboard analytics:', error);
    res.status(500).json({ error: 'Failed to fetch analytics' });
  }
});

/**
 * @swagger
 * /api/analytics/performance:
 *   get:
 *     summary: Get performance metrics
 *     security:
 *       - bearerAuth: []
 */
router.get('/performance', async (req, res) => {
  try {
    const { startDate, endDate } = req.query;
    const start = startDate ? new Date(startDate) : new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const end = endDate ? new Date(endDate) : new Date();
    
    const [
      onTimeDeliveries,
      totalDeliveries,
      avgDeliveryTime,
      carrierPerformance
    ] = await Promise.all([
      Shipment.countDocuments({
        status: 'delivered',
        'destination.actualArrival': { $lte: '$destination.estimatedArrival' },
        createdAt: { $gte: start, $lte: end }
      }),
      Shipment.countDocuments({
        status: 'delivered',
        createdAt: { $gte: start, $lte: end }
      }),
      Shipment.aggregate([
        {
          $match: {
            status: 'delivered',
            createdAt: { $gte: start, $lte: end }
          }
        },
        {
          $project: {
            deliveryTime: {
              $subtract: ['$destination.actualArrival', '$origin.departureTime']
            }
          }
        },
        {
          $group: {
            _id: null,
            avgTime: { $avg: '$deliveryTime' }
          }
        }
      ]),
      Shipment.aggregate([
        {
          $match: {
            createdAt: { $gte: start, $lte: end }
          }
        },
        {
          $group: {
            _id: '$carrier.name',
            totalShipments: { $sum: 1 },
            delivered: {
              $sum: {
                $cond: [{ $eq: ['$status', 'delivered'] }, 1, 0]
              }
            },
            delayed: {
              $sum: {
                $cond: [{ $eq: ['$status', 'delayed'] }, 1, 0]
              }
            }
          }
        }
      ])
    ]);
    
    const onTimeRate = totalDeliveries > 0 ? (onTimeDeliveries / totalDeliveries) * 100 : 0;
    const avgTime = avgDeliveryTime[0]?.avgTime || 0;
    
    res.json({
      period: { start, end },
      deliveryPerformance: {
        onTimeRate: onTimeRate.toFixed(2),
        totalDeliveries,
        onTimeDeliveries,
        averageDeliveryTime: {
          hours: Math.floor(avgTime / (1000 * 60 * 60)),
          days: Math.floor(avgTime / (1000 * 60 * 60 * 24))
        }
      },
      carrierPerformance: carrierPerformance.map(c => ({
        carrier: c._id,
        totalShipments: c.totalShipments,
        deliveryRate: ((c.delivered / c.totalShipments) * 100).toFixed(2),
        delayRate: ((c.delayed / c.totalShipments) * 100).toFixed(2)
      }))
    });
  } catch (error) {
    logger.error('Error fetching performance metrics:', error);
    res.status(500).json({ error: 'Failed to fetch performance metrics' });
  }
});

/**
 * @swagger
 * /api/analytics/predictions:
 *   get:
 *     summary: Get delay predictions summary
 *     security:
 *       - bearerAuth: []
 */
router.get('/predictions', async (req, res) => {
  try {
    const activeShipments = await Shipment.find({
      status: { $in: ['pending', 'in-transit'] }
    }).lean();
    
    const predictions = activeShipments.map(shipment => ({
      trackingNumber: shipment.trackingNumber,
      currentLocation: shipment.currentLocation,
      destination: shipment.destination.location,
      estimatedDelay: shipment.estimatedDelay,
      riskLevel: shipment.estimatedDelay?.probability > 0.7 ? 'high' :
                 shipment.estimatedDelay?.probability > 0.4 ? 'medium' : 'low'
    }));
    
    const summary = {
      total: predictions.length,
      highRisk: predictions.filter(p => p.riskLevel === 'high').length,
      mediumRisk: predictions.filter(p => p.riskLevel === 'medium').length,
      lowRisk: predictions.filter(p => p.riskLevel === 'low').length
    };
    
    res.json({
      summary,
      predictions: predictions.slice(0, 50)
    });
  } catch (error) {
    logger.error('Error fetching predictions:', error);
    res.status(500).json({ error: 'Failed to fetch predictions' });
  }
});

/**
 * @swagger
 * /api/analytics/trends:
 *   get:
 *     summary: Get shipment trends
 *     security:
 *       - bearerAuth: []
 */
router.get('/trends', async (req, res) => {
  try {
    const days = parseInt(req.query.days) || 30;
    const endDate = new Date();
    const startDate = new Date(endDate.getTime() - days * 24 * 60 * 60 * 1000);
    
    const trends = await Shipment.aggregate([
      {
        $match: {
          createdAt: { $gte: startDate, $lte: endDate }
        }
      },
      {
        $group: {
          _id: {
            $dateToString: { format: '%Y-%m-%d', date: '$createdAt' }
          },
          created: { $sum: 1 },
          delivered: {
            $sum: { $cond: [{ $eq: ['$status', 'delivered'] }, 1, 0] }
          },
          delayed: {
            $sum: { $cond: [{ $eq: ['$status', 'delayed'] }, 1, 0] }
          }
        }
      },
      { $sort: { _id: 1 } }
    ]);
    
    res.json({
      period: { start: startDate, end: endDate },
      trends
    });
  } catch (error) {
    logger.error('Error fetching trends:', error);
    res.status(500).json({ error: 'Failed to fetch trends' });
  }
});

module.exports = router;