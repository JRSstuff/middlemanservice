import { z } from 'zod';

export const createDealSchema = z.object({
  title: z
    .string()
    .min(3, 'Title must be at least 3 characters')
    .max(200, 'Title cannot exceed 200 characters'),
  description: z
    .string()
    .max(2000, 'Description cannot exceed 2000 characters')
    .optional(),
  terms: z
    .string()
    .min(10, 'Inspection terms must be at least 10 characters detailing condition or acceptance criteria'),
  priceMajor: z
    .number()
    .positive('Price must be greater than zero')
    .min(1, 'Minimum amount is 1.00'),
  priceCurrency: z
    .string()
    .length(3, 'Currency must be 3-letter ISO code'),
  counterpartyEmail: z
    .string()
    .email('Please enter a valid counterparty email address'),
  creatorRole: z.enum(['buyer', 'seller']),
});

export type CreateDealFormValues = z.infer<typeof createDealSchema>;

export const deliveryProofSchema = z.object({
  proofType: z.enum(['tracking_number', 'photo', 'file', 'notes']),
  trackingNumber: z.string().optional(),
  carrier: z.string().optional(),
  notes: z.string().optional(),
});


export const LISTING_CONDITIONS = ['new', 'like_new', 'used'] as const;

export const createListingSchema = z.object({
  deviceName: z.string().trim().min(1, 'Device name is required'),
  brand: z.string().trim().min(1, 'Brand is required'),
  model: z.string().trim().min(1, 'Model is required').max(80, 'Model must be 80 characters or fewer'),
  condition: z.enum(LISTING_CONDITIONS, { message: 'Choose a condition' }),
  priceMajor: z
    .number({ message: 'Enter a price greater than 0' })
    .positive('Enter a price greater than 0'),
  serialNumber: z.string().trim().min(5, 'Serial number must be at least 5 characters'),
  disclosure: z.string().trim().min(1, 'List add-ons and defects, or write None'),
});

export type CreateListingFormValues = z.infer<typeof createListingSchema>;

export type DeliveryProofFormValues = z.infer<typeof deliveryProofSchema>;

export const disputeSchema = z.object({
  reason: z
    .string()
    .min(10, 'Reason must be at least 10 characters detailing the discrepancy'),
});

export type DisputeFormValues = z.infer<typeof disputeSchema>;
