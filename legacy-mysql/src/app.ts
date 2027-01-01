import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { pingDatabase } from './config/db.js';
import { env } from './config/env.js';
import { errorHandler } from './middleware/error.js';
import { academicYearRouter } from './modules/academicYear/routes.js';
import { allocationsRouter } from './modules/allocations/routes.js';
import { auditRouter } from './modules/audit/routes.js';
import { authRouter } from './modules/auth/routes.js';
import { communicationsRouter } from './modules/communications/routes.js';
import { assessmentConfigsRouter, examsRouter } from './modules/exams/routes.js';
import { loginEventsRouter } from './modules/loginEvents/routes.js';
import { marksRouter } from './modules/marks/routes.js';
import { mastersRouter } from './modules/masters/routes.js';
import { notificationsRouter } from './modules/notifications/routes.js';
import { profileMediaRouter } from './modules/profileMedia/routes.js';
import { reportsRouter } from './modules/reports/routes.js';
import { resultsRouter } from './modules/results/routes.js';
import { reviewRouter } from './modules/review/routes.js';
import { studentsRouter } from './modules/students/routes.js';
import { usersRouter } from './modules/users/routes.js';
import { sendError, sendSuccess } from './utils/response.js';

export const app = express();

app.use(helmet());
app.use(
  cors({
    origin: env.corsOrigin,
    credentials: true,
  })
);
app.use(cookieParser());
app.use(express.json({ limit: '2mb' }));

app.get('/api/v1/health', async (_req, res) => {
  try {
    const dbOk = await pingDatabase();
    sendSuccess(res, {
      status: 'ok',
      database: dbOk ? 'connected' : 'unavailable',
      timestamp: new Date().toISOString(),
    });
  } catch {
    sendSuccess(res, {
      status: 'degraded',
      database: 'disconnected',
      timestamp: new Date().toISOString(),
    });
  }
});

app.use('/api/v1/auth', authRouter);
app.use('/api/v1/users', profileMediaRouter);
app.use('/api/v1/users', usersRouter);
app.use('/api/v1/masters', mastersRouter);
app.use('/api/v1/academic-years', academicYearRouter);
app.use('/api/v1/allocations', allocationsRouter);
app.use('/api/v1/faculty-assignments', allocationsRouter);
app.use('/api/v1/students', studentsRouter);
app.use('/api/v1/exams', examsRouter);
app.use('/api/v1/assessment-configs', assessmentConfigsRouter);
app.use('/api/v1/marks', marksRouter);
app.use('/api/v1/review', reviewRouter);
app.use('/api/v1/results', resultsRouter);
app.use('/api/v1/reports', reportsRouter);
app.use('/api/v1/audit-logs', auditRouter);
app.use('/api/v1/notifications', notificationsRouter);
app.use('/api/v1/login-events', loginEventsRouter);
app.use('/api/v1', communicationsRouter);

app.use((_req, res) => {
  sendError(res, 404, 'NOT_FOUND', 'Requested API endpoint was not found.');
});

app.use(errorHandler);
