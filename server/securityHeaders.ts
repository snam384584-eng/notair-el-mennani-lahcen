import type { NextFunction, Request, Response } from 'express';

function resolveAllowedOrigins(req: Request): Set<string> {
  const allowed = new Set<string>();
  const host = (req.headers['x-forwarded-host'] as string) || req.headers.host;
  if (host) {
    allowed.add(`https://${host}`);
    allowed.add(`http://${host}`);
  }
  const appUrl = process.env.APP_URL?.trim();
  if (appUrl && appUrl !== 'MY_APP_URL') {
    try {
      allowed.add(new URL(appUrl).origin);
    } catch {
      // Ignore malformed placeholder
    }
  }
  const extra = process.env.CORS_ALLOWED_ORIGINS?.split(',') || [];
  for (const entry of extra) {
    const clean = entry.trim();
    if (clean) allowed.add(clean);
  }
  return allowed;
}

export function strictCorsMiddleware(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const origin = req.headers.origin;
  res.setHeader('Vary', 'Origin');

  if (origin) {
    const allowed = resolveAllowedOrigins(req);
    if (!allowed.has(origin)) {
      if (req.path.startsWith('/api')) {
        res.status(403).json({ error: 'CORS origin not permitted.' });
        return;
      }
    } else {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader(
        'Access-Control-Allow-Methods',
        'GET, POST, PUT, PATCH, DELETE, OPTIONS'
      );
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, Authorization, X-Requested-With'
      );
      res.setHeader('Access-Control-Max-Age', '600');
    }
  }

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  next();
}

export function securityHeadersMiddleware(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const isApiRoute = req.path.startsWith('/api');
  const isProd = process.env.NODE_ENV === 'production';
  const strictFrame = process.env.STRICT_FRAME_POLICY === 'true';

  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-DNS-Prefetch-Control', 'off');
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
  res.setHeader(
    'Permissions-Policy',
    'camera=(self), microphone=(), geolocation=(), payment=(), usb=()'
  );
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');

  const proto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
  if (isProd || proto === 'https') {
    res.setHeader(
      'Strict-Transport-Security',
      'max-age=31536000; includeSubDomains; preload'
    );
  }

  if (isApiRoute) {
    // API & signed document endpoints are never frameable and never cached
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
    );
    if (!req.path.startsWith('/api/office-settings')) {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
      res.setHeader('Pragma', 'no-cache');
    }
  } else {
    // Web SPA responses: enforce DENY when strictFrame is enabled; otherwise constrain frame-ancestors to preview host
    const frameAncestors =
      strictFrame
        ? "frame-ancestors 'none'"
        : "frame-ancestors 'self' https://aistudio.google.com https://*.google.com";

    if (strictFrame) {
      res.setHeader('X-Frame-Options', 'DENY');
    }

    const csp = [
      "default-src 'self'",
      isProd
        ? "script-src 'self' https://apis.google.com https://www.gstatic.com"
        : "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://apis.google.com https://www.gstatic.com",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com data:",
      "img-src 'self' data: blob: https:",
      isProd
        ? "connect-src 'self' https://*.googleapis.com https://*.firebaseio.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://firestore.googleapis.com wss:"
        : "connect-src 'self' https://*.googleapis.com https://*.firebaseio.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://firestore.googleapis.com ws: wss:",
      "frame-src 'self' https://*.firebaseapp.com https://accounts.google.com",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      frameAncestors,
    ].join('; ');

    res.setHeader('Content-Security-Policy', csp);
  }

  next();
}
