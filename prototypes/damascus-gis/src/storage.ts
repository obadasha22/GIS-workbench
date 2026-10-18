import { openDB } from 'idb';
import { freshProject, parseProject, type Project } from './model';

const db = () =>
  openDB('damascus-atlas', 1, {
    upgrade(db) {
      db.createObjectStore('projects');
    },
  });
export async function loadProject(): Promise<Project> {
  const connection = await db();
  try {
    const stored = await connection.get('projects', 'main');
    return stored === undefined ? freshProject() : parseProject(stored);
  } finally {
    connection.close();
  }
}
export async function saveProject(project: Project): Promise<void> {
  const connection = await db();
  try {
    await connection.put('projects', project, 'main');
  } finally {
    connection.close();
  }
}
