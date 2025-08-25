const Shipment = require('../models/Shipment');
const logger = require('../utils/logger');

class IoTSimulator {
  constructor(io) {
    this.io = io;
    this.activeSimulations = new Map();
    this.simulationInterval = 5000;
  }
  
  startSimulation(shipmentId) {
    if (this.activeSimulations.has(shipmentId)) {
      return;
    }
    
    const interval = setInterval(async () => {
      try {
        await this.simulateDataPoint(shipmentId);
      } catch (error) {
        logger.error(`Simulation error for shipment ${shipmentId}:`, error);
        this.stopSimulation(shipmentId);
      }
    }, this.simulationInterval);
    
    this.activeSimulations.set(shipmentId, interval);
    logger.info(`Started IoT simulation for shipment ${shipmentId}`);
  }
  
  stopSimulation(shipmentId) {
    const interval = this.activeSimulations.get(shipmentId);
    if (interval) {
      clearInterval(interval);
      this.activeSimulations.delete(shipmentId);
      logger.info(`Stopped IoT simulation for shipment ${shipmentId}`);
    }
  }
  
  async simulateDataPoint(shipmentId) {
    const shipment = await Shipment.findById(shipmentId);
    if (!shipment || shipment.status === 'delivered') {
      this.stopSimulation(shipmentId);
      return;
    }
    
    const currentLocation = shipment.currentLocation || shipment.origin.location;
    const destination = shipment.destination.location;
    
    const newLocation = this.calculateNextPosition(
      currentLocation,
      destination,
      0.01
    );
    
    const sensorData = this.generateSensorData(shipment);
    
    await shipment.updateLocation(newLocation);
    await shipment.addSensorData(sensorData);
    
    const distance = this.calculateDistance(newLocation, destination);
    if (distance < 0.5) {
      shipment.status = 'delivered';
      shipment.destination.actualArrival = new Date();
      await shipment.save();
      this.stopSimulation(shipmentId);
    }
    
    this.io.to(`shipment-${shipmentId}`).emit('iot-update', {
      shipmentId,
      location: newLocation,
      sensorData,
      status: shipment.status
    });
  }
  
  calculateNextPosition(current, destination, speed = 0.01) {
    const latDiff = destination.latitude - current.latitude;
    const lonDiff = destination.longitude - current.longitude;
    
    const distance = Math.sqrt(latDiff * latDiff + lonDiff * lonDiff);
    
    if (distance < speed) {
      return destination;
    }
    
    const ratio = speed / distance;
    
    return {
      latitude: current.latitude + (latDiff * ratio) + (Math.random() - 0.5) * 0.001,
      longitude: current.longitude + (lonDiff * ratio) + (Math.random() - 0.5) * 0.001,
      timestamp: new Date()
    };
  }
  
  calculateDistance(point1, point2) {
    const R = 6371;
    const dLat = this.toRad(point2.latitude - point1.latitude);
    const dLon = this.toRad(point2.longitude - point1.longitude);
    const lat1 = this.toRad(point1.latitude);
    const lat2 = this.toRad(point2.latitude);
    
    const a = Math.sin(dLat/2) * Math.sin(dLat/2) +
      Math.sin(dLon/2) * Math.sin(dLon/2) * Math.cos(lat1) * Math.cos(lat2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
    
    return R * c;
  }
  
  toRad(value) {
    return value * Math.PI / 180;
  }
  
  generateSensorData(shipment) {
    const baseTemp = shipment.cargo.temperatureControlled ? 2 : 20;
    const baseHumidity = 50;
    
    return {
      temperature: baseTemp + (Math.random() - 0.5) * 10,
      humidity: baseHumidity + (Math.random() - 0.5) * 20,
      shock: Math.random() * 2,
      light: Math.random() * 1000,
      timestamp: new Date()
    };
  }
  
  simulateRouteDelays() {
    const delayFactors = [
      { reason: 'traffic', probability: 0.3, delayMinutes: [10, 60] },
      { reason: 'weather', probability: 0.2, delayMinutes: [30, 180] },
      { reason: 'customs', probability: 0.1, delayMinutes: [60, 360] },
      { reason: 'mechanical', probability: 0.05, delayMinutes: [120, 480] }
    ];
    
    return delayFactors.reduce((delay, factor) => {
      if (Math.random() < factor.probability) {
        const minutes = factor.delayMinutes[0] + 
          Math.random() * (factor.delayMinutes[1] - factor.delayMinutes[0]);
        return {
          delayed: true,
          minutes: Math.round(minutes),
          reason: factor.reason
        };
      }
      return delay;
    }, { delayed: false, minutes: 0, reason: null });
  }
  
  async generateMockShipment() {
    const cities = [
      { name: 'New York', lat: 40.7128, lon: -74.0060, country: 'USA' },
      { name: 'Los Angeles', lat: 34.0522, lon: -118.2437, country: 'USA' },
      { name: 'Chicago', lat: 41.8781, lon: -87.6298, country: 'USA' },
      { name: 'Houston', lat: 29.7604, lon: -95.3698, country: 'USA' },
      { name: 'Miami', lat: 25.7617, lon: -80.1918, country: 'USA' }
    ];
    
    const origin = cities[Math.floor(Math.random() * cities.length)];
    const destination = cities.filter(c => c.name !== origin.name)[
      Math.floor(Math.random() * (cities.length - 1))
    ];
    
    const trackingNumber = `SHP${Date.now()}${Math.random().toString(36).substr(2, 5).toUpperCase()}`;
    
    const shipment = new Shipment({
      trackingNumber,
      orderId: `ORD${Date.now()}`,
      status: 'in-transit',
      origin: {
        location: {
          latitude: origin.lat,
          longitude: origin.lon,
          city: origin.name,
          country: origin.country
        },
        facility: `${origin.name} Distribution Center`,
        departureTime: new Date()
      },
      destination: {
        location: {
          latitude: destination.lat,
          longitude: destination.lon,
          city: destination.name,
          country: destination.country
        },
        facility: `${destination.name} Distribution Center`,
        estimatedArrival: new Date(Date.now() + 48 * 60 * 60 * 1000)
      },
      currentLocation: {
        latitude: origin.lat,
        longitude: origin.lon,
        timestamp: new Date()
      },
      carrier: {
        name: `Carrier-${Math.floor(Math.random() * 10) + 1}`,
        vehicleId: `VEH${Math.random().toString(36).substr(2, 8).toUpperCase()}`,
        driverId: `DRV${Math.floor(Math.random() * 1000) + 1000}`
      },
      cargo: {
        description: 'Electronic Components',
        weight: Math.floor(Math.random() * 1000) + 100,
        dimensions: {
          length: Math.floor(Math.random() * 200) + 50,
          width: Math.floor(Math.random() * 150) + 50,
          height: Math.floor(Math.random() * 100) + 50
        },
        value: Math.floor(Math.random() * 50000) + 5000,
        fragile: Math.random() > 0.5,
        temperatureControlled: Math.random() > 0.7,
        items: [
          {
            sku: `SKU${Math.random().toString(36).substr(2, 8).toUpperCase()}`,
            name: 'Component Set A',
            quantity: Math.floor(Math.random() * 100) + 10,
            unitPrice: Math.floor(Math.random() * 500) + 50
          }
        ]
      },
      customer: {
        name: `Customer ${Math.floor(Math.random() * 100) + 1}`,
        email: `customer${Math.floor(Math.random() * 100) + 1}@example.com`,
        company: `Company ${Math.floor(Math.random() * 50) + 1}`
      },
      metadata: {
        priority: ['standard', 'express', 'priority'][Math.floor(Math.random() * 3)]
      }
    });
    
    await shipment.save();
    return shipment;
  }
}

let simulator = null;

async function startIoTSimulation(io) {
  simulator = new IoTSimulator(io);
  
  const activeShipments = await Shipment.find({ 
    status: { $in: ['pending', 'in-transit'] } 
  });
  
  activeShipments.forEach(shipment => {
    simulator.startSimulation(shipment._id.toString());
  });
  
  setInterval(async () => {
    if (Math.random() > 0.7) {
      try {
        const mockShipment = await simulator.generateMockShipment();
        simulator.startSimulation(mockShipment._id.toString());
        io.emit('new-shipment', mockShipment);
        logger.info(`Generated mock shipment: ${mockShipment.trackingNumber}`);
      } catch (error) {
        logger.error('Error generating mock shipment:', error);
      }
    }
  }, 30000);
  
  logger.info('IoT simulation started');
}

function stopIoTSimulation() {
  if (simulator) {
    simulator.activeSimulations.forEach((interval, shipmentId) => {
      simulator.stopSimulation(shipmentId);
    });
    simulator = null;
    logger.info('IoT simulation stopped');
  }
}

module.exports = {
  startIoTSimulation,
  stopIoTSimulation,
  IoTSimulator
};