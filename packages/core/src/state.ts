import { DatabaseSync } from "node:sqlite";
import type { WorkspaceConfig } from "./config.js";
export class StateStore {
  private database: DatabaseSync;
  constructor(path: string) {
    this.database = new DatabaseSync(path);
    this.database.exec(
      "PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS releases (sequence INTEGER PRIMARY KEY, id TEXT NOT NULL, config TEXT NOT NULL, created_at TEXT NOT NULL);",
    );
    const columns = this.database.prepare("PRAGMA table_info(releases)").all();
    if (!columns.some((column) => column.name === "theme_versions"))
      this.database.exec(
        "ALTER TABLE releases ADD COLUMN theme_versions TEXT NOT NULL DEFAULT '{}'",
      );
  }
  record(
    id: string,
    config: WorkspaceConfig,
    themeVersions: Record<string, string> = {},
  ) {
    this.database
      .prepare(
        "INSERT INTO releases (id, config, created_at, theme_versions) VALUES (?, ?, ?, ?)",
      )
      .run(
        id,
        JSON.stringify(config),
        new Date().toISOString(),
        JSON.stringify(themeVersions),
      );
  }
  list(limit = 20): Array<{
    id: string;
    config: WorkspaceConfig;
    createdAt: string;
    themeVersions: Record<string, string>;
  }> {
    return this.database
      .prepare(
        "SELECT id, config, created_at, theme_versions FROM releases ORDER BY sequence DESC LIMIT ?",
      )
      .all(limit)
      .map((row) => ({
        id: row.id as string,
        config: JSON.parse(row.config as string),
        themeVersions: JSON.parse(row.theme_versions as string),
        createdAt: row.created_at as string,
      }));
  }
  close() {
    this.database.close();
  }
}
