import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { toNodeHandler } from 'better-auth/node';
import { auth } from './lib/auth';
import deceasedRecordsRouter from './routes/deceasedrecords';
import staffRouter from './routes/staff';
import documentsRouter from './routes/documents';
import meRouter from './routes/me';
import representativesRouter from './routes/representatives';
import errorHandler from './middleware/error-handler';
import burialrecordsRouter from './routes/burialrecords';
import contractsRouter from './routes/contracts';
import packagesRouter from './routes/packages';
import casesRouter from './routes/cases';
import financialRouter from './routes/financial';
import casketInventoryRouter from './routes/casketinventory';
import auditLog from './middleware/audit-log';
import deliveriesRouter from './routes/deliveries';
import casketDeliveriesRouter from './routes/casketdeliveries';
import formalinDeliveriesRouter from './routes/formalindeliveries';
import notificationsRouter from './routes/notifications';
import formalinInventoryRouter from './routes/formalininventory';
import lifeplansRouter from './routes/lifeplans';
import expensesRouter from './routes/expenses';
import lguCasesRouter from './routes/lgucases';
import lgusRouter from './routes/lgus';
import auditLogsRouter from './routes/auditlogs';
import deletionsRouter from './routes/deletions';
import inventoryAuditsRouter from './routes/inventoryaudits';
import coldStorageRouter from './routes/coldstorage';
import settingsRouter from './routes/settings';
import dashboardRouter from './routes/dashboard';

const app = express();

app.use(
  cors({
    origin: process.env.CLIENT_URL || 'http://localhost:3000',
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'PATCH'], // Specify allowed HTTP methods
    allowedHeaders: ['Content-Type', 'Authorization'], // Authorization header for token-based auth
    credentials: true,
  }),
);
app.use('/api/auth/admin', (_req, res) => {
  // Mirrors the default values for NotFoundError
  res.status(404).json({
    error: { code: 'NOT_FOUND', message: 'Resource not found.' },
  });
});
app.all('/api/auth/*splat', toNodeHandler(auth));
// Better Auth's own routes must come BEFORE express.json()
app.use(express.json());
app.use(auditLog);

app.use('/burialrecords', burialrecordsRouter);
app.use('/deceasedrecords', deceasedRecordsRouter);
app.use('/staff', staffRouter);
app.use('/documents', documentsRouter);
app.use('/expenses', expensesRouter);
app.use('/financial', financialRouter);
app.use('/representatives', representativesRouter);
app.use('/contracts', contractsRouter);
app.use('/packages', packagesRouter);
app.use('/cases', casesRouter);
app.use('/lgucases', lguCasesRouter);
app.use('/lgus', lgusRouter);
app.use('/lifeplans', lifeplansRouter);
app.use('/casketinventory', casketInventoryRouter);
app.use('/deliveries/casket', casketDeliveriesRouter);
app.use('/deliveries/formalin', formalinDeliveriesRouter);
app.use('/formalininventory', formalinInventoryRouter);
app.use('/deliveries', deliveriesRouter);
app.use('/notifications', notificationsRouter);

app.use('/api/me', meRouter);
app.use('/auditlogs', auditLogsRouter);
app.use('/deletions', deletionsRouter);
app.use('/inventoryaudits', inventoryAuditsRouter);
app.use('/coldstorage', coldStorageRouter);
app.use('/settings', settingsRouter);
app.use('/dashboard', dashboardRouter);

app.use(errorHandler);

export default app;
