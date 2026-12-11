// Schémas de validation Zod : ils doivent refléter ton contrat OpenAPI (components/schemas).
import { z } from 'zod';

const isoDateTime = z.string().datetime({ offset: true, message: 'Date ISO 8601 attendue (ex. 2027-03-19T20:00:00Z)' });

// Exemple complet : la création d'un événement.
// .strict() refuse tout champ que le contrat ne prévoit pas.
export const EventCreate = z
  .object({
    title: z.string().trim().min(3).max(120),
    description: z.string().max(2000).optional(),
    venue: z.string().trim().min(2).max(120),
    startsAt: isoDateTime,
    capacity: z.number().int().min(1).max(100_000),
    price: z.number().int().min(0).max(1_000_000), // en centimes
    currency: z.enum(['EUR']).optional(),
    status: z.enum(['draft', 'published']).optional(),
  })
  .strict();

// Modification partielle : mêmes champs que la création, tous optionnels.
// « cancelled » n'existe qu'ici. .strict() refuse sold, remaining, etc.
// Un corps vide ne modifie rien : on le refuse.
export const EventPatch = z
  .object({
    title: z.string().trim().min(3).max(120),
    description: z.string().max(2000).nullable(),
    venue: z.string().trim().min(2).max(120),
    startsAt: isoDateTime,
    capacity: z.number().int().min(1).max(100_000),
    price: z.number().int().min(0).max(1_000_000),
    status: z.enum(['draft', 'published', 'cancelled']),
  })
  .partial()
  .strict()
  .refine((body) => Object.keys(body).length > 0, { message: 'Au moins un champ est requis' });

export const OrderCreate = z
  .object({
    eventId: z.string().uuid(),
    quantity: z.number().int().min(1).max(10),
    buyerEmail: z.string().email(),
  })
  .strict();

// Annuler, c'est envoyer exactement { "status": "cancelled" }.
export const OrderPatch = z
  .object({
    status: z.enum(['cancelled']),
  })
  .strict();

// Paramètres de GET /v1/events. La query string arrive en texte :
// z.coerce.number() convertit limit avant les bornes 1..100.
const base64url = z.string().base64url();

// v2 : title s'appelle name, le prix est un objet. Le service, lui, attend encore title et un nombre.
const PriceV2 = z
  .object({
    amount: z.number().int().min(0).max(1_000_000),
    currency: z.enum(['EUR']),
  })
  .strict();

export const EventCreateV2 = z
  .object({
    name: z.string().trim().min(3).max(120),
    description: z.string().max(2000).optional(),
    venue: z.string().trim().min(2).max(120),
    startsAt: isoDateTime,
    capacity: z.number().int().min(1).max(100_000),
    price: PriceV2,
    status: z.enum(['draft', 'published']).optional(),
  })
  .strict();

export const EventPatchV2 = z
  .object({
    name: z.string().trim().min(3).max(120),
    description: z.string().max(2000).nullable(),
    venue: z.string().trim().min(2).max(120),
    startsAt: isoDateTime,
    capacity: z.number().int().min(1).max(100_000),
    price: PriceV2,
    status: z.enum(['draft', 'published', 'cancelled']),
  })
  .partial()
  .strict()
  .refine((body) => Object.keys(body).length > 0, { message: 'Au moins un champ est requis' });

const listQuery = {
  limit: z.coerce.number().int().min(1).max(100).default(20),
  cursor: base64url.min(1).max(200).optional(),
  status: z.enum(['draft', 'published', 'cancelled']).optional(),
  from: isoDateTime.optional(),
  to: isoDateTime.optional(),
  q: z.string().min(1).max(60).optional(),
  sort: z.enum(['startsAt', '-startsAt']).optional(),
};

export const EventListQuery = z.object(listQuery).strict();

// Projection v2 : fields=name,startsAt. Un nom hors représentation est refusé.
const v2Field = z.enum([
  'id', 'name', 'description', 'venue', 'startsAt', 'capacity',
  'remaining', 'price', 'status', 'createdAt', 'updatedAt',
]);

export const fieldsQuery = z.string().max(120).optional().transform((value, ctx) => {
  if (value === undefined) return undefined;
  const names = value.split(',').map((name) => name.trim()).filter((name) => name.length > 0);
  if (names.length === 0 || names.some((name) => !v2Field.safeParse(name).success)) {
    ctx.addIssue({ code: 'custom', message: 'Champ v2 inconnu dans fields' });
    return z.NEVER;
  }
  return [...new Set(names)];
});

export const EventListQueryV2 = z.object({ ...listQuery, fields: fieldsQuery }).strict();

export const EventGetQueryV2 = z.object({ fields: fieldsQuery }).strict();
