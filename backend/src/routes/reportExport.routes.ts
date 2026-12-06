/**
 * ARTIC VMS — Professional Document Export Routes
 *
 * GET /api/v1/export/daily-collection        ?date=YYYY-MM-DD  → Excel
 * GET /api/v1/export/vehicle-profitability   ?from=&to=         → Excel
 * GET /api/v1/export/income-statement        ?from=&to=         → CSV
 * GET /api/v1/export/contract/:driverId                         → Word (.docx)
 * GET /api/v1/export/investor-agreement      (body params)      → Word (.docx)
 */
import { Router, Request, Response } from 'express';
import { authenticate, denyIfSuperAdmin } from '../middleware/auth';
import {
  generateDailyCollectionExcel,
  generateVehicleProfitabilityExcel,
  generateIncomeStatementCsv,
  generateIncomeStatementExcel,
  generateAmasezeranoDocx,
  generateInvestorAgreementDocx,
} from '../services/reportExport.service';

const router = Router();
router.use(authenticate as any, denyIfSuperAdmin as any);

function today() { return new Date().toISOString().slice(0, 10); }

// ── Daily Collection Excel ────────────────────────────────────────────────
router.get('/daily-collection', async (req: any, res) => {
  try {
    const date    = (req.query.date as string) || today();
    const orgId   = req.user.organizationId;
    const orgName = req.user.organizationName ?? 'ARTIC VMS';
    const buf     = await generateDailyCollectionExcel(orgId, date);
    const fname   = `AUTOEARN-${date}.xlsx`;
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${fname}"`);
    res.send(buf);
  } catch (err: any) {
    console.error('[export] daily-collection:', err.message);
    res.status(500).json({ error: 'Export failed' });
  }
});

// ── Vehicle Profitability + FABU Grid Excel ───────────────────────────────
router.get('/vehicle-profitability', async (req: any, res) => {
  try {
    const from  = (req.query.from as string) || (() => { const d = new Date(); d.setMonth(d.getMonth() - 1); return d.toISOString().slice(0,10); })();
    const to    = (req.query.to as string)   || today();
    const orgId = req.user.organizationId;
    const buf   = await generateVehicleProfitabilityExcel(orgId, from, to);
    const fname = `vehicle-profitability-${from}-to-${to}.xlsx`;
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${fname}"`);
    res.send(buf);
  } catch (err: any) {
    console.error('[export] vehicle-profitability:', err.message);
    res.status(500).json({ error: 'Export failed' });
  }
});

// ── Income Statement — branded Excel ─────────────────────────────────────
router.get('/income-statement', async (req: any, res) => {
  try {
    const from  = (req.query.from as string) || (() => { const d = new Date(); d.setMonth(d.getMonth() - 1); return d.toISOString().slice(0,10); })();
    const to    = (req.query.to as string)   || today();
    const fmt   = (req.query.format as string || 'xlsx').toLowerCase();
    const orgId = req.user.organizationId;

    if (fmt === 'csv') {
      const csv   = await generateIncomeStatementCsv(orgId, from, to);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="income-statement-${to}.csv"`);
      res.send(csv);
    } else {
      const buf   = await generateIncomeStatementExcel(orgId, from, to);
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="income-statement-${to}.xlsx"`);
      res.send(buf);
    }
  } catch (err: any) {
    res.status(500).json({ error: 'Export failed' });
  }
});

// ── AMASEZERANO Contract Word Doc ─────────────────────────────────────────
router.get('/contract/:driverId', async (req: any, res) => {
  try {
    const orgName = req.user.organizationName ?? 'ValQuor Ltd / ARTIC VMS';
    const buf     = await generateAmasezeranoDocx(req.params.driverId, orgName);
    const fname   = `AMASEZERANO-${req.params.driverId.slice(0,8)}.docx`;
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    res.setHeader('Content-Disposition', `attachment; filename="${fname}"`);
    res.send(buf);
  } catch (err: any) {
    console.error('[export] contract:', err.message);
    res.status(500).json({ error: err.message ?? 'Export failed' });
  }
});

// ── Investor Agreement Word Doc ───────────────────────────────────────────
router.post('/investor-agreement', async (req: any, res) => {
  try {
    const {
      investorName, investorId, investorPhone,
      vehiclePlate, vehicleModel,
      agreedAmount, managementFeePercent, startDate,
    } = req.body;
    const orgName = req.user.organizationName ?? 'ValQuor Ltd / ARTIC VMS';
    const buf = await generateInvestorAgreementDocx(
      investorName, investorId, investorPhone,
      vehiclePlate, vehicleModel,
      parseFloat(agreedAmount) || 6000,
      parseFloat(managementFeePercent) || 20,
      startDate || today(),
      orgName,
    );
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    res.setHeader('Content-Disposition', `attachment; filename="investor-agreement-${vehiclePlate}.docx"`);
    res.send(buf);
  } catch (err: any) {
    res.status(500).json({ error: err.message ?? 'Export failed' });
  }
});

export default router;
