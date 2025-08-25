const mongoose = require('mongoose');

const locationSchema = new mongoose.Schema({
  latitude: { type: Number, required: true },
  longitude: { type: Number, required: true },
  timestamp: { type: Date, default: Date.now },
  address: String,
  city: String,
  country: String
});

const sensorDataSchema = new mongoose.Schema({
  temperature: Number,
  humidity: Number,
  shock: Number,
  light: Number,
  timestamp: { type: Date, default: Date.now }
});

const shipmentSchema = new mongoose.Schema({
  trackingNumber: {
    type: String,
    required: true,
    unique: true,
    index: true
  },
  orderId: {
    type: String,
    required: true
  },
  status: {
    type: String,
    enum: ['pending', 'in-transit', 'delayed', 'delivered', 'cancelled'],
    default: 'pending'
  },
  origin: {
    location: locationSchema,
    facility: String,
    departureTime: Date
  },
  destination: {
    location: locationSchema,
    facility: String,
    estimatedArrival: Date,
    actualArrival: Date
  },
  currentLocation: locationSchema,
  route: [locationSchema],
  carrier: {
    name: String,
    vehicleId: String,
    driverId: String,
    contact: String
  },
  cargo: {
    description: String,
    weight: Number,
    dimensions: {
      length: Number,
      width: Number,
      height: Number
    },
    value: Number,
    fragile: Boolean,
    temperatureControlled: Boolean,
    hazardous: Boolean,
    items: [{
      sku: String,
      name: String,
      quantity: Number,
      unitPrice: Number
    }]
  },
  sensorData: [sensorDataSchema],
  alerts: [{
    type: String,
    severity: {
      type: String,
      enum: ['low', 'medium', 'high', 'critical']
    },
    message: String,
    timestamp: Date,
    resolved: Boolean,
    resolvedAt: Date
  }],
  estimatedDelay: {
    minutes: Number,
    reason: String,
    predictedAt: Date
  },
  customer: {
    name: String,
    email: String,
    phone: String,
    company: String
  },
  metadata: {
    priority: {
      type: String,
      enum: ['standard', 'express', 'priority', 'critical'],
      default: 'standard'
    },
    insuranceValue: Number,
    customsCleared: Boolean,
    documentsVerified: Boolean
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

shipmentSchema.index({ 'currentLocation.latitude': 1, 'currentLocation.longitude': 1 });
shipmentSchema.index({ status: 1, createdAt: -1 });
shipmentSchema.index({ 'customer.email': 1 });

shipmentSchema.methods.updateLocation = function(location) {
  this.currentLocation = location;
  this.route.push(location);
  this.updatedAt = new Date();
  return this.save();
};

shipmentSchema.methods.addSensorData = function(data) {
  this.sensorData.push(data);
  
  if (data.temperature && this.cargo.temperatureControlled) {
    if (data.temperature < -20 || data.temperature > 8) {
      this.addAlert('temperature', 'high', `Temperature out of range: ${data.temperature}°C`);
    }
  }
  
  return this.save();
};

shipmentSchema.methods.addAlert = function(type, severity, message) {
  this.alerts.push({
    type,
    severity,
    message,
    timestamp: new Date(),
    resolved: false
  });
  return this.save();
};

module.exports = mongoose.model('Shipment', shipmentSchema);