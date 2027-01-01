import { auditService } from './auditService';
import { authService } from './authService';
import { communicationService } from './communicationService';
import { loginEventService } from './loginEventService';
import { notificationService } from './notificationService';
import { reviewService } from './reviewService';
import { supabaseDataApi } from './supabase/supabaseDataApi';
import type { CollegeResultService } from './types';

export const api: CollegeResultService = supabaseDataApi;

export const dashboardService = {
  getBundle: (...args: Parameters<CollegeResultService['getDashboardBundle']>) =>
    supabaseDataApi.getDashboardBundle(...args),
  getMasters: (...args: Parameters<CollegeResultService['getMasters']>) =>
    supabaseDataApi.getMasters(...args),
  getAcademicYears: () => supabaseDataApi.getAcademicYears(),
  getNotifications: (...args: Parameters<CollegeResultService['getNotifications']>) =>
    supabaseDataApi.getNotifications(...args),
};

export {
  auditService,
  authService,
  communicationService,
  loginEventService,
  notificationService,
  reviewService,
};
export * from './types';
