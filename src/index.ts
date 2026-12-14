// src/index.ts - Main application entry point
import express, { Request, Response, NextFunction } from 'express';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { studentRoutes } from './routes/studentRoutes';
import { classRoutes } from './routes/classRoutes';
import { scheduleRoutes } from './routes/scheduleRoutes';
import { attendanceRoutes } from './routes/attendanceRoutes';
import { authRoutes } from './routes/authRoutes';
import { userRoutes } from './routes/userRoutes';
import { configRoutes } from './routes/configRoutes';
import { reportRoutes } from './routes/reportRoutes';
import { reportPresetRoutes } from './routes/reportPresetRoutes';
import { memberSyncRoutes } from './routes/memberSyncRoutes';
import { dakSettingsRoutes } from './routes/dakSettingsRoutes';
import { metricsRoutes } from './routes/metricsRoutes';
import { kioskAttendanceRoutes } from './routes/kioskAttendanceRoutes';
import { kioskManagementRoutes } from './routes/kioskManagementRoutes';
import { kioskAccessRequestRoutes } from './routes/kioskAccessRequestRoutes';
import { errorHandler } from './middleware/errorHandler';
import { applyMiddleware } from './middleware/middleware';
import { authenticate, authorize } from './middleware/auth';
import { apiLimiter } from './middleware/rateLimiter';
import { UserRoleEnum } from './types/interfaces';
import { ConfigService } from './services/ConfigService';
import { MemberSyncScheduler } from './services/MemberSyncScheduler';
import { logger } from './utils/logger';

dotenv.config();

const app = express();
// Only trust proxy headers from loopback. This prevents arbitrary clients from
// spoofing X-Forwarded-For while still supporting local reverse proxies.
app.set('trust proxy', 'loopback');
// Ensure PORT is a number (env vars are strings)
const PORT = Number(process.env.PORT ?? 3000);

// Apply common middleware
applyMiddleware(app);

// Metrics endpoint (restricted). Mount before rate limiting.
app.use('/api/metrics', metricsRoutes);

// General API rate limiting
app.use('/api', apiLimiter);

// Request logging
app.use((req: Request, res: Response, next: NextFunction) => {
  if (logger.isDebugEnabled()) {
    logger.debug('http_request', { requestId: req.requestId, method: req.method, path: req.path });
  }
  next();
});

// Public routes (no authentication required)
app.use('/api/auth', authRoutes);
app.use('/api/config', configRoutes);
app.use('/api/kiosk-attendance', kioskAttendanceRoutes);
app.use('/api/kiosk-requests', kioskAccessRequestRoutes);

// Admin-only routes
app.use('/api/users', authenticate, authorize(UserRoleEnum.ADMIN), userRoutes);
app.use('/api/kiosks', apiLimiter, authenticate, authorize(UserRoleEnum.ADMIN), kioskManagementRoutes);

// Protected routes (authentication required)
app.use('/api/students', authenticate, studentRoutes);
app.use('/api/classes', authenticate, classRoutes);
app.use('/api/schedules', authenticate, scheduleRoutes);
app.use('/api/attendance', authenticate, attendanceRoutes);
app.use('/api/reports', authenticate, reportRoutes);
app.use('/api/report-presets', authenticate, reportPresetRoutes);
app.use('/api/sync/members', authenticate, memberSyncRoutes);
app.use('/api/dak-settings', authenticate, dakSettingsRoutes);

// Health check endpoint
app.get('/api/health', (req: Request, res: Response) => {
  res.status(200).json({ 
    status: 'OK', 
    timestamp: new Date().toISOString(),
    uptime: process.uptime()
  });
});

// Root redirects to health for convenience
app.get('/', (req: Request, res: Response) => {
  return res.redirect('/api/health');
});

// 404 handler
app.use((req: Request, res: Response) => {
  res.status(404).json({ 
    success: false, 
    message: 'Resource not found',
    requestId: req.requestId,
    path: req.path
  });
});

// Error handling middleware
app.use(errorHandler);

// MongoDB connection
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/karate-attendance';
const MONGODB_OPTIONS = {
  serverSelectionTimeoutMS: 5000,
} as mongoose.ConnectOptions;

mongoose.connect(MONGODB_URI, MONGODB_OPTIONS)
  .then(async () => {
    logger.info('mongodb_connected');

    // Initialize ConfigService after database connection
    try {
      await ConfigService.initialize();
    } catch (error: any) {
      logger.error('config_initialize_failed', { message: error?.message }, error);
      process.exit(1); // Critical: cannot run without config
    }

    // Start the server only after successful DB connection AND config load
    const server = app.listen(PORT, '0.0.0.0', () => {
      logger.info('server_listening', { port: PORT });
    });

    // Nightly member sync from the OGS member register. Disabled unless
    // MEMBER_SYNC_ENABLED is set and the source is configured.
    const memberSyncScheduler = new MemberSyncScheduler();
    memberSyncScheduler.start();

    // Handle graceful shutdown
    const gracefulShutdown = () => {
      logger.info('server_shutdown_start');
      memberSyncScheduler.stop();
      server.close(() => {
        logger.info('server_shutdown_complete');
        process.exit(0);
      });
    };

    // Handle termination signals
    process.on('SIGTERM', gracefulShutdown);
    process.on('SIGINT', gracefulShutdown);
  })
  .catch((error: Error) => {
    logger.error('mongodb_connection_error', undefined, error);
    process.exit(1);
  });

// Handle unhandled promise rejections
process.on('unhandledRejection', (reason: Error | any, promise: Promise<any>) => {
  logger.error('unhandled_rejection', { promise: String(promise) }, reason);
  // Consider logging to an external service in production
});
