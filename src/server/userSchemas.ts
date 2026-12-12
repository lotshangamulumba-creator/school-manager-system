import { z } from 'zod';
import { UserRole } from '../types.js';

export const userRoleSchema = z.enum([
  'ADMIN',
  'ACCOUNTANT',
  'DIRECTOR',
  'SECRETARY',
  'TEACHER',
  'PARENT',
  'STUDENT',
]);

export const createUserSchema = z.object({
  email: z.string().email().max(254),
  password: z.string().min(1).max(256),
  nom: z.string().trim().min(1).max(120),
  prenom: z.string().trim().min(1).max(120),
  telephone: z.string().max(60).optional(),
  role: userRoleSchema.default('TEACHER'),
});

export const updateUserSchema = z.object({
  nom: z.string().trim().min(1).max(120).optional(),
  prenom: z.string().trim().min(1).max(120).optional(),
  role: userRoleSchema.optional(),
  actif: z.boolean().optional(),
  telephone: z.string().max(60).optional(),
  password: z.string().min(6).max(256).optional(),
});

export type UserRoleValue = z.infer<typeof userRoleSchema> extends UserRole ? UserRole : never;
export type CreateUserInput = z.infer<typeof createUserSchema>;
export type UpdateUserInput = z.infer<typeof updateUserSchema>;
