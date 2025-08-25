#!/bin/bash

echo "Starting Smart Supply Chain Visibility Platform..."

# Check if Docker is installed
if ! command -v docker &> /dev/null; then
    echo "Docker is not installed. Please install Docker first."
    exit 1
fi

# Check if Docker Compose is installed
if ! command -v docker-compose &> /dev/null; then
    echo "Docker Compose is not installed. Please install Docker Compose first."
    exit 1
fi

# Create necessary directories
mkdir -p backend/node-api/logs
mkdir -p data/mongodb
mkdir -p data/redis
mkdir -p data/sqlserver

# Copy environment file if it doesn't exist
if [ ! -f backend/node-api/.env ]; then
    cp backend/node-api/.env.example backend/node-api/.env
    echo "Created .env file from template. Please update with your configuration."
fi

# Build and start services
echo "Building Docker containers..."
docker-compose build

echo "Starting services..."
docker-compose up -d

# Wait for services to be ready
echo "Waiting for services to be ready..."
sleep 10

# Check service health
echo "Checking service health..."
docker-compose ps

echo ""
echo "==========================================="
echo "Supply Chain Platform Started Successfully!"
echo "==========================================="
echo ""
echo "Access the application at:"
echo "  - Frontend: http://localhost:4200"
echo "  - API: http://localhost:3000"
echo "  - API Docs: http://localhost:3000/api-docs"
echo ""
echo "Default credentials:"
echo "  - Email: admin@example.com"
echo "  - Password: admin123"
echo ""
echo "To stop the platform, run: docker-compose down"
echo "To view logs, run: docker-compose logs -f"
echo ""