import { DatabaseSync } from "node:sqlite";
import type { WorkspaceConfig } from "./config.js";
export class StateStore {
  private database: DatabaseSync;
  constructor(path: string) {
    this.database = new DatabaseSync(path);
    this.database.exec(
      "PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS releases (sequence INTEGER PRIMARY KEY, id TEXT NOT NULL, config TEXT NOT NULL, created_at TEXT NOT NULL);",
    );
  }
  record(id: string, config: WorkspaceConfig) {
    this.database
      .prepare("INSERT INTO releases (id, config, created_at) VALUES (?, ?, ?)")
      .run(id, JSON.stringify(config), new Date().toISOString());
  }
  list(
    limit = 20,
  ): Array<{ id: string; config: WorkspaceConfig; createdAt: string }> {
    return this.database
      .prepare(
        "SELECT id, config, created_at FROM releases ORDER BY sequence DESC LIMIT ?",
      )
      .all(limit)
      .map((row) => ({
        id: row.id as string,
        config: JSON.parse(row.config as string),
        createdAt: row.created_at as string,
      }));
  }
  close() {
    this.database.close();
  }
}
