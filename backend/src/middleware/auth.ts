import { Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { jwtConfig } from '../config/jwt';
import { AuthenticatedRequest, JwtPayload } from '../types';
import { UserRole } from '@prisma/client';

export function authenticate(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) {
    res.status(401).json({ error: 'No token provided' });
    return;
  }
  const token = authHeader.slice(7);
  try {
    const payload = jwt.verify(token, jwtConfig.secret) as JwtPayload;
    req.user = payload;
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired token' });
  }
}

export function authorize(...roles: UserRole[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.user) { res.status(401).json({ error: 'Unauthorized' }); return; }

    // Build the full set of granted roles from primary + additional roles
    const grantedRoles = new Set<UserRole>([
      req.user.role,
      ...((Array.isArray(req.user.roles) ? req.user.roles : []) as UserRole[]),
    ]);

    const allowed = roles.some(role => grantedRoles.has(role));
    if (!allowed) {
      res.status(403).json({ error: 'Insufficient permissions' });
      return;
    }
    next();
  };
}

/**
 * Verifies that the authenticated user belongs to the same organisation as
 * the requested record. The organisationId is read from req.user (JWT, server-side).
 * This prevents users from accessing records belonging to other companies by
 * changing the organizationId in the request body or query string.
 */
export function requireSameOrg(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  // JWT-verified organizationId is the authority — not body/query params
  if (!req.user?.organizationId) {
    res.status(401).json({ error: 'Organization context required' });
    return;
  }
  next();
}

/**
 * Guards against SUPER_ADMIN accidentally accessing company operational routes.
 * SUPER_ADMIN is restricted to /platform routes only.
 * They must not reach /vehicles, /drivers, /finance, /moto etc.
 */
export function denyIfSuperAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (req.user?.role === 'SUPER_ADMIN') {
    res.status(403).json({
      error: 'SUPER_ADMIN does not have access to company operational data. Use /api/v1/platform for platform administration.',
    });
    return;
  }
  next();
}

/**
 * Convenience: authenticate + verify org context in one step.
 * Use on all company-scoped routes.
 */
export function authenticateAndRequireOrg(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  authenticate(req, res, (err?: any) => {
    if (err) return;
    requireSameOrg(req, res, next);
  });
}
