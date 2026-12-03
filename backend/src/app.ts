import path from 'path';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import compression from 'compression';
import morgan from 'morgan';
import rateLimit from 'express-rate-limit';
import { errorHandler } from './middleware/errorHandler';
import { notFound } from './middleware/notFound';
import authRoutes         from './routes/auth.routes';
import vehicleRoutes      from './routes/vehicle.routes';
import telemetryRoutes    from './routes/telemetry.routes';
import alertRoutes        from './routes/alert.routes';
import fleetRoutes        from './routes/fleet.routes';
import userRoutes         from './routes/user.routes';
import driverRoutes       from './routes/driver.routes';
import geofenceRoutes     from './routes/geofence.routes';
import reportRoutes       from './routes/report.routes';
import dashboardRoutes    from './routes/dashboard.routes';
import organizationRoutes from './routes/organization.routes';
import financialRoutes    from './routes/financial.routes';
import contractRoutes     from './routes/contracts.routes';
import expenseRoutes      from './routes/expenses.routes';
import maintenanceRoutes    from './routes/maintenance.routes';
import membershipRoutes    from './routes/membership.routes';
import platformRoutes      from './routes/platform.routes';
import documentRoutes      from './routes/document.routes';
import agreementRoutes     from './routes/agreement.routes';
import supportRoutes       from './routes/support.routes';
import tripRoutes          from './routes/trip.routes';
import ownerRoutes         from './routes/owner.routes';
import healthRoutes        from './routes/health.routes';
import invoiceRoutes       from './routes/invoice.routes';
import auditRoutes         from './routes/audit.routes';
import entitlementRoutes   from './routes/entitlement.routes';
import payoutRoutes        from './routes/payout.routes';
import notificationRoutes  from './routes/notification.routes';
import attendanceRoutes    from './routes/attendance.routes';
import remittanceRoutes    from './routes/remittance.routes';
import motoRoutes          from './routes/moto.routes';

import emailVerificationRoutes from './routes/emailVerification.routes';
import deviceRoutes       from './routes/device.routes';
import aiRoutes           from './routes/ai.routes';

const app = express();

app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
const allowedOrigins = (process.env.CORS_ORIGIN ?? 'http://localhost:3000')
  .split(',')
  .map(o => o.trim());

app.use(cors({
  origin: (origin, callback) => {
    // Allow requests with no origin (mobile apps, curl, Postman)
    if (!origin) return callback(null, true);
    if (allowedOrigins.includes(origin) || allowedOrigins.includes('*')) {
      return callback(null, true);
    }
    return callback(new Error(`CORS blocked: ${origin}`));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
}));
app.use(compression());
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev'));

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  // Higher limit in development so normal testing doesn't hit 429
  max: process.env.NODE_ENV === 'production' ? 20 : 200,
  message: { error: 'Too many requests, please wait a minute and try again.' },
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: true, // only count failed attempts toward the limit
});
const apiLimiter = rateLimit({
  windowMs: 60 * 1000, max: 300,
  standardHeaders: true, legacyHeaders: false,
});

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', service: 'artic-vms-backend', version: '1.0.0', timestamp: new Date().toISOString() });
});

const api = '/api/v1';
app.use(`${api}/health`,        healthRoutes);
app.use(`${api}/auth`,          authLimiter, authRoutes);
app.use(`${api}/auth/verify-email`, apiLimiter, emailVerificationRoutes);
// Register has its own stricter limit (5 per hour per IP)
app.use(`${api}/auth/register`, rateLimit({ windowMs: 60 * 60 * 1000, max: 5, message: { error: 'Too many registration attempts' }, standardHeaders: true, legacyHeaders: false }));
app.use(`${api}/organizations`, apiLimiter,  organizationRoutes);
app.use(`${api}/users`,         apiLimiter,  userRoutes);
app.use(`${api}/fleets`,        apiLimiter,  fleetRoutes);
app.use(`${api}/vehicles`,      apiLimiter,  vehicleRoutes);
app.use(`${api}/telemetry`,     apiLimiter,  telemetryRoutes);
app.use(`${api}/alerts`,        apiLimiter,  alertRoutes);
app.use(`${api}/drivers`,       apiLimiter,  driverRoutes);
app.use(`${api}/geofences`,     apiLimiter,  geofenceRoutes);
app.use(`${api}/reports`,       apiLimiter,  reportRoutes);
app.use(`${api}/dashboard`,     apiLimiter,  dashboardRoutes);
app.use(`${api}/financial`,     apiLimiter,  financialRoutes);
app.use(`${api}/contracts`,     apiLimiter,  contractRoutes);
app.use(`${api}/expenses`,      apiLimiter,  expenseRoutes);
app.use(`${api}/devices`,       apiLimiter,  deviceRoutes);
app.use(`${api}/maintenance`,   apiLimiter,  maintenanceRoutes);
app.use(`${api}/memberships`,   apiLimiter,  membershipRoutes);
app.use(`${api}/platform`,      apiLimiter,  platformRoutes);
app.use(`${api}/documents`,     apiLimiter,  documentRoutes);
app.use(`${api}/agreements`,    apiLimiter,  agreementRoutes);
app.use(`${api}/support`,       apiLimiter,  supportRoutes);
app.use(`${api}/trips`,         apiLimiter,  tripRoutes);
app.use(`${api}/owner`,         apiLimiter,  ownerRoutes);
app.use(`${api}/invoices`,      apiLimiter,  invoiceRoutes);
app.use(`${api}/audit`,         apiLimiter,  auditRoutes);
app.use(`${api}/entitlements`,  apiLimiter,  entitlementRoutes);
app.use(`${api}/payouts`,       apiLimiter,  payoutRoutes);
app.use(`${api}/notifications`, apiLimiter,  notificationRoutes);
app.use(`${api}/attendance`,    apiLimiter,  attendanceRoutes);
app.use(`${api}/remittances`,   apiLimiter,  remittanceRoutes);
app.use(`${api}/moto`,          apiLimiter,  motoRoutes);
app.use(`${api}/ai`,            apiLimiter,  aiRoutes);

// Serve uploaded files — in production replace with a CDN / object storage signed URL
app.use('/uploads', express.static(path.join(process.cwd(), 'uploads')));

app.use(notFound);
app.use(errorHandler);

export default app;
