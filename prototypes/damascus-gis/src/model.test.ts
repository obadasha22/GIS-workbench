import { describe, expect, it } from 'vitest';
import {
  freshProject,
  parseGeometry,
  parseImport,
  parseProject,
  mergeImport,
  normalizeSearch,
  toGeoJSON,
} from './model';

const point = {
  type: 'Feature',
  geometry: { type: 'Point', coordinates: [36.3, 33.51] },
  properties: { name: 'نقطة اختبار', category: 'تعليم', notes: '<script>alert(1)</script>' },
};
const collection = (features: unknown[]) => JSON.stringify({ type: 'FeatureCollection', features });

describe('bounded geographic imports and project integrity', () => {
  it('imports point attributes as text and round-trips a complete backup', () => {
    const project = parseImport(collection([point]));
    expect(project.places[0].notes).toBe('<script>alert(1)</script>');
    expect(parseImport(JSON.stringify(project))).toEqual(project);
    expect(toGeoJSON(project).features[0].properties.category).toBe('تعليم');
  });
  it('rejects non-finite coordinates and positions outside supported bounds', () => {
    expect(() => parseGeometry({ type: 'Point', coordinates: [Infinity, 33] })).toThrow();
    expect(() => parseGeometry({ type: 'Point', coordinates: [181, 33] })).toThrow();
    expect(() => parseGeometry({ type: 'Point', coordinates: [36, 89] })).toThrow();
  });
  it('rejects self-intersecting, unclosed and degenerate polygons', () => {
    for (const ring of [
      [
        [36, 33],
        [37, 34],
        [36, 34],
        [37, 33],
        [36, 33],
      ],
      [
        [36, 33],
        [37, 33],
        [37, 34],
        [36, 34],
      ],
      [
        [36, 33],
        [37, 33],
        [38, 33],
        [36, 33],
      ],
    ])
      expect(() => parseGeometry({ type: 'Polygon', coordinates: [ring] })).toThrow();
  });
  it('preserves closed valid polygon geometry', () => {
    const polygon = {
      type: 'Polygon',
      coordinates: [
        [
          [36, 33],
          [37, 33],
          [37, 34],
          [36, 33],
        ],
      ],
    };
    expect(parseGeometry(polygon)).toEqual(polygon);
  });
  it('rejects holes, unsupported geometry and custom CRS instead of silently dropping them', () => {
    expect(() => parseGeometry({ type: 'MultiPolygon', coordinates: [] })).toThrow();
    expect(() => parseGeometry({ type: 'Polygon', coordinates: [[], []] })).toThrow();
    expect(() =>
      parseImport(JSON.stringify({ type: 'FeatureCollection', features: [point], crs: {} })),
    ).toThrow();
  });
  it('rejects oversized files, excess features, malformed JSON and unsupported backup versions', () => {
    expect(() => parseImport(' '.repeat(5 * 1024 * 1024 + 1))).toThrow();
    expect(() => parseImport(collection(Array(2001).fill(point)))).toThrow();
    expect(() => parseImport('{')).toThrow();
    expect(() => parseProject({ ...freshProject(), version: 2 })).toThrow();
  });
  it('rejects broken layer references and duplicate IDs in backups', () => {
    const project = parseImport(collection([point]));
    expect(() =>
      parseProject({ ...project, places: [{ ...project.places[0], layerId: 'missing' }] }),
    ).toThrow();
    expect(() => parseProject({ ...project, places: [project.places[0], project.places[0]] })).toThrow();
  });
  it('adds imports with new identifiers without overwriting existing work', () => {
    const project = parseImport(collection([point]));
    const merged = mergeImport(project, project);
    expect(merged.places).toHaveLength(2);
    expect(merged.places[0]).toEqual(project.places[0]);
    expect(merged.places[1].id).not.toBe(project.places[0].id);
    expect(merged.places[1].layerId).not.toBe(project.places[0].layerId);
  });
  it('normalizes Arabic hamza, tashkeel and tatweel for search', () => {
    expect(normalizeSearch('إِبـراهيم')).toBe(normalizeSearch('ابراهيم'));
  });
});
