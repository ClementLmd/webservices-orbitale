// Configuration : tout vient de l'environnement, avec des valeurs par défaut pour le développement.
export const config = {
  port: Number(process.env.PORT ?? 3000),
  databaseUrl: process.env.DATABASE_URL ?? 'sqlite:./orbitale.db',
};
