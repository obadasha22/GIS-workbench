import { Dwg_File_Type, LibreDwg } from "@mlightcad/libredwg-web";
import {
  mapLibreDwgToCadDocument,
  type DwgWorkerRequest,
  type DwgWorkerResponse,
  type LibreDwgDatabaseLike,
} from "./dwg-adapter";

let libreDwgPromise: Promise<Awaited<ReturnType<typeof LibreDwg.create>>> | null = null;

function getLibreDwg() {
  if (!libreDwgPromise) {
    // Same-origin bundled WASM resolved automatically via `new URL("libredwg-web.wasm", import.meta.url)`
    libreDwgPromise = LibreDwg.create();
  }
  return libreDwgPromise;
}

self.onmessage = async (event: MessageEvent<DwgWorkerRequest>) => {
  const { buffer, fileName, options } = event.data;
  try {
    const libredwg = await getLibreDwg();
    const dataPtr = libredwg.dwg_read_data(buffer, Dwg_File_Type.DWG);
    if (dataPtr === undefined || dataPtr === 0) {
      const response: DwgWorkerResponse = {
        ok: false,
        error: `LibreDWG failed to decode binary DWG file: ${fileName}`,
      };
      self.postMessage(response);
      return;
    }

    let database: LibreDwgDatabaseLike;
    let unknownEntityCount = 0;
    try {
      const converted = libredwg.convertEx(dataPtr);
      database = converted.database as unknown as LibreDwgDatabaseLike;
      unknownEntityCount = converted.stats?.unknownEntityCount ?? 0;
    } finally {
      libredwg.dwg_free(dataPtr);
    }

    const doc = mapLibreDwgToCadDocument(database, fileName, options);
    if (unknownEntityCount > 0) {
      doc.warnings.push(`Ignored ${unknownEntityCount} unsupported or proxy DWG entities.`);
    }

    const response: DwgWorkerResponse = { ok: true, document: doc };
    self.postMessage(response);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const response: DwgWorkerResponse = { ok: false, error: message };
    self.postMessage(response);
  }
};
