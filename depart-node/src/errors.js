// Erreurs au format RFC 9457 « Problem Details for HTTP APIs » (S1, S3).

export const PROBLEM_BASE = 'https://api.orbitale.test/problems/';

export class Problem extends Error {
  constructor(status, slug, title, detail, extra = {}) {
    super(detail ?? title);
    this.status = status;
    this.type = PROBLEM_BASE + slug;
    this.title = title;
    this.detail = detail;
    this.extra = extra;
    this.headers = {};
  }

  withHeader(name, value) {
    this.headers[name] = value;
    return this;
  }
}

export const notFound = (what) => new Problem(404, 'not-found', 'Ressource introuvable', `${what} introuvable`);

export const conflict = (detail) => new Problem(409, 'conflict', 'Conflit', detail);

export const preconditionRequired = (detail) => new Problem(428, 'precondition-required', 'Précondition requise', detail);

export const preconditionFailed = (detail) => new Problem(412, 'precondition-failed', 'Précondition échouée', detail);

export const invalid = (detail) => new Problem(422, 'validation', 'Requête invalide', detail);

export const notAcceptable = (detail) => new Problem(406, 'not-acceptable', 'Format non disponible', detail);

// Méthode absente du contrat de cette ressource. Allow liste celles qui existent.
export function methodNotAllowed(allow) {
  return (req, res) => {
    res.set('Allow', allow);
    throw new Problem(405, 'method-not-allowed', 'Méthode non autorisée', `${req.method} n'est pas disponible sur cette ressource`);
  };
}

export function sendProblem(res, req, problem) {
  for (const [k, v] of Object.entries(problem.headers ?? {})) res.set(k, v);
  res
    .status(problem.status)
    .type('application/problem+json')
    .json({
      type: problem.type,
      title: problem.title,
      status: problem.status,
      ...(problem.detail ? { detail: problem.detail } : {}),
      instance: req.originalUrl,
      ...problem.extra,
    });
}

// Middleware Express de gestion centralisée des erreurs : aucune route ne formate ses erreurs elle-même.
// eslint-disable-next-line no-unused-vars
export function problemHandler(err, req, res, next) {
  if (err instanceof Problem) return sendProblem(res, req, err);

  if (err.type === 'entity.parse.failed') {
    return sendProblem(res, req, new Problem(400, 'malformed-json', 'JSON mal formé', 'Le corps de la requête n\'est pas un JSON valide'));
  }
  if (err.type === 'entity.too.large') {
    return sendProblem(res, req, new Problem(413, 'payload-too-large', 'Corps trop volumineux', 'Le corps de la requête dépasse 100 ko'));
  }
  // PostgreSQL refuse le caractère NUL dans un texte. Ce n'est pas une panne :
  // la requête est invalide.
  if (err.code === '22021') {
    return sendProblem(res, req, new Problem(422, 'validation', 'Requête invalide', 'Un texte contient un caractère nul'));
  }

  // Erreur inattendue : on journalise côté serveur, on ne divulgue rien au client (S12).
  console.error(`[${req.method} ${req.originalUrl}]`, err);
  return sendProblem(res, req, new Problem(500, 'internal', 'Erreur interne', 'Une erreur inattendue est survenue'));
}
