import { z } from 'zod';

export const upsertStudentSchema = z.object({
  admissionNumber: z.string().trim().min(3).max(48),
  universityRegisterNumber: z.string().trim().min(3).max(48),
  fullName: z.string().trim().min(2).max(160),
  academicYearId: z.number().int().positive(),
  courseId: z.number().int().positive(),
  semesterId: z.number().int().positive(),
  divisionId: z.number().int().positive(),
  rollNumber: z.string().trim().min(1).max(32),
});
