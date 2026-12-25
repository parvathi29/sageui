import { HttpContextToken, HttpInterceptorFn, HttpRequest, HttpHandlerFn } from '@angular/common/http';

export const SKIP_LEGACY_BEARER_AUTH = new HttpContextToken<boolean>(() => false);

export const authInterceptor: HttpInterceptorFn = (req: HttpRequest<unknown>, next: HttpHandlerFn) => {
  if (req.context.get(SKIP_LEGACY_BEARER_AUTH)) {
    return next(req);
  }

  const token = sessionStorage.getItem('access_token');

  // Clone the request and add the Bearer token
  if (token) {
    const authReq = req.clone({
      setHeaders: {
        Authorization: `Bearer ${token}`
      }
    });
    return next(authReq);
  }

  return next(req);
};