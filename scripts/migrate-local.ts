import { Database } from "bun:sqlite";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

// Terapkan migrasi SQL ke database D1 lokal milik `cf dev` (state Miniflare).
// Diperlukan karena `cf d1 migrations apply --local` menuntut database ID,
// sedangkan binding lokal kita memakai nama (`shinpoku`) tanpa ID.
const stateDir = path.join(
  process.cwd(),
  ".cloudflare/state/v3/d1/miniflare-D1DatabaseObject"
);
const migrationsDir = path.join(process.cwd(), "migrations");

let dbFiles: string[];
try {
  dbFiles = readdirSync(stateDir).filter(
    (file) => file.endsWith(".sqlite") && file !== "metadata.sqlite"
  );
} catch {
  console.error(
    "State D1 lokal belum ada. Jalankan `bun run dev` sekali, hentikan, lalu ulangi."
  );
  process.exit(1);
}

if (dbFiles.length === 0) {
  console.error("Database D1 lokal tidak ditemukan di state Miniflare.");
  process.exit(1);
}

const migrations = readdirSync(migrationsDir)
  .filter((file) => file.endsWith(".sql"))
  .sort();

for (const file of dbFiles) {
  const db = new Database(path.join(stateDir, file));
  db.run(
    "CREATE TABLE IF NOT EXISTS d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL)"
  );
  const applied = new Set(
    (
      db.query("SELECT name FROM d1_migrations").all() as { name: string }[]
    ).map((row) => row.name)
  );
  for (const migration of migrations) {
    if (applied.has(migration)) {
      continue;
    }
    db.exec("BEGIN");
    try {
      db.exec(readFileSync(path.join(migrationsDir, migration), "utf8"));
      db.query("INSERT INTO d1_migrations (name) VALUES (?)").run(migration);
      db.exec("COMMIT");
      console.log(`applied ${migration} -> ${file.slice(0, 12)}…`);
    } catch (error) {
      db.exec("ROLLBACK");
      db.close();
      throw error;
    }
  }
  db.close();
}

console.log("Migrasi lokal selesai.");
