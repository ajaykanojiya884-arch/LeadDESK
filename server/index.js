import { getDatabasePath, openDb, migrate } from './db.js';
import { createApp } from './app.js';

const db = openDb(getDatabasePath());
migrate(db);

const port = Number(process.env.PORT || 4000);
createApp({ db }).listen(port, () => console.log(`Lead Desk API on http://localhost:${port}`));
