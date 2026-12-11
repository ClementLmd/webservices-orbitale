# Schemathesis — séance 6

Commande, contre l'API déjà démarrée sur PostgreSQL :

```bash
st run openapi.yaml --url http://localhost:3000 \
  --max-examples 50 \
  --exclude-checks positive_data_acceptance,missing_required_header
```

Dernier passage : 17 opérations, 0 échec, aucun 500. Les contrôles d'entrée répondent encore 404 sur `GET` et `POST` : la fonction n'existe pas, et ce code est dans le contrat.

## Vérifications désactivées

`positive_data_acceptance`. Le schéma dit qu'un curseur est une chaîne base64url, et qu'`If-Match` est une chaîne. Il ne peut pas dire que le curseur doit avoir été produit par le serveur, ni que `If-Match` doit être l'ETag courant. Un curseur bien formé mais illisible répond 422. Un ETag qui n'est plus le bon répond 412. Schemathesis compte ces refus comme des données valides rejetées.

`missing_required_header`. `If-Match` manquant sur un `PATCH` répond **428**, le code de la RFC 6585. Schemathesis attend 400 ou 422 pour un en-tête obligatoire absent. 428 est le comportement voulu.

## Échec corrigé

**ST204 — `TRACE /v1/scans` répondait 404 au lieu de 405.**

`/v1/scans` est dans le contrat. Une méthode absente de ce chemin doit répondre **405** avec `Allow`, comme `TRACE /v1/events`. Le 404 venait du rattrapage des routes inconnues, ce qui disait que le chemin n'existait pas. La route est maintenant déclarée : `TRACE` répond **405**, `Allow: GET, POST`. `GET` et `POST` répondent **404** : les contrôles d'entrée ne sont pas implémentés, et ce code est déjà documenté. À brancher sur les bornes, plus tard.

Le contrat déclare un lien sur le **201** de `POST /v1/events` : `LireEvenement` appelle `getEvent` avec `eventId` pris dans `id`.

**ST302 en CI.** La phase stateful a échoué une fois : `POST /v1/events`, puis `DELETE /v2/events/{id}`, puis `GET /v1/events/{id}` en 404. La v1 et la v2 sont le même enregistrement. Schemathesis l'avait inféré, puis a cru que la lecture v1 devait encore trouver l'événement. `schemathesis.toml` coupe cette inférence par dépendances. Restent le lien déclaré et ceux déduits de l'en-tête `Location`.

## Corrections faites après le premier passage

- Un `q` contenant un caractère NUL faisait **500** : PostgreSQL refuse cet octet (`22021`). La réponse est maintenant **422**, « Un texte contient un caractère nul ».
- Certains **422** n'ont pas de liste `errors` : curseur illisible, événement absent ou non publié, caractère nul. `ValidationProblem` ne rend plus `errors` obligatoire. Une validation de champ continue de l'envoyer.
- `GET /v2/events?fields=name` ne renvoie que les champs demandés. Le schéma v2 ne les marque plus tous requis, sinon la projection est un écart au contrat. Sans `fields`, la réponse contient toujours tous les champs.
- `GET /v2/events/{id}` documente le **422** d'un `fields` invalide, le **406**, et le **405**. Les `PATCH` d'événement documentent **412** et **428**, avec `If-Match` obligatoire.

## Avertissements

`PATCH /v1/events/{id}` et `PATCH /v2/events/{id}` reçoivent souvent 404 ou 428 : le fuzzer invente un identifiant et un `If-Match`. `GET /v1/scans` et `POST /v1/scans` répondent 404, la fonction n'existe pas encore. Schemathesis n'atteint donc pas la logique de ces quatre opérations.
