# Smart Supply Chain Visibility Platform

A real-time supply chain tracking and optimization system with predictive analytics and intelligent alerting to prevent disruptions.

## Architecture

```
├── backend/
│   ├── node-api/          # Node.js/Express REST API
│   ├── analytics-service/  # .NET Core Analytics Microservice
│   └── iot-simulator/     # IoT Device Simulator
├── frontend/              # Angular Dashboard
├── ml-models/             # Machine Learning Models
├── docker/                # Docker Configurations
└── docs/                  # Documentation
```

## Technology Stack

- **Backend**: Node.js/Express, .NET Core Web API
- **Frontend**: Angular 17+, WebSockets/SignalR
- **Databases**: MongoDB (real-time), SQL Server (analytics)
- **Cache**: Redis
- **ML**: Python/TensorFlow for predictive analytics
- **Security**: JWT, Rate Limiting, Input Validation
- **Deployment**: Docker, Kubernetes-ready

## Features

1. **Real-Time Shipment Tracking**
   - IoT sensor simulation (location, temperature, humidity)
   - Interactive map with live updates
   - WebSocket-based real-time notifications

2. **Predictive Delay Detection**
   - ML-based delay prediction
   - Weather and traffic integration
   - Proactive alerting system

3. **Inventory Optimization**
   - Optimal reorder point calculation
   - Multi-warehouse balancing
   - Demand forecasting

4. **Blockchain-Inspired Audit Trail**
   - Immutable transaction logging
   - Digital signature verification
   - Complete shipment traceability

## Getting Started

### Prerequisites
- Node.js 18+
- .NET 8.0 SDK
- Angular CLI
- Docker & Docker Compose
- MongoDB
- SQL Server (or SQL Server Express)
- Redis

### Installation

1. Clone the repository
2. Install dependencies:
   ```bash
   # Backend Node.js API
   cd backend/node-api
   npm install

   # Analytics Service
   cd ../analytics-service
   dotnet restore

   # Frontend
   cd ../../frontend
   npm install
   ```

3. Start services:
   ```bash
   docker-compose up
   ```

## API Documentation

API documentation available at `http://localhost:3000/api-docs` when running locally.

## License

MIT