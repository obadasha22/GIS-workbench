import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  ArrowUpLeft,
  Check,
  ChevronLeft,
  CircleHelp,
  Crosshair,
  Download,
  Eye,
  EyeOff,
  FileJson,
  FolderOpen,
  Layers,
  LoaderCircle,
  Map as MapIcon,
  MapPin,
  Maximize,
  MousePointer2,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  SquareDashedMousePointer,
  Trash2,
  Undo2,
  X,
  PanelRightClose,
  SlidersHorizontal,
  HardDrive,
  LockKeyhole,
} from 'lucide-react';
import MapCanvas, { type MapHandle } from './MapCanvas';
import {
  CATEGORIES,
  COLORS,
  MAX_FILE_BYTES,
  MAX_FEATURES,
  downloadJSON,
  geometryLabel,
  id,
  mergeImport,
  normalizeSearch,
  parseImport,
  parseProject,
  toGeoJSON,
  type Kind,
  type Layer,
  type Place,
  type Project,
  type Shape,
} from './model';
import { loadProject, saveProject } from './storage';

type Modal = 'import' | 'export' | 'help' | 'layer' | null;
type Draft = {
  existingId?: string;
  geometry: Shape;
  name: string;
  category: string;
  layerId: string;
  notes: string;
  source: string;
  color: string;
};
const message = (error: unknown) =>
  error instanceof Error ? error.message : 'حدث خطأ غير متوقع. حاول مجدداً.';

function Dialog({ title, children, onClose }: { title: string; children: ReactNode; onClose(): void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      className="dialog"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="dialog-inner">
        <div className="dialog-heading">
          <h2>{title}</h2>
          <button className="icon-btn" aria-label="إغلاق النافذة" onClick={onClose}>
            <X size={20} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
function Swatches({ value, onChange }: { value: string; onChange(value: string): void }) {
  return (
    <div className="swatches" role="group" aria-label="لون العنصر">
      {COLORS.map((c, index) => (
        <button
          type="button"
          key={c}
          aria-label={`اللون ${index + 1}`}
          aria-pressed={value === c}
          style={{ backgroundColor: c }}
          className={value === c ? 'chosen' : ''}
          onClick={() => onChange(c)}
        >
          {value === c && <Check size={17} />}
        </button>
      ))}
    </div>
  );
}

export default function App() {
  const [project, setProject] = useState<Project | null>(null);
  const [fatal, setFatal] = useState('');
  const [readOnly, setReadOnly] = useState(false);
  const [saveStatus, setSaveStatus] = useState<'loading' | 'saving' | 'saved' | 'error'>('loading');
  const [saveError, setSaveError] = useState('');
  const [retry, setRetry] = useState(0);
  const [previous, setPrevious] = useState<Project | null>(null);
  const saveQueue = useRef<Promise<void>>(Promise.resolve());
  const [ready, setReady] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [drawing, setDrawing] = useState<Kind | null>(null);
  const [drawingLayer, setDrawingLayer] = useState('');
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [modal, setModal] = useState<Modal>(null);
  const [tab, setTab] = useState<'layers' | 'items'>('layers');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');
  const [layerFilter, setLayerFilter] = useState('all');
  const [showFilters, setShowFilters] = useState(false);
  const [mobilePanel, setMobilePanel] = useState(false);
  const [limit, setLimit] = useState(60);
  const [position, setPosition] = useState('33.5138° N  /  36.2980° E');
  const [imported, setImported] = useState<Project | null>(null);
  const [importName, setImportName] = useState('');
  const [importBusy, setImportBusy] = useState(false);
  const [importError, setImportError] = useState('');
  const [newLayerName, setNewLayerName] = useState('');
  const [newLayerKind, setNewLayerKind] = useState<Kind>('Polygon');
  const [newLayerColor, setNewLayerColor] = useState(COLORS[0]);
  const mapRef = useRef<MapHandle>(null);
  const importSequence = useRef(0);

  useEffect(() => {
    let disposed = false;
    let release: (() => void) | undefined;
    const load = async () => {
      try {
        const data = await loadProject();
        if (!disposed) {
          setProject(data);
          setSaveStatus('saved');
        }
      } catch (e) {
        if (!disposed) setFatal(`تعذّر فتح البيانات المحلية. لم يتم استبدالها أو مسحها. ${message(e)}`);
      }
    };
    const kickoff = window.setTimeout(() => {
      if (navigator.locks) {
        void navigator.locks
          .request('damascus-atlas-editor', { ifAvailable: true }, async (lock) => {
            if (disposed) return;
            if (!lock) {
              setReadOnly(true);
              await load();
              return;
            }
            setReadOnly(false);
            const hold = new Promise<void>((resolve) => {
              release = resolve;
            });
            await load();
            if (disposed) release?.();
            await hold;
          })
          .catch((e) => {
            if (!disposed) setFatal(`تعذّر تأمين الحفظ المحلي: ${message(e)}`);
          });
      } else {
        setReadOnly(true);
        void load();
      }
    }, 0);
    return () => {
      disposed = true;
      clearTimeout(kickoff);
      release?.();
    };
  }, []);

  useEffect(() => {
    if (!project || readOnly) return;
    let obsolete = false;
    setSaveStatus('saving');
    setSaveError('');
    saveQueue.current = saveQueue.current.catch(() => {}).then(() => saveProject(project));
    void saveQueue.current
      .then(() => {
        if (!obsolete) setSaveStatus('saved');
      })
      .catch((e) => {
        if (!obsolete) {
          setSaveStatus('error');
          setSaveError(message(e));
        }
      });
    return () => {
      obsolete = true;
    };
  }, [project, readOnly, retry]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(''), 6000);
    return () => clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    const preventLoss = (e: BeforeUnloadEvent) => {
      if (draft || drawing || saveStatus === 'saving' || saveStatus === 'error') {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', preventLoss);
    return () => window.removeEventListener('beforeunload', preventLoss);
  }, [draft, drawing, saveStatus]);
  useEffect(() => {
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !modal && !draft && drawing) cancel();
    };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [drawing, draft, modal]);

  const active = project?.places.find((p) => p.id === selected);
  const filtered = useMemo(
    () =>
      project?.places.filter(
        (p) =>
          (layerFilter === 'all' || p.layerId === layerFilter) &&
          (category === 'all' || p.category === category) &&
          normalizeSearch(`${p.name} ${p.notes} ${p.category}`).includes(normalizeSearch(query)),
      ) ?? [],
    [project, query, category, layerFilter],
  );
  const visible = useMemo(
    () => filtered.filter((p) => project?.layers.some((l) => l.id === p.layerId && l.visible)),
    [filtered, project],
  );
  const busy = Boolean(draft || drawing);
  const canEdit = Boolean(project && !readOnly && !fatal);
  const categories = [...new Set([...CATEGORIES, ...(project?.places.map((p) => p.category) ?? [])])];

  function commit(next: Project, notice?: string) {
    if (!canEdit) return;
    const checked = parseProject(next);
    setPrevious(project);
    setProject(checked);
    if (notice) setToast(notice);
  }
  function cancel() {
    mapRef.current?.cancel();
    setDrawing(null);
    setDraft(null);
    setError('');
  }
  function start(kind: Kind, place?: Place) {
    if (!canEdit || !project || !ready || busy) return;
    if (!place && project.places.length >= MAX_FEATURES) {
      setToast('وصلت إلى حد 2000 عنصر في النسخة المحلية.');
      return;
    }
    let layer =
      project.layers.find((l) => l.id === (place?.layerId ?? layerFilter) && l.kind === kind) ??
      project.layers.find((l) => l.kind === kind);
    if (!layer) {
      setNewLayerKind(kind);
      setModal('layer');
      return;
    }
    try {
      mapRef.current?.begin(kind, place);
      setError('');
      setDrawingLayer(layer.id);
      setSelected(place?.id ?? null);
      if (place) {
        setDraft({ ...place, existingId: place.id });
        setMobilePanel(true);
      } else {
        setDrawing(kind);
        setMobilePanel(false);
      }
    } catch (e) {
      setError(message(e));
    }
  }
  function created(geometry: Shape) {
    const layer = project?.layers.find((l) => l.id === drawingLayer);
    if (!layer) {
      cancel();
      return;
    }
    setDraft({
      geometry,
      layerId: layer.id,
      name: '',
      category: 'عام',
      notes: '',
      source: 'رسم يدوي',
      color: layer.color,
    });
    setDrawing(null);
    setMobilePanel(true);
  }
  function saveDraft(e: FormEvent) {
    e.preventDefault();
    if (!draft || !project) return;
    try {
      const geometry = mapRef.current?.geometry();
      if (!geometry) throw new Error('تعذّر قراءة الرسم.');
      const now = new Date().toISOString();
      const place: Place = {
        id: draft.existingId ?? id(),
        layerId: draft.layerId,
        name: draft.name.trim(),
        category: draft.category,
        notes: draft.notes.trim(),
        source: draft.source.trim(),
        color: draft.color,
        geometry,
        createdAt: project.places.find((p) => p.id === draft.existingId)?.createdAt ?? now,
        updatedAt: now,
      };
      const next = {
        ...project,
        layers: project.layers.map((l) => (l.id === place.layerId ? { ...l, visible: true } : l)),
        places: draft.existingId
          ? project.places.map((p) => (p.id === draft.existingId ? place : p))
          : [...project.places, place],
      };
      commit(next, draft.existingId ? 'تم تحديث العنصر' : 'تمت إضافة العنصر');
      cancel();
      setSelected(place.id);
      setTab('items');
      setQuery('');
      setCategory('all');
      setLayerFilter('all');
    } catch (e) {
      setError(message(e));
    }
  }
  function choose(place: Place) {
    if (busy) return;
    setSelected(place.id);
    setTab('items');
    mapRef.current?.focus(place);
  }
  function undo() {
    if (previous && !busy) {
      setProject(previous);
      setPrevious(null);
      setSelected(null);
      setToast('تم التراجع عن آخر تغيير');
    }
  }
  function remove() {
    if (!active || !project || busy) return;
    commit(
      { ...project, places: project.places.filter((p) => p.id !== active.id) },
      'تم حذف العنصر — يمكنك التراجع من الشريط العلوي',
    );
    setSelected(null);
  }
  function closeModal() {
    setModal(null);
    setImportError('');
    setError('');
    importSequence.current++;
  }
  async function readFile(file?: File) {
    if (!file) return;
    const sequence = ++importSequence.current;
    setImportBusy(true);
    setImportError('');
    setImported(null);
    setImportName(file.name);
    try {
      if (file.size > MAX_FILE_BYTES) throw new Error('حجم الملف الأقصى 5 ميغابايت.');
      const parsed = parseImport(await file.text());
      if (sequence === importSequence.current) setImported(parsed);
    } catch (e) {
      if (sequence === importSequence.current) setImportError(message(e));
    } finally {
      if (sequence === importSequence.current) setImportBusy(false);
    }
  }
  function importData() {
    if (!imported || !project) return;
    try {
      commit(mergeImport(project, imported), `تم استيراد ${imported.places.length} عنصر`);
      setQuery('');
      setCategory('all');
      setLayerFilter('all');
      setTab('items');
      setSelected(null);
      setImported(null);
      closeModal();
    } catch (e) {
      setImportError(message(e));
    }
  }
  function addLayer(e: FormEvent) {
    e.preventDefault();
    if (!project) return;
    try {
      const layer: Layer = {
        id: id(),
        name: newLayerName.trim(),
        kind: newLayerKind,
        color: newLayerColor,
        visible: true,
      };
      commit({ ...project, layers: [...project.layers, layer] }, 'تمت إضافة الطبقة');
      setLayerFilter(layer.id);
      setNewLayerName('');
      closeModal();
    } catch (e) {
      setError(message(e));
    }
  }
  function exportData(full: boolean) {
    if (!project) return;
    downloadJSON(
      full ? project : toGeoJSON(project),
      `damascus-atlas-${new Date().toISOString().slice(0, 10)}.${full ? 'json' : 'geojson'}`,
    );
    setToast('تم تجهيز ملف التصدير');
  }

  return (
    <div className={`app ${busy ? 'is-editing' : ''}`}>
      <header className="header">
        <a
          className="brand"
          href="#"
          onClick={(e) => {
            e.preventDefault();
            if (!busy) mapRef.current?.focus();
          }}
          aria-label="أطلس دمشق — العودة إلى دمشق"
        >
          <span className="brand-mark">
            <MapIcon size={25} strokeWidth={1.5} />
            <i />
          </span>
          <span>
            <strong>
              أطلس <em>دمشق</em>
            </strong>
            <small>DAMASCUS ATLAS</small>
          </span>
        </a>
        <div className="workspace-name">
          <span className="header-divider" />
          <FolderOpen size={17} />
          <span>مساحة العمل</span>
          <ChevronLeft size={13} />
          <b>دمشق، سوريا</b>
        </div>
        <div className="header-actions">
          <span className={`save-indicator ${saveStatus === 'error' ? 'failed' : ''}`} role="status">
            {readOnly ? (
              <LockKeyhole size={15} />
            ) : saveStatus === 'saving' || saveStatus === 'loading' ? (
              <LoaderCircle size={15} className="spin" />
            ) : (
              <span className="live-dot" />
            )}
            {readOnly
              ? 'للقراءة فقط'
              : saveStatus === 'saved'
                ? 'محفوظ على جهازك'
                : saveStatus === 'error'
                  ? 'تعذّر الحفظ'
                  : 'جارٍ الحفظ'}
          </span>
          <button
            className="button subtle"
            disabled={!canEdit || busy}
            onClick={() => {
              setImported(null);
              setImportName('');
              setImportBusy(false);
              setModal('import');
            }}
            aria-label="استيراد ملف"
          >
            <ArrowUpFromLine size={17} />
            <span>استيراد</span>
          </button>
          <button
            className="button primary export-button"
            disabled={!project}
            onClick={() => setModal('export')}
            aria-label="تصدير المشروع"
          >
            <ArrowDownToLine size={17} />
            <span>تصدير</span>
          </button>
        </div>
      </header>

      <main className="workspace">
        <nav className="rail" aria-label="التنقل">
          <button
            className="rail-btn active"
            aria-label="الخريطة"
            onClick={() => {
              setMobilePanel(false);
              if (!busy) mapRef.current?.focus();
            }}
          >
            <MapIcon size={21} />
            <span>الخريطة</span>
          </button>
          <button
            className="rail-btn"
            aria-label="الطبقات"
            onClick={() => {
              setTab('layers');
              setMobilePanel(true);
            }}
          >
            <Layers size={21} />
            <span>الطبقات</span>
          </button>
          <div className="rail-bottom">
            <button className="rail-btn" aria-label="دليل الاستخدام" onClick={() => setModal('help')}>
              <CircleHelp size={21} />
              <span>الدليل</span>
            </button>
            <span className="local-avatar" title="مساحة عمل محلية">
              <HardDrive size={19} />
            </span>
          </div>
        </nav>

        <aside className={`sidebar ${mobilePanel ? 'mobile-open' : ''}`} aria-label="لوحة المشروع">
          <button
            className="mobile-close icon-btn"
            onClick={() => setMobilePanel(false)}
            aria-label="إخفاء اللوحة"
          >
            <PanelRightClose size={19} />
          </button>
          {draft ? (
            <form className="editor" onSubmit={saveDraft}>
              <div className="section-eyebrow">{draft.existingId ? 'تعديل العنصر' : 'إضافة إلى الخريطة'}</div>
              <div className="panel-title">
                <h1>{draft.geometry.type === 'Polygon' ? 'تفاصيل المنطقة' : 'تفاصيل الموقع'}</h1>
                <button className="icon-btn" type="button" onClick={cancel} aria-label="إلغاء التعديل">
                  <X size={19} />
                </button>
              </div>
              <p className="muted editor-hint">
                {draft.geometry.type === 'Polygon'
                  ? 'اسحب الرؤوس على الخريطة لضبط الحدود.'
                  : 'اسحب النقطة على الخريطة لضبط موقعها.'}
              </p>
              <label>
                الاسم <span className="required">*</span>
                <input
                  autoFocus
                  required
                  maxLength={100}
                  value={draft.name}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  placeholder={draft.geometry.type === 'Polygon' ? 'اسم المنطقة' : 'اسم الموقع'}
                />
              </label>
              <div className="field-row">
                <label>
                  الطبقة
                  <select
                    value={draft.layerId}
                    onChange={(e) => setDraft({ ...draft, layerId: e.target.value })}
                  >
                    {project?.layers
                      .filter((l) => l.kind === draft.geometry.type)
                      .map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.name}
                        </option>
                      ))}
                  </select>
                </label>
                <label>
                  التصنيف
                  <select
                    value={draft.category}
                    onChange={(e) => setDraft({ ...draft, category: e.target.value })}
                  >
                    {categories.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </label>
              </div>
              <fieldset>
                <legend>اللون على الخريطة</legend>
                <Swatches value={draft.color} onChange={(color) => setDraft({ ...draft, color })} />
              </fieldset>
              <label>
                مصدر البيانات
                <input
                  maxLength={200}
                  value={draft.source}
                  onChange={(e) => setDraft({ ...draft, source: e.target.value })}
                  placeholder="مثلاً: معاينة ميدانية"
                />
              </label>
              <label>
                ملاحظات <small>اختياري</small>
                <textarea
                  maxLength={2000}
                  rows={3}
                  value={draft.notes}
                  onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
                  placeholder="أضف التفاصيل التي تحتاجها…"
                />
              </label>
              <div className="soft-note">
                <ShieldCheck size={17} />
                <span>الرسم طبقة خاصة بمشروعك، ولا يغيّر خريطة OSM.</span>
              </div>
              {error && (
                <p className="inline-error" role="alert">
                  {error}
                </p>
              )}
              <div className="editor-actions">
                <button className="button primary" type="submit">
                  <Check size={18} />
                  حفظ العنصر
                </button>
                <button type="button" className="button subtle" onClick={cancel}>
                  إلغاء
                </button>
              </div>
              <button type="button" className="mobile-only text-button" onClick={() => setMobilePanel(false)}>
                إخفاء اللوحة لضبط الرسم
              </button>
            </form>
          ) : (
            <>
              <div className="sidebar-heading">
                <div className="section-eyebrow">مساحة عمل جغرافية</div>
                <div className="panel-title">
                  <h1>خريطتك، بتفاصيلك.</h1>
                  <span className="small-badge">محلي</span>
                </div>
                <p>نظّم مناطقك ومواقعك في مكان واحد.</p>
              </div>
              <div className="search-box">
                <Search size={17} />
                <input
                  aria-label="البحث في بيانات المشروع"
                  placeholder="ابحث في مناطقك ومواقعك…"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setTab('items');
                    setLimit(60);
                  }}
                />
                <button
                  className={`icon-btn ${showFilters ? 'accent' : ''}`}
                  aria-label="إظهار الفلاتر"
                  aria-expanded={showFilters}
                  onClick={() => setShowFilters(!showFilters)}
                >
                  <SlidersHorizontal size={17} />
                </button>
              </div>
              {showFilters && (
                <div className="filters">
                  <label>
                    التصنيف
                    <select value={category} onChange={(e) => setCategory(e.target.value)}>
                      <option value="all">كل التصنيفات</option>
                      {categories.map((c) => (
                        <option key={c}>{c}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    الطبقة
                    <select value={layerFilter} onChange={(e) => setLayerFilter(e.target.value)}>
                      <option value="all">كل الطبقات</option>
                      {project?.layers.map((l) => (
                        <option value={l.id} key={l.id}>
                          {l.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    className="text-button"
                    onClick={() => {
                      setCategory('all');
                      setLayerFilter('all');
                      setQuery('');
                    }}
                  >
                    مسح الفلاتر
                  </button>
                </div>
              )}
              <div className="panel-tabs" role="tablist" aria-label="عرض بيانات المشروع">
                <button role="tab" aria-selected={tab === 'layers'} onClick={() => setTab('layers')}>
                  الطبقات <span>{project?.layers.length ?? 0}</span>
                </button>
                <button role="tab" aria-selected={tab === 'items'} onClick={() => setTab('items')}>
                  العناصر <span>{project?.places.length ?? 0}</span>
                </button>
              </div>
              <div className="sidebar-content">
                {tab === 'layers' ? (
                  <>
                    <div className="list-heading">
                      <span>طبقات المشروع</span>
                      <button
                        className="text-button"
                        disabled={!canEdit || busy}
                        onClick={() => setModal('layer')}
                      >
                        <Plus size={15} />
                        طبقة جديدة
                      </button>
                    </div>
                    <div className="layers-list">
                      {project?.layers.map((layer) => (
                        <div
                          className={`layer-card ${!layer.visible ? 'layer-hidden' : ''} ${layerFilter === layer.id ? 'selected-layer' : ''}`}
                          key={layer.id}
                        >
                          <button
                            className="layer-select"
                            onClick={() => {
                              setLayerFilter(layerFilter === layer.id ? 'all' : layer.id);
                              setSelected(null);
                            }}
                            aria-pressed={layerFilter === layer.id}
                          >
                            <span
                              className="layer-icon"
                              style={{ color: layer.color, backgroundColor: layer.color + '16' }}
                            >
                              {layer.kind === 'Polygon' ? (
                                <SquareDashedMousePointer size={20} />
                              ) : (
                                <MapPin size={20} />
                              )}
                            </span>
                            <span>
                              <b>{layer.name}</b>
                              <small>
                                {project.places
                                  .filter((p) => p.layerId === layer.id)
                                  .length.toLocaleString('ar-SY')}{' '}
                                عنصر · {layer.kind === 'Polygon' ? 'مضلعات' : 'نقاط'}
                              </small>
                            </span>
                          </button>
                          <button
                            className="icon-btn"
                            disabled={!canEdit || busy}
                            aria-label={`${layer.visible ? 'إخفاء' : 'إظهار'} طبقة ${layer.name}`}
                            aria-pressed={layer.visible}
                            onClick={() =>
                              commit({
                                ...project,
                                layers: project.layers.map((l) =>
                                  l.id === layer.id ? { ...l, visible: !l.visible } : l,
                                ),
                              })
                            }
                          >
                            {layer.visible ? <Eye size={17} /> : <EyeOff size={17} />}
                          </button>
                        </div>
                      ))}
                    </div>
                    {layerFilter !== 'all' && (
                      <button className="text-button reset-filter" onClick={() => setLayerFilter('all')}>
                        عرض جميع الطبقات
                      </button>
                    )}
                    {!project?.places.length && (
                      <div className="empty-state">
                        <div className="empty-illustration">
                          <Layers size={38} strokeWidth={1} />
                          <span>
                            <Plus size={13} />
                          </span>
                        </div>
                        <h2>مساحة لكل فكرة</h2>
                        <p>
                          ابدأ بمنطقة أو موقع.
                          <br />
                          كل ما تضيفه سيظهر هنا.
                        </p>
                        <button
                          className="button outline"
                          disabled={!ready || !canEdit || busy}
                          onClick={() => start('Polygon')}
                        >
                          <Plus size={16} />
                          ارسم أول منطقة
                        </button>
                      </div>
                    )}
                    <div className="base-layer">
                      <MapIcon size={19} />
                      <div>
                        <b>خريطة الأساس</b>
                        <small>بيانات OpenStreetMap</small>
                      </div>
                      <LockKeyhole size={14} />
                    </div>
                  </>
                ) : (
                  <>
                    <div className="list-heading">
                      <span>{filtered.length.toLocaleString('ar-SY')} عنصر</span>
                      <button
                        className="text-button"
                        disabled={!ready || busy || !visible.length}
                        onClick={() => mapRef.current?.fit()}
                      >
                        <Maximize size={14} />
                        عرض الكل
                      </button>
                    </div>
                    {!filtered.length && (
                      <div className="empty-state compact">
                        <Search size={32} strokeWidth={1} />
                        <h2>{project?.places.length ? 'لا توجد نتائج' : 'الخريطة بانتظار إضافتك'}</h2>
                        <p>
                          {project?.places.length
                            ? 'جرّب اسماً آخر أو غيّر الفلاتر.'
                            : 'ارسم منطقة أو أضف موقعاً من أدوات الخريطة.'}
                        </p>
                      </div>
                    )}
                    <div className="items-list">
                      {filtered.slice(0, limit).map((p) => (
                        <button
                          key={p.id}
                          disabled={busy}
                          className={`item-card ${selected === p.id ? 'selected' : ''}`}
                          onClick={() => choose(p)}
                        >
                          <span className="item-symbol" style={{ color: p.color }}>
                            {p.geometry.type === 'Polygon' ? (
                              <SquareDashedMousePointer size={20} />
                            ) : (
                              <MapPin size={20} />
                            )}
                          </span>
                          <span>
                            <b>{p.name}</b>
                            <small>
                              {p.category} · {project?.layers.find((l) => l.id === p.layerId)?.name}
                              {!project?.layers.find((l) => l.id === p.layerId)?.visible ? ' · مخفية' : ''}
                            </small>
                          </span>
                          <ChevronLeft size={15} />
                        </button>
                      ))}
                    </div>
                    {filtered.length > limit && (
                      <button className="text-button" onClick={() => setLimit(limit + 60)}>
                        عرض المزيد
                      </button>
                    )}
                  </>
                )}
              </div>
              {active && (
                <section className="detail-card" aria-label="تفاصيل العنصر المحدد">
                  <div className="detail-heading">
                    <span style={{ color: active.color }}>
                      {active.geometry.type === 'Polygon' ? (
                        <SquareDashedMousePointer size={19} />
                      ) : (
                        <MapPin size={19} />
                      )}
                    </span>
                    <h2>{active.name}</h2>
                    <button
                      className="icon-btn"
                      aria-label="إغلاق تفاصيل العنصر"
                      onClick={() => setSelected(null)}
                    >
                      <X size={16} />
                    </button>
                  </div>
                  <span className="category-badge">{active.category}</span>
                  <p className="geometry-label" dir={active.geometry.type === 'Point' ? 'ltr' : 'rtl'}>
                    {geometryLabel(active.geometry)}
                  </p>
                  {active.notes && <p className="detail-notes">{active.notes}</p>}
                  {active.source && <p className="muted">المصدر: {active.source}</p>}
                  <div className="detail-actions">
                    <button
                      className="button outline"
                      disabled={!canEdit || !ready || busy}
                      onClick={() => start(active.geometry.type, active)}
                    >
                      <Pencil size={15} />
                      تعديل
                    </button>
                    <button
                      className="icon-btn danger"
                      aria-label="حذف العنصر المحدد"
                      disabled={!canEdit || busy}
                      onClick={remove}
                    >
                      <Trash2 size={17} />
                    </button>
                  </div>
                </section>
              )}
              <div className="sidebar-footer">
                <HardDrive size={16} />
                <span>بياناتك محفوظة في هذا المتصفح</span>
                <button
                  className="icon-btn"
                  aria-label="معلومات الحفظ المحلي"
                  onClick={() => setModal('help')}
                >
                  <CircleHelp size={15} />
                </button>
              </div>
            </>
          )}
        </aside>

        <section className="map-area" aria-label="مساحة الخريطة">
          <MapCanvas
            ref={mapRef}
            places={visible}
            selected={selected}
            editing={draft?.existingId ?? null}
            busy={busy}
            onSelect={(selectedId) => {
              const place = project?.places.find((p) => p.id === selectedId);
              if (place) {
                choose(place);
                setMobilePanel(true);
              }
            }}
            onCreated={created}
            onReady={setReady}
            onPosition={setPosition}
          />
          <div className="map-topbar">
            <div className="map-location">
              <span className="location-dot" />
              <strong>دمشق</strong>
              <span>سوريا</span>
            </div>
            <div className="drawing-tools" role="toolbar" aria-label="أدوات الخريطة">
              <button
                className={!busy ? 'tool active' : 'tool'}
                aria-label="أداة التصفح"
                onClick={() => {
                  if (busy) cancel();
                }}
              >
                <MousePointer2 size={18} />
                <span>تصفّح</span>
              </button>
              <span className="tool-divider" />
              <button
                className={`tool ${drawing === 'Polygon' ? 'active' : ''}`}
                disabled={!ready || !canEdit || busy}
                onClick={() => start('Polygon')}
              >
                <SquareDashedMousePointer size={18} />
                <span>ارسم منطقة</span>
              </button>
              <button
                className={`tool ${drawing === 'Point' ? 'active' : ''}`}
                disabled={!ready || !canEdit || busy}
                onClick={() => start('Point')}
              >
                <MapPin size={18} />
                <span>أضف موقعاً</span>
              </button>
            </div>
          </div>
          <div className="map-secondary-tools">
            <button
              className="map-square"
              disabled={!ready || busy}
              aria-label="العودة إلى دمشق"
              onClick={() => mapRef.current?.focus()}
            >
              <Crosshair size={20} />
            </button>
            <button
              className="map-square"
              disabled={!previous || !canEdit || busy}
              aria-label="التراجع عن آخر تغيير"
              onClick={undo}
            >
              <Undo2 size={20} />
            </button>
          </div>
          {drawing && (
            <div className="draw-instruction" role="status">
              <span className="live-dot" />
              <div>
                <b>{drawing === 'Polygon' ? 'ارسم حدود منطقتك' : 'حدّد موقع النقطة'}</b>
                <span>
                  {drawing === 'Polygon'
                    ? 'اضغط لإضافة الرؤوس، ثم اضغط نقطة البداية لإغلاق المنطقة.'
                    : 'اضغط المكان المطلوب على الخريطة، ثم أدخل تفاصيله.'}
                </span>
              </div>
              <button className="button subtle" onClick={cancel}>
                إلغاء
              </button>
            </div>
          )}
          {!busy && !project?.places.length && ready && !fatal && (
            <div className="welcome-card">
              <span className="welcome-label">
                <span className="live-dot" />
                من هنا تبدأ خريطتك
              </span>
              <h2>
                دمشق،
                <br />
                <em>كما تراها أنت.</em>
              </h2>
              <p>
                ارسم مناطقك، حدّد مواقعك،
                <br />
                واجمع التفاصيل التي تهمّك.
              </p>
              <button className="welcome-cta" disabled={!canEdit} onClick={() => start('Polygon')}>
                أضف أول منطقة <ArrowUpLeft size={19} />
              </button>
              <div className="welcome-rule" />
              <small>بياناتك لك. وخريطة الأساس للجميع.</small>
            </div>
          )}
          {!busy && Boolean(project?.places.length) && (
            <div className="map-summary">
              <span>
                <i style={{ background: COLORS[0] }} />
                {project?.places
                  .filter((p) => p.geometry.type === 'Polygon')
                  .length.toLocaleString('ar-SY')}{' '}
                منطقة
              </span>
              <span>
                <i style={{ background: COLORS[1] }} />
                {project?.places
                  .filter((p) => p.geometry.type === 'Point')
                  .length.toLocaleString('ar-SY')}{' '}
                موقع
              </span>
              <span className="muted">{visible.length.toLocaleString('ar-SY')} ظاهر</span>
            </div>
          )}
          {draft && !mobilePanel && (
            <button className="mobile-editor-button button primary" onClick={() => setMobilePanel(true)}>
              <Pencil size={17} />
              تفاصيل العنصر وحفظه
            </button>
          )}
          <button className="mobile-panel-button button" onClick={() => setMobilePanel(!mobilePanel)}>
            <Layers size={18} />
            {draft ? 'تفاصيل العنصر' : 'الطبقات والعناصر'}
            <span>{project?.places.length ?? 0}</span>
          </button>
          {toast && (
            <div className="toast" role="status">
              <Check size={17} />
              <span>{toast}</span>
              <button className="icon-btn" aria-label="إغلاق الإشعار" onClick={() => setToast('')}>
                <X size={15} />
              </button>
            </div>
          )}
        </section>
      </main>
      <footer className="statusbar">
        <span>
          <span className="live-dot" />
          مساحة عمل محلية <i />
          {project?.places.length.toLocaleString('ar-SY') ?? '٠'} عنصر
        </span>
        <span className="status-tip">
          {busy ? 'التعديلات قيد العمل — احفظ العنصر عند الانتهاء' : 'اسحب للتحريك · قرّب لاستكشاف التفاصيل'}
        </span>
        <bdi>
          {position}
          <span className="coordinate-system">WGS 84</span>
        </bdi>
      </footer>

      {fatal && (
        <div className="blocking-error" role="alert">
          <h2>تعذّر فتح مساحة العمل</h2>
          <p>{fatal}</p>
          <button className="button primary" onClick={() => location.reload()}>
            إعادة المحاولة
          </button>
        </div>
      )}
      {(readOnly || saveStatus === 'error') && !fatal && (
        <div className="storage-warning" role="alert">
          <strong>{readOnly ? 'هذه النافذة للقراءة فقط' : 'لم يتم حفظ آخر التغييرات'}</strong>
          <p>
            {readOnly
              ? 'أغلق نافذة التحرير الأخرى ثم أعد تحميل هذه الصفحة. يلزم متصفح يدعم Web Locks للتحرير الآمن.'
              : `صدّر نسخة احتياطية قبل إغلاق الصفحة. ${saveError}`}
          </p>
          <button
            className="button outline"
            onClick={() => (readOnly ? location.reload() : setRetry((r) => r + 1))}
          >
            {readOnly ? 'إعادة التحميل' : 'إعادة محاولة الحفظ'}
          </button>
        </div>
      )}

      {modal === 'help' && (
        <Dialog title="أهلاً بك في أطلس دمشق" onClose={closeModal}>
          <p className="dialog-lead">مساحة بسيطة لتحويل معرفتك بالمكان إلى خريطة.</p>
          <ol className="guide-list">
            <li>
              <b>ارسم أو أضف موقعاً</b>
              <p>اختر الأداة من أعلى الخريطة. لإغلاق المنطقة اضغط أول رأس رسمته.</p>
            </li>
            <li>
              <b>أضف التفاصيل واحفظ</b>
              <p>سمِّ العنصر، اختر طبقته وتصنيفه. لتعديل شكله اختره ثم اضغط «تعديل».</p>
            </li>
            <li>
              <b>نظّم واحتفظ بنسخة</b>
              <p>ابحث في بياناتك، وأظهر الطبقات أو أخفها. استخدم «تصدير» لنسخة كاملة قابلة للاستعادة.</p>
            </li>
          </ol>
          <div className="help-note">
            <HardDrive size={21} />
            <div>
              <b>حفظ محلي، وليس حساباً سحابياً</b>
              <p>
                البيانات تخص هذا المتصفح وهذا العنوان. مسح بيانات الموقع أو تغيير الجهاز قد يفقدها. احتفظ بملف
                نسخة احتياطية خارج المتصفح. الخريطة تحتاج إنترنت؛ لا توجد مزامنة أو عمل كامل دون اتصال.
              </p>
            </div>
          </div>
          <p className="muted">
            الخريطة من OSM عبر OpenFreeMap. رسوماتك لا تمثل حدوداً رسمية تلقائياً، وإخفاء الطبقة لا يحميها
            بكلمة مرور. لا تُرسل بيانات مشروعك لخادم؛ مصدر الخريطة يتلقى طلبات الأجزاء المعروضة.
          </p>
          <button className="button primary full-width" onClick={closeModal}>
            فهمت، لنبدأ
          </button>
        </Dialog>
      )}
      {modal === 'export' && (
        <Dialog title="خذ خريطتك معك" onClose={closeModal}>
          <p className="dialog-lead">التصدير يشمل كل العناصر، حتى الطبقات المخفية.</p>
          <button className="export-option" onClick={() => exportData(true)}>
            <span className="export-icon">
              <Download size={22} />
            </span>
            <span>
              <b>
                نسخة احتياطية كاملة <em>موصى بها</em>
              </b>
              <small>العناصر، الطبقات والألوان · JSON</small>
            </span>
            <ArrowDownToLine size={18} />
          </button>
          <button className="export-option" onClick={() => exportData(false)}>
            <span className="export-icon">
              <FileJson size={22} />
            </span>
            <span>
              <b>تصدير GeoJSON</b>
              <small>الأشكال وبياناتها للاستخدام في QGIS وأدوات أخرى</small>
            </span>
            <ArrowDownToLine size={18} />
          </button>
          <div className="soft-note">
            <ShieldCheck size={18} />
            <span>احتفظ بالنسخة الاحتياطية في مجلد آمن على جهازك.</span>
          </div>
        </Dialog>
      )}
      {modal === 'import' && (
        <Dialog title="أضف بياناتك إلى الخريطة" onClose={closeModal}>
          <p className="dialog-lead">
            استورد نسخة مشروع أو ملف GeoJSON. ستُضاف البيانات كطبقات جديدة دون استبدال الموجود.
          </p>
          <label className="upload-zone">
            <ArrowUpFromLine size={30} />
            <b>اختر ملفاً من جهازك</b>
            <span>JSON أو GeoJSON · حتى 5 MB</span>
            <input
              aria-label="اختيار ملف الاستيراد"
              type="file"
              accept=".json,.geojson,application/json,application/geo+json"
              onChange={(e) => void readFile(e.target.files?.[0])}
            />
          </label>
          {importBusy && <p role="status">جارٍ فحص الملف…</p>}
          {imported && (
            <div className="import-preview">
              <Check size={19} />
              <div>
                <b>{importName}</b>
                <p>
                  {imported.places.length} عنصر · {imported.layers.length} طبقة
                </p>
              </div>
            </div>
          )}
          {importError && (
            <p className="inline-error" role="alert">
              {importError}
            </p>
          )}
          <p className="muted">
            يدعم نقاطاً ومضلعات بدون فتحات، بإحداثيات WGS84. استيراد الملف نفسه مرتين ينشئ نسخاً جديدة؛ يمكن
            التراجع عن آخر استيراد.
          </p>
          <button
            className="button primary full-width"
            disabled={!imported || importBusy}
            onClick={importData}
          >
            <Plus size={17} />
            إضافة البيانات إلى المشروع
          </button>
        </Dialog>
      )}
      {modal === 'layer' && (
        <Dialog title="طبقة جديدة" onClose={closeModal}>
          <form onSubmit={addLayer}>
            <label>
              اسم الطبقة
              <input
                required
                maxLength={60}
                value={newLayerName}
                onChange={(e) => setNewLayerName(e.target.value)}
                placeholder="مثلاً: مناطق العمل"
              />
            </label>
            <label>
              نوع العناصر
              <select value={newLayerKind} onChange={(e) => setNewLayerKind(e.target.value as Kind)}>
                <option value="Polygon">مناطق — مضلعات</option>
                <option value="Point">مواقع — نقاط</option>
              </select>
            </label>
            <fieldset>
              <legend>اللون الافتراضي</legend>
              <Swatches value={newLayerColor} onChange={setNewLayerColor} />
            </fieldset>
            {error && (
              <p className="inline-error" role="alert">
                {error}
              </p>
            )}
            <button className="button primary full-width" type="submit">
              <Plus size={17} />
              إنشاء الطبقة
            </button>
          </form>
        </Dialog>
      )}
    </div>
  );
}
