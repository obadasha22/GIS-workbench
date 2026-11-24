export interface Migration {
  /** The number in the file name, for example 1 for 001_shared_map.sql. */
  ordinal: number;
  /** The file name, for example 001_shared_map.sql. */
  name: string;
  /** The full path of the file. */
  path: string;
  /** The content of the file. */
  sql: string;
  /** The sha256 of the content, so a change between runs is visible. */
  sha256: string;
}

/** Reads the migrations folder, in number order. Throws on anything unexpected. */
export declare function discoverMigrations(dir: string): Migration[];
