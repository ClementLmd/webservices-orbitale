// Couche service : les règles métier des événements, sans rien savoir d'Express ni de HTTP.
import { randomUUID } from 'node:crypto';
import { notFound } from '../errors.js';

const now = () => new Date().toISOString();

// Représentation exposée par l'API (contrat) ≠ ligne en base (snake_case, colonnes internes)
export function toEvent(ev) {
  return {
    id: ev.id,
    title: ev.title,
    description: ev.description ?? null,
    venue: ev.venue,
    startsAt: ev.starts_at,
    capacity: ev.capacity,
    remaining: ev.capacity - ev.sold,
    price: ev.price_cents,
    currency: ev.currency,
    status: ev.status,
    createdAt: ev.created_at,
    updatedAt: ev.updated_at,
  };
}

export function eventsService(db) {
  return {
    async list() {
      return db.all('SELECT * FROM events ORDER BY starts_at, id LIMIT 100');
    },

    async get(id) {
      const ev = await db.get('SELECT * FROM events WHERE id = ?', [id]);
      if (!ev) throw notFound('Événement');
      return ev;
    },

    // TODO (étape 2) : insérer l'événement et le renvoyer.
    // Génère l'id avec randomUUID(), normalise startsAt avec new Date(...).toISOString(),
    // remplis created_at et updated_at avec now().
    async create(input) {
      void randomUUID;
      void now;
      throw new Error('create : à implémenter');
    },

    // TODO (étape 3) : modification partielle. Ne mets à jour que les champs reçus.
    async update(id, patch) {
      throw new Error('update : à implémenter');
    },

    // TODO (étape 4) : suppression. Que faire si des billets ont été vendus ?
    async remove(id) {
      throw new Error('remove : à implémenter');
    },
  };
}
