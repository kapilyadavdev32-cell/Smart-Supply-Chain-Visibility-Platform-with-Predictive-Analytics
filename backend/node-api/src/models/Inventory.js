const mongoose = require('mongoose');

const inventorySchema = new mongoose.Schema({
  sku: {
    type: String,
    required: true,
    unique: true,
    index: true
  },
  name: {
    type: String,
    required: true
  },
  description: String,
  category: String,
  warehouses: [{
    warehouseId: {
      type: String,
      required: true
    },
    location: {
      city: String,
      country: String,
      latitude: Number,
      longitude: Number
    },
    quantity: {
      type: Number,
      default: 0
    },
    reservedQuantity: {
      type: Number,
      default: 0
    },
    availableQuantity: {
      type: Number,
      default: 0
    },
    reorderPoint: {
      type: Number,
      default: 10
    },
    reorderQuantity: {
      type: Number,
      default: 50
    },
    lastRestocked: Date,
    bin: String,
    zone: String
  }],
  totalQuantity: {
    type: Number,
    default: 0
  },
  totalReserved: {
    type: Number,
    default: 0
  },
  totalAvailable: {
    type: Number,
    default: 0
  },
  pricing: {
    cost: Number,
    retailPrice: Number,
    wholesalePrice: Number,
    currency: {
      type: String,
      default: 'USD'
    }
  },
  dimensions: {
    length: Number,
    width: Number,
    height: Number,
    weight: Number,
    unit: {
      type: String,
      default: 'cm'
    }
  },
  demandForecast: {
    daily: Number,
    weekly: Number,
    monthly: Number,
    seasonal: [{
      season: String,
      factor: Number
    }],
    lastCalculated: Date
  },
  leadTime: {
    days: Number,
    supplier: String,
    variability: Number
  },
  safetyStock: {
    quantity: Number,
    calculationMethod: String,
    lastCalculated: Date
  },
  turnoverRate: {
    value: Number,
    period: String,
    lastCalculated: Date
  },
  stockMovements: [{
    type: {
      type: String,
      enum: ['in', 'out', 'transfer', 'adjustment', 'return']
    },
    quantity: Number,
    warehouseId: String,
    reason: String,
    reference: String,
    timestamp: Date,
    performedBy: String
  }],
  suppliers: [{
    supplierId: String,
    name: String,
    leadTime: Number,
    minOrderQuantity: Number,
    priority: Number
  }],
  alerts: [{
    type: {
      type: String,
      enum: ['low-stock', 'overstock', 'expiring', 'demand-spike']
    },
    message: String,
    severity: String,
    timestamp: Date,
    resolved: Boolean
  }],
  metadata: {
    barcode: String,
    qrCode: String,
    hazardous: Boolean,
    perishable: Boolean,
    expiryDate: Date,
    batchNumber: String,
    serialNumbers: [String]
  },
  createdAt: {
    type: Date,
    default: Date.now
  },
  updatedAt: {
    type: Date,
    default: Date.now
  }
}, {
  timestamps: true
});

inventorySchema.index({ 'warehouses.warehouseId': 1 });
inventorySchema.index({ category: 1 });
inventorySchema.index({ totalAvailable: 1 });

inventorySchema.methods.calculateTotalQuantities = function() {
  this.totalQuantity = 0;
  this.totalReserved = 0;
  this.totalAvailable = 0;
  
  this.warehouses.forEach(warehouse => {
    this.totalQuantity += warehouse.quantity;
    this.totalReserved += warehouse.reservedQuantity;
    warehouse.availableQuantity = warehouse.quantity - warehouse.reservedQuantity;
    this.totalAvailable += warehouse.availableQuantity;
  });
  
  return this.save();
};

inventorySchema.methods.checkReorderPoint = function() {
  const alerts = [];
  
  this.warehouses.forEach(warehouse => {
    if (warehouse.availableQuantity <= warehouse.reorderPoint) {
      alerts.push({
        warehouseId: warehouse.warehouseId,
        currentStock: warehouse.availableQuantity,
        reorderPoint: warehouse.reorderPoint,
        reorderQuantity: warehouse.reorderQuantity
      });
      
      this.alerts.push({
        type: 'low-stock',
        message: `Low stock at warehouse ${warehouse.warehouseId}: ${warehouse.availableQuantity} units remaining`,
        severity: warehouse.availableQuantity === 0 ? 'critical' : 'high',
        timestamp: new Date(),
        resolved: false
      });
    }
  });
  
  if (alerts.length > 0) {
    this.save();
  }
  
  return alerts;
};

inventorySchema.methods.calculateOptimalReorderPoint = function(leadTime, avgDemand, safetyFactor = 1.65) {
  const demandVariability = 0.3;
  const safetyStock = safetyFactor * Math.sqrt(leadTime) * avgDemand * demandVariability;
  const reorderPoint = (leadTime * avgDemand) + safetyStock;
  
  this.safetyStock = {
    quantity: Math.ceil(safetyStock),
    calculationMethod: 'statistical',
    lastCalculated: new Date()
  };
  
  return Math.ceil(reorderPoint);
};

module.exports = mongoose.model('Inventory', inventorySchema);