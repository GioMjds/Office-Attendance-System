import { z } from 'zod';

export const emailSchema = z.email().transform((v) => v.toLowerCase());
