import type { Catalog } from "./schema";

// First seed of the code lists. The research track owns this content from here on: it adds
// entries, checks the Arabic terms with a specialist and fills the standards mappings.
// Lists whose codes are fixed by the contract (listing_category, deal_type, legal_class,
// party_kind, right_type) must keep exactly those codes; a test checks it.
export const catalogSeed = {
  version: 1,
  lists: {
    listing_category: [
      { code: "land_agricultural", label: { ar: "أراضٍ وزراعي", en: "Land and agricultural" } },
      { code: "residential", label: { ar: "سكني", en: "Residential" } },
      { code: "commercial", label: { ar: "تجاري", en: "Commercial" } },
      {
        code: "projects_investment",
        label: { ar: "مشاريع واستثمار", en: "Projects and investment" },
      },
    ],
    listing_subtype: [
      {
        code: "agricultural_land",
        parent: "land_agricultural",
        label: { ar: "أرض زراعية", en: "Agricultural land" },
      },
      {
        code: "building_plot",
        parent: "land_agricultural",
        label: { ar: "أرض للبناء", en: "Building plot" },
      },
      { code: "orchard", parent: "land_agricultural", label: { ar: "بستان", en: "Orchard" } },
      { code: "farm", parent: "land_agricultural", label: { ar: "مزرعة", en: "Farm" } },
      { code: "apartment", parent: "residential", label: { ar: "شقة", en: "Apartment" } },
      {
        code: "courtyard_house",
        parent: "residential",
        label: { ar: "بيت عربي", en: "Courtyard house" },
      },
      { code: "villa", parent: "residential", label: { ar: "فيلا", en: "Villa" } },
      {
        code: "residential_building",
        parent: "residential",
        label: { ar: "بناء سكني كامل", en: "Whole residential building" },
      },
      { code: "shop", parent: "commercial", label: { ar: "محل تجاري", en: "Shop" } },
      { code: "office", parent: "commercial", label: { ar: "مكتب", en: "Office" } },
      { code: "warehouse", parent: "commercial", label: { ar: "مستودع", en: "Warehouse" } },
      { code: "workshop", parent: "commercial", label: { ar: "ورشة", en: "Workshop" } },
      {
        code: "residential_project",
        parent: "projects_investment",
        label: { ar: "مشروع سكني", en: "Residential project" },
      },
      {
        code: "commercial_project",
        parent: "projects_investment",
        label: { ar: "مشروع تجاري", en: "Commercial project" },
      },
      {
        code: "investment_opportunity",
        parent: "projects_investment",
        label: { ar: "فرصة استثمارية", en: "Investment opportunity" },
      },
    ],
    deal_type: [
      { code: "sale", label: { ar: "بيع", en: "Sale" } },
      { code: "rent", label: { ar: "إيجار", en: "Rent" } },
      { code: "investment", label: { ar: "استثمار", en: "Investment" } },
      { code: "project", label: { ar: "مشروع", en: "Project" } },
    ],
    legal_class: [
      { code: "mulk", label: { ar: "ملك", en: "Freehold (mulk)" } },
      { code: "amiri", label: { ar: "أميرية", en: "State land (amiri)" } },
      { code: "matruka_murfaqa", label: { ar: "متروكة مرفقة", en: "Communal (matruka murfaqa)" } },
      { code: "matruka_mahmiya", label: { ar: "متروكة محمية", en: "Public (matruka mahmiya)" } },
      { code: "khaliya_mubaha", label: { ar: "خالية مباحة", en: "Unclaimed (khaliya mubaha)" } },
      { code: "waqf", label: { ar: "وقف", en: "Endowment (waqf)" } },
    ],
    title_document: [
      { code: "green_title", label: { ar: "طابو أخضر", en: "Registered title deed" } },
      { code: "court_ruling", label: { ar: "حكم محكمة", en: "Court ruling" } },
      { code: "notary_agency", label: { ar: "وكالة كاتب عدل", en: "Notarised power of attorney" } },
      { code: "other", label: { ar: "غير ذلك", en: "Other" } },
    ],
    land_use: [
      { code: "agricultural", label: { ar: "زراعي", en: "Agricultural" } },
      { code: "residential", label: { ar: "سكني", en: "Residential" } },
      { code: "commercial", label: { ar: "تجاري", en: "Commercial" } },
      { code: "industrial", label: { ar: "صناعي", en: "Industrial" } },
      { code: "mixed", label: { ar: "مختلط", en: "Mixed use" } },
      { code: "public_facility", label: { ar: "مرفق عام", en: "Public facility" } },
      { code: "green_space", label: { ar: "مساحة خضراء", en: "Green space" } },
      { code: "vacant", label: { ar: "أرض فضاء", en: "Vacant" } },
    ],
    zoning: [
      { code: "residential_zone", label: { ar: "منطقة سكنية", en: "Residential zone" } },
      { code: "commercial_zone", label: { ar: "منطقة تجارية", en: "Commercial zone" } },
      { code: "industrial_zone", label: { ar: "منطقة صناعية", en: "Industrial zone" } },
      { code: "agricultural_zone", label: { ar: "منطقة زراعية", en: "Agricultural zone" } },
      { code: "protected_zone", label: { ar: "منطقة حماية", en: "Protected zone" } },
      { code: "informal_area", label: { ar: "منطقة مخالفات", en: "Informal settlement" } },
    ],
    party_kind: [
      { code: "person", label: { ar: "شخص", en: "Person" } },
      { code: "company", label: { ar: "شركة", en: "Company" } },
      { code: "state_body", label: { ar: "جهة حكومية", en: "State body" } },
      { code: "municipality", label: { ar: "بلدية", en: "Municipality" } },
      { code: "waqf", label: { ar: "وقف", en: "Waqf" } },
      { code: "cooperative", label: { ar: "جمعية تعاونية", en: "Cooperative" } },
    ],
    // Names to be checked by the research track against the current government.
    state_body: [
      {
        code: "ministry_agriculture",
        label: { ar: "وزارة الزراعة", en: "Ministry of Agriculture" },
      },
      { code: "ministry_finance", label: { ar: "وزارة المالية", en: "Ministry of Finance" } },
      {
        code: "ministry_public_works_housing",
        label: { ar: "وزارة الأشغال العامة والإسكان", en: "Ministry of Public Works and Housing" },
      },
      {
        code: "ministry_local_administration",
        label: {
          ar: "وزارة الإدارة المحلية والبيئة",
          en: "Ministry of Local Administration and Environment",
        },
      },
      { code: "ministry_awqaf", label: { ar: "وزارة الأوقاف", en: "Ministry of Awqaf" } },
      { code: "ministry_defence", label: { ar: "وزارة الدفاع", en: "Ministry of Defence" } },
    ],
    right_type: [
      { code: "ownership", label: { ar: "ملكية", en: "Ownership" } },
      { code: "usufruct", label: { ar: "حق انتفاع", en: "Usufruct" } },
      { code: "mortgage", label: { ar: "رهن", en: "Mortgage" } },
      { code: "easement", label: { ar: "حق ارتفاق", en: "Easement" } },
      { code: "dispute", label: { ar: "إشارة دعوى", en: "Dispute" } },
    ],
    amenity: [
      { code: "elevator", label: { ar: "مصعد", en: "Elevator" } },
      { code: "parking", label: { ar: "موقف سيارات", en: "Parking" } },
      { code: "solar_power", label: { ar: "طاقة شمسية", en: "Solar power" } },
      { code: "generator", label: { ar: "مولّدة", en: "Generator" } },
      { code: "water_well", label: { ar: "بئر ماء", en: "Water well" } },
      { code: "furnished", label: { ar: "مفروش", en: "Furnished" } },
      { code: "balcony", label: { ar: "شرفة", en: "Balcony" } },
      { code: "garden", label: { ar: "حديقة", en: "Garden" } },
      { code: "central_heating", label: { ar: "تدفئة مركزية", en: "Central heating" } },
    ],
  },
} satisfies Catalog;
