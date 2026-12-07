import axios from 'axios';
import { useAuthStore } from '@/store/authStore';

const BASE_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';

export const apiClient = axios.create({
  baseURL: `${BASE_URL}/api/v1`,
  headers: { 'Content-Type': 'application/json' },
  timeout: 15000,
});

apiClient.interceptors.request.use((config) => {
  const token = useAuthStore.getState().accessToken;
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

apiClient.interceptors.response.use(
  (res) => res,
  async (error) => {
    const original = error.config;
    if (error.response?.status === 401 && !original._retry) {
      original._retry = true;
      const { refreshToken, updateToken, logout } = useAuthStore.getState();
      if (refreshToken) {
        try {
          const { data } = await axios.post(`${BASE_URL}/api/v1/auth/refresh`, { refreshToken });
          updateToken(data.accessToken);
          original.headers.Authorization = `Bearer ${data.accessToken}`;
          return apiClient(original);
        } catch {
          logout();
          if (typeof window !== 'undefined') window.location.href = '/login';
        }
      }
    }
    return Promise.reject(error);
  }
);

// ─── Auth ─────────────────────────────────────────────────────────────────────
export const authApi = {
  register:         (data: object) => apiClient.post('/auth/register', data).then(r => r.data),
  registerPersonal: (data: object) => apiClient.post('/auth/register-personal', data).then(r => r.data),
  login:            (data: { email?: string; phone?: string; password: string }) => apiClient.post('/auth/login', data).then(r => r.data),
  me:               () => apiClient.get('/auth/me').then(r => r.data),
  switchOrganization: (organizationId: string) =>
    apiClient.post('/auth/switch-organization', { organizationId }).then(r => r.data),
  logout:           (refreshToken: string) => apiClient.post('/auth/logout', { refreshToken }),
  changePassword:   (data: object) => apiClient.post('/auth/change-password', data).then(r => r.data),
  forgotPassword:   (email: string) => apiClient.post('/auth/forgot-password', { email }).then(r => r.data),
  resetPassword:    (token: string, newPassword: string) =>
    apiClient.post('/auth/reset-password', { token, newPassword }).then(r => r.data),

  // ── Email verification (for phone-only accounts) ──────────────────────────
  emailVerifyStatus:  () =>
    apiClient.get('/auth/verify-email/status').then(r => r.data),
  emailVerifyRequest: (email: string) =>
    apiClient.post('/auth/verify-email/request', { email }).then(r => r.data),
  emailVerifyConfirm: (otp: string) =>
    apiClient.post('/auth/verify-email/confirm', { otp }).then(r => r.data),
  emailVerifyResend:  () =>
    apiClient.post('/auth/verify-email/resend').then(r => r.data),
};

// ─── Vehicles ─────────────────────────────────────────────────────────────────
export const vehicleApi = {
  list:             (params?: object) => apiClient.get('/vehicles', { params }).then(r => r.data),
  get:              (id: string)      => apiClient.get(`/vehicles/${id}`).then(r => r.data),
  create:           (data: object)    => apiClient.post('/vehicles', data).then(r => r.data),
  update:           (id: string, data: object) => apiClient.put(`/vehicles/${id}`, data).then(r => r.data),
  delete:           (id: string)      => apiClient.delete(`/vehicles/${id}`),
  regenerateToken:  (id: string)      => apiClient.post(`/vehicles/${id}/regenerate-token`).then(r => r.data),
  lock:             (id: string, locked: boolean) => apiClient.patch(`/vehicles/${id}/lock`, { locked }).then(r => r.data),
  gpsPing:          (id: string)      => apiClient.post(`/vehicles/${id}/gps-ping`).then(r => r.data),
  gpsHistory:       (id: string, params?: object) => apiClient.get(`/vehicles/${id}/gps-history`, { params }).then(r => r.data),
  markGpsInstalled: (id: string, installed: boolean) => apiClient.patch(`/vehicles/${id}/gps-installed`, { gpsInstalled: installed }).then(r => r.data),
  assignmentHistory:(id: string)      => apiClient.get(`/vehicles/${id}/assignment-history`).then(r => r.data),
};

// ─── Telemetry ────────────────────────────────────────────────────────────────
export const telemetryApi = {
  getHistory:      (vehicleId: string, params?: object) => apiClient.get(`/telemetry/${vehicleId}`, { params }).then(r => r.data),
  getLatest:       (vehicleId: string) => apiClient.get(`/telemetry/${vehicleId}/latest`).then(r => r.data),
  getLocations:    () => apiClient.get('/telemetry/locations').then(r => r.data),
  deleteTelemetry: (vehicleId: string, params: { from: string; to: string }) =>
    apiClient.delete(`/telemetry/${vehicleId}`, { params }).then(r => r.data),
};

// ─── Alerts ───────────────────────────────────────────────────────────────────
export const alertApi = {
  list:        (params?: object) => apiClient.get('/alerts', { params }).then(r => r.data),
  acknowledge: (id: string)      => apiClient.patch(`/alerts/${id}/acknowledge`).then(r => r.data),
  resolve:     (id: string)      => apiClient.patch(`/alerts/${id}/resolve`).then(r => r.data),
  listRules:   () => apiClient.get('/alerts/rules').then(r => r.data),
  createRule:  (data: object) => apiClient.post('/alerts/rules', data).then(r => r.data),
  deleteRule:  (id: string)   => apiClient.delete(`/alerts/rules/${id}`),
};

// ─── Fleets ───────────────────────────────────────────────────────────────────
export const fleetApi = {
  list:            () => apiClient.get('/fleets').then(r => r.data),
  my:              () => apiClient.get('/fleets/my').then(r => r.data),
  get:             (id: string) => apiClient.get(`/fleets/${id}`).then(r => r.data),
  create:          (data: object) => apiClient.post('/fleets', data).then(r => r.data),
  update:          (id: string, data: object) => apiClient.put(`/fleets/${id}`, data).then(r => r.data),
  delete:          (id: string) => apiClient.delete(`/fleets/${id}`),
  assignManager:   (id: string, managerId: string | null) => apiClient.post(`/fleets/${id}/assign-manager`, { managerId }).then(r => r.data),
  assignVehicles:  (id: string, vehicleIds: string[]) => apiClient.post(`/fleets/${id}/assign-vehicles`, { vehicleIds }).then(r => r.data),
  moveVehicle:     (fromFleetId: string, vehicleId: string, targetFleetId: string | null) => apiClient.post(`/fleets/${fromFleetId}/move-vehicle`, { vehicleId, targetFleetId }).then(r => r.data),
  getVehicles:     (id: string, params?: object) => apiClient.get(`/fleets/${id}/vehicles`, { params }).then(r => r.data),
  assignDriver:    (fleetId: string, vehicleId: string, driverId: string | null) => apiClient.patch(`/fleets/${fleetId}/vehicles/${vehicleId}/assign-driver`, { driverId }).then(r => r.data),
  // GPS
  markGps:         (vehicleId: string, installed: boolean) => apiClient.patch(`/vehicles/${vehicleId}/gps-installed`, { gpsInstalled: installed }).then(r => r.data),
};

// ─── Drivers ─────────────────────────────────────────────────────────────────
export const driverApi = {
  list:     () => apiClient.get('/drivers').then(r => r.data),
  create:   (data: object) => apiClient.post('/drivers', data).then(r => r.data),
  assign:   (driverId: string, vehicleId: string | null) => apiClient.patch(`/drivers/${driverId}/assign`, { vehicleId }).then(r => r.data),
  activity: (driverId: string) => apiClient.get(`/drivers/${driverId}/activity`).then(r => r.data),
};

// ─── Dashboard ────────────────────────────────────────────────────────────────
export const dashboardApi = {
  stats: () => apiClient.get('/dashboard/stats').then(r => r.data),
};

// ─── Geofences ────────────────────────────────────────────────────────────────
export const geofenceApi = {
  list:   () => apiClient.get('/geofences').then(r => r.data),
  create: (data: object) => apiClient.post('/geofences', data).then(r => r.data),
  update: (id: string, data: object) => apiClient.put(`/geofences/${id}`, data).then(r => r.data),
  delete: (id: string) => apiClient.delete(`/geofences/${id}`),
  events: (id: string) => apiClient.get(`/geofences/${id}/events`).then(r => r.data),
  assignVehicles: (id: string, vehicleIds: string[]) =>
    apiClient.patch(`/geofences/${id}/vehicles`, { vehicleIds }).then(r => r.data),
};

// ─── Reports ─────────────────────────────────────────────────────────────────
export const reportApi = {
  trips:          (params?: object) => apiClient.get('/reports/trips', { params }).then(r => r.data),
  alertsSummary:  (params?: object) => apiClient.get('/reports/alerts-summary', { params }).then(r => r.data),
  dailyPayments:  (params?: object) => apiClient.get('/reports/daily-payments', { params }).then(r => r.data),
};

// ─── Financial ────────────────────────────────────────────────────────────────
export const financialApi = {
  dashboard:       (params?: object) => apiClient.get('/financial/dashboard', { params }).then(r => r.data),
  profitability:   (params?: object) => apiClient.get('/financial/vehicle-profitability', { params }).then(r => r.data),
  cashFlow:        (params?: object) => apiClient.get('/financial/cash-flow', { params }).then(r => r.data),
  statement:       (params?: object) => apiClient.get('/financial/statement', { params }).then(r => r.data),
  driverPayments:  (params?: object) => apiClient.get('/financial/driver-payments', { params }).then(r => r.data),
  createDriverPayment: (data: object) => apiClient.post('/financial/driver-payments', data).then(r => r.data),
  markDriverPaid:  (id: string)      => apiClient.patch(`/financial/driver-payments/${id}/mark-paid`).then(r => r.data),
  payroll:         (params?: object) => apiClient.get('/financial/payroll', { params }).then(r => r.data),
  generatePayroll: (data: object) => apiClient.post('/financial/payroll/generate', data).then(r => r.data),
  ownerPayouts:    (params?: object) => apiClient.get('/financial/owner-payouts', { params }).then(r => r.data),
  executeOwnerPayout: (data: object) => apiClient.post('/financial/owner-payouts/execute', data).then(r => r.data),
};

export const requisitionApi = {
  list:         (params?: object) => apiClient.get('/financial/requisitions', { params }).then(r => r.data),
  create:       (data: object) => apiClient.post('/financial/requisitions', data).then(r => r.data),
  approve:      (id: string, notes?: string) => apiClient.patch(`/financial/requisitions/${id}/approve`, { notes }).then(r => r.data),
  reject:       (id: string, reason: string) => apiClient.patch(`/financial/requisitions/${id}/reject`, { reason }).then(r => r.data),
};

// ─── Contracts ────────────────────────────────────────────────────────────────
export const contractApi = {
  customers:       (params?: object) => apiClient.get('/contracts/customers', { params }).then(r => r.data),
  createCustomer:  (data: object)    => apiClient.post('/contracts/customers', data).then(r => r.data),
  updateCustomer:  (id: string, data: object) => apiClient.put(`/contracts/customers/${id}`, data).then(r => r.data),
  list:            (params?: object) => apiClient.get('/contracts/contracts', { params }).then(r => r.data),
  get:             (id: string)      => apiClient.get(`/contracts/contracts/${id}`).then(r => r.data),
  create:          (data: object)    => apiClient.post('/contracts/contracts', data).then(r => r.data),
  update:          (id: string, data: object) => apiClient.put(`/contracts/contracts/${id}`, data).then(r => r.data),
  payments:        (contractId: string) => apiClient.get(`/contracts/contracts/${contractId}/payments`).then(r => r.data),
  addPayment:      (contractId: string, data: object) => apiClient.post(`/contracts/contracts/${contractId}/payments`, data).then(r => r.data),
  markPaymentPaid: (paymentId: string, data: object) => apiClient.patch(`/contracts/payments/${paymentId}/mark-paid`, data).then(r => r.data),
};

// ─── Device remote commands ───────────────────────────────────────────────────
export const deviceApi = {
  sendCommand: (vehicleId: string, command: string, params?: object) =>
    apiClient.post(`/devices/${vehicleId}/command`, { command, ...params }).then(r => r.data),
  updateSim: (vehicleId: string, simNumber: string) =>
    apiClient.patch(`/devices/${vehicleId}/sim`, { simNumber }).then(r => r.data),
  updateDataPlan: (vehicleId: string, data: { dataPlanType: string; dataPlanBoughtAt?: string; dataPlanExpiry?: string }) =>
    apiClient.patch(`/devices/${vehicleId}/data-plan`, data).then(r => r.data),
};

// ─── Expenses ────────────────────────────────────────────────────────────────
export const expenseApi = {
  list:    (params?: object) => apiClient.get('/expenses', { params }).then(r => r.data),
  create:  (data: object)    => apiClient.post('/expenses', data).then(r => r.data),
  update:  (id: string, data: object) => apiClient.put(`/expenses/${id}`, data).then(r => r.data),
  delete:  (id: string)      => apiClient.delete(`/expenses/${id}`),
  summary: (params?: object) => apiClient.get('/expenses/summary', { params }).then(r => r.data),
};

// ─── Users ───────────────────────────────────────────────────────────────────
export const userApi = {
  // All authenticated users: list users in own organisation
  list:          () => apiClient.get('/users').then(r => r.data),
  // SUPER_ADMIN only: list all users across every organisation
  listAll:       () => apiClient.get('/users/all').then(r => r.data),
  listSuperAdmins: () => apiClient.get('/users/super-admins').then(r => r.data),
  create:        (data: object)    => apiClient.post('/users', data).then(r => r.data),
  update:        (id: string, data: object) => apiClient.put(`/users/${id}`, data).then(r => r.data),
  // Invite by email — creates user if new, links role if existing
  invite:        (data: { email: string; role: string; firstName?: string; lastName?: string }) =>
    apiClient.post('/users/invite', data).then(r => r.data),
  requestSuperAdminRemoval: (id: string) =>
    apiClient.post(`/users/${id}/request-super-admin-removal`).then(r => r.data),
  confirmSuperAdminRemoval: (token: string) =>
    apiClient.post('/users/super-admins/confirm-removal', { token }).then(r => r.data),
  // SUPER_ADMIN only: force-reset any user's password (no current password needed)
  resetPassword: (id: string, newPassword: string) =>
    apiClient.post(`/users/${id}/reset-password`, { newPassword }).then(r => r.data),
  // Activate or deactivate a user account
  setStatus:     (id: string, isActive: boolean) =>
    apiClient.patch(`/users/${id}/status`, { isActive }).then(r => r.data),
};

// ─── Maintenance ──────────────────────────────────────────────────────────────
export const maintenanceApi = {
  list:   (params?: object) => apiClient.get('/maintenance', { params }).then(r => r.data),
  get:    (id: string)      => apiClient.get(`/maintenance/${id}`).then(r => r.data),
  create: (data: object)    => apiClient.post('/maintenance', data).then(r => r.data),
  update: (id: string, data: object) => apiClient.put(`/maintenance/${id}`, data).then(r => r.data),
  delete: (id: string)      => apiClient.delete(`/maintenance/${id}`),
  upcoming: (params?: object) => apiClient.get('/maintenance/upcoming', { params }).then(r => r.data),
};

// ─── Memberships ──────────────────────────────────────────────────────────────
export const membershipApi = {
  me:            () => apiClient.get('/memberships/me').then(r => r.data),
  list:          () => apiClient.get('/memberships').then(r => r.data),
  invite:        (data: object) => apiClient.post('/memberships/invite', data).then(r => r.data),
  accept:        (id: string)   => apiClient.post(`/memberships/${id}/accept`).then(r => r.data),
  updateStatus:  (id: string, status: string, reason?: string) =>
    apiClient.patch(`/memberships/${id}`, { status, reason }).then(r => r.data),
};

// ─── Platform (Super Admin) ───────────────────────────────────────────────────
export const platformApi = {
  stats:          () => apiClient.get('/platform/stats').then(r => r.data),
  organizations:  (params?: object) => apiClient.get('/platform/organizations', { params }).then(r => r.data),
  organization:   (id: string)      => apiClient.get(`/platform/organizations/${id}`).then(r => r.data),
  activateSub:    (orgId: string, data: object) =>
    apiClient.post(`/platform/organizations/${orgId}/subscription`, data).then(r => r.data),
  updateSub:      (orgId: string, data: object) =>
    apiClient.patch(`/platform/organizations/${orgId}/subscription`, data).then(r => r.data),
  grantFeature:   (orgId: string, data: object) =>
    apiClient.post(`/platform/organizations/${orgId}/entitlements`, data).then(r => r.data),
  revokeFeature:  (orgId: string, key: string) =>
    apiClient.delete(`/platform/organizations/${orgId}/entitlements/${key}`).then(r => r.data),
  plans:          () => apiClient.get('/platform/plans').then(r => r.data),
  createPlan:     (data: object) => apiClient.post('/platform/plans', data).then(r => r.data),
  updatePlan:     (id: string, data: object) => apiClient.put(`/platform/plans/${id}`, data).then(r => r.data),
  auditLogs:      (params?: object) => apiClient.get('/platform/audit-logs', { params }).then(r => r.data),
};

// ─── Documents ────────────────────────────────────────────────────────────────
export const documentApi = {
  list:       (params?: object) => apiClient.get('/documents', { params }).then(r => r.data),
  compliance: () => apiClient.get('/documents/compliance').then(r => r.data),
  get:        (id: string) => apiClient.get(`/documents/${id}`).then(r => r.data),
  create:     (data: object) => apiClient.post('/documents', data).then(r => r.data),
  update:     (id: string, data: object) => apiClient.put(`/documents/${id}`, data).then(r => r.data),
  verify:     (id: string) => apiClient.post(`/documents/${id}/verify`).then(r => r.data),
  reject:     (id: string, reason: string) => apiClient.post(`/documents/${id}/reject`, { reason }).then(r => r.data),
  delete:     (id: string) => apiClient.delete(`/documents/${id}`),
  // Upload a file to an existing document slot
  uploadFile: (id: string, file: File, onProgress?: (pct: number) => void) => {
    const form = new FormData();
    form.append('file', file);
    return apiClient.post(`/documents/${id}/upload`, form, {
      headers: { 'Content-Type': 'multipart/form-data' },
      onUploadProgress: e => onProgress?.(Math.round((e.loaded * 100) / (e.total ?? 1))),
    }).then(r => r.data);
  },
  // Create slot + upload file in one step
  uploadAndCreate: (data: object, file: File, onProgress?: (pct: number) => void) => {
    const form = new FormData();
    form.append('file', file);
    Object.entries(data).forEach(([k, v]) => { if (v != null) form.append(k, String(v)); });
    return apiClient.post('/documents/upload-and-create', form, {
      headers: { 'Content-Type': 'multipart/form-data' },
      onUploadProgress: e => onProgress?.(Math.round((e.loaded * 100) / (e.total ?? 1))),
    }).then(r => r.data);
  },
};

// ─── Agreements (Business Model Builder) ─────────────────────────────────────
export const agreementApi = {
  businessModels: () => apiClient.get('/agreements/business-models').then(r => r.data),
  createModel:    (data: object) => apiClient.post('/agreements/business-models', data).then(r => r.data),
  list:           (params?: object) => apiClient.get('/agreements', { params }).then(r => r.data),
  get:            (id: string)   => apiClient.get(`/agreements/${id}`).then(r => r.data),
  create:         (data: object) => apiClient.post('/agreements', data).then(r => r.data),
  activate:       (id: string)   => apiClient.post(`/agreements/${id}/activate`).then(r => r.data),
  update:         (id: string, data: object) => apiClient.patch(`/agreements/${id}`, data).then(r => r.data),
  payments:       (id: string)   => apiClient.get(`/agreements/${id}/payments`).then(r => r.data),
  recordPayment:  (id: string, data: object) => apiClient.post(`/agreements/${id}/payments`, data).then(r => r.data),
};

// ─── Support (contacts + tickets + org approval) ──────────────────────────────
export const supportApi = {
  // Public — no auth needed
  contacts:       () => apiClient.get('/support/contacts').then(r => r.data),
  submitTicket:   (data: object) => apiClient.post('/support/tickets', data).then(r => r.data),

  // Authenticated
  myTickets:      () => apiClient.get('/support/my-tickets').then(r => r.data),

  // Super Admin only
  allTickets:     (params?: object) => apiClient.get('/support/admin/tickets', { params }).then(r => r.data),
  updateTicket:   (id: string, data: object) => apiClient.patch(`/support/admin/tickets/${id}`, data).then(r => r.data),
  pendingOrgs:    () => apiClient.get('/support/admin/pending-orgs').then(r => r.data),
  approveOrg:     (id: string, planId?: string) => apiClient.post(`/support/admin/orgs/${id}/approve`, { planId }).then(r => r.data),
  rejectOrg:      (id: string, reason: string) => apiClient.post(`/support/admin/orgs/${id}/reject`, { reason }).then(r => r.data),
  updateContacts: (contacts: object[]) => apiClient.put('/support/admin/contacts', contacts).then(r => r.data),
};

// ─── Trips / Dispatch ────────────────────────────────────────────────────────
export const tripApi = {
  list:   (params?: object) => apiClient.get('/trips', { params }).then(r => r.data),
  get:    (id: string)      => apiClient.get(`/trips/${id}`).then(r => r.data),
  create: (data: object)    => apiClient.post('/trips', data).then(r => r.data),
  assign: (id: string, data: { driverId?: string; vehicleId?: string }) =>
    apiClient.patch(`/trips/${id}/assign`, data).then(r => r.data),
  updateStatus: (id: string, status: string, notes?: string) =>
    apiClient.patch(`/trips/${id}/status`, { status, notes }).then(r => r.data),
  cancel: (id: string) => apiClient.delete(`/trips/${id}`).then(r => r.data),
};

// ─── Owner portal ─────────────────────────────────────────────────────────────
export const ownerApi = {
  vehicles:   () => apiClient.get('/owner/vehicles').then(r => r.data),
  statements: (months?: number) => apiClient.get('/owner/statements', { params: { months } }).then(r => r.data),
  claim:      (vehicleId: string) => apiClient.patch(`/owner/vehicles/${vehicleId}/claim`).then(r => r.data),
};

// ─── Payouts ─────────────────────────────────────────────────────────────────
export const payoutApi = {
  list:     () => apiClient.get('/payouts').then(r => r.data),
  create:   (data: object) => apiClient.post('/payouts', data).then(r => r.data),
  approve:  (id: string) => apiClient.patch(`/payouts/${id}/approve`).then(r => r.data),
  execute:  (id: string, reference?: string) => apiClient.patch(`/payouts/${id}/execute`, { reference }).then(r => r.data),
  reject:   (id: string, reason: string) => apiClient.patch(`/payouts/${id}/reject`, { reason }).then(r => r.data),
};

// ─── Audit log ──────────────────────────────────────────────────────────────
export const auditApi = {
  list:     (params?: object) => apiClient.get('/audit', { params }).then(r => r.data),
  platform: (params?: object) => apiClient.get('/audit/platform', { params }).then(r => r.data),
};

// ─── Entitlements ────────────────────────────────────────────────────────────
export const entitlementApi = {
  list:   () => apiClient.get('/entitlements').then(r => r.data),
  check:  (code: string) => apiClient.get(`/entitlements/check/${code}`).then(r => r.data),
  grant:  (data: { organizationId: string; featureCode: string; expiresAt?: string; notes?: string }) =>
    apiClient.post('/entitlements', data).then(r => r.data),
  revoke: (id: string) => apiClient.delete(`/entitlements/${id}`).then(r => r.data),
};

// ─── Notification preferences ─────────────────────────────────────────────────
export const notificationApi = {
  getPreferences: () => apiClient.get('/notifications/preferences').then(r => r.data),
  updatePreferences: (prefs: object[]) => apiClient.put('/notifications/preferences', prefs).then(r => r.data),
  toggleType: (type: string, data: { emailEnabled?: boolean; inAppEnabled?: boolean }) =>
    apiClient.patch(`/notifications/preferences/${type}`, data).then(r => r.data),
};

// ─── Attendance ──────────────────────────────────────────────────────────────
export const attendanceApi = {
  my:      () => apiClient.get('/attendance/my').then(r => r.data),
  list:    (params?: object) => apiClient.get('/attendance', { params }).then(r => r.data),
  checkIn: (data: object) => apiClient.post('/attendance', data).then(r => r.data),
  update:  (id: string, data: object) => apiClient.patch(`/attendance/${id}`, data).then(r => r.data),
};

// ─── Remittances (rider daily payments) ───────────────────────────────────────
export const remittanceApi = {
  today:    () => apiClient.get('/remittances/today').then(r => r.data),
  history:  (months?: number) => apiClient.get('/remittances', { params: { months } }).then(r => r.data),
  record:   (data: { amount: number; method?: string; notes?: string }) =>
    apiClient.post('/remittances', data).then(r => r.data),
};

// ─── Sessions ─────────────────────────────────────────────────────────────────
export const sessionApi = {
  list:   () => apiClient.get('/auth/sessions').then(r => r.data),
  revoke: (id: string) => apiClient.delete(`/auth/sessions/${id}`).then(r => r.data),
  revokeAll: (currentToken?: string) => apiClient.delete('/auth/sessions', { data: { currentToken } }).then(r => r.data),
};

// ─── ARTIC AI ─────────────────────────────────────────────────────────────────
export const aiApi = {
  status:         () => apiClient.get('/ai/status').then(r => r.data),
  chat:           (prompt: string) => apiClient.post('/ai/chat', { prompt }).then(r => r.data),
  execute:        (action: object) => apiClient.post('/ai/execute', { action }).then(r => r.data),
  feedback:       (data: { question: string; answer: string; rating: string; reason?: string }) => apiClient.post('/ai/feedback', data).then(r => r.data),
  feedbackStats:  () => apiClient.get('/ai/feedback/stats').then(r => r.data),
  addKnowledge:   (data: { category: string; title: string; content: string; language?: string }) => apiClient.post('/ai/knowledge', data).then(r => r.data),
  listKnowledge:  (params?: object) => apiClient.get('/ai/knowledge', { params }).then(r => r.data),
};
export const motoApi = {
  // Drivers
  listDrivers:   (params?: object) => apiClient.get('/moto/drivers', { params }).then(r => r.data),
  getDriver:     (id: string) => apiClient.get(`/moto/drivers/${id}`).then(r => r.data),
  createDriver:  (data: object) => apiClient.post('/moto/drivers', data).then(r => r.data),
  updateDriver:  (id: string, data: object) => apiClient.put(`/moto/drivers/${id}`, data).then(r => r.data),
  assignBike:    (id: string, data: { plateNumber?: string; bikeModel?: string }) =>
    apiClient.patch(`/moto/drivers/${id}/assign-bike`, data).then(r => r.data),

  // Daily payments
  listPayments:  (params?: object) => apiClient.get('/moto/payments', { params }).then(r => r.data),
  recordPayment:  (data: { driverId: string; date: string; paidAmount?: number; paidViaPhone?: number; paidViaCash?: number; notes?: string }) =>
    apiClient.post('/moto/payments', data).then(r => r.data),
  todaySummary:  () => apiClient.get('/moto/payments/today').then(r => r.data),

  // Garage expenses
  listGarage:    (params?: object) => apiClient.get('/moto/garage', { params }).then(r => r.data),
  addGarage:     (data: object) => apiClient.post('/moto/garage', data).then(r => r.data),

  // Fines
  listFines:     (params?: object) => apiClient.get('/moto/fines', { params }).then(r => r.data),
  addFine:       (data: object) => apiClient.post('/moto/fines', data).then(r => r.data),

  // Reports
  reportSummary: (params?: object) => apiClient.get('/moto/reports/summary', { params }).then(r => r.data),

  // Contract approval workflow
  submitContract: (driverId: string, notes?: string, dailyRate?: number, weeklyRate?: number, paymentDeadline?: string) =>
    apiClient.patch(`/moto/drivers/${driverId}/contract/submit`, { contractNotes: notes, dailyRate, weeklyRate, paymentDeadline }).then(r => r.data),
  approveContract: (driverId: string, notes?: string) =>
    apiClient.patch(`/moto/drivers/${driverId}/contract/approve`, { contractNotes: notes }).then(r => r.data),
  rejectContract:  (driverId: string, reason?: string) =>
    apiClient.patch(`/moto/drivers/${driverId}/contract/reject`, { reason }).then(r => r.data),
  pendingContracts: () => apiClient.get('/moto/contracts/pending').then(r => r.data),
};


// ─── Vehicle Fleet Report (Boda-boda / E-moto / any vehicle) ─────────────────

// ─── Professional Export API ──────────────────────────────────────────────────
export const exportApi = {
  dailyCollection:      (date: string) =>
    apiClient.get('/export/daily-collection', { params: { date }, responseType: 'blob' }),
  vehicleProfitability: (from: string, to: string) =>
    apiClient.get('/export/vehicle-profitability', { params: { from, to }, responseType: 'blob' }),
  incomeStatement:      (from: string, to: string) =>
    apiClient.get('/export/income-statement', { params: { from, to }, responseType: 'blob' }),
  driverContract:       (driverId: string) =>
    apiClient.get(`/export/contract/${driverId}`, { responseType: 'blob' }),
  investorAgreement:    (data: object) =>
    apiClient.post('/export/investor-agreement', data, { responseType: 'blob' }),
};

// ─── AI Conversation History & Document Library ───────────────────────────────
export const aiHistoryApi = {
  listConversations: () =>
    apiClient.get('/ai/conversations').then(r => r.data ?? []),
  getMessages: (id: string) =>
    apiClient.get(`/ai/conversations/${id}/messages`).then(r => r.data),
  deleteConversation: (id: string) =>
    apiClient.delete(`/ai/conversations/${id}`).then(r => r.data),
  renameConversation: (id: string, title: string) =>
    apiClient.patch(`/ai/conversations/${id}/title`, { title }).then(r => r.data),
  listDocuments: () =>
    apiClient.get('/ai/documents').then(r => r.data ?? []),
  downloadDocument: (id: string) =>
    apiClient.get(`/ai/documents/${id}/download`, { responseType: 'blob' }),
  deleteDocument: (id: string) =>
    apiClient.delete(`/ai/documents/${id}`).then(r => r.data),
  generateDocument: (params: {
    type: string; driverId?: string; from?: string; to?: string; date?: string;
    language?: string; format?: string; title?: string; conversationId?: string; prompt?: string;
    investorName?: string; investorId?: string; investorPhone?: string;
    vehiclePlate?: string; vehicleModel?: string; agreedAmount?: number;
    managementFeePercent?: number; startDate?: string;
  }) => apiClient.post('/ai/generate-document', params).then(r => r.data),

  // ── Learned facts (user-taught knowledge) ────────────────────────────────
  listFacts: () =>
    apiClient.get('/ai/facts').then(r => r.data ?? []),
  addFact: (title: string, content: string, category?: string) =>
    apiClient.post('/ai/facts', { title, content, category }).then(r => r.data),
  deleteFact: (id: string) =>
    apiClient.delete(`/ai/facts/${id}`).then(r => r.data),

  // ── Web search status ─────────────────────────────────────────────────────
  searchStatus: () =>
    apiClient.get('/ai/search/status').then(r => r.data),
};
