from flask import Flask, request, jsonify
from flask_cors import CORS
import numpy as np
import pandas as pd
from datetime import datetime
import joblib
import os
from pymongo import MongoClient
import logging

app = Flask(__name__)
CORS(app)

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

DATABASE_URL = os.environ.get('DATABASE_URL', 'mongodb://localhost:27017/supply-chain')
client = MongoClient(DATABASE_URL)
db = client['supply-chain']

model = None

def load_or_create_model():
    global model
    model_path = 'delay_prediction_model.pkl'
    
    if os.path.exists(model_path):
        try:
            model = joblib.load(model_path)
            logger.info("Model loaded successfully")
        except:
            model = create_default_model()
    else:
        model = create_default_model()
        joblib.dump(model, model_path)
        logger.info("New model created and saved")

def create_default_model():
    return {
        'type': 'rule_based',
        'version': '1.0.0',
        'created_at': datetime.now().isoformat()
    }

def predict_delay(features):
    delay_probability = 0
    factors = []
    
    if features['external']['weather']['severity'] > 7:
        delay_probability += 0.35
        factors.append({
            'reason': 'severe weather',
            'impact': 0.35,
            'details': f"Weather severity: {features['external']['weather']['severity']}"
        })
    
    if features['external']['traffic']['congestionLevel'] > 8:
        delay_probability += 0.25
        factors.append({
            'reason': 'heavy traffic',
            'impact': 0.25,
            'details': f"Congestion level: {features['external']['traffic']['congestionLevel']}"
        })
    
    if features['temporal']['isRushHour']:
        delay_probability += 0.15
        factors.append({
            'reason': 'rush hour',
            'impact': 0.15,
            'details': f"Hour: {features['temporal']['hourOfDay']}"
        })
    
    if features['cargo']['weight'] > 5000:
        weight_impact = min(0.2, (features['cargo']['weight'] - 5000) / 10000 * 0.2)
        delay_probability += weight_impact
        factors.append({
            'reason': 'heavy cargo',
            'impact': weight_impact,
            'details': f"Weight: {features['cargo']['weight']} kg"
        })
    
    if features['carrier']['historicalPerformance'] < 0.7:
        perf_impact = (0.7 - features['carrier']['historicalPerformance']) * 0.3
        delay_probability += perf_impact
        factors.append({
            'reason': 'carrier performance',
            'impact': perf_impact,
            'details': f"Performance: {features['carrier']['historicalPerformance']:.2%}"
        })
    
    if features['external']['portCongestion'] > 70:
        congestion_impact = (features['external']['portCongestion'] - 70) / 30 * 0.25
        delay_probability += congestion_impact
        factors.append({
            'reason': 'port congestion',
            'impact': congestion_impact,
            'details': f"Congestion: {features['external']['portCongestion']}%"
        })
    
    if features['route']['progressPercentage'] < 50 and features['temporal']['isWeekend']:
        delay_probability += 0.1
        factors.append({
            'reason': 'weekend operations',
            'impact': 0.1,
            'details': "Reduced weekend operations"
        })
    
    delay_probability = min(delay_probability, 0.95)
    
    factors.sort(key=lambda x: x['impact'], reverse=True)
    primary_reason = factors[0]['reason'] if factors else 'unknown'
    
    confidence = calculate_confidence(features, factors)
    
    return {
        'delayProbability': delay_probability,
        'primaryReason': primary_reason,
        'factors': factors,
        'confidence': confidence,
        'modelVersion': model['version'] if model else '1.0.0'
    }

def calculate_confidence(features, factors):
    base_confidence = 0.7
    
    data_quality_score = 1.0
    if features.get('carrier', {}).get('historicalPerformance') == 0:
        data_quality_score -= 0.2
    if features.get('external', {}).get('weather', {}).get('severity') == 0:
        data_quality_score -= 0.1
    
    factor_consistency = min(1.0, len(factors) / 3)
    
    confidence = base_confidence * data_quality_score * (0.5 + 0.5 * factor_consistency)
    
    return round(confidence, 2)

def calculate_delay_minutes(prediction, features):
    base_delay = 30
    
    for factor in prediction['factors']:
        if factor['reason'] == 'severe weather':
            base_delay += factor['impact'] * 200
        elif factor['reason'] == 'heavy traffic':
            base_delay += factor['impact'] * 80
        elif factor['reason'] == 'port congestion':
            base_delay += factor['impact'] * 300
        elif factor['reason'] == 'rush hour':
            base_delay += factor['impact'] * 40
        elif factor['reason'] == 'carrier performance':
            base_delay += factor['impact'] * 120
        elif factor['reason'] == 'weekend operations':
            base_delay += factor['impact'] * 60
        else:
            base_delay += factor['impact'] * 50
    
    adjusted_delay = base_delay * prediction['delayProbability']
    
    route_distance = features.get('route', {}).get('distance', 1000)
    distance_factor = min(1.5, route_distance / 1000)
    adjusted_delay *= distance_factor
    
    return int(adjusted_delay)

@app.route('/health', methods=['GET'])
def health():
    return jsonify({
        'status': 'healthy',
        'model_loaded': model is not None,
        'timestamp': datetime.now().isoformat()
    })

@app.route('/predict', methods=['POST'])
def predict():
    try:
        features = request.json
        
        if not features:
            return jsonify({'error': 'No features provided'}), 400
        
        prediction = predict_delay(features)
        
        if prediction['delayProbability'] > 0.3:
            delay_minutes = calculate_delay_minutes(prediction, features)
            prediction['estimatedDelayMinutes'] = delay_minutes
        
        try:
            db.predictions.insert_one({
                'features': features,
                'prediction': prediction,
                'timestamp': datetime.now()
            })
        except Exception as e:
            logger.warning(f"Failed to log prediction: {e}")
        
        return jsonify(prediction)
    
    except Exception as e:
        logger.error(f"Prediction error: {e}")
        return jsonify({'error': str(e)}), 500

@app.route('/train', methods=['POST'])
def train():
    try:
        training_data = request.json.get('data', [])
        
        if not training_data:
            return jsonify({'error': 'No training data provided'}), 400
        
        logger.info(f"Received {len(training_data)} training samples")
        
        global model
        model = {
            'type': 'rule_based_updated',
            'version': '1.1.0',
            'created_at': datetime.now().isoformat(),
            'training_samples': len(training_data)
        }
        
        joblib.dump(model, 'delay_prediction_model.pkl')
        
        return jsonify({
            'success': True,
            'model_version': model['version'],
            'samples_processed': len(training_data)
        })
    
    except Exception as e:
        logger.error(f"Training error: {e}")
        return jsonify({'error': str(e)}), 500

@app.route('/analytics/patterns', methods=['GET'])
def get_patterns():
    try:
        predictions = list(db.predictions.find(
            {},
            {'_id': 0, 'prediction': 1, 'timestamp': 1}
        ).sort('timestamp', -1).limit(1000))
        
        if not predictions:
            return jsonify({'patterns': []})
        
        delay_reasons = {}
        hourly_delays = {i: [] for i in range(24)}
        
        for pred in predictions:
            if pred['prediction'].get('primaryReason'):
                reason = pred['prediction']['primaryReason']
                delay_reasons[reason] = delay_reasons.get(reason, 0) + 1
            
            hour = pred['timestamp'].hour
            hourly_delays[hour].append(pred['prediction']['delayProbability'])
        
        hourly_avg = {
            hour: np.mean(delays) if delays else 0 
            for hour, delays in hourly_delays.items()
        }
        
        patterns = {
            'topDelayReasons': sorted(
                [{'reason': k, 'count': v} for k, v in delay_reasons.items()],
                key=lambda x: x['count'],
                reverse=True
            )[:10],
            'hourlyDelayPattern': [
                {'hour': h, 'avgProbability': p} 
                for h, p in hourly_avg.items()
            ],
            'totalPredictions': len(predictions)
        }
        
        return jsonify(patterns)
    
    except Exception as e:
        logger.error(f"Analytics error: {e}")
        return jsonify({'error': str(e)}), 500

if __name__ == '__main__':
    load_or_create_model()
    app.run(host='0.0.0.0', port=5000, debug=False)