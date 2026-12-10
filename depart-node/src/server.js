import { config } from './config.js';
import { openDb } from './db/index.js';
import { createApp } from './app.js';

const db = await openDb(config.databaseUrl);
createApp(db).listen(config.port, () => {
  console.log(`Orbitale API sur http://localhost:${config.port} (base : ${db.kind})`);
});
