import { HttpErrorResponse, provideHttpClient, withInterceptors } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { authInterceptor } from './auth.interceptor';
import { SageApiService, sageApiErrorMessage } from './sage-api.service';

describe('SageApiService', () => {
  let service: SageApiService;
  let httpTesting: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting()
      ]
    });
    service = TestBed.inject(SageApiService);
    httpTesting = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpTesting.verify();
  });

  it('uses credentialed requests without attaching the legacy bearer token', () => {
    spyOn(sessionStorage, 'getItem').and.returnValue('legacy-token');

    service.getStatus().subscribe();
    const request = httpTesting.expectOne('/api/status');

    expect(request.request.withCredentials).toBeTrue();
    expect(request.request.headers.has('Authorization')).toBeFalse();
    request.flush({ llm_available: false, model: 'test-model', auth_enabled: false });
  });

  it('returns only the created server id and discards any response credentials', () => {
    let response: { id: string } | undefined;
    service.createServer({ name: 'Test', url: 'https://mcp.example.test' }).subscribe(value => {
      response = value;
    });
    const request = httpTesting.expectOne('/api/servers');

    request.flush({
      id: 'server-id',
      name: 'Test',
      url: 'https://mcp.example.test',
      headers: { Authorization: 'secret' },
      created_at: '2026-01-01T00:00:00Z'
    });

    expect(response).toEqual({ id: 'server-id' });
  });

  it('loads and saves per-server endpoint configuration', () => {
    const config = { source: 'manual' as const, service_name: 'Orders', writes_persist: false, endpoints: [] };
    service.getEndpointConfig('server/one').subscribe();
    httpTesting.expectOne('/api/servers/server%2Fone/endpoint-config').flush(config);

    service.saveEndpointConfig('server/one', config).subscribe();
    const request = httpTesting.expectOne('/api/servers/server%2Fone/endpoint-config');
    expect(request.request.method).toBe('PUT');
    expect(request.request.body).toEqual(config);
    request.flush(config);
  });

  it('dispatches the session-expired event and rethrows unauthorized errors', () => {
    let expired = false;
    let receivedError: unknown;
    const onExpired = () => { expired = true; };
    window.addEventListener('sage-session-expired', onExpired);

    service.getSettings().subscribe({ error: error => { receivedError = error; } });
    httpTesting.expectOne('/api/settings').flush(
      { detail: 'Not signed in' },
      { status: 401, statusText: 'Unauthorized' }
    );

    window.removeEventListener('sage-session-expired', onExpired);
    expect(expired).toBeTrue();
    expect(receivedError).toBeInstanceOf(HttpErrorResponse);
  });

  it('formats FastAPI validation errors for inline UI feedback', () => {
    const error = new HttpErrorResponse({
      status: 422,
      statusText: 'Unprocessable Entity',
      error: { detail: [{ msg: 'URL is invalid' }, { msg: 'Name is required' }] }
    });

    expect(sageApiErrorMessage(error)).toBe('URL is invalid; Name is required');
  });
});
