import { z } from 'zod';
import { recordMeta } from '../meta.ts';
import { UtcTimestampSchema, UuidSchema } from '../primitives.ts';

export const CategoryKindSchema = z.enum(['income', 'expense']);

/** Parent cycles are prevented by the repository (EP-007), not by this schema. */
export const CategorySchema = z
  .strictObject({
    ...recordMeta,
    kind: CategoryKindSchema,
    name: z.string().trim().min(1),
    parentId: UuidSchema.nullable(),
    icon: z.string().min(1).nullable(),
    archivedAt: UtcTimestampSchema.nullable(),
  })
  .refine((c) => c.parentId !== c.id, {
    message: 'a category cannot be its own parent',
    path: ['parentId'],
  });

export type CategoryKind = z.infer<typeof CategoryKindSchema>;
export type Category = z.infer<typeof CategorySchema>;
