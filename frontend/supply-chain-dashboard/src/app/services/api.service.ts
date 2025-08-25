import { Injectable } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Observable, BehaviorSubject } from 'rxjs';
import { environment } from '../../environments/environment';

@Injectable({
  providedIn: 'root'
})
export class ApiService {
  private apiUrl = environment.apiUrl;
  private tokenSubject = new BehaviorSubject<string | null>(null);

  constructor(private http: HttpClient) {
    const token = localStorage.getItem('token');
    if (token) {
      this.tokenSubject.next(token);
    }
  }

  private getHeaders(): HttpHeaders {
    const token = this.tokenSubject.value;
    return new HttpHeaders({
      'Content-Type': 'application/json',
      'Authorization': token ? `Bearer ${token}` : ''
    });
  }

  setToken(token: string): void {
    localStorage.setItem('token', token);
    this.tokenSubject.next(token);
  }

  clearToken(): void {
    localStorage.removeItem('token');
    this.tokenSubject.next(null);
  }

  login(email: string, password: string): Observable<any> {
    return this.http.post(`${this.apiUrl}/auth/login`, { email, password });
  }

  register(userData: any): Observable<any> {
    return this.http.post(`${this.apiUrl}/auth/register`, userData);
  }

  getShipments(params?: any): Observable<any> {
    return this.http.get(`${this.apiUrl}/shipments`, {
      headers: this.getHeaders(),
      params
    });
  }

  getShipment(id: string): Observable<any> {
    return this.http.get(`${this.apiUrl}/shipments/${id}`, {
      headers: this.getHeaders()
    });
  }

  updateShipmentLocation(id: string, location: any): Observable<any> {
    return this.http.put(`${this.apiUrl}/shipments/${id}/location`, location, {
      headers: this.getHeaders()
    });
  }

  getInventory(params?: any): Observable<any> {
    return this.http.get(`${this.apiUrl}/inventory`, {
      headers: this.getHeaders(),
      params
    });
  }

  optimizeInventory(): Observable<any> {
    return this.http.post(`${this.apiUrl}/inventory/optimize`, {}, {
      headers: this.getHeaders()
    });
  }

  getReorderSuggestions(): Observable<any> {
    return this.http.post(`${this.apiUrl}/inventory/reorder`, {}, {
      headers: this.getHeaders()
    });
  }

  getDashboardAnalytics(): Observable<any> {
    return this.http.get(`${this.apiUrl}/analytics/dashboard`, {
      headers: this.getHeaders()
    });
  }

  getPerformanceMetrics(startDate?: Date, endDate?: Date): Observable<any> {
    const params: any = {};
    if (startDate) params.startDate = startDate.toISOString();
    if (endDate) params.endDate = endDate.toISOString();
    
    return this.http.get(`${this.apiUrl}/analytics/performance`, {
      headers: this.getHeaders(),
      params
    });
  }

  getPredictions(): Observable<any> {
    return this.http.get(`${this.apiUrl}/analytics/predictions`, {
      headers: this.getHeaders()
    });
  }

  getTrends(days: number = 30): Observable<any> {
    return this.http.get(`${this.apiUrl}/analytics/trends`, {
      headers: this.getHeaders(),
      params: { days: days.toString() }
    });
  }

  getAlerts(params?: any): Observable<any> {
    return this.http.get(`${this.apiUrl}/alerts`, {
      headers: this.getHeaders(),
      params
    });
  }

  resolveAlert(type: string, entityId: string, alertId: string): Observable<any> {
    return this.http.put(
      `${this.apiUrl}/alerts/${type}/${entityId}/${alertId}/resolve`,
      {},
      { headers: this.getHeaders() }
    );
  }

  getAuditTrail(params?: any): Observable<any> {
    return this.http.get(`${this.apiUrl}/audit`, {
      headers: this.getHeaders(),
      params
    });
  }

  verifyAuditEntry(transactionId: string): Observable<any> {
    return this.http.get(`${this.apiUrl}/audit/verify/${transactionId}`, {
      headers: this.getHeaders()
    });
  }

  getCustodyChain(shipmentId: string): Observable<any> {
    return this.http.get(`${this.apiUrl}/audit/custody-chain/${shipmentId}`, {
      headers: this.getHeaders()
    });
  }
}