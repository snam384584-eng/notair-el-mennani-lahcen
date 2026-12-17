import type { NextFunction, Request, Response } from 'express';

interface RateLimitOptions {
  windowMs: number;
  maxRequests: number;
  keyPrefix: string;
}

const buckets = new Map<string, number[]>();

const cleanupTimer = setInterval(() => {
  const now = Date.now();
  for (const [key, timestamps] of buckets.entries()) {
    const recent = timestamps.filter((t) => now - t < 15 * 60 * 1000);
    if (recent.length === 0) {
      buckets.delete(key);
    } else {
      buckets.set(key, recent);
    }
  }
}, 5 * 60 * 1000);
cleanupTimer.unref();

export function createRateLimiter(options: RateLimitOptions) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const forwarded = req.headers['x-forwarded-for'];
    const clientIp =
      (typeof forwarded === 'string' ? forwarded.split(',')[0].trim() : '') ||
      req.socket.remoteAddress ||
      '127.0.0.1';
    const tokenKey = typeof req.params?.token === 'string' ? req.params.token : '';
    const key = `${options.keyPrefix}:${clientIp}:${tokenKey}`;

    const now = Date.now();
    const windowStart = now - options.windowMs;
    const recent = (buckets.get(key) || []).filter((ts) => ts > windowStart);

    if (recent.length >= options.maxRequests) {
      const oldest = recent[0] || now;
      const retryAfterSec = Math.max(1, Math.ceil((oldest + options.windowMs - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        error: 'Too many requests. Please wait a moment before trying again.',
        retryAfterSeconds: retryAfterSec,
      });
      return;
    }

    recent.push(now);
    buckets.set(key, recent);
    next();
  };
}
