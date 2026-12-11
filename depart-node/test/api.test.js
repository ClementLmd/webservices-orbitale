// Tests d'intégration : l'API par HTTP, sur une base neuve, sans serveur déjà lancé.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createApp } from '../src/app.js';
import { openDb } from '../src/db/index.js';

let server;
let base;
let seq = 0;

function event(over = {}) {
  seq += 1;
  return {
    title: `Concert test ${seq}`,
    venue: 'Le Zénith, Paris',
    startsAt: '2027-06-01T20:00:00.000Z',
    capacity: 100,
    price: 2500,
    status: 'published',
    ...over,
  };
}

function order(eventId, quantity = 1, email = `acheteur-${seq}@orbitale.test`) {
  return { eventId, quantity, buyerEmail: email };
}

async function send(method, path, body, headers = {}) {
  return fetch(base + path, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

before(async () => {
  const app = createApp(await openDb('sqlite::memory:'));
  server = await new Promise((resolve, reject) => {
    const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
    listening.on('error', reject);
  });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => new Promise((resolve) => server.close(resolve)));

test('création puis lecture', async () => {
  const created = await send('POST', '/v1/events', event());
  assert.equal(created.status, 201);
  const ev = await created.json();

  const read = await send('GET', `/v1/events/${ev.id}`);
  assert.equal(read.status, 200);
  const got = await read.json();
  assert.equal(got.id, ev.id);
  assert.equal(got.title, ev.title);
  assert.equal(got.capacity, ev.capacity);
  assert.equal(got.price, ev.price);
});

test('champ inconnu refusé', async () => {
  const res = await send('POST', '/v1/events', event({ soldOut: true }));
  assert.equal(res.status, 422);
  assert.match(res.headers.get('content-type') ?? '', /application\/problem\+json/);
  const problem = await res.json();
  // Zod met la clé inconnue dans le message, pas dans path : le champ vaut « (corps) ».
  assert.match(problem.errors.map((err) => err.message).join(' '), /soldOut/);
});

test('If-Match périmé', async () => {
  const created = await send('POST', '/v1/events', event());
  assert.equal(created.status, 201);
  const ev = await created.json();
  const etag = created.headers.get('etag');

  const first = await send('PATCH', `/v1/events/${ev.id}`, { venue: 'Olympia, Paris' }, { 'If-Match': etag });
  assert.equal(first.status, 200);
  assert.notEqual(first.headers.get('etag'), etag);

  const stale = await send('PATCH', `/v1/events/${ev.id}`, { venue: 'Bercy' }, { 'If-Match': etag });
  assert.equal(stale.status, 412);
  assert.match(stale.headers.get('content-type') ?? '', /application\/problem\+json/);
});

test('pas de survente, même avec des commandes simultanées', async () => {
  const created = await send('POST', '/v1/events', event({ capacity: 3 }));
  assert.equal(created.status, 201);
  const ev = await created.json();

  const results = await Promise.all(
    Array.from({ length: 6 }, (_, i) => send('POST', '/v1/orders', order(ev.id, 1, `course-${i}@orbitale.test`))),
  );
  assert.equal(results.filter((res) => res.status === 201).length, 3);
  assert.equal(results.filter((res) => res.status === 409).length, 3);

  const read = await send('GET', `/v1/events/${ev.id}`);
  assert.equal((await read.json()).remaining, 0);
});

test('un rejeu avec Idempotency-Key ne crée pas de seconde commande', async () => {
  const created = await send('POST', '/v1/events', event({ capacity: 10 }));
  assert.equal(created.status, 201);
  const ev = await created.json();
  const body = order(ev.id, 1, 'rejeu@orbitale.test');
  const headers = { 'Idempotency-Key': 'rejeu-cle-01' };

  const first = await send('POST', '/v1/orders', body, headers);
  assert.equal(first.status, 201);
  const orderA = await first.json();

  const replay = await send('POST', '/v1/orders', body, headers);
  assert.equal(replay.status, 201);
  assert.equal(replay.headers.get('idempotent-replayed'), 'true');
  const orderB = await replay.json();
  assert.equal(orderB.id, orderA.id);

  const read = await send('GET', `/v1/events/${ev.id}`);
  assert.equal((await read.json()).remaining, 9);
});

test('la création d\'une commande renvoie ses billets', async () => {
  const created = await send('POST', '/v1/events', event({ capacity: 10, price: 1800 }));
  assert.equal(created.status, 201);
  const ev = await created.json();

  const res = await send('POST', '/v1/orders', order(ev.id, 2, 'billets@orbitale.test'));
  assert.equal(res.status, 201);
  const placed = await res.json();
  assert.equal(placed.quantity, 2);
  assert.equal(placed.total, 3600);
  assert.equal(placed.tickets.length, 2);
  for (const ticket of placed.tickets) {
    assert.equal(ticket.orderId, placed.id);
    assert.equal(ticket.eventId, ev.id);
    assert.equal(ticket.status, 'valid');
    assert.match(ticket.code, /^ORB-[0-9A-F]{12}$/);
  }
});
