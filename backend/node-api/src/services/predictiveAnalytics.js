const axios = require('axios');
const logger = require('../utils/logger');

class PredictiveAnalytics {
  constructor() {
    this.weatherApiKey = process.env.WEATHER_API_KEY || 'demo';
    this.trafficApiKey = process.env.TRAFFIC_API_KEY || 'demo';
    this.mlServiceUrl = process.env.ML_SERVICE_URL || 'http://localhost:5000';
  }
  
  async predictDelay(shipment) {
    try {
      const features = await this.extractFeatures(shipment);
      const prediction = await this.runPrediction(features);
      
      if (prediction.delayProbability > 0.7) {
        const delayMinutes = this.calculateDelayMinutes(prediction, features);
        
        return {
          delayed: true,
          probability: prediction.delayProbability,
          minutes: delayMinutes,
          reason: prediction.primaryReason,
          factors: prediction.factors,
          predictedAt: new Date(),
          confidence: prediction.confidence
        };
      }
      
      return {
        delayed: false,
        probability: prediction.delayProbability,
        predictedAt: new Date()
      };
    } catch (error) {
      logger.error('Prediction error:', error);
      return this.fallbackPrediction(shipment);
    }
  }
  
  async extractFeatures(shipment) {
    const features = {
      route: {
        distance: this.calculateRouteDistance(
          shipment.origin.location,
          shipment.destination.location
        ),
        estimatedDuration: this.calculateEstimatedDuration(shipment),
        progressPercentage: this.calculateProgress(shipment)
      },
      temporal: {
        dayOfWeek: new Date().getDay(),
        hourOfDay: new Date().getHours(),
        month: new Date().getMonth(),
        isWeekend: [0, 6].includes(new Date().getDay()),
        isRushHour: this.isRushHour(new Date().getHours())
      },
      cargo: {
        weight: shipment.cargo.weight,
        value: shipment.cargo.value,
        fragile: shipment.cargo.fragile,
        temperatureControlled: shipment.cargo.temperatureControlled,
        priority: this.priorityToNumber(shipment.metadata.priority)
      },
      carrier: {
        vehicleType: this.inferVehicleType(shipment.cargo.weight),
        historicalPerformance: await this.getCarrierPerformance(shipment.carrier.name)
      },
      external: {
        weather: await this.getWeatherConditions(shipment.currentLocation),
        traffic: await this.getTrafficConditions(shipment.currentLocation, shipment.destination.location),
        portCongestion: await this.getPortCongestion(shipment.destination.location)
      }
    };
    
    return features;
  }
  
  async runPrediction(features) {
    try {
      const response = await axios.post(`${this.mlServiceUrl}/predict`, features);
      return response.data;
    } catch (error) {
      return this.runLocalPrediction(features);
    }
  }
  
  runLocalPrediction(features) {
    let delayProbability = 0;
    const factors = [];
    
    if (features.external.weather.severity > 7) {
      delayProbability += 0.3;
      factors.push({ reason: 'severe weather', impact: 0.3 });
    }
    
    if (features.external.traffic.congestionLevel > 8) {
      delayProbability += 0.25;
      factors.push({ reason: 'heavy traffic', impact: 0.25 });
    }
    
    if (features.temporal.isRushHour) {
      delayProbability += 0.15;
      factors.push({ reason: 'rush hour', impact: 0.15 });
    }
    
    if (features.cargo.weight > 5000) {
      delayProbability += 0.1;
      factors.push({ reason: 'heavy cargo', impact: 0.1 });
    }
    
    if (features.carrier.historicalPerformance < 0.7) {
      delayProbability += 0.2;
      factors.push({ reason: 'carrier performance', impact: 0.2 });
    }
    
    if (features.external.portCongestion > 70) {
      delayProbability += 0.25;
      factors.push({ reason: 'port congestion', impact: 0.25 });
    }
    
    delayProbability = Math.min(delayProbability, 1);
    
    factors.sort((a, b) => b.impact - a.impact);
    const primaryReason = factors.length > 0 ? factors[0].reason : 'unknown';
    
    return {
      delayProbability,
      primaryReason,
      factors,
      confidence: 0.75
    };
  }
  
  calculateDelayMinutes(prediction, features) {
    let baseDelay = 30;
    
    prediction.factors.forEach(factor => {
      switch (factor.reason) {
        case 'severe weather':
          baseDelay += factor.impact * 180;
          break;
        case 'heavy traffic':
          baseDelay += factor.impact * 60;
          break;
        case 'port congestion':
          baseDelay += factor.impact * 240;
          break;
        case 'rush hour':
          baseDelay += factor.impact * 30;
          break;
        case 'carrier performance':
          baseDelay += factor.impact * 90;
          break;
        default:
          baseDelay += factor.impact * 45;
      }
    });
    
    return Math.round(baseDelay * prediction.delayProbability);
  }
  
  async getWeatherConditions(location) {
    try {
      if (this.weatherApiKey === 'demo') {
        return this.generateMockWeather();
      }
      
      const response = await axios.get(
        `https://api.openweathermap.org/data/2.5/weather`,
        {
          params: {
            lat: location.latitude,
            lon: location.longitude,
            appid: this.weatherApiKey
          }
        }
      );
      
      const weather = response.data;
      const severity = this.calculateWeatherSeverity(weather);
      
      return {
        condition: weather.weather[0].main,
        severity,
        temperature: weather.main.temp,
        windSpeed: weather.wind.speed,
        visibility: weather.visibility
      };
    } catch (error) {
      return this.generateMockWeather();
    }
  }
  
  generateMockWeather() {
    const conditions = ['Clear', 'Clouds', 'Rain', 'Snow', 'Thunderstorm'];
    const condition = conditions[Math.floor(Math.random() * conditions.length)];
    
    const severityMap = {
      'Clear': Math.random() * 2,
      'Clouds': Math.random() * 4,
      'Rain': 3 + Math.random() * 4,
      'Snow': 5 + Math.random() * 4,
      'Thunderstorm': 7 + Math.random() * 3
    };
    
    return {
      condition,
      severity: severityMap[condition],
      temperature: 20 + Math.random() * 15,
      windSpeed: Math.random() * 20,
      visibility: 10000 - Math.random() * 5000
    };
  }
  
  calculateWeatherSeverity(weather) {
    let severity = 0;
    
    const mainCondition = weather.weather[0].main.toLowerCase();
    if (mainCondition.includes('rain')) severity += 3;
    if (mainCondition.includes('snow')) severity += 5;
    if (mainCondition.includes('storm')) severity += 7;
    if (mainCondition.includes('fog')) severity += 4;
    
    if (weather.wind.speed > 20) severity += 2;
    if (weather.wind.speed > 30) severity += 3;
    
    if (weather.visibility < 1000) severity += 3;
    
    return Math.min(severity, 10);
  }
  
  async getTrafficConditions(origin, destination) {
    try {
      if (this.trafficApiKey === 'demo') {
        return this.generateMockTraffic();
      }
      
      return this.generateMockTraffic();
    } catch (error) {
      return this.generateMockTraffic();
    }
  }
  
  generateMockTraffic() {
    const hour = new Date().getHours();
    const isRushHour = (hour >= 7 && hour <= 9) || (hour >= 17 && hour <= 19);
    
    let congestionLevel = Math.random() * 5;
    if (isRushHour) {
      congestionLevel += 4;
    }
    
    return {
      congestionLevel: Math.min(congestionLevel, 10),
      estimatedDelay: congestionLevel * 6,
      incidents: Math.floor(Math.random() * 3)
    };
  }
  
  async getPortCongestion(location) {
    const portCities = ['Los Angeles', 'New York', 'Houston', 'Miami', 'Chicago'];
    
    if (location.city && portCities.includes(location.city)) {
      return 40 + Math.random() * 40;
    }
    
    return Math.random() * 30;
  }
  
  async getCarrierPerformance(carrierName) {
    return 0.6 + Math.random() * 0.4;
  }
  
  calculateRouteDistance(origin, destination) {
    const R = 6371;
    const dLat = this.toRad(destination.latitude - origin.latitude);
    const dLon = this.toRad(destination.longitude - origin.longitude);
    const lat1 = this.toRad(origin.latitude);
    const lat2 = this.toRad(destination.latitude);
    
    const a = Math.sin(dLat/2) * Math.sin(dLat/2) +
      Math.sin(dLon/2) * Math.sin(dLon/2) * Math.cos(lat1) * Math.cos(lat2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
    
    return R * c;
  }
  
  calculateEstimatedDuration(shipment) {
    const departure = new Date(shipment.origin.departureTime);
    const arrival = new Date(shipment.destination.estimatedArrival);
    return (arrival - departure) / (1000 * 60 * 60);
  }
  
  calculateProgress(shipment) {
    if (!shipment.currentLocation) return 0;
    
    const totalDistance = this.calculateRouteDistance(
      shipment.origin.location,
      shipment.destination.location
    );
    
    const currentDistance = this.calculateRouteDistance(
      shipment.origin.location,
      shipment.currentLocation
    );
    
    return Math.min((currentDistance / totalDistance) * 100, 100);
  }
  
  priorityToNumber(priority) {
    const map = { standard: 1, express: 2, priority: 3, critical: 4 };
    return map[priority] || 1;
  }
  
  isRushHour(hour) {
    return (hour >= 7 && hour <= 9) || (hour >= 17 && hour <= 19);
  }
  
  toRad(value) {
    return value * Math.PI / 180;
  }
  
  fallbackPrediction(shipment) {
    const randomDelay = Math.random() > 0.7;
    
    return {
      delayed: randomDelay,
      probability: randomDelay ? 0.75 : 0.25,
      minutes: randomDelay ? Math.floor(Math.random() * 120) + 30 : 0,
      reason: randomDelay ? 'operational delays' : null,
      predictedAt: new Date(),
      confidence: 0.6
    };
  }
}

const analyticsService = new PredictiveAnalytics();

module.exports = {
  predictDelay: (shipment) => analyticsService.predictDelay(shipment),
  PredictiveAnalytics
};