import { z } from 'zod';
import { REASON_CODES } from './domain.js';

export const loginBody = z.object({
  username: z.string().trim().min(1).max(64),
  password: z.string().min(1).max(256),
});

export const appealActionBody = z.discriminatedUnion('type', [
  z.object({ type: z.literal('uphold') }),
  z.object({
    type: z.literal('propose'),
    reasonCode: z.enum(REASON_CODES),
    cite: z.string().trim().min(1).max(120),
    text: z.string().trim().max(2000),
  }),
  z.object({ type: z.literal('withdraw') }),
  z.object({ type: z.literal('escalate') }),
  z.object({ type: z.literal('second_decide'), decision: z.enum(['approve', 'reject']) }),
]);

export type LoginBody = z.infer<typeof loginBody>;
export type AppealActionBody = z.infer<typeof appealActionBody>;
