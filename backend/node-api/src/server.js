const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const helmet = require('helmet');
const compression = require('compression');
const rateLimit = require('express-rate-limit');
const socketIO = require('socket.io');
const http = require('http');
const swaggerUi = require('swagger-ui-express');
const swaggerJsdoc = require('swagger-jsdoc');
require('dotenv').config();

const shipmentRoutes = require('./routes/shipments');
const inventoryRoutes = require('./routes/inventory');
const analyticsRoutes = require('./routes/analytics');
const authRoutes = require('./routes/auth');
const auditRoutes = require('./routes/audit');
const alertRoutes = require('./routes/alerts');
const { errorHandler } = require('./middleware/errorHandler');
const { authenticateToken } = require('./middleware/auth');
const logger = require('./utils/logger');
const { initializeRedis } = require('./utils/redis');
const { startIoTSimulation } = require('./services/iotSimulator');

const app = express();
const server = http.createServer(app);
const io = socketIO(server, {
  cors: {
    origin: process.env.FRONTEND_URL || 'http://localhost:4200',
    methods: ['GET', 'POST']
  }
});

const PORT = process.env.PORT || 3000;
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/supply-chain';

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  message: 'Too many requests from this IP, please try again later.'
});

const swaggerOptions = {
  definition: {
    openapi: '3.0.0',
    info: {
      title: 'Supply Chain Visibility Platform API',
      version: '1.0.0',
      description: 'Real-time supply chain tracking and optimization API'
    },
    servers: [
      {
        url: `http://localhost:${PORT}`,
        description: 'Development server'
      }
    ],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT'
        }
      }
    }
  },
  apis: ['./src/routes/*.js']
};

const swaggerSpecs = swaggerJsdoc(swaggerOptions);

app.use(helmet());
app.use(compression());
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use('/api/', limiter);

app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpecs));

app.use('/api/auth', authRoutes);
app.use('/api/shipments', authenticateToken, shipmentRoutes);
app.use('/api/inventory', authenticateToken, inventoryRoutes);
app.use('/api/analytics', authenticateToken, analyticsRoutes);
app.use('/api/audit', authenticateToken, auditRoutes);
app.use('/api/alerts', authenticateToken, alertRoutes);

app.get('/health', (req, res) => {
  res.json({ 
    status: 'healthy', 
    timestamp: new Date().toISOString(),
    services: {
      database: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
      redis: global.redisClient ? 'connected' : 'disconnected'
    }
  });
});

app.use(errorHandler);

io.on('connection', (socket) => {
  logger.info(`Client connected: ${socket.id}`);
  
  socket.on('subscribe-shipment', (shipmentId) => {
    socket.join(`shipment-${shipmentId}`);
    logger.info(`Client ${socket.id} subscribed to shipment ${shipmentId}`);
  });
  
  socket.on('subscribe-alerts', (userId) => {
    socket.join(`alerts-${userId}`);
    logger.info(`Client ${socket.id} subscribed to alerts for user ${userId}`);
  });
  
  socket.on('disconnect', () => {
    logger.info(`Client disconnected: ${socket.id}`);
  });
});

global.io = io;

mongoose.connect(MONGODB_URI, {
  useNewUrlParser: true,
  useUnifiedTopology: true
})
.then(() => {
  logger.info('Connected to MongoDB');
  return initializeRedis();
})
.then(() => {
  logger.info('Redis initialized');
  server.listen(PORT, () => {
    logger.info(`Server running on port ${PORT}`);
    logger.info(`API Documentation available at http://localhost:${PORT}/api-docs`);
    
    if (process.env.ENABLE_IOT_SIMULATION === 'true') {
      startIoTSimulation(io);
    }
  });
})
.catch(err => {
  logger.error('Failed to start server:', err);
  process.exit(1);
});