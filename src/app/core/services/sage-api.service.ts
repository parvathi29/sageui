import { HttpClient, HttpContext, HttpErrorResponse } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable, catchError, map, throwError } from 'rxjs';
import { environment } from '../../../environments/environment';
import { SKIP_LEGACY_BEARER_AUTH } from './auth.interceptor';
import {
  McpServer,
  McpServerCheck,
  McpServerCreate,
  SageCreatedServer,
  SageLoginRequest,
  SageLoginResponse,
  ServerEndpointConfig,
  SageRunCreate,
  SageRunDetail,
  SageRunListItem,
  SageRunStopResult,
  SageSettings,
  SageSettingsTestResult,
  SageSettingsUpdate,
  SageStatus
} from './sage-api.models';

@Injectable({ providedIn: 'root' })
export class SageApiService {
  private readonly baseUrl = environment.sageApiBaseUrl.replace(/\/+$/, '');

  constructor(private readonly http: HttpClient) {}

  get guideUrl(): string {
    return this.url('/guide');
  }

  getStatus(): Observable<SageStatus> {
    return this.sessionRequest(this.http.get<SageStatus>(this.url('/api/status'), this.options()));
  }

  login(credentials: SageLoginRequest): Observable<SageLoginResponse> {
    return this.http.post<SageLoginResponse>(
      this.url('/api/login'),
      credentials,
      this.options()
    );
  }

  logout(): Observable<SageLoginResponse> {
    return this.sessionRequest(
      this.http.post<SageLoginResponse>(this.url('/api/logout'), {}, this.options())
    );
  }

  getSettings(): Observable<SageSettings> {
    return this.sessionRequest(this.http.get<SageSettings>(this.url('/api/settings'), this.options()));
  }

  updateSettings(update: SageSettingsUpdate): Observable<SageSettings> {
    return this.sessionRequest(
      this.http.put<SageSettings>(this.url('/api/settings'), update, this.options())
    );
  }

  testSettings(update: SageSettingsUpdate): Observable<SageSettingsTestResult> {
    return this.sessionRequest(
      this.http.post<SageSettingsTestResult>(this.url('/api/settings/test'), update, this.options())
    );
  }

  listServers(): Observable<McpServer[]> {
    return this.sessionRequest(this.http.get<McpServer[]>(this.url('/api/servers'), this.options()));
  }

  createServer(server: McpServerCreate): Observable<SageCreatedServer> {
    return this.sessionRequest(
      this.http.post<unknown>(this.url('/api/servers'), server, this.options())
    ).pipe(map(response => {
      if (typeof response !== 'object' || response === null || !('id' in response) || typeof response.id !== 'string' || !response.id) {
        throw new Error('The server creation response did not include a valid id.');
      }
      return { id: response.id };
    }));
  }

  deleteServer(serverId: string): Observable<void> {
    return this.sessionRequest(
      this.http.delete<void>(this.url(`/api/servers/${this.pathSegment(serverId)}`), this.options())
    );
  }

  checkServer(serverId: string): Observable<McpServerCheck> {
    return this.sessionRequest(
      this.http.post<McpServerCheck>(
        this.url(`/api/servers/${this.pathSegment(serverId)}/check`),
        {},
        this.options()
      )
    );
  }

  getEndpointConfig(serverId: string): Observable<ServerEndpointConfig> {
    return this.sessionRequest(
      this.http.get<ServerEndpointConfig>(
        this.url(`/api/servers/${this.pathSegment(serverId)}/endpoint-config`),
        this.options()
      )
    );
  }

  saveEndpointConfig(serverId: string, config: ServerEndpointConfig): Observable<ServerEndpointConfig> {
    return this.sessionRequest(
      this.http.put<ServerEndpointConfig>(
        this.url(`/api/servers/${this.pathSegment(serverId)}/endpoint-config`),
        config,
        this.options()
      )
    );
  }

  listRuns(): Observable<SageRunListItem[]> {
    return this.sessionRequest(this.http.get<SageRunListItem[]>(this.url('/api/runs'), this.options()));
  }

  createRun(run: SageRunCreate): Observable<SageRunListItem> {
    return this.sessionRequest(
      this.http.post<SageRunListItem>(this.url('/api/runs'), run, this.options())
    );
  }

  getRun(runId: string): Observable<SageRunDetail> {
    return this.sessionRequest(
      this.http.get<SageRunDetail>(this.url(`/api/runs/${this.pathSegment(runId)}`), this.options())
    );
  }

  deleteRun(runId: string): Observable<void> {
    return this.sessionRequest(
      this.http.delete<void>(this.url(`/api/runs/${this.pathSegment(runId)}`), this.options())
    );
  }

  stopRun(runId: string): Observable<SageRunStopResult> {
    return this.sessionRequest(
      this.http.post<SageRunStopResult>(
        this.url(`/api/runs/${this.pathSegment(runId)}/stop`),
        {},
        this.options()
      )
    );
  }

  rerun(runId: string): Observable<SageRunListItem> {
    return this.sessionRequest(
      this.http.post<SageRunListItem>(
        this.url(`/api/runs/${this.pathSegment(runId)}/rerun`),
        {},
        this.options()
      )
    );
  }

  downloadScript(runId: string): Observable<Blob> {
    return this.sessionRequest(
      this.http.get(this.url(`/api/runs/${this.pathSegment(runId)}/script`), {
        ...this.options(),
        responseType: 'blob'
      })
    );
  }

  private options() {
    return {
      withCredentials: true,
      context: new HttpContext().set(SKIP_LEGACY_BEARER_AUTH, true)
    };
  }

  private url(path: string): string {
    return `${this.baseUrl}${path}`;
  }

  private pathSegment(value: string): string {
    return encodeURIComponent(value);
  }

  private sessionRequest<T>(request: Observable<T>): Observable<T> {
    return request.pipe(
      catchError((error: unknown) => {
        if (error instanceof HttpErrorResponse && error.status === 401) {
          window.dispatchEvent(new Event('sage-session-expired'));
        }
        return throwError(() => error);
      })
    );
  }
}

export function sageApiErrorMessage(error: unknown): string {
  if (!(error instanceof HttpErrorResponse)) {
    return 'An unexpected error occurred.';
  }

  const detail: unknown = error.error?.detail;
  if (typeof detail === 'string' && detail.trim()) {
    return detail;
  }
  if (Array.isArray(detail)) {
    const messages = detail
      .map((item: unknown) => {
        if (typeof item === 'object' && item !== null && 'msg' in item && typeof item.msg === 'string') {
          return item.msg;
        }
        return '';
      })
      .filter(Boolean);
    if (messages.length) {
      return messages.join('; ');
    }
  }
  if (error.status === 0) {
    return 'Could not connect to the Sage API.';
  }
  return `Request failed (HTTP ${error.status}).`;
}
