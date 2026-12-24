import { getDatabasePath, openDb, migrate } from './db.js';

const db = openDb(getDatabasePath());
const ran = migrate(db);
console.log(ran.length ? `Applied: ${ran.join(', ')}` : 'Nothing to apply');
