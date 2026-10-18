import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import {
  Map,
  NavigationControl,
  ScaleControl,
  AttributionControl,
  LngLatBounds,
  setWorkerUrl,
  type GeoJSONSource,
  type StyleSpecification,
} from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { TerraDraw, TerraDrawPointMode, TerraDrawPolygonMode, TerraDrawSelectMode } from 'terra-draw';
import { TerraDrawMapLibreGLAdapter } from 'terra-draw-maplibre-gl-adapter';
import { AlertTriangle, LoaderCircle } from 'lucide-react';
import { parseGeometry, type Kind, type Place, type Shape } from './model';

setWorkerUrl(workerUrl);
const CENTER: [number, number] = [36.298, 33.5138];
const sourceId = 'atlas-features';
const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
export interface MapHandle {
  begin(kind: Kind, place?: Place): void;
  cancel(): void;
  geometry(): Shape;
  focus(place?: Place): void;
  fit(): void;
}
interface Props {
  places: Place[];
  selected: string | null;
  editing: string | null;
  busy: boolean;
  onSelect(id: string): void;
  onCreated(shape: Shape): void;
  onReady(ready: boolean): void;
  onPosition(position: string): void;
}
export default forwardRef<MapHandle, Props>(function MapCanvas(props, ref) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<Map | null>(null);
  const draw = useRef<TerraDraw | null>(null);
  const drawing = useRef(false);
  const draftId = useRef<string | number | null>(null);
  const current = useRef(props);
  current.current = props;
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [raster, setRaster] = useState(false);
  const [attempt, setAttempt] = useState(0);

  function updateData() {
    const m = map.current;
    const source = m?.getSource<GeoJSONSource>(sourceId);
    source?.setData({
      type: 'FeatureCollection',
      features: current.current.places
        .filter((f) => f.id !== current.current.editing)
        .map((p) => ({
          type: 'Feature',
          id: p.id,
          geometry: p.geometry,
          properties: { id: p.id, name: p.name, color: p.color, selected: p.id === current.current.selected },
        })),
    });
  }
  function focus(place?: Place) {
    const m = map.current;
    if (!m) return;
    const duration = reduced() ? 0 : 650;
    if (!place) {
      m.easeTo({ center: CENTER, zoom: 12.8, bearing: 0, pitch: 0, duration });
      return;
    }
    if (place.geometry.type === 'Point')
      m.easeTo({
        center: [place.geometry.coordinates[0], place.geometry.coordinates[1]],
        zoom: Math.max(m.getZoom(), 15),
        duration,
      });
    else {
      const bounds = new LngLatBounds();
      place.geometry.coordinates[0].forEach((p) => bounds.extend([p[0], p[1]]));
      m.fitBounds(bounds, { padding: 80, maxZoom: 16, duration });
    }
  }
  useImperativeHandle(
    ref,
    () => ({
      begin(kind, place) {
        const d = draw.current;
        if (!d || !ready) throw new Error('انتظر حتى تصبح الخريطة جاهزة.');
        d.setMode('static');
        d.clear();
        draftId.current = null;
        if (place) {
          const results = d.addFeatures([
            {
              type: 'Feature',
              id: place.id,
              geometry: place.geometry,
              properties: { mode: kind === 'Polygon' ? 'polygon' : 'point' },
            },
          ]);
          if (results.some((r) => !r.valid)) throw new Error('تعذّر فتح الشكل للتعديل.');
          draftId.current = place.id;
          drawing.current = false;
          d.setMode('select');
          d.selectFeature(place.id);
          focus(place);
        } else {
          drawing.current = true;
          d.setMode(kind === 'Polygon' ? 'polygon' : 'point');
        }
      },
      cancel() {
        drawing.current = false;
        draftId.current = null;
        draw.current?.setMode('static');
        draw.current?.clear();
      },
      geometry() {
        if (draftId.current === null) throw new Error('أكمل الرسم أولاً.');
        return parseGeometry(draw.current?.getSnapshotFeature(draftId.current)?.geometry);
      },
      focus,
      fit() {
        const bounds = new LngLatBounds();
        current.current.places.forEach((p) => {
          const coords = p.geometry.type === 'Point' ? [p.geometry.coordinates] : p.geometry.coordinates[0];
          coords.forEach((c) => bounds.extend([c[0], c[1]]));
        });
        if (!bounds.isEmpty())
          map.current?.fitBounds(bounds, { padding: 70, maxZoom: 16, duration: reduced() ? 0 : 650 });
        else focus();
      },
    }),
    [ready],
  );

  useEffect(() => {
    let disposed = false;
    const controller = new AbortController();
    let instance: Map | undefined;
    let resize: ResizeObserver | undefined;
    let loadTimeout: number | undefined;
    const timeout = window.setTimeout(() => controller.abort(), 20000);
    setReady(false);
    setError('');
    current.current.onReady(false);
    const start = async () => {
      try {
        let style: StyleSpecification;
        if (raster)
          style = {
            version: 8,
            sources: {
              osm: {
                type: 'raster',
                tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
                tileSize: 256,
                attribution:
                  '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>',
                maxzoom: 19,
              },
            },
            layers: [{ id: 'osm', type: 'raster', source: 'osm' }],
          };
        else {
          const response = await fetch('https://tiles.openfreemap.org/styles/positron', {
            signal: controller.signal,
          });
          if (!response.ok) throw new Error('تعذّر الاتصال بمصدر الخريطة.');
          style = (await response.json()) as StyleSpecification;
          for (const layer of style.layers) {
            if (layer.type === 'symbol' && layer.layout?.['text-field']) {
              layer.layout['text-field'] = [
                'coalesce',
                ['get', 'name:ar'],
                ['get', 'name'],
                ['get', 'name:en'],
              ];
            }
          }
        }
        clearTimeout(timeout);
        if (disposed || !container.current) return;
        instance = new Map({
          container: container.current,
          style,
          center: CENTER,
          zoom: 12.8,
          maxZoom: 19,
          attributionControl: false,
          dragRotate: false,
          pitchWithRotate: false,
          touchPitch: false,
          renderWorldCopies: false,
          locale: {
            'NavigationControl.ZoomIn': 'تكبير',
            'NavigationControl.ZoomOut': 'تصغير',
            'AttributionControl.ToggleAttribution': 'حقوق الخريطة',
          },
        });
        map.current = instance;
        loadTimeout = window.setTimeout(() => {
          if (!disposed)
            setError('تحميل تفاصيل الخريطة استغرق وقتاً طويلاً. تحقق من الاتصال أو جرّب خريطة OSM البديلة.');
        }, 25000);
        instance.addControl(new NavigationControl({ showCompass: false }), 'top-left');
        instance.addControl(new ScaleControl({ unit: 'metric', maxWidth: 100 }), 'bottom-left');
        instance.addControl(new AttributionControl({ compact: false }), 'bottom-right');
        instance.on('error', () => {
          if (!disposed) setError('تعذّر تحميل جزء من خريطة الأساس. تحقق من الاتصال أو جرّب المصدر البديل.');
        });
        instance.on('moveend', () => {
          if (!instance) return;
          const center = instance.getCenter();
          current.current.onPosition(`${center.lat.toFixed(4)}° N  /  ${center.lng.toFixed(4)}° E`);
        });
        instance.on('load', () => {
          if (disposed || !instance) return;
          clearTimeout(loadTimeout);
          instance.addSource(sourceId, {
            type: 'geojson',
            data: { type: 'FeatureCollection', features: [] },
          });
          instance.addLayer({
            id: 'atlas-fill',
            type: 'fill',
            source: sourceId,
            filter: ['==', ['geometry-type'], 'Polygon'],
            paint: {
              'fill-color': ['get', 'color'],
              'fill-opacity': ['case', ['get', 'selected'], 0.3, 0.16],
            },
          });
          instance.addLayer({
            id: 'atlas-outline',
            type: 'line',
            source: sourceId,
            filter: ['==', ['geometry-type'], 'Polygon'],
            paint: { 'line-color': ['get', 'color'], 'line-width': ['case', ['get', 'selected'], 3, 2] },
          });
          instance.addLayer({
            id: 'atlas-point',
            type: 'circle',
            source: sourceId,
            filter: ['==', ['geometry-type'], 'Point'],
            paint: {
              'circle-radius': ['case', ['get', 'selected'], 10, 7],
              'circle-color': ['get', 'color'],
              'circle-stroke-width': 3,
              'circle-stroke-color': '#ffffff',
            },
          });
          const d = new TerraDraw({
            adapter: new TerraDrawMapLibreGLAdapter({ map: instance, coordinatePrecision: 7 }),
            modes: [
              new TerraDrawPointMode({ styles: { pointColor: '#28745e', pointWidth: 8 } }),
              new TerraDrawPolygonMode({
                styles: { fillColor: '#28745e', fillOpacity: 0.18, outlineColor: '#28745e', outlineWidth: 2 },
              }),
              new TerraDrawSelectMode({
                flags: {
                  polygon: {
                    feature: {
                      draggable: true,
                      coordinates: { draggable: true, midpoints: true, deletable: true },
                    },
                  },
                  point: { feature: { draggable: true } },
                },
                keyEvents: null,
              }),
            ],
          });
          draw.current = d;
          d.start();
          d.setMode('static');
          d.on('finish', (featureId) => {
            if (!drawing.current) return;
            const f = d.getSnapshotFeature(featureId);
            if (!f) return;
            try {
              const shape = parseGeometry(f.geometry);
              draftId.current = featureId;
              drawing.current = false;
              queueMicrotask(() => {
                if (disposed) return;
                d.setMode('select');
                d.selectFeature(featureId);
                current.current.onCreated(shape);
              });
            } catch (e) {
              setError(e instanceof Error ? e.message : 'الشكل غير صالح.');
              d.removeFeatures([featureId]);
            }
          });
          instance.on('click', (e) => {
            if (drawing.current || draftId.current !== null || !instance) return;
            const hits = instance.queryRenderedFeatures(e.point, {
              layers: ['atlas-point', 'atlas-fill', 'atlas-outline'],
            });
            if (hits[0]?.properties?.id) current.current.onSelect(String(hits[0].properties.id));
          });
          instance.on('mousemove', (e) => {
            if (drawing.current || draftId.current !== null || !instance) return;
            instance.getCanvas().style.cursor = instance.queryRenderedFeatures(e.point, {
              layers: ['atlas-point', 'atlas-fill'],
            }).length
              ? 'pointer'
              : '';
          });
          updateData();
          setReady(true);
          current.current.onReady(true);
        });
        resize = new ResizeObserver(() => instance?.resize());
        resize.observe(container.current);
      } catch (e) {
        if (!disposed)
          setError(
            e instanceof Error && e.name !== 'AbortError'
              ? `تعذّر تشغيل الخريطة: ${e.message}`
              : 'انتهت مهلة تحميل الخريطة. جرّب مرة أخرى.',
          );
      }
    };
    void start();
    return () => {
      disposed = true;
      clearTimeout(timeout);
      clearTimeout(loadTimeout);
      controller.abort();
      resize?.disconnect();
      draw.current?.stop();
      draw.current = null;
      instance?.remove();
      map.current = null;
    };
  }, [attempt, raster]);

  useEffect(() => {
    if (ready) updateData();
  }, [props.places, props.selected, props.editing, ready]);

  return (
    <>
      <div
        className="map-canvas"
        ref={container}
        role="region"
        aria-label="خريطة دمشق التفاعلية"
        data-testid="map"
      />
      {!ready && !error && (
        <div className="map-loading" role="status">
          <LoaderCircle className="spin" size={24} />
          <strong>نحمّل خريطة دمشق</strong>
          <span>لحظات وتكون مساحة عملك جاهزة</span>
        </div>
      )}
      {error && (
        <div className="map-error" role="alert">
          <AlertTriangle size={18} />
          <span>
            {error}
            {props.busy && ' احفظ أو ألغِ التعديل قبل إعادة تحميل الخريطة.'}
          </span>
          <button
            disabled={props.busy}
            onClick={() => {
              setError('');
              setAttempt((x) => x + 1);
            }}
          >
            إعادة المحاولة
          </button>
          {!raster && (
            <button disabled={props.busy} onClick={() => setRaster(true)}>
              خريطة OSM البديلة
            </button>
          )}
        </div>
      )}
      <div className="map-provider">
        <span className="live-dot" />
        {raster ? 'OpenStreetMap' : 'OpenFreeMap / OSM'}
        <span>خريطة الأساس</span>
      </div>
    </>
  );
});
