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

// TODO (étape 3) : schéma de modification partielle.
// Indice : EventCreate.partial() rend tous les champs optionnels ; pense au statut « cancelled »
// et refuse un corps vide.
export const EventPatch = z.object({}).strict();

// TODO (étape 5) : schéma de création de commande { eventId (uuid), quantity (1 à 10), buyerEmail }
export const OrderCreate = z.object({}).strict();
