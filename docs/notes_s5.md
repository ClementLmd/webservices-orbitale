# Notes séance 5 — Collections et versioning

Stack : Node.js (Express, Zod, `node:sqlite`). Projet dans `depart-node/`.

## Partie 1 — TP guidé

### Étape 1 — Valider les paramètres de la liste

`EventListQuery` décrit `GET /v1/events`. Les paramètres arrivent en texte : `z.coerce.number()` convertit `limit` avant de vérifier qu'il est entier, entre 1 et 100. S'il est absent, la valeur retenue est 20. Le middleware `validateQuery` range le résultat dans `req.validQuery`. Express 5 ne permet pas de réécrire `req.query`.

| Paramètre | Règle |
| --- | --- |
| `limit` | entier de 1 à 100, 20 par défaut |
| `cursor` | base64url, de 1 à 200 caractères |
| `status` | `draft`, `published` ou `cancelled` |
| `from`, `to` | date ISO 8601, fuseau compris |
| `q` | de 1 à 60 caractères |
| `sort` | `startsAt` ou `-startsAt` |

`.strict()` refuse tout autre paramètre. Une valeur invalide répond **422**, `application/problem+json`, et `errors` nomme le champ.

Vérifié sur l'API :

- sans paramètre : **200**, `{ data: [...] }` (42 événements) ;
- `limit=20`, et le jeu `limit=2&status=published&from=2027-03-01T00:00:00Z&to=2027-06-01T00:00:00.000Z&q=jazz&sort=-startsAt` : **200** ;
- `limit=1000`, `limit=0`, `limit=abc` : **422**, le champ pointé est `limit` ;
- `cursor=` et `cursor=abc+def` : **422** ;
- `status=nope`, `from=demain`, `q` de 61 caractères, `sort=title`, `offset=10` : **422**.

`cursor=pas-un-curseur` passe encore : c'est du base64url valide. Le refus d'un curseur illisible (JSON dedans) arrive à l'étape 2, au moment du décodage.

La liste ne lit pas encore `req.validQuery`. `limit=2` répond 200 avec les mêmes 42 événements : le `SELECT` garde son `LIMIT 100`. La pagination est l'étape suivante.

`verif_s03.mjs` reste à **17/17**. `verif_s04.mjs` reste à **11/11**.

### Étape 2 — La pagination par curseur

`events.list` trie toujours par `starts_at`, puis par `id`. Le tri est total : deux événements à la même heure sont départagés par l'identifiant, sinon une ligne peut sauter d'une page à l'autre. La requête demande `limit + 1` lignes. La ligne en trop n'est pas renvoyée : elle dit seulement s'il reste une page, sans `COUNT`.

Le curseur est le base64url du JSON `[starts_at, id]` du dernier élément renvoyé. La page suivante ne garde que ce qui est strictement après ce couple :

```sql
WHERE (starts_at > ? OR (starts_at = ? AND id > ?))
ORDER BY starts_at, id
```

La réponse est `{ data, page: { limit, nextCursor } }`. `nextCursor` vaut `null` sur la dernière page, et l'en-tête `Link` n'est posé que lorsqu'il y a une suite : `</v1/events?limit=2&cursor=...>; rel="next"`. `{ data: [...] }` est toujours là : `verif_s03` ne lit que ce tableau.

Un curseur qu'on ne peut pas relire répond **422**, `application/problem+json`, détail « Curseur illisible ». `cursor=pas-un-curseur` est du base64url, mais le JSON dedans n'a pas la forme `[date, id]`. Un objet JSON, ou une date illisible, donne le même **422**.

`status`, `from`, `to`, `q` et `sort` sont encore acceptés par le schéma et ignorés par la requête. Les filtres et le tri décroissant sont l'étape 3.

Vérifié sur le catalogue (44 événements, dont 40 à la même date qu'un autre) :

- `limit=2` : 2 éléments, `page.limit` à 2, `nextCursor` présent, `Link` avec `rel="next"` ;
- en suivant les curseurs : 22 pages, 44 identifiants distincts, même ordre que `ORDER BY starts_at, id` en base ;
- sans paramètre : **200**, 20 éléments, `page.limit` à 20, une page suivante ;
- dernière page : `nextCursor` à `null`, pas d'en-tête `Link` ;
- deux événements créés à `2035-06-15T18:30:00.000Z`, lus avec `limit=1` : les deux sont là, le plus petit `id` d'abord. Le curseur du premier ne le renvoie pas, et renvoie le second. Les deux ont été supprimés ensuite (**204**).

`verif_s03.mjs` reste à **17/17**. `verif_s04.mjs` reste à **11/11**.

### Étape 3 — Filtres et tri

Les filtres s'ajoutent au `WHERE` du curseur, en paramètres liés :

- `status` : égalité exacte ;
- `from` et `to` : `starts_at >=` et `starts_at <=`, après `toISOString()`. Les dates en base sont en UTC (`...Z`). `2027-08-01T22:00:00+02:00` est le même instant que `2027-08-01T20:00:00.000Z` ; sans normalisation, le `.000` et le décalage rendraient la comparaison fausse ;
- `q` : `LOWER(title) LIKE ? ESCAPE '\'`. `%` et `_` sont échappés (et `\` aussi) avant d'entourer le texte de `%`. La valeur ne passe jamais concaténée dans le SQL.

`sort=-startsAt` trie `ORDER BY starts_at DESC, id DESC`. La condition du curseur s'inverse : strictement avant la date, ou même date et `id` plus petit. Le curseur reste `[starts_at, id]`. L'en-tête `Link` reprend `status`, `from`, `to`, `q` et `sort`, sinon la page suivante oublierait le filtre.

Vérifié sur cinq événements `Etape3455a89 …`, puis supprimés :

- `q` du tag : les 5 ;
- `q` se termine par `jAZz` : « Jazz 100% » et « jazz night » ;
- `q=100%` : seulement « Jazz 100% », pas « 1000 places » ;
- `q` se termine par `a_b` : seulement « a_b exact », pas « axb other » ;
- `status=draft` : le seul brouillon ;
- `from=2027-08-01T22:00:00+02:00` et `to=2027-08-02T20:00:00.000Z` : les deux premiers, bornes comprises. `from=2027-08-01T20:00:01.000Z` exclut le premier ;
- `sort=-startsAt` et `limit=1` : les 5, du plus tardif au plus tôt. Les deux du 4 août, même heure, sortent par `id` décroissant. Le `Link` de la première page contient `q` et `sort`.

La section « Pagination par curseur » de `verif_s05.mjs` est à **6/6**. Le reste du script (XML, v2) est encore rouge. `verif_s03.mjs` reste à **17/17**, `verif_s04.mjs` à **11/11**.

### Étape 4 — Négociation de contenu

`GET /v1/events/{id}` choisit le format avec `res.format`, selon `Accept`. JSON est le premier : s'il est absent, ou `*/*`, la réponse reste du JSON. `application/xml` renvoie le même événement dans `<event>`, avec les mêmes champs que le JSON. Un autre type, par exemple `image/png`, répond **406** en `application/problem+json`. `Vary: Accept` est posé sur la réponse négociée.

`&`, `<`, `>`, `"` et `'` sont échappés dans le texte. Un champ `null` (`description`) devient `<description/>`. L'ETag est celui de l'événement, quel que soit le format. `If-None-Match` égal à cet ETag répond toujours **304** sans corps, avant le choix du format.

Vérifié sur `a066a042-…`, titre `XML <rock> & "jazz" 'n' roll`, lieu `Salle <A> & B`, puis supprimé :

- sans `Accept`, et avec `application/json` : **200**, JSON, `ETag: "ev-a066a042-v1"` ;
- `Accept: application/xml` : **200**, `Content-Type: application/xml`, et le titre sort `XML &lt;rock&gt; &amp; &quot;jazz&quot; &apos;n&apos; roll` ;
- `application/xml` demandé avant `application/json` : XML ; l'inverse : JSON ;
- `Accept: image/png` : **406**, titre « Format non disponible » ;
- le même ETag avec `If-None-Match` : **304**, corps vide.

La section « Négociation de contenu » de `verif_s05.mjs` est verte, la pagination aussi. Il reste la v2. `verif_s03.mjs` reste à **17/17**, `verif_s04.mjs` à **11/11**.

## Partie 2 — La v2

La v2 est une autre vue des mêmes lignes. Le service ne change pas de règles : `toV2` part de la représentation v1 (`title` devient `name`, `price` et `currency` deviennent `{ amount, currency }`), `fromV2` fait le chemin inverse avant `create` et `update`. `EventCreateV2` et `EventPatchV2` refusent `title` et un prix numérique. Un corps vide de `PATCH` reste refusé.

`eventsRouter(events, version)` est monté deux fois sur le même service : `/v1/events` en version 1, `/v2/events` en version 2. Le `Location` d'une création utilise `req.baseUrl`, donc `/v2/events/{id}` pour la v2. Le XML suit les clés de la représentation : en v2, `<name>` et `<price><amount>…</amount></price>`.

Vérifié, puis les événements supprimés :

- `POST /v2/events` avec `name: "V2 La Cigale"` et `price: { amount: 1800, currency: "EUR" }` : **201**, `Location: /v2/events/daa7d2ab-…`, pas de `title`. Le `GET` v1 de cet id renvoie `title: "V2 La Cigale"` et `price: 1800` ;
- un événement créé en v1 (`title: "V1 Zénith"`, `price: 2500`) se lit en v2 avec `name` et `price.amount` à 2500 ;
- `POST /v2/events` avec `title` : **422** ;
- `PATCH` v2 `name` et `price.amount` 900, avec le bon `If-Match` : **200**, et la v1 voit le nouveau titre et 900.

Toutes les réponses de `/v1/events` portent `Deprecation: @1796947200`, `Sunset: Wed, 30 Jun 2027 00:00:00 GMT` et `Link: </v2/events>; rel="successor-version"`, y compris un **404**. Le `Link` de pagination est ajouté à côté, pas à la place : `rel="next"` et `rel="successor-version"` sont tous les deux présents. `GET /v2/events?limit=1` n'a ni `Deprecation` ni `Sunset`. Son `Link` ne contient que `rel="next"`.

`openapi-v1.0.yaml` est la copie du contrat avant ces ajouts. `openapi.yaml` passe en `2.0.0`, décrit `/v2/events`, les paramètres de liste (`limit`, `cursor`, `from`, `to`, `q`, `sort`) et `page`. Les 12 opérations `/v1` sont `deprecated: true`. Les cinq opérations v2 ne le sont pas.

`oasdiff breaking` entre les deux fichiers : « No breaking changes to report ». Le détail est dans `docs/oasdiff.txt`. `title` et le prix entier ne bougent pas pour un client v1.

`node verif/run-all.mjs s03 s04 s05` : **3/3** scripts, **40/40** vérifications.

## Bonus

### Index et page lointaine

`idx_events_starts` sur `(starts_at, id)` était déjà dans `schema.sql`. La condition du curseur est maintenant le couple `(starts_at, id) > (?, ?)`. La forme avec `OR` forçait SQLite à parcourir l'index depuis le début.

`node scripts/bench-pagination.mjs` crée 50 000 événements en mémoire, avec le même index. Page de 20, médiane de 7 mesures :

| Requête | Temps | Plan |
| --- | --- | --- |
| première page | 0,007 ms | parcours de l'index |
| `OFFSET 40000` | 0,117 ms | parcours de l'index, 40 000 entrées sautées |
| curseur après la même position | 0,006 ms | recherche directe dans l'index |

La page lointaine en curseur coûte le même temps que la première. L'offset coûte environ vingt fois plus, déjà sur 50 000 lignes. Les deux formes renvoient la même première ligne (`00009c40`). En tri décroissant, le couple `<` donne le même ordre que l'ancienne condition, y compris à date égale.

### Projection `fields` en v2

`fields=name,startsAt` ne renvoie que ces champs, dans cet ordre. Ça vaut pour la liste et pour `GET /v2/events/{id}`, en JSON et en XML. Un nom inconnu (`title`) répond **422**. En v1, `fields` est un paramètre inconnu : **422** aussi. Le `Link` de la page suivante reprend `fields`.

Vérifié sur « Projection jazz », puis supprimé :

- `GET /v2/events?limit=1&fields=name,startsAt` : `{"name":"Projection jazz","startsAt":"2027-12-01T20:00:00.000Z"}` ;
- `GET /v2/events/{id}?fields=name,price` : le nom et `{ amount: 2500, currency: "EUR" }` ;
- `Accept: application/xml` et `fields=name` : `<event><name>Projection jazz</name></event>` ;
- sans `fields`, les onze champs v2 sont là.

### Journal des appels v1

Chaque requête sur `/v1/events` écrit une ligne : méthode, URL, identifiant du client. `X-Client-Id: appli-mobile` est repris tel quel. Sans cet en-tête, un jeton `Bearer` est réduit à 12 caractères de son empreinte SHA-256 (`secret-token` → `930bbdc51b6a`), le jeton lui-même n'est pas écrit. Sans rien, c'est l'adresse (`::1`). `GET /v2/events` n'écrit rien.

`node verif/run-all.mjs s03 s04 s05` reste à **40/40**.
