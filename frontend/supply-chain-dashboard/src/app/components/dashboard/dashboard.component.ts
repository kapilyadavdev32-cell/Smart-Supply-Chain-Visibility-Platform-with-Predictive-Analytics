import { Component, OnInit, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ApiService } from '../../services/api.service';
import { WebsocketService } from '../../services/websocket.service';
import { Subscription, interval } from 'rxjs';
import { Chart, registerables } from 'chart.js';
import * as L from 'leaflet';

Chart.register(...registerables);

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './dashboard.component.html',
  styleUrls: ['./dashboard.component.scss']
})
export class DashboardComponent implements OnInit, OnDestroy {
  analytics: any = {
    shipments: { total: 0, active: 0, delayed: 0, deliveredToday: 0 },
    inventory: { alerts: 0, lowStock: 0 }
  };
  
  activeShipments: any[] = [];
  alerts: any[] = [];
  predictions: any = { summary: {}, predictions: [] };
  
  private subscriptions: Subscription[] = [];
  private map!: L.Map;
  private shipmentMarkers = new Map<string, L.Marker>();
  private trendsChart!: Chart;
  private performanceChart!: Chart;

  constructor(
    private apiService: ApiService,
    private websocketService: WebsocketService
  ) {}

  ngOnInit(): void {
    this.loadDashboardData();
    this.setupWebSocketListeners();
    this.setupAutoRefresh();
    setTimeout(() => {
      this.initializeMap();
      this.initializeCharts();
    }, 100);
  }

  ngOnDestroy(): void {
    this.subscriptions.forEach(sub => sub.unsubscribe());
    if (this.map) {
      this.map.remove();
    }
    if (this.trendsChart) {
      this.trendsChart.destroy();
    }
    if (this.performanceChart) {
      this.performanceChart.destroy();
    }
  }

  private loadDashboardData(): void {
    this.apiService.getDashboardAnalytics().subscribe(
      data => {
        this.analytics = data;
      },
      error => console.error('Error loading analytics:', error)
    );

    this.apiService.getShipments({ status: 'in-transit', limit: 20 }).subscribe(
      data => {
        this.activeShipments = data.shipments;
        this.updateMapMarkers();
      },
      error => console.error('Error loading shipments:', error)
    );

    this.apiService.getAlerts({ resolved: false }).subscribe(
      data => {
        this.alerts = data.alerts.slice(0, 10);
      },
      error => console.error('Error loading alerts:', error)
    );

    this.apiService.getPredictions().subscribe(
      data => {
        this.predictions = data;
      },
      error => console.error('Error loading predictions:', error)
    );

    this.loadTrendsData();
    this.loadPerformanceData();
  }

  private setupWebSocketListeners(): void {
    const shipmentSub = this.websocketService.getShipmentUpdates().subscribe(
      update => {
        this.handleShipmentUpdate(update);
      }
    );

    const alertSub = this.websocketService.getAlertUpdates().subscribe(
      alert => {
        this.alerts.unshift(alert);
        if (this.alerts.length > 10) {
          this.alerts.pop();
        }
      }
    );

    const iotSub = this.websocketService.getIoTUpdates().subscribe(
      update => {
        this.handleIoTUpdate(update);
      }
    );

    this.subscriptions.push(shipmentSub, alertSub, iotSub);
  }

  private setupAutoRefresh(): void {
    const refreshSub = interval(30000).subscribe(() => {
      this.loadDashboardData();
    });
    this.subscriptions.push(refreshSub);
  }

  private initializeMap(): void {
    this.map = L.map('shipmentMap').setView([39.8283, -98.5795], 4);

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '© OpenStreetMap contributors'
    }).addTo(this.map);

    this.updateMapMarkers();
  }

  private updateMapMarkers(): void {
    if (!this.map) return;

    this.activeShipments.forEach(shipment => {
      const location = shipment.currentLocation || shipment.origin?.location;
      if (location && location.latitude && location.longitude) {
        let marker = this.shipmentMarkers.get(shipment._id);
        
        if (marker) {
          marker.setLatLng([location.latitude, location.longitude]);
        } else {
          marker = L.marker([location.latitude, location.longitude], {
            icon: this.getShipmentIcon(shipment.status)
          }).addTo(this.map);
          
          marker.bindPopup(`
            <b>${shipment.trackingNumber}</b><br>
            Status: ${shipment.status}<br>
            Destination: ${shipment.destination?.location?.city || 'Unknown'}
          `);
          
          this.shipmentMarkers.set(shipment._id, marker);
        }
      }
    });
  }

  private getShipmentIcon(status: string): L.Icon {
    const iconUrl = status === 'delayed' ? 'assets/marker-red.png' : 
                   status === 'delivered' ? 'assets/marker-green.png' : 
                   'assets/marker-blue.png';
    
    return L.icon({
      iconUrl: iconUrl,
      iconSize: [25, 41],
      iconAnchor: [12, 41],
      popupAnchor: [1, -34],
      shadowSize: [41, 41]
    });
  }

  private initializeCharts(): void {
    this.initializeTrendsChart();
    this.initializePerformanceChart();
  }

  private initializeTrendsChart(): void {
    const ctx = document.getElementById('trendsChart') as HTMLCanvasElement;
    if (!ctx) return;

    this.trendsChart = new Chart(ctx, {
      type: 'line',
      data: {
        labels: [],
        datasets: [
          {
            label: 'Created',
            data: [],
            borderColor: 'rgb(75, 192, 192)',
            tension: 0.1
          },
          {
            label: 'Delivered',
            data: [],
            borderColor: 'rgb(54, 162, 235)',
            tension: 0.1
          },
          {
            label: 'Delayed',
            data: [],
            borderColor: 'rgb(255, 99, 132)',
            tension: 0.1
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: {
            position: 'top',
          },
          title: {
            display: true,
            text: 'Shipment Trends (Last 30 Days)'
          }
        }
      }
    });
  }

  private initializePerformanceChart(): void {
    const ctx = document.getElementById('performanceChart') as HTMLCanvasElement;
    if (!ctx) return;

    this.performanceChart = new Chart(ctx, {
      type: 'doughnut',
      data: {
        labels: ['On Time', 'Delayed', 'In Transit'],
        datasets: [{
          data: [0, 0, 0],
          backgroundColor: [
            'rgb(75, 192, 192)',
            'rgb(255, 99, 132)',
            'rgb(54, 162, 235)'
          ]
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: {
            position: 'bottom',
          },
          title: {
            display: true,
            text: 'Delivery Performance'
          }
        }
      }
    });
  }

  private loadTrendsData(): void {
    this.apiService.getTrends(30).subscribe(
      data => {
        if (this.trendsChart && data.trends) {
          this.trendsChart.data.labels = data.trends.map((t: any) => t._id);
          this.trendsChart.data.datasets[0].data = data.trends.map((t: any) => t.created);
          this.trendsChart.data.datasets[1].data = data.trends.map((t: any) => t.delivered);
          this.trendsChart.data.datasets[2].data = data.trends.map((t: any) => t.delayed);
          this.trendsChart.update();
        }
      },
      error => console.error('Error loading trends:', error)
    );
  }

  private loadPerformanceData(): void {
    this.apiService.getPerformanceMetrics().subscribe(
      data => {
        if (this.performanceChart && data.deliveryPerformance) {
          const perf = data.deliveryPerformance;
          this.performanceChart.data.datasets[0].data = [
            perf.onTimeDeliveries,
            perf.totalDeliveries - perf.onTimeDeliveries,
            this.analytics.shipments.active
          ];
          this.performanceChart.update();
        }
      },
      error => console.error('Error loading performance:', error)
    );
  }

  private handleShipmentUpdate(update: any): void {
    if (update.type === 'location' || update.type === 'sensor') {
      const shipmentIndex = this.activeShipments.findIndex(
        s => s._id === update.data.shipmentId
      );
      
      if (shipmentIndex !== -1 && update.data.location) {
        this.activeShipments[shipmentIndex].currentLocation = update.data.location;
        this.updateMapMarkers();
      }
    } else if (update.type === 'new' || update.type === 'created') {
      this.activeShipments.unshift(update.data);
      if (this.activeShipments.length > 20) {
        this.activeShipments.pop();
      }
      this.updateMapMarkers();
      this.analytics.shipments.active++;
    }
  }

  private handleIoTUpdate(update: any): void {
    const shipmentIndex = this.activeShipments.findIndex(
      s => s._id === update.shipmentId
    );
    
    if (shipmentIndex !== -1) {
      if (update.location) {
        this.activeShipments[shipmentIndex].currentLocation = update.location;
        this.updateMapMarkers();
      }
      
      if (update.status) {
        this.activeShipments[shipmentIndex].status = update.status;
        
        if (update.status === 'delivered') {
          this.activeShipments.splice(shipmentIndex, 1);
          this.analytics.shipments.active--;
          this.analytics.shipments.deliveredToday++;
        }
      }
    }
  }

  resolveAlert(alert: any): void {
    this.apiService.resolveAlert(alert.type, alert.entityId, alert.alert._id).subscribe(
      () => {
        const index = this.alerts.indexOf(alert);
        if (index > -1) {
          this.alerts.splice(index, 1);
        }
      },
      error => console.error('Error resolving alert:', error)
    );
  }

  getSeverityClass(severity: string): string {
    return `severity-${severity}`;
  }

  getRiskClass(level: string): string {
    return `risk-${level}`;
  }
}