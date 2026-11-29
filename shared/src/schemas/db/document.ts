import { z } from 'zod';
import { withNullDefault } from '@/utils/with-null-default';

export const createDocumentQuerySchema = z.object({
  documenttype: z.string().min(1),
  verificationstatus: z.enum(['pending', 'verified', 'rejected']),
  uploaddate: z.coerce.date(),
  verifiedby: withNullDefault(z.string().min(1)),
  caseid: z.int(),
  filename: withNullDefault(z.string().min(1)),
});

export type CreateDocumentQuery = z.infer<typeof createDocumentQuerySchema>;

/**
 * Fields the client sends when uploading a document as multipart form data.
 * The file itself is handled separately (by multer, server-side);
 * `verificationstatus`, `uploaddate`, `verifiedby` and `filename` are filled
 * in by the server, not the client.
 *
 * @remarks
 * `caseid` is `z.coerce` here (unlike {@link createDocumentQuerySchema}'s
 * plain `z.int()`) because multipart form fields always arrive as strings.
 */
export const uploadDocumentFormSchema = z.object({
  documenttype: z.string().trim().min(1),
  caseid: z.coerce.number().int(),
});

export type UploadDocumentForm = z.infer<typeof uploadDocumentFormSchema>;

export const createDocumentRequirementSchema = z.object({
  documenttype: z.string().trim().min(1),
  caseid: z.coerce.number().int(),
});

export type CreateDocumentRequirement = z.infer<
  typeof createDocumentRequirementSchema
>;

export const documentSchema = createDocumentQuerySchema.extend({
  documentid: z.int(),
  /** Why it was rejected; set only while `verificationstatus` is `rejected`. */
  rejectionreason: z.string().nullable().default(null),
});

export type Document = z.infer<typeof documentSchema>;

/** A document row plus a ready-to-use URL for viewing/downloading it. */
export const documentWithUrlSchema = documentSchema.extend({
  url: z.string().nullable(),
});

export type DocumentWithUrl = z.infer<typeof documentWithUrlSchema>;

/**
 * Approving (`verified`), rejecting, or resetting (`pending`) a submitted
 * document. The staff member making the change is taken from the session.
 */
export const updateDocumentVerificationQuerySchema = z
  .object({
    verificationstatus: createDocumentQuerySchema.shape.verificationstatus,
    /** Required when rejecting; ignored otherwise. */
    rejectionreason: z.string().trim().max(500).optional(),
  })
  .refine(
    (value) =>
      value.verificationstatus !== 'rejected' || !!value.rejectionreason,
    {
      message: 'Enter the reason for rejecting this document.',
      path: ['rejectionreason'],
    },
  );

export type UpdateDocumentVerificationQuery = z.infer<
  typeof updateDocumentVerificationQuerySchema
>;

export const documentResponseSchema = z.object({
  data: documentWithUrlSchema,
});

export type DocumentResponse = z.infer<typeof documentResponseSchema>;

export const getDocumentsQuerySchema = z.object({
  caseid: z.coerce.number().int().optional(),
});

export type GetDocumentsQuery = z.infer<typeof getDocumentsQuerySchema>;

export const getDocumentsResponseSchema = z.object({
  data: z.array(documentWithUrlSchema),
});

export type GetDocumentsResponse = z.infer<typeof getDocumentsResponseSchema>;
