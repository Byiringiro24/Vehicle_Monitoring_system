/**
 * Fleet & Vehicle Group Management Routes
 *
 * Fleets = vehicle groups managed by Fleet Managers.
 * Super Admin sets how many groups exist and assigns groups to managers.
 * Fleet Manager sees only their fleet and can assign drivers to their vehicles.
 * Company Admin can see and manage all fleets.
 *
 * GET    /fleets                     — list all fleets (Admin/SA sees all, FM sees own)
 * POST   /fleets                     — create fleet (Admin/SA)
 * PUT    /fleets/:id                 — update fleet (Admin/SA)
 * DELETE /fleets/:id                 — delete fleet (Admin/SA)
 * POST   /fleets/:id/assign-manager  — assign fleet manager (Admin/SA)
 * POST   /fleets/:id/assign-vehicles — bulk-assign vehicles to fleet (Admin/SA)
 * POST   /fleets/:id/move-vehicle    — move one vehicle to another fleet (Admin/SA)
 * GET    /fleets/:id/vehicles        — vehicles in this fleet with driver info
 * PATCH  /fleets/:id/vehicles/:vid/assign-driver — FM assigns driver to vehicle
 * GET    /fleets/my                  — Fleet Manager: my assigned fleet + vehicles
 */
import { Router } from 'express';
import { authenticate, authorize } from '../middleware/auth';
import { prisma } from '../config/database';
import { AppError } from '../middleware/errorHandler';
import { auditLog, getIp } from '../utils/audit';

const router = Router();
router.use(authenticate as any);

const ADMIN_ROLES = ['SUPER_ADMIN', 'ADMIN'] as const;
const FLEET_ROLES = ['SUPER_ADMIN', 'ADMIN', 'FLEET_MANAGER'] as const;

// ── My fleet (Fleet Manager view) ─────────────────────────────────────────────
router.get('/my', async (req: any, res, next) => {
  try {
    const userId = req.user.userId;
    const orgId  = req.user.organizationId;

    const fleets = await prisma.fleet.findMany({
      where: { organizationId: orgId, managerId: userId },
      include: {
        vehicles: {
          include: {
            currentDriver: {
              include: { user: { select: { firstName: true, lastName: true, phone: true } } },
            },
            gpsDevice: { select: { deviceId: true, status: true, lastCommunication: true } },
            lastLocation: true,
          },
          orderBy: { licensePlate: 'asc' },
        },
        manager: { select: { firstName: true, lastName: true, role: true } },
        _count: { select: { vehicles: true } },
      },
    });

    res.json(fleets);
  } catch (err) { next(err); }
});

// ── List all fleets ────────────────────────────────────────────────────────────
router.get('/', async (req: any, res, next) => {
  try {
    const orgId = req.user.organizationId;
    const role  = req.user.activeRole ?? req.user.role;

    // Fleet Manager only sees their own fleets
    const where: any = { organizationId: orgId };
    if (role === 'FLEET_MANAGER') {
      where.managerId = req.user.userId;
    }

    const fleets = await prisma.fleet.findMany({
      where,
      include: {
        manager: { select: { id: true, firstName: true, lastName: true, role: true, phone: true } },
        _count:  { select: { vehicles: true } },
        vehicles: {
          select: {
            id: true, name: true, licensePlate: true, status: true, vehicleClass: true,
            gpsInstalled: true, engineLocked: true,
            currentDriver: {
              include: { user: { select: { firstName: true, lastName: true } } },
            },
          },
          orderBy: { licensePlate: 'asc' },
        },
      },
      orderBy: { name: 'asc' },
    });

    res.json(fleets);
  } catch (err) { next(err); }
});

// ── Create fleet (Admin / SA) ─────────────────────────────────────────────────
router.post('/', authorize(...ADMIN_ROLES) as any, async (req: any, res, next) => {
  try {
    const { name, description, color, managerId } = req.body;
    if (!name) throw new AppError(400, 'Fleet name is required');

    // Validate manager belongs to same org
    if (managerId) {
      const mgr = await prisma.user.findFirst({ where: { id: managerId, organizationId: req.user.organizationId } });
      if (!mgr) throw new AppError(404, 'Manager user not found');
    }

    const fleet = await prisma.fleet.create({
      data: { name, description, color: color || '#3B82F6', organizationId: req.user.organizationId, managerId: managerId || null },
      include: { manager: { select: { firstName: true, lastName: true } }, _count: { select: { vehicles: true } } },
    });

    auditLog({ organizationId: req.user.organizationId, userId: req.user.userId, action: 'fleet.create', targetType: 'fleet', targetId: fleet.id, after: { name, managerId }, ipAddress: getIp(req) });
    res.status(201).json(fleet);
  } catch (err) { next(err); }
});

// ── Update fleet ──────────────────────────────────────────────────────────────
router.put('/:id', authorize(...ADMIN_ROLES) as any, async (req: any, res, next) => {
  try {
    const existing = await prisma.fleet.findFirst({ where: { id: req.params.id, organizationId: req.user.organizationId } });
    if (!existing) throw new AppError(404, 'Fleet not found');

    const { name, description, color } = req.body;
    const fleet = await prisma.fleet.update({
      where: { id: req.params.id },
      data: { ...(name && { name }), ...(description !== undefined && { description }), ...(color && { color }) },
      include: { manager: { select: { firstName: true, lastName: true } }, _count: { select: { vehicles: true } } },
    });
    res.json(fleet);
  } catch (err) { next(err); }
});

// ── Delete fleet ──────────────────────────────────────────────────────────────
router.delete('/:id', authorize(...ADMIN_ROLES) as any, async (req: any, res, next) => {
  try {
    const existing = await prisma.fleet.findFirst({ where: { id: req.params.id, organizationId: req.user.organizationId } });
    if (!existing) throw new AppError(404, 'Fleet not found');

    // Unassign vehicles before deleting
    await prisma.vehicle.updateMany({ where: { fleetId: req.params.id }, data: { fleetId: null } });
    await prisma.fleet.delete({ where: { id: req.params.id } });
    res.status(204).send();
  } catch (err) { next(err); }
});

// ── Assign manager to fleet ───────────────────────────────────────────────────
router.post('/:id/assign-manager', authorize(...ADMIN_ROLES) as any, async (req: any, res, next) => {
  try {
    const { managerId } = req.body;
    const fleet = await prisma.fleet.findFirst({ where: { id: req.params.id, organizationId: req.user.organizationId } });
    if (!fleet) throw new AppError(404, 'Fleet not found');

    if (managerId) {
      const mgr = await prisma.user.findFirst({ where: { id: managerId, organizationId: req.user.organizationId } });
      if (!mgr) throw new AppError(404, 'User not found');
    }

    const updated = await prisma.fleet.update({
      where: { id: req.params.id },
      data: { managerId: managerId || null },
      include: { manager: { select: { firstName: true, lastName: true, role: true } }, _count: { select: { vehicles: true } } },
    });

    auditLog({ organizationId: req.user.organizationId, userId: req.user.userId, action: 'fleet.assign_manager', targetType: 'fleet', targetId: fleet.id, after: { managerId }, ipAddress: getIp(req) });
    res.json(updated);
  } catch (err) { next(err); }
});

// ── Bulk assign vehicles to fleet ─────────────────────────────────────────────
router.post('/:id/assign-vehicles', authorize(...ADMIN_ROLES) as any, async (req: any, res, next) => {
  try {
    const { vehicleIds } = req.body as { vehicleIds: string[] };
    if (!Array.isArray(vehicleIds) || !vehicleIds.length) throw new AppError(400, 'vehicleIds array is required');

    const fleet = await prisma.fleet.findFirst({ where: { id: req.params.id, organizationId: req.user.organizationId } });
    if (!fleet) throw new AppError(404, 'Fleet not found');

    const result = await prisma.vehicle.updateMany({
      where: { id: { in: vehicleIds }, organizationId: req.user.organizationId },
      data: { fleetId: req.params.id },
    });

    auditLog({ organizationId: req.user.organizationId, userId: req.user.userId, action: 'fleet.bulk_assign_vehicles', targetType: 'fleet', targetId: fleet.id, after: { vehicleIds, count: result.count }, ipAddress: getIp(req) });
    res.json({ success: true, assigned: result.count });
  } catch (err) { next(err); }
});

// ── Move one vehicle to a different fleet ─────────────────────────────────────
router.post('/:id/move-vehicle', authorize(...ADMIN_ROLES) as any, async (req: any, res, next) => {
  try {
    const { vehicleId, targetFleetId } = req.body;
    if (!vehicleId) throw new AppError(400, 'vehicleId is required');

    // Validate vehicle belongs to org
    const vehicle = await prisma.vehicle.findFirst({ where: { id: vehicleId, organizationId: req.user.organizationId } });
    if (!vehicle) throw new AppError(404, 'Vehicle not found');

    // If targetFleetId provided, validate it too
    if (targetFleetId) {
      const target = await prisma.fleet.findFirst({ where: { id: targetFleetId, organizationId: req.user.organizationId } });
      if (!target) throw new AppError(404, 'Target fleet not found');
    }

    const updated = await prisma.vehicle.update({
      where: { id: vehicleId },
      data: { fleetId: targetFleetId || null },
    });

    res.json({ success: true, vehicle: updated });
  } catch (err) { next(err); }
});

// ── Get vehicles in a fleet ────────────────────────────────────────────────────
router.get('/:id/vehicles', authorize(...FLEET_ROLES) as any, async (req: any, res, next) => {
  try {
    const orgId = req.user.organizationId;
    const fleet = await prisma.fleet.findFirst({ where: { id: req.params.id, organizationId: orgId } });
    if (!fleet) throw new AppError(404, 'Fleet not found');

    const { status, vehicleClass, search } = req.query as any;
    const where: any = { fleetId: req.params.id, organizationId: orgId };
    if (status) where.status = status;
    if (vehicleClass) where.vehicleClass = vehicleClass;
    if (search) where.OR = [
      { name: { contains: search, mode: 'insensitive' } },
      { licensePlate: { contains: search, mode: 'insensitive' } },
    ];

    const vehicles = await prisma.vehicle.findMany({
      where,
      include: {
        currentDriver: {
          include: { user: { select: { firstName: true, lastName: true, phone: true } } },
        },
        gpsDevice: { select: { deviceId: true, status: true, lastCommunication: true } },
        lastLocation: true,
        _count: { select: { alerts: true, trips: true } },
      },
      orderBy: { licensePlate: 'asc' },
    });

    res.json({ fleet, vehicles });
  } catch (err) { next(err); }
});

// ── Fleet Manager assigns a driver to a vehicle in their fleet ────────────────
router.patch('/:id/vehicles/:vid/assign-driver', authorize(...FLEET_ROLES) as any, async (req: any, res, next) => {
  try {
    const orgId   = req.user.organizationId;
    const role    = req.user.activeRole ?? req.user.role;
    const fleetId = req.params.id;
    const vehicleId = req.params.vid;
    const { driverId } = req.body;

    // Fleet Manager can only manage their own fleet
    const fleet = await prisma.fleet.findFirst({ where: { id: fleetId, organizationId: orgId } });
    if (!fleet) throw new AppError(404, 'Fleet not found');
    if (role === 'FLEET_MANAGER' && fleet.managerId !== req.user.userId) {
      throw new AppError(403, 'You can only assign drivers to vehicles in your own fleet');
    }

    // Validate vehicle is in this fleet
    const vehicle = await prisma.vehicle.findFirst({ where: { id: vehicleId, fleetId, organizationId: orgId } });
    if (!vehicle) throw new AppError(404, 'Vehicle not found in this fleet');

    if (driverId) {
      // Validate driver belongs to org
      const driver = await prisma.driver.findFirst({ where: { id: driverId, organizationId: orgId } });
      if (!driver) throw new AppError(404, 'Driver not found');

      // Close existing assignment for the vehicle (if any other driver was assigned)
      const prevDriverOfVehicle = await prisma.driver.findFirst({ where: { currentVehicleId: vehicleId } });
      if (prevDriverOfVehicle && prevDriverOfVehicle.id !== driverId) {
        await prisma.driverAssignment.updateMany({
          where: { vehicleId, driverId: prevDriverOfVehicle.id, endDate: null },
          data:  { endDate: new Date(), notes: `Reassigned to new driver on ${new Date().toLocaleDateString()}` },
        });
        await prisma.driver.update({ where: { id: prevDriverOfVehicle.id }, data: { currentVehicleId: null } });
      }

      // Close any existing open assignment for THIS driver on another vehicle
      const driverCurrentVehicle = driver.currentVehicleId;
      if (driverCurrentVehicle && driverCurrentVehicle !== vehicleId) {
        await prisma.driverAssignment.updateMany({
          where: { driverId, vehicleId: driverCurrentVehicle, endDate: null },
          data:  { endDate: new Date(), notes: `Driver moved to vehicle ${vehicle.licensePlate} on ${new Date().toLocaleDateString()}` },
        });
        await prisma.vehicle.update({ where: { id: driverCurrentVehicle }, data: {} });
      }

      // Create new assignment record
      await prisma.driverAssignment.create({
        data: {
          driverId,
          vehicleId,
          startDate: new Date(),
          purpose:   'FLEET_ASSIGNMENT',
          notes:     `Assigned by ${req.user.userId} via fleet manager on ${new Date().toLocaleDateString()}`,
        },
      });

      // Link driver to vehicle
      await prisma.driver.update({ where: { id: driverId }, data: { currentVehicleId: vehicleId } });
    } else {
      // Unassign — close the open assignment record
      const prevDriver = await prisma.driver.findFirst({ where: { currentVehicleId: vehicleId } });
      if (prevDriver) {
        await prisma.driverAssignment.updateMany({
          where: { vehicleId, driverId: prevDriver.id, endDate: null },
          data:  { endDate: new Date(), notes: `Unassigned on ${new Date().toLocaleDateString()}` },
        });
        await prisma.driver.update({ where: { id: prevDriver.id }, data: { currentVehicleId: null } });
      }
    }

    const updated = await prisma.vehicle.findFirst({
      where: { id: vehicleId },
      include: { currentDriver: { include: { user: { select: { firstName: true, lastName: true, phone: true } } } } },
    });

    auditLog({ organizationId: orgId, userId: req.user.userId, action: 'fleet.assign_driver', targetType: 'vehicle', targetId: vehicleId, after: { driverId }, ipAddress: getIp(req) });
    res.json(updated);
  } catch (err) { next(err); }
});

// ── Mark GPS installed (Super Admin marks, Fleet Manager / Admin confirm) ──────
router.patch('/:id/vehicles/:vid/gps', async (req: any, res, next) => {
  try {
    const orgId = req.user.organizationId;
    const role  = req.user.activeRole ?? req.user.role;

    const vehicle = await prisma.vehicle.findFirst({ where: { id: req.params.vid, organizationId: orgId } });
    if (!vehicle) throw new AppError(404, 'Vehicle not found');

    const { gpsInstalled } = req.body as { gpsInstalled: boolean };

    const updated = await prisma.vehicle.update({
      where: { id: req.params.vid },
      data: {
        gpsInstalled,
        gpsConfirmedBy: gpsInstalled ? req.user.userId : null,
        gpsConfirmedAt: gpsInstalled ? new Date() : null,
      },
    });

    res.json(updated);
  } catch (err) { next(err); }
});

export default router;
