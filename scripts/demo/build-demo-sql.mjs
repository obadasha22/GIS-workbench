// Builds the demo data for the pilot as two SQL files: seed (one transaction) and remove.
// Every demo record is fictional and labelled "تجريبي" / "demo"; demo users have ids that start
// with "demo-", and demo uuids start with 00000000-0000-4000-8000-, so removal is exact.
//
// Usage: node scripts/demo/build-demo-sql.mjs <photos.json> <out dir>
// photos.json comes from prepare-photos.mjs: { theme: [{ file, bytes, width, height, ... }] }.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { foldName } from "../../packages/shared/src/search.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const [photosFile, outDir] = process.argv.slice(2);
mkdirSync(outDir, { recursive: true });
const fixture = (name) =>
  JSON.parse(readFileSync(path.join(root, "packages/shared/fixtures", `${name}.json`), "utf8"));
const photos = JSON.parse(readFileSync(photosFile, "utf8"));

const UUID = "00000000-0000-4000-8000-";
const id = (n) => `${UUID}${String(n).padStart(12, "0")}`;
const TODAY = "2026-11-06";
const UNTIL = "2027-02-03";
const NOW = "2026-11-06T09:00:00Z";

// Sample users map to demo users. No demo admin or supervisor: an extra active admin would make
// real admin invitations wait for an approval nobody could give.
const USER = {
  "sample-admin-1": "demo-editor-1",
  "sample-supervisor-1": "demo-editor-1",
  "sample-editor-1": "demo-editor-1",
  "sample-observer-1": "demo-editor-1",
  "sample-agent-1": "demo-agent-1",
  "sample-member-1": "demo-client-1",
  "sample-pending-1": "demo-pending-1",
};
const who = (u) => (u == null ? null : (USER[u] ?? u));

const DEMO_USERS = [
  ["demo-editor-1", "editor", "active", "محرر تجريبي 1", null, null],
  ["demo-agent-1", "agent", "active", "وكيل تجريبي 1", "+963110000001", id(801)],
  ["demo-client-1", "member", "active", "عميل تجريبي 1", "+963110000021", null],
  ["demo-client-2", "member", "active", "عميل تجريبي 2", "+963110000022", null],
  ["demo-client-3", "member", "active", "عميل تجريبي 3", "+963110000023", null],
  ["demo-pending-1", null, "pending", "طالب انضمام تجريبي 1", "+963110000099", null],
  ["demo-pending-2", null, "pending", "طالب انضمام تجريبي 2", "+963110000098", null],
];

// SQL literals. Values are ours (no user input), but quoting is still strict.
const q = (v) => {
  if (v === null || v === undefined) return "NULL";
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : "NULL";
  if (typeof v === "boolean") return v ? "true" : "false";
  if (Array.isArray(v)) return v.length ? `ARRAY[${v.map(q).join(", ")}]::text[]` : "'{}'::text[]";
  if (typeof v === "object") return `${q(JSON.stringify(v))}::jsonb`;
  return `'${String(v).replace(/'/g, "''")}'`;
};
const geo = (g) => (g ? `ST_SetSRID(ST_GeomFromGeoJSON(${q(JSON.stringify(g))}), 4326)` : "NULL");
const rows = [];
const insert = (table, values, raw = {}) => {
  const cols = [...Object.keys(values), ...Object.keys(raw)];
  const vals = [...Object.values(values).map(q), ...Object.values(raw)];
  rows.push(`INSERT INTO ${table} (${cols.join(", ")})\nVALUES (${vals.join(", ")});`);
};
const point = (lng, lat) => ({ type: "Point", coordinates: [lng, lat] });
const box = (lng, lat, dx, dy) => ({
  type: "Polygon",
  coordinates: [
    [
      [lng, lat],
      [lng + dx, lat],
      [lng + dx, lat + dy],
      [lng, lat + dy],
      [lng, lat],
    ],
  ],
});

// --- People -------------------------------------------------------------------------------
const people = fixture("people");
// Agencies name their creator, so users come first; the agent joins the agency after.
for (const [uid, role, status, name, phone] of DEMO_USERS)
  insert("realestate.users", {
    id: uid,
    role,
    status,
    email: `${uid}@example.org`,
    display_name: name,
    phone,
    agent_verified: role === "agent",
  });
for (const a of people.agencies)
  insert("realestate.agencies", {
    id: a.id,
    name_ar: "مكتب عقاري تجريبي 1",
    name_en: "Demo agency 1",
    license_no: "DEMO-LIC-1",
    phone: a.phone,
    verified: a.verified,
    created_by: "demo-editor-1",
    updated_by: "demo-editor-1",
  });
rows.push(`UPDATE realestate.users SET agency_id = ${q(id(801))} WHERE id = 'demo-agent-1';`);

const requests = [
  {
    id: id(951),
    user_id: "demo-pending-1",
    kind: "agent",
    reason: "طلب تجريبي: وكيل يريد عرض عقارات تجارية على المنصة.",
    agency_name: "مكتب عقاري تجريبي 2",
    license_no: "DEMO-LIC-2",
    phone: "+963110000099",
  },
  {
    id: id(952),
    user_id: "demo-pending-2",
    kind: "member",
    reason: "طلب تجريبي: أبحث عن شقة للإيجار في دمشق.",
    agency_name: null,
    license_no: null,
    phone: "+963110000098",
  },
];
for (const r of requests)
  insert("realestate.access_requests", {
    ...r,
    email: `${r.user_id}@example.org`,
    display_name: DEMO_USERS.find((u) => u[0] === r.user_id)[3],
    status: "pending",
    version: 1,
    created_at: NOW,
    updated_at: NOW,
  });

// --- Land: parcels, units, owners, rights, project -----------------------------------------
for (const p of fixture("parcels").parcels)
  insert(
    "realestate.parcels",
    {
      id: p.id,
      status: p.status,
      cadastral_zone: p.cadastralZone,
      parcel_number: p.parcelNumber,
      area_declared_m2: p.areaDeclaredM2,
      approximate: p.approximate,
      source: p.source,
      confidence: p.confidence,
      source_note: p.sourceNote,
      legal_class: p.legalClass,
      land_use: p.landUse,
      zoning: p.zoning,
      inside_master_plan: p.insideMasterPlan,
      max_floors: p.maxFloors,
      notes: p.notes,
      created_by: who(p.createdBy),
      updated_by: who(p.updatedBy),
    },
    { geometry: geo(p.geometry) },
  );
for (const u of fixture("building-units").units)
  insert(
    "realestate.building_units",
    {
      id: u.id,
      parcel_id: u.parcelId,
      building_source_id: u.buildingSourceId,
      subtype: u.subtype,
      floor: u.floor,
      unit_number: u.unitNumber,
      area_m2: u.areaM2,
      rooms: u.rooms,
      bathrooms: u.bathrooms,
      created_by: who(u.createdBy),
      updated_by: who(u.updatedBy),
    },
    { location: geo(u.location) },
  );
for (const p of fixture("parties").parties)
  insert("realestate.parties", {
    id: p.id,
    kind: p.kind,
    name_ar: p.name.ar,
    name_en: p.name.en,
    state_body: p.stateBody,
    registration_no: p.registrationNo,
    notes: p.notes,
    created_by: who(p.createdBy),
    updated_by: who(p.updatedBy),
  });
for (const r of fixture("rights").rights)
  insert("realestate.rights", {
    id: r.id,
    parcel_id: r.parcelId,
    unit_id: r.unitId,
    party_id: r.partyId,
    type: r.type,
    shares: r.shares,
    start_date: r.startDate,
    end_date: r.endDate,
    document_ref: r.documentRef,
    note: r.note,
    verified: r.verified,
    created_by: who(r.createdBy),
    updated_by: who(r.updatedBy),
  });
const projects = fixture("projects");
for (const p of projects.projects) {
  insert(
    "realestate.projects",
    {
      id: p.id,
      name_ar: p.name.ar,
      name_en: p.name.en,
      description_ar: p.description.ar,
      description_en: p.description.en,
      developer_name_ar: p.developerName?.ar ?? null,
      developer_name_en: p.developerName?.en ?? null,
      stage: p.stage,
      delivery_date: p.deliveryDate,
      units_total: p.unitsTotal,
      payment_plan_ar: p.paymentPlan?.ar ?? null,
      payment_plan_en: p.paymentPlan?.en ?? null,
      created_by: who(p.createdBy),
      updated_by: who(p.updatedBy),
    },
    { location: geo(p.location), footprint: geo(p.footprint) },
  );
  for (const parcelId of p.parcelIds)
    rows.push(`INSERT INTO realestate.project_parcels VALUES (${q(p.id)}, ${q(parcelId)});`);
}
for (const u of projects.projectUnits)
  insert("realestate.project_units", {
    id: u.id,
    project_id: u.projectId,
    label: u.label,
    subtype: u.subtype,
    floor: u.floor,
    area_m2: u.areaM2,
    rooms: u.rooms,
    price_amount: u.price?.amount ?? null,
    price_currency: u.price?.currency ?? null,
    availability: u.availability,
    building_source_id: u.buildingSourceId,
    created_by: who(u.createdBy),
    updated_by: who(u.updatedBy),
  });

// --- Listings ------------------------------------------------------------------------------
const listings = [];
const demoTitle = (t) => ({
  ar: t.ar.replace("(تجريبي)", "").trim() + " (تجريبي)",
  en: t.en.replace("(sample)", "").trim() + " (demo)",
});
for (const l of fixture("listings").listings)
  listings.push({
    ...l,
    title: demoTitle(l.title),
    authorId: who(l.authorId),
    createdBy: who(l.createdBy),
    updatedBy: who(l.updatedBy),
    contact:
      l.contact.name === "Sample agent 1" ? { ...l.contact, name: "وكيل تجريبي 1" } : l.contact,
    theme: l.subtype,
  });

const TEAM = { name: "فريق المنصة (تجريبي)", phone: "+963110000010", whatsapp: true };
const AGENT = { name: "وكيل تجريبي 1", phone: "+963110000001", whatsapp: true };
// One demo listing for every property type the fixtures lack: [n, category, subtype, deal,
// [lng, lat], area m², price USD (null = by offers), rooms, title ar, title en, text ar, text en,
// extra fields].
const EXTRA = [
  [
    1601,
    "residential",
    "studio",
    "rent",
    [36.2885, 33.5099],
    45,
    250,
    1,
    "استوديو مفروش في البرامكة",
    "Furnished studio in Baramkeh",
    "استوديو مفروش قرب الجامعة، مطبخ صغير وحمام.",
    "Furnished studio near the university, small kitchen and bathroom.",
    { rentPeriod: "month", amenities: ["furnished", "solar_power"] },
  ],
  [
    1602,
    "residential",
    "duplex",
    "sale",
    [36.2705, 33.4985],
    260,
    240000,
    5,
    "دوبلكس في كفرسوسة",
    "Duplex in Kafr Sousa",
    "دوبلكس بطابقين مع تراس واسع وموقف سيارة.",
    "Two-floor duplex with a wide terrace and parking.",
    { amenities: ["elevator", "parking", "balcony"], agent: true },
  ],
  [
    1603,
    "residential",
    "chalet",
    "rent",
    [36.1292, 33.7301],
    110,
    9000,
    3,
    "شاليه في بلودان",
    "Chalet in Bloudan",
    "شاليه صيفي مع حديقة وإطلالة جبلية.",
    "Summer chalet with a garden and a mountain view.",
    { rentPeriod: "year", amenities: ["garden", "furnished"] },
  ],
  [
    1604,
    "residential",
    "courtyard_house",
    "sale",
    [36.3121, 33.5115],
    320,
    450000,
    6,
    "بيت عربي في دمشق القديمة",
    "Courtyard house in Old Damascus",
    "بيت عربي تقليدي بأرض ديار وبحرة وليوان.",
    "Traditional courtyard house with a fountain and an iwan.",
    { titleDocument: "green_title", agent: true },
  ],
  [
    1605,
    "residential",
    "residential_building",
    "sale",
    [36.2954, 33.5352],
    900,
    1200000,
    null,
    "بناء سكني في ركن الدين",
    "Apartment building in Rukn al-Din",
    "بناء من أربعة طوابق، ثماني شقق مؤجرة.",
    "Four-floor building with eight rented flats.",
    { titleDocument: "green_title" },
  ],
  [
    1606,
    "commercial",
    "clinic",
    "rent",
    [36.2795, 33.5181],
    90,
    600,
    3,
    "عيادة في المالكي",
    "Clinic in Malki",
    "عيادة مجهزة بثلاث غرف وصالة انتظار.",
    "Equipped clinic with three rooms and a waiting area.",
    { rentPeriod: "month", amenities: ["elevator", "central_heating"] },
  ],
  [
    1607,
    "commercial",
    "commercial_building",
    "sale",
    [36.2985, 33.5128],
    1400,
    2100000,
    null,
    "بناء تجاري في الحريقة",
    "Commercial building in Hariqa",
    "بناء تجاري من خمسة طوابق في السوق.",
    "Five-floor commercial building in the market.",
    {},
  ],
  [
    1608,
    "commercial",
    "factory",
    "sale",
    [36.4988, 33.6012],
    3500,
    850000,
    null,
    "معمل في عدرا الصناعية",
    "Factory in Adra industrial city",
    "معمل بصالة إنتاج ومكاتب ومستودع.",
    "Factory with a production hall, offices and a store.",
    { amenities: ["generator", "water_well"] },
  ],
  [
    1609,
    "commercial",
    "hotel",
    "investment_hotel",
    [36.2932, 33.5109],
    2200,
    null,
    null,
    "فندق للاستثمار في المرجة",
    "Hotel to invest in Marjeh",
    "فندق من 40 غرفة يُطرح للاستثمار بالمناقصة.",
    "A 40-room hotel offered for investment by tender.",
    {},
  ],
  [
    1610,
    "commercial",
    "office",
    "rent",
    [36.2832, 33.5148],
    140,
    900,
    4,
    "مكتب في أبو رمانة",
    "Office in Abu Rummaneh",
    "مكتب بأربع غرف في بناء حديث مع مصعد.",
    "Four-room office in a modern building with a lift.",
    { rentPeriod: "month", amenities: ["elevator", "central_heating", "parking"], agent: true },
  ],
  [
    1611,
    "commercial",
    "showroom",
    "rent",
    [36.2421, 33.4962],
    300,
    2500,
    null,
    "صالة عرض على أوتوستراد المزة",
    "Showroom on the Mezzeh highway",
    "صالة عرض بواجهة زجاجية على الأوتوستراد.",
    "Glass-front showroom on the highway.",
    { rentPeriod: "month" },
  ],
  [
    1612,
    "commercial",
    "warehouse",
    "rent",
    [36.3612, 33.4778],
    800,
    1500,
    null,
    "مستودع في جرمانا",
    "Warehouse in Jaramana",
    "مستودع بسقف عالٍ ومدخل للشاحنات.",
    "High-ceiling warehouse with truck access.",
    { rentPeriod: "month" },
  ],
  [
    1613,
    "commercial",
    "workshop",
    "sale",
    [36.3335, 33.4871],
    180,
    65000,
    null,
    "ورشة في القدم",
    "Workshop in Qadam",
    "ورشة نجارة مع كهرباء صناعية.",
    "Carpentry workshop with industrial power.",
    { agent: true },
  ],
  [
    1614,
    "industrial",
    "industrial_facility",
    "sale",
    [36.5052, 33.6098],
    6000,
    1600000,
    null,
    "منشأة صناعية في عدرا",
    "Industrial facility in Adra",
    "منشأة بخطي إنتاج ومحطة كهرباء.",
    "Facility with two production lines and a power station.",
    {},
  ],
  [
    1615,
    "industrial",
    "industrial_land",
    "sale",
    [36.5131, 33.5961],
    10000,
    400000,
    null,
    "أرض صناعية في عدرا",
    "Industrial land in Adra",
    "أرض صناعية مفرزة على طريق رئيسي.",
    "Zoned industrial land on a main road.",
    { precision: "approximate", offer: "auction" },
  ],
  [
    1616,
    "land_agricultural",
    "farm",
    "sale",
    [36.4255, 33.5512],
    15000,
    320000,
    null,
    "مزرعة في الغوطة",
    "Farm in the Ghouta",
    "مزرعة مع بيت ريفي وبئر وأشجار مثمرة.",
    "Farm with a country house, a well and fruit trees.",
    { precision: "approximate", amenities: ["water_well"], agent: true },
  ],
  [
    1617,
    "land_agricultural",
    "industrial_plot",
    "sale",
    [36.1812, 33.3901],
    5000,
    150000,
    null,
    "مقسم صناعي في الكسوة",
    "Industrial plot in Kiswah",
    "مقسم في منطقة صناعية مخدّمة.",
    "Plot in a serviced industrial zone.",
    { precision: "approximate" },
  ],
  [
    1618,
    "land_agricultural",
    "orchard",
    "sale",
    [36.0795, 33.4385],
    8000,
    180000,
    null,
    "بستان زيتون في قطنا",
    "Olive orchard in Qatana",
    "بستان زيتون مثمر مع شبكة ري.",
    "Bearing olive orchard with irrigation.",
    { precision: "approximate", amenities: ["water_well"] },
  ],
  [
    1619,
    "mixed_use",
    "mixed_use_building",
    "sale",
    [36.3011, 33.4951],
    700,
    780000,
    null,
    "بناء تجاري سكني في الميدان",
    "Mixed building in Midan",
    "محلات في الأرضي وشقق في الطوابق العليا.",
    "Shops on the ground floor, flats above.",
    {},
  ],
  [
    1620,
    "mixed_use",
    "mixed_use_land",
    "partnership",
    [36.2192, 33.5311],
    2500,
    null,
    null,
    "أرض لمشروع مختلط في دمر",
    "Land for a mixed project in Dummar",
    "أرض للمشاركة مع مطوّر لبناء مختلط.",
    "Land for a partnership with a developer.",
    { precision: "approximate" },
  ],
  [
    1621,
    "projects_investment",
    "agricultural_project",
    "investment",
    [36.4521, 33.5355],
    20000,
    null,
    null,
    "مشروع بيوت بلاستيكية",
    "Greenhouse project",
    "فرصة استثمار زراعي ببيوت محمية.",
    "Investment in protected greenhouses.",
    { offer: "tender", years: 10 },
  ],
  [
    1622,
    "projects_investment",
    "commercial_project",
    "investment",
    [36.2655, 33.5021],
    4000,
    null,
    null,
    "مشروع مركز تجاري",
    "Shopping centre project",
    "فرصة استثمار في مركز تجاري قيد الإنشاء.",
    "Investment in a shopping centre under construction.",
    { offer: "tender", years: 15 },
  ],
  [
    1623,
    "projects_investment",
    "industrial_project",
    "investment",
    [36.5205, 33.6152],
    12000,
    null,
    null,
    "مشروع صناعي في عدرا",
    "Industrial project in Adra",
    "فرصة استثمار لإنشاء معمل جديد.",
    "Investment to build a new factory.",
    { offer: "tender", years: 20 },
  ],
  [
    1624,
    "projects_investment",
    "tourism_project",
    "investment",
    [36.1012, 33.7225],
    9000,
    null,
    null,
    "مشروع منتجع في الزبداني",
    "Resort project in Zabadani",
    "فرصة استثمار سياحي بمنتجع ومسبح.",
    "Tourism investment: a resort with a pool.",
    { offer: "tender", years: 25 },
  ],
  [
    1625,
    "tourism",
    "tourism_facility",
    "rent",
    [36.1352, 33.7258],
    600,
    3500,
    null,
    "مطعم في بلودان",
    "Restaurant in Bloudan",
    "مطعم صيفي بتراس وإطلالة.",
    "Summer restaurant with a terrace and a view.",
    { rentPeriod: "month" },
  ],
  [
    1626,
    "tourism",
    "tourism_land",
    "sale",
    [36.5422, 33.8408],
    7000,
    260000,
    null,
    "أرض سياحية قرب معلولا",
    "Tourism land near Maaloula",
    "أرض بإطلالة جبلية صالحة لمشروع سياحي.",
    "Land with a mountain view for a tourism project.",
    { precision: "approximate" },
  ],
  [
    1627,
    "residential",
    "apartment",
    "rent",
    [36.3512, 33.4889],
    95,
    300,
    2,
    "شقة للإيجار في جرمانا",
    "Flat for rent in Jaramana",
    "شقة غرفتين مع بلكون وطاقة شمسية.",
    "Two-room flat with a balcony and solar power.",
    {
      rentPeriod: "month",
      amenities: ["balcony", "solar_power"],
      agent: true,
      status: "in_review",
    },
  ],
  [
    1628,
    "residential",
    "villa",
    "sale",
    [36.2105, 33.5402],
    450,
    650000,
    6,
    "فيلا في قدسيا",
    "Villa in Qudsaya",
    "فيلا مع حديقة ومسبح ومولدة.",
    "Villa with a garden, a pool and a generator.",
    { amenities: ["garden", "generator", "parking"], status: "draft" },
  ],
];
for (const [
  n,
  category,
  subtype,
  deal,
  [lng, lat],
  area,
  usd,
  rooms,
  tAr,
  tEn,
  dAr,
  dEn,
  x,
] of EXTRA) {
  const agent = !!x.agent;
  const author = agent ? "demo-agent-1" : "demo-editor-1";
  const status = x.status ?? "active";
  const dealType = deal === "investment_hotel" ? "sale" : deal;
  const offer = deal === "investment_hotel" ? "tender" : (x.offer ?? "direct");
  listings.push({
    id: id(n),
    status,
    authorId: author,
    createdBy: author,
    updatedBy: author,
    category,
    subtype,
    dealType,
    title: demoTitle({ ar: tAr, en: tEn }),
    description: { ar: `إعلان تجريبي: ${dAr}`, en: `Demo listing: ${dEn}` },
    price: usd ? { amount: usd, currency: "USD" } : null,
    rentPeriod: x.rentPeriod ?? null,
    negotiable: !!usd,
    areaM2: area,
    rooms,
    bathrooms: rooms ? Math.max(1, Math.round(rooms / 2)) : null,
    floor: null,
    buildYear: null,
    titleDocument: x.titleDocument ?? null,
    amenities: x.amenities ?? [],
    parcelId: null,
    unitId: null,
    projectId: null,
    location: point(lng, lat),
    locationPrecision: x.precision ?? "exact",
    contact: agent ? AGENT : TEAM,
    agencyId: agent ? id(801) : null,
    validFrom: TODAY,
    validUntil: UNTIL,
    publishedAt: ["draft", "in_review"].includes(status) ? null : NOW,
    createdAt: NOW,
    updatedAt: NOW,
    offerMethod: offer,
    offerDeadline: offer === "direct" ? null : "2026-12-20T09:00:00Z",
    announcementRef: offer === "direct" ? null : `DEMO-${n}`,
    terms:
      offer === "direct"
        ? null
        : {
            ar: "شروط تجريبية: تأمين أولي 5٪ ودفتر شروط لدى الفريق.",
            en: "Demo terms: a 5% initial deposit; the terms booklet is with the team.",
          },
    investmentForm: null,
    investmentYears: x.years ?? null,
    availability: "available",
    ownerKind: offer === "direct" ? "private" : "state",
    ownerPartyId: null,
    theme: subtype,
  });
}

for (const l of listings) {
  const usd = l.price
    ? Math.round(l.rentPeriod === "year" ? l.price.amount / 12 : l.price.amount)
    : null;
  insert(
    "realestate.listings",
    {
      id: l.id,
      status: l.status,
      author_id: l.authorId,
      category: l.category,
      subtype: l.subtype,
      deal_type: l.dealType,
      title_ar: l.title.ar,
      title_en: l.title.en,
      description_ar: l.description.ar,
      description_en: l.description.en,
      price_amount: l.price?.amount ?? null,
      price_currency: l.price?.currency ?? null,
      price_usd: l.price?.currency === "USD" ? usd : null,
      rent_period: l.rentPeriod,
      negotiable: l.negotiable,
      area_m2: l.areaM2,
      rooms: l.rooms,
      bathrooms: l.bathrooms,
      floor: l.floor,
      build_year: l.buildYear,
      title_document: l.titleDocument,
      amenities: l.amenities,
      parcel_id: l.parcelId,
      unit_id: l.unitId,
      project_id: l.projectId,
      location_precision: l.locationPrecision,
      contact_name: l.contact.name,
      contact_phone: l.contact.phone,
      contact_whatsapp: l.contact.whatsapp,
      agency_id: l.agencyId,
      valid_from: l.validFrom,
      valid_until: l.validUntil,
      published_at: l.publishedAt,
      search_folded: foldName(
        [l.title.ar, l.title.en, l.description.ar, l.description.en].filter(Boolean).join(" "),
      ),
      created_by: l.createdBy,
      updated_by: l.updatedBy,
      created_at: l.createdAt,
      updated_at: l.updatedAt,
      offer_method: l.offerMethod,
      offer_deadline: l.offerDeadline,
      announcement_ref: l.announcementRef,
      terms_ar: l.terms?.ar ?? null,
      terms_en: l.terms?.en ?? null,
      investment_form: l.investmentForm,
      investment_years: l.investmentYears,
      availability: l.availability,
      owner_kind: l.ownerKind,
      owner_party_id: l.ownerPartyId,
    },
    { location: geo(l.location) },
  );
}

// --- Photos --------------------------------------------------------------------------------
// Two photos per listing from its theme (the cover first), one per parcel, two for the project.
const media = [];
let mediaN = 20001;
const credit = (label, p) => {
  if (!p.license || ["cc0", "pdm"].includes(p.license)) return label;
  const licence = `CC ${p.license.toUpperCase()} ${p.licenseVersion ?? ""}`.trim();
  return `${label} · ${p.creator ?? "Openverse"}, ${licence}`.slice(0, 200);
};
const used = {};
const take = (theme) => {
  const list = photos[theme] ?? [];
  if (!list.length) return null;
  const i = used[theme] ?? 0;
  used[theme] = i + 1;
  return list[i % list.length];
};
const addPhoto = (ownerType, ownerId, theme, position, by) => {
  const p = take(theme);
  if (!p) return;
  const mid = id(mediaN++);
  media.push({
    id: mid,
    owner_type: ownerType,
    owner_id: ownerId,
    kind: "photo",
    // Photos under CC BY / BY-SA name their author and licence, as the licence asks.
    caption_ar: credit("صورة توضيحية (تجريبي)", p),
    caption_en: credit("Illustrative photo (demo)", p),
    position,
    visibility: "public",
    key: `${ownerType}/${ownerId}/${mid}.jpg`,
    content_type: "image/jpeg",
    bytes: p.bytes,
    width: p.width,
    height: p.height,
    created_by: by,
    updated_by: by,
    file: p.file,
    thumb: p.thumb,
  });
};
for (const l of listings) {
  const theme = photos[l.theme] ? l.theme : l.category === "residential" ? "apartment" : "parcel";
  addPhoto("listing", l.id, theme, 0, l.createdBy);
  addPhoto("listing", l.id, theme, 1, l.createdBy);
}
for (const p of fixture("parcels").parcels) addPhoto("parcel", p.id, "parcel", 0, "demo-editor-1");
for (const p of projects.projects) {
  addPhoto("project", p.id, "residential_project", 0, "demo-editor-1");
  addPhoto("project", p.id, "residential_project", 1, "demo-editor-1");
}
for (const m of media) {
  const { file, thumb, ...row } = m;
  insert("realestate.media", row);
}

// --- Map: named areas and a team layer ------------------------------------------------------
const AREAS = [
  [3001, "حي تجريبي 1", "Demo district 1", "development", box(36.2385, 33.4925, 0.012, 0.008)],
  [3002, "منطقة صناعية تجريبية", "Demo industrial zone", "zone", box(36.494, 33.592, 0.03, 0.025)],
  [3003, "معلم تجريبي", "Demo landmark", "landmark", box(36.3065, 33.5105, 0.004, 0.003)],
];
for (const [n, ar, en, kind, g] of AREAS)
  insert(
    "realestate.named_areas",
    {
      id: id(n),
      name_ar: ar,
      name_en: en,
      kind,
      created_by: "demo-editor-1",
      updated_by: "demo-editor-1",
    },
    { geometry: `ST_Multi(${geo(g)})` },
  );
const LAYER = id(4001);
insert("gis.layers", {
  id: LAYER,
  name: "طبقة تجريبية",
  color: "#2F7A5F",
  kind: "general",
  published: true,
  updated_by: "demo-editor-1",
});
const FEATURES = [
  [4101, point(36.2921, 33.5112), { name: "نقطة تجريبية: مكتب المبيعات" }],
  [
    4102,
    {
      type: "LineString",
      coordinates: [
        [36.2402, 33.4972],
        [36.2581, 33.4991],
        [36.2755, 33.5032],
      ],
    },
    { name: "طريق تجريبي" },
  ],
  [4103, box(36.2605, 33.4885, 0.006, 0.004), { name: "منطقة تجريبية مرسومة" }],
];
for (const [n, g, props] of FEATURES)
  insert(
    "gis.features",
    { id: id(n), layer_id: LAYER, properties: props, published: true, updated_by: "demo-editor-1" },
    { geometry: geo(g) },
  );

// --- Client access: a narrower package for one demo client ----------------------------------
const PKG = id(5001);
insert("realestate.access_packages", {
  id: PKG,
  name_ar: "سكني فقط، دون أسعار (تجريبي)",
  name_en: "Residential only, no prices (demo)",
  rules: {
    categories: ["residential"],
    subtypes: [],
    blockedSubtypes: [],
    dealTypes: "all",
    teamLayers: "all",
    contact: true,
    prices: false,
  },
  is_default: false,
  created_by: "demo-editor-1",
  updated_by: "demo-editor-1",
});
rows.push(`UPDATE realestate.users SET package_id = ${q(PKG)} WHERE id = 'demo-client-2';`);

// --- Interested clients: phone and WhatsApp taps --------------------------------------------
const live = listings.filter((l) => ["active", "under_offer"].includes(l.status));
const clients = ["demo-client-1", "demo-client-2", "demo-client-3"];
for (let i = 0; i < 14; i++) {
  const l = live[(i * 5) % live.length];
  insert("realestate.contact_reveals", {
    listing_id: l.id,
    viewer_id: clients[i % 3],
    revealed_at: `2026-11-0${1 + (i % 5)}T1${i % 10}:00:00Z`,
  });
}

// --- Output --------------------------------------------------------------------------------
const seed = ["BEGIN;", ...rows, "COMMIT;"].join("\n\n");
writeFileSync(path.join(outDir, "demo-seed.sql"), seed + "\n");

// Removal: everything the seed made, plus whatever the team did to demo records since (history,
// status changes, taps, user events). Real records are untouched: they never use these ids.
const DEMO_ID = `id::text LIKE '${UUID}%'`;
const DEMO_USER = `LIKE 'demo-%'`;
// The audit tables are append-only; their guards are off only inside this transaction, for
// demo rows, and back on before it commits (a failure rolls everything back, guards included).
const GUARDS = [
  ["realestate.contact_reveals", "contact_reveals_append_only"],
  ["realestate.status_events", "status_events_append_only"],
  ["realestate.history", "history_append_only"],
  ["realestate.user_events", "user_events_append_only"],
];
const guard = (on) =>
  GUARDS.map(([t, g]) => `ALTER TABLE ${t} ${on ? "ENABLE" : "DISABLE"} TRIGGER ${g};`).join("\n");
const remove = `BEGIN;
${guard(false)}
DELETE FROM realestate.contact_reveals WHERE viewer_id ${DEMO_USER} OR listing_id::text LIKE '${UUID}%';
DELETE FROM realestate.media WHERE ${DEMO_ID} OR owner_id::text LIKE '${UUID}%';
DELETE FROM realestate.status_events WHERE entity_id::text LIKE '${UUID}%';
DELETE FROM realestate.history WHERE entity_id::text LIKE '${UUID}%';
DELETE FROM realestate.listings WHERE ${DEMO_ID};
DELETE FROM realestate.project_units WHERE ${DEMO_ID};
DELETE FROM realestate.project_parcels WHERE project_id::text LIKE '${UUID}%';
DELETE FROM realestate.projects WHERE ${DEMO_ID};
DELETE FROM realestate.rights WHERE ${DEMO_ID};
DELETE FROM realestate.parties WHERE ${DEMO_ID};
DELETE FROM realestate.building_units WHERE ${DEMO_ID};
DELETE FROM realestate.parcels WHERE ${DEMO_ID};
DELETE FROM realestate.named_areas WHERE ${DEMO_ID};
DELETE FROM gis.features WHERE layer_id = ${q(LAYER)};
DELETE FROM gis.layers WHERE id = ${q(LAYER)};
DELETE FROM realestate.access_requests WHERE ${DEMO_ID} OR user_id ${DEMO_USER};
DELETE FROM realestate.invitations WHERE email LIKE 'demo-%@example.org' OR accepted_by ${DEMO_USER};
DELETE FROM realestate.user_events WHERE user_id ${DEMO_USER};
UPDATE realestate.users SET package_id = NULL WHERE package_id = ${q(PKG)};
DELETE FROM realestate.access_packages WHERE id = ${q(PKG)};
UPDATE realestate.users SET agency_id = NULL WHERE id ${DEMO_USER};
DELETE FROM realestate.agencies WHERE ${DEMO_ID};
DELETE FROM realestate.users WHERE id ${DEMO_USER};
${guard(true)}
COMMIT;
`;
writeFileSync(path.join(outDir, "demo-remove.sql"), remove);
writeFileSync(
  path.join(outDir, "demo-media.json"),
  JSON.stringify(
    media.map((m) => ({ key: m.key, file: m.file, thumb: m.thumb })),
    null,
    1,
  ),
);
console.log(
  `listings ${listings.length}, media ${media.length}, statements ${rows.length}, missing themes:`,
  [...new Set(listings.map((l) => l.theme))].filter((t) => !photos[t]).join(" ") || "none",
);
