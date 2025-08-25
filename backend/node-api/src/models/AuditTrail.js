const mongoose = require('mongoose');
const crypto = require('crypto');

const auditTrailSchema = new mongoose.Schema({
  transactionId: {
    type: String,
    required: true,
    unique: true,
    index: true
  },
  blockNumber: {
    type: Number,
    required: true,
    unique: true
  },
  previousHash: {
    type: String,
    required: true
  },
  hash: {
    type: String,
    required: true,
    unique: true
  },
  timestamp: {
    type: Date,
    default: Date.now,
    required: true
  },
  eventType: {
    type: String,
    enum: [
      'shipment_created',
      'shipment_updated',
      'custody_transfer',
      'location_update',
      'status_change',
      'document_verified',
      'payment_processed',
      'alert_triggered',
      'inventory_adjustment'
    ],
    required: true
  },
  entityType: {
    type: String,
    enum: ['shipment', 'inventory', 'order', 'payment', 'document'],
    required: true
  },
  entityId: {
    type: String,
    required: true,
    index: true
  },
  data: {
    type: mongoose.Schema.Types.Mixed,
    required: true
  },
  actor: {
    userId: String,
    name: String,
    role: String,
    organization: String,
    ipAddress: String,
    userAgent: String
  },
  digitalSignature: {
    signature: String,
    publicKey: String,
    algorithm: {
      type: String,
      default: 'RSA-SHA256'
    }
  },
  custody: {
    from: {
      entityId: String,
      name: String,
      type: String,
      timestamp: Date,
      location: {
        latitude: Number,
        longitude: Number,
        address: String
      }
    },
    to: {
      entityId: String,
      name: String,
      type: String,
      timestamp: Date,
      location: {
        latitude: Number,
        longitude: Number,
        address: String
      }
    },
    verificationCode: String,
    verified: Boolean
  },
  metadata: {
    source: String,
    apiVersion: String,
    clientVersion: String,
    environment: String
  },
  immutable: {
    type: Boolean,
    default: true
  },
  verified: {
    type: Boolean,
    default: false
  },
  verificationAttempts: [{
    timestamp: Date,
    result: Boolean,
    verifier: String,
    method: String
  }]
}, {
  timestamps: false
});

auditTrailSchema.index({ timestamp: -1 });
auditTrailSchema.index({ 'actor.userId': 1 });
auditTrailSchema.index({ eventType: 1, timestamp: -1 });

auditTrailSchema.pre('save', async function(next) {
  if (this.isNew) {
    const lastBlock = await this.constructor.findOne().sort({ blockNumber: -1 });
    this.blockNumber = lastBlock ? lastBlock.blockNumber + 1 : 1;
    this.previousHash = lastBlock ? lastBlock.hash : '0000000000000000000000000000000000000000000000000000000000000000';
    
    this.hash = this.calculateHash();
  }
  next();
});

auditTrailSchema.methods.calculateHash = function() {
  const data = {
    transactionId: this.transactionId,
    blockNumber: this.blockNumber,
    previousHash: this.previousHash,
    timestamp: this.timestamp.toISOString(),
    eventType: this.eventType,
    entityType: this.entityType,
    entityId: this.entityId,
    data: JSON.stringify(this.data),
    actor: JSON.stringify(this.actor)
  };
  
  return crypto
    .createHash('sha256')
    .update(JSON.stringify(data))
    .digest('hex');
};

auditTrailSchema.methods.verifyIntegrity = async function() {
  const calculatedHash = this.calculateHash();
  
  if (this.hash !== calculatedHash) {
    return { valid: false, reason: 'Hash mismatch' };
  }
  
  if (this.blockNumber > 1) {
    const previousBlock = await this.constructor.findOne({ 
      blockNumber: this.blockNumber - 1 
    });
    
    if (!previousBlock) {
      return { valid: false, reason: 'Previous block not found' };
    }
    
    if (this.previousHash !== previousBlock.hash) {
      return { valid: false, reason: 'Previous hash mismatch' };
    }
  }
  
  return { valid: true };
};

auditTrailSchema.statics.verifyChain = async function(startBlock = 1, endBlock = null) {
  const query = { blockNumber: { $gte: startBlock } };
  if (endBlock) {
    query.blockNumber.$lte = endBlock;
  }
  
  const blocks = await this.find(query).sort({ blockNumber: 1 });
  const results = [];
  
  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i];
    const integrity = await block.verifyIntegrity();
    
    results.push({
      blockNumber: block.blockNumber,
      transactionId: block.transactionId,
      valid: integrity.valid,
      reason: integrity.reason
    });
    
    if (!integrity.valid) {
      break;
    }
  }
  
  return {
    valid: results.every(r => r.valid),
    totalBlocks: blocks.length,
    verifiedBlocks: results.filter(r => r.valid).length,
    results
  };
};

auditTrailSchema.statics.createAuditEntry = async function(eventData) {
  const transactionId = crypto.randomBytes(16).toString('hex');
  
  const entry = new this({
    transactionId,
    eventType: eventData.eventType,
    entityType: eventData.entityType,
    entityId: eventData.entityId,
    data: eventData.data,
    actor: eventData.actor,
    custody: eventData.custody,
    metadata: eventData.metadata
  });
  
  if (eventData.digitalSignature) {
    entry.digitalSignature = eventData.digitalSignature;
  }
  
  return entry.save();
};

auditTrailSchema.set('validateBeforeSave', false);

auditTrailSchema.post('save', function(doc) {
  if (doc.immutable) {
    doc.constructor.schema.set('strict', 'throw');
  }
});

module.exports = mongoose.model('AuditTrail', auditTrailSchema);