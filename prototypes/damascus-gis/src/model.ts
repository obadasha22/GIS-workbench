import type { Feature, Point, Polygon, Position } from 'geojson';
import kinks from '@turf/kinks';
import area from '@turf/area';

export type Shape = Point | Polygon;
export type Kind = Shape['type'];
export interface Layer {
  id: string;
  name: string;
  kind: Kind;
  color: string;
  visible: boolean;
}
export interface Place {
  id: string;
  layerId: string;
  name: string;
  category: string;
  notes: string;
  source: string;
  color: string;
  geometry: Shape;
  createdAt: string;
  updatedAt: string;
}
export interface Project {
  version: 1;
  layers: Layer[];
  places: Place[];
}
export const CATEGORIES = ['عام', 'سكني', 'خدمات', 'تعليم', 'صحة', 'تجارة'];
export const COLORS = ['#28745e', '#c28b45', '#5b79a0', '#a46982', '#8b79ad', '#bd695b'];
export const MAX_FILE_BYTES = 5 * 1024 * 1024;
export const MAX_FEATURES = 2000;
const MAX_VERTICES = 5000;
export const id = () => crypto.randomUUID();
export const freshProject = (): Project => ({
  version: 1,
  layers: [
    { id: 'areas', name: 'المناطق', kind: 'Polygon', color: COLORS[0], visible: true },
    { id: 'places', name: 'المواقع', kind: 'Point', color: COLORS[1], visible: true },
  ],
  places: [],
});

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('بنية الملف غير صحيحة.');
  return value as Record<string, unknown>;
}
function str(value: unknown, label: string, max: number, fallback?: string): string {
  if (value === undefined && fallback !== undefined) return fallback;
  if (typeof value !== 'string' || value.length > max)
    throw new Error(`${label}: النص غير صالح أو أطول من الحد المسموح.`);
  return value.trim();
}
function required(value: unknown, label: string, max: number): string {
  const result = str(value, label, max);
  if (!result) throw new Error(`${label} مطلوب.`);
  return result;
}
function color(value: unknown, fallback = COLORS[0]): string {
  if (value === undefined) return fallback;
  if (typeof value !== 'string' || !/^#[a-fA-F0-9]{6}$/.test(value)) throw new Error('قيمة اللون غير صحيحة.');
  return value;
}
function coordinate(value: unknown): Position {
  if (
    !Array.isArray(value) ||
    value.length < 2 ||
    value.length > 3 ||
    !value.every((n) => typeof n === 'number' && Number.isFinite(n)) ||
    Math.abs(value[0]) > 180 ||
    Math.abs(value[1]) > 85.051129
  ) {
    throw new Error(
      'الإحداثيات غير صالحة. استخدم WGS84 بالترتيب: خط الطول ثم خط العرض، ضمن حدود العرض على الخريطة.',
    );
  }
  return [value[0], value[1]];
}
export function parseGeometry(value: unknown): Shape {
  const g = record(value);
  if (g.type === 'Point') return { type: 'Point', coordinates: coordinate(g.coordinates) };
  if (g.type !== 'Polygon')
    throw new Error('هذه النسخة تدعم النقاط والمضلعات البسيطة فقط (Point / Polygon).');
  if (!Array.isArray(g.coordinates) || g.coordinates.length !== 1) {
    throw new Error('استخدم مضلعاً بدون فتحات داخلية في هذه النسخة.');
  }
  const raw = g.coordinates[0];
  if (!Array.isArray(raw) || raw.length < 4 || raw.length > MAX_VERTICES)
    throw new Error('عدد رؤوس المضلع غير صالح (من 4 إلى 5000 مع نقطة الإغلاق).');
  const ring = raw.map(coordinate);
  const first = ring[0],
    last = ring[ring.length - 1];
  if (first[0] !== last[0] || first[1] !== last[1]) throw new Error('المضلع غير مغلق.');
  if (new Set(ring.slice(0, -1).map((p) => p.join(','))).size !== ring.length - 1)
    throw new Error('المضلع يحتوي رؤوساً مكررة.');
  const geometry: Polygon = { type: 'Polygon', coordinates: [ring] };
  const feature: Feature<Polygon> = { type: 'Feature', geometry, properties: {} };
  if (kinks(feature).features.length || area(feature) < 0.1)
    throw new Error('حدود المنطقة متقاطعة أو مساحتها غير صالحة. عدّل الرسم وحاول مجدداً.');
  return geometry;
}
export function parseProject(value: unknown): Project {
  const p = record(value);
  if (p.version !== 1 || !Array.isArray(p.layers) || !Array.isArray(p.places))
    throw new Error('صيغة النسخة الاحتياطية أو إصدارها غير مدعوم.');
  if (p.layers.length < 1 || p.layers.length > 50 || p.places.length > MAX_FEATURES)
    throw new Error('تجاوز الملف حدود النسخة المحلية: 50 طبقة أو 2000 عنصر.');
  const layers: Layer[] = p.layers.map((value) => {
    const l = record(value);
    if (l.kind !== 'Point' && l.kind !== 'Polygon') throw new Error('نوع الطبقة غير مدعوم.');
    if (typeof l.visible !== 'boolean') throw new Error('حالة ظهور الطبقة غير صالحة.');
    return {
      id: required(l.id, 'معرّف الطبقة', 100),
      name: required(l.name, 'اسم الطبقة', 60),
      kind: l.kind,
      color: color(l.color),
      visible: l.visible,
    };
  });
  if (new Set(layers.map((l) => l.id)).size !== layers.length) throw new Error('معرّفات الطبقات مكررة.');
  let vertices = 0;
  const places: Place[] = p.places.map((value) => {
    const f = record(value);
    const geometry = parseGeometry(f.geometry);
    vertices += geometry.type === 'Point' ? 1 : geometry.coordinates[0].length;
    if (vertices > 100000) throw new Error('تفاصيل الرسومات تتجاوز حد هذه النسخة المحلية.');
    const layerId = required(f.layerId, 'الطبقة', 100);
    if (!layers.some((l) => l.id === layerId && l.kind === geometry.type))
      throw new Error('عنصر مرتبط بطبقة مفقودة أو غير متوافقة.');
    const createdAt = required(f.createdAt, 'تاريخ الإنشاء', 40),
      updatedAt = required(f.updatedAt, 'تاريخ التعديل', 40);
    if (!Number.isFinite(Date.parse(createdAt)) || !Number.isFinite(Date.parse(updatedAt)))
      throw new Error('التاريخ غير صالح.');
    return {
      id: required(f.id, 'المعرّف', 100),
      layerId,
      name: required(f.name, 'الاسم', 100),
      category: required(f.category, 'التصنيف', 60),
      notes: str(f.notes, 'الملاحظات', 2000, ''),
      source: str(f.source, 'المصدر', 200, ''),
      color: color(f.color),
      geometry,
      createdAt,
      updatedAt,
    };
  });
  if (new Set(places.map((f) => f.id)).size !== places.length) throw new Error('معرّفات العناصر مكررة.');
  return { version: 1, layers, places };
}
export function parseImport(text: string): Project {
  if (new TextEncoder().encode(text).byteLength > MAX_FILE_BYTES)
    throw new Error('حجم الملف الأقصى 5 ميغابايت.');
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('تعذّر قراءة JSON. تحقق من الملف.');
  }
  const object = record(data);
  if (object.version !== undefined) return parseProject(object);
  if (object.type !== 'FeatureCollection' || !Array.isArray(object.features))
    throw new Error('اختر نسخة مشروع أو GeoJSON من نوع FeatureCollection.');
  if (object.crs !== undefined)
    throw new Error('حوّل الملف إلى GeoJSON WGS84 قبل الاستيراد؛ أنظمة الإحداثيات المخصصة غير مدعومة.');
  if (!object.features.length || object.features.length > MAX_FEATURES)
    throw new Error('الملف فارغ أو يحتوي أكثر من 2000 عنصر.');
  const result = freshProject();
  result.layers.forEach((l) => {
    l.name += ' المستوردة';
  });
  result.places = object.features.map((value, i) => {
    const feature = record(value);
    if (feature.type !== 'Feature') throw new Error('عنصر GeoJSON غير صالح.');
    const geometry = parseGeometry(feature.geometry);
    const props = feature.properties == null ? {} : record(feature.properties);
    const layer = result.layers.find((l) => l.kind === geometry.type)!;
    const now = new Date().toISOString();
    return {
      id: id(),
      layerId: layer.id,
      geometry,
      name: str(props.name, 'الاسم', 100, `عنصر مستورد ${i + 1}`) || `عنصر مستورد ${i + 1}`,
      category: str(props.category, 'التصنيف', 60, 'عام') || 'عام',
      notes: str(props.notes, 'الملاحظات', 2000, ''),
      source: str(props.source, 'المصدر', 200, 'استيراد GeoJSON'),
      color: color(props.color, layer.color),
      createdAt: now,
      updatedAt: now,
    };
  });
  result.layers = result.layers.filter((l) => result.places.some((f) => f.layerId === l.id));
  return parseProject(result);
}
export function mergeImport(current: Project, incoming: Project): Project {
  const layerIds = new Map(incoming.layers.map((l) => [l.id, id()]));
  return parseProject({
    version: 1,
    layers: [...current.layers, ...incoming.layers.map((l) => ({ ...l, id: layerIds.get(l.id) }))],
    places: [
      ...current.places,
      ...incoming.places.map((f) => ({ ...f, id: id(), layerId: layerIds.get(f.layerId) })),
    ],
  });
}
export const normalizeSearch = (value: string) =>
  value
    .normalize('NFKD')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .toLowerCase();
export function toGeoJSON(project: Project) {
  return {
    type: 'FeatureCollection',
    features: project.places.map((p) => ({
      type: 'Feature',
      id: p.id,
      geometry: p.geometry,
      properties: {
        name: p.name,
        category: p.category,
        notes: p.notes,
        source: p.source,
        color: p.color,
        layer: project.layers.find((l) => l.id === p.layerId)?.name,
      },
    })),
  };
}
export function downloadJSON(data: unknown, filename: string) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' }),
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function geometryLabel(geometry: Shape): string {
  if (geometry.type === 'Point')
    return `${geometry.coordinates[1].toFixed(5)}° N · ${geometry.coordinates[0].toFixed(5)}° E`;
  const sqm = area({ type: 'Feature', geometry, properties: {} });
  return sqm >= 1e6
    ? `${(sqm / 1e6).toLocaleString('ar-SY', { maximumFractionDigits: 2 })} كم² تقريباً`
    : `${Math.round(sqm).toLocaleString('ar-SY')} م² تقريباً`;
}
