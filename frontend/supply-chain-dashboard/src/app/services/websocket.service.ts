import { Injectable } from '@angular/core';
import { io, Socket } from 'socket.io-client';
import { Observable, Subject } from 'rxjs';
import { environment } from '../../environments/environment';

@Injectable({
  providedIn: 'root'
})
export class WebsocketService {
  private socket: Socket;
  private shipmentUpdates = new Subject<any>();
  private alertUpdates = new Subject<any>();
  private iotUpdates = new Subject<any>();

  constructor() {
    this.socket = io(environment.apiUrl, {
      transports: ['websocket'],
      autoConnect: true
    });

    this.setupListeners();
  }

  private setupListeners(): void {
    this.socket.on('connect', () => {
      console.log('Connected to WebSocket server');
    });

    this.socket.on('disconnect', () => {
      console.log('Disconnected from WebSocket server');
    });

    this.socket.on('shipment-created', (data) => {
      this.shipmentUpdates.next({ type: 'created', data });
    });

    this.socket.on('location-update', (data) => {
      this.shipmentUpdates.next({ type: 'location', data });
    });

    this.socket.on('sensor-update', (data) => {
      this.shipmentUpdates.next({ type: 'sensor', data });
    });

    this.socket.on('custody-transfer', (data) => {
      this.shipmentUpdates.next({ type: 'custody', data });
    });

    this.socket.on('iot-update', (data) => {
      this.iotUpdates.next(data);
    });

    this.socket.on('new-shipment', (data) => {
      this.shipmentUpdates.next({ type: 'new', data });
    });

    this.socket.on('alert', (data) => {
      this.alertUpdates.next(data);
    });
  }

  subscribeToShipment(shipmentId: string): void {
    this.socket.emit('subscribe-shipment', shipmentId);
  }

  unsubscribeFromShipment(shipmentId: string): void {
    this.socket.emit('unsubscribe-shipment', shipmentId);
  }

  subscribeToAlerts(userId: string): void {
    this.socket.emit('subscribe-alerts', userId);
  }

  getShipmentUpdates(): Observable<any> {
    return this.shipmentUpdates.asObservable();
  }

  getAlertUpdates(): Observable<any> {
    return this.alertUpdates.asObservable();
  }

  getIoTUpdates(): Observable<any> {
    return this.iotUpdates.asObservable();
  }

  disconnect(): void {
    if (this.socket) {
      this.socket.disconnect();
    }
  }
}