const redis = require('redis');
const logger = require('./logger');

let redisClient = null;

async function initializeRedis() {
  const redisUrl = process.env.REDIS_URL || 'redis://localhost:6379';
  
  redisClient = redis.createClient({
    url: redisUrl,
    retry_strategy: (options) => {
      if (options.error && options.error.code === 'ECONNREFUSED') {
        logger.error('Redis connection refused');
        return new Error('Redis connection refused');
      }
      if (options.total_retry_time > 1000 * 60 * 60) {
        logger.error('Redis retry time exhausted');
        return new Error('Retry time exhausted');
      }
      if (options.attempt > 10) {
        return undefined;
      }
      return Math.min(options.attempt * 100, 3000);
    }
  });
  
  redisClient.on('error', (err) => {
    logger.error('Redis error:', err);
  });
  
  redisClient.on('connect', () => {
    logger.info('Redis connected');
  });
  
  await redisClient.connect();
  global.redisClient = redisClient;
  
  return redisClient;
}

async function getCachedData(key) {
  try {
    if (!redisClient) return null;
    const data = await redisClient.get(key);
    return data ? JSON.parse(data) : null;
  } catch (error) {
    logger.error('Redis get error:', error);
    return null;
  }
}

async function setCachedData(key, data, ttl = 300) {
  try {
    if (!redisClient) return false;
    await redisClient.setEx(key, ttl, JSON.stringify(data));
    return true;
  } catch (error) {
    logger.error('Redis set error:', error);
    return false;
  }
}

async function deleteCachedData(key) {
  try {
    if (!redisClient) return false;
    await redisClient.del(key);
    return true;
  } catch (error) {
    logger.error('Redis delete error:', error);
    return false;
  }
}

async function invalidatePattern(pattern) {
  try {
    if (!redisClient) return false;
    const keys = await redisClient.keys(pattern);
    if (keys.length > 0) {
      await redisClient.del(keys);
    }
    return true;
  } catch (error) {
    logger.error('Redis invalidate pattern error:', error);
    return false;
  }
}

module.exports = {
  initializeRedis,
  getCachedData,
  setCachedData,
  deleteCachedData,
  invalidatePattern
};