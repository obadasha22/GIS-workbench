import type { Catalog } from "./schema";

// Code lists. The research track owns this content: it adds entries, checks the Arabic terms
// with a specialist and fills the standards mappings (formats and sources in ./standards.ts
// and docs/research/standards-mapping.md). A mapping is left out where no standard value
// fits well; a wrong mapping is worse than none.
// Lists whose codes are fixed by the contract (listing_category, deal_type, offer_method,
// availability, owner_kind, legal_class, party_kind, right_type) must keep exactly those codes;
// a test checks it.
export const catalogSeed = {
  version: 4,
  lists: {
    listing_category: [
      {
        code: "land_agricultural",
        label: { ar: "أراضٍ وزراعي", en: "Land and agricultural" },
        standards: { reso: "PropertyType.Land" },
      },
      {
        code: "residential",
        label: { ar: "سكني", en: "Residential" },
        standards: { lbcs: "function:1000", reso: "PropertyType.Residential" },
      },
      {
        code: "commercial",
        label: { ar: "تجاري", en: "Commercial" },
        standards: { lbcs: "function:2000", reso: "PropertyType.CommercialSale" },
      },
      {
        code: "projects_investment",
        label: { ar: "مشاريع واستثمار", en: "Projects and investment" },
        standards: { reso: "PropertyType.BusinessOpportunity" },
        // Plan v4 (D7): the deal type now says how a property is offered, so this category
        // is hidden; old records keep its label.
        deprecated: true,
      },
      // Plan v4 categories; Arabic labels to be confirmed by the team.
      {
        code: "industrial",
        label: { ar: "صناعي", en: "Industrial" },
        standards: { lbcs: "function:3000" },
      },
      {
        code: "tourism",
        label: { ar: "سياحي", en: "Tourism" },
        standards: { lbcs: "function:1300" },
      },
      { code: "mixed_use", label: { ar: "متعدد الاستخدامات", en: "Mixed use" } },
    ],
    listing_subtype: [
      {
        code: "agricultural_land",
        parent: "land_agricultural",
        label: { ar: "أرض زراعية", en: "Agricultural land" },
        standards: { lbcs: "function:9000", reso: "PropertySubType.Agriculture" },
      },
      {
        code: "building_plot",
        parent: "land_agricultural",
        label: { ar: "أرض للبناء", en: "Building plot" },
        standards: { reso: "PropertySubType.UnimprovedLand" },
      },
      {
        code: "orchard",
        parent: "land_agricultural",
        label: { ar: "بستان", en: "Orchard" },
        standards: { lbcs: "function:9000", reso: "PropertySubType.Agriculture" },
      },
      {
        code: "farm",
        parent: "land_agricultural",
        label: { ar: "مزرعة", en: "Farm" },
        standards: { lbcs: "function:9000", reso: "PropertySubType.Farm" },
      },
      {
        code: "industrial_plot",
        parent: "land_agricultural",
        label: { ar: "أرض صناعية", en: "Industrial plot" },
        standards: { lbcs: "function:3000", reso: "PropertySubType.UnimprovedLand" },
      },
      {
        code: "apartment",
        parent: "residential",
        label: { ar: "شقة", en: "Apartment" },
        standards: { lbcs: "structure:1200", reso: "PropertySubType.Apartment" },
      },
      {
        code: "duplex",
        parent: "residential",
        label: { ar: "دوبلكس", en: "Duplex apartment" },
        standards: { lbcs: "structure:1200", reso: "PropertySubType.Apartment" },
      },
      {
        code: "studio",
        parent: "residential",
        label: { ar: "استوديو", en: "Studio" },
        standards: { lbcs: "structure:1200", reso: "PropertySubType.Apartment" },
      },
      {
        code: "courtyard_house",
        parent: "residential",
        label: { ar: "بيت عربي", en: "Courtyard house" },
        standards: { lbcs: "structure:1100", reso: "PropertySubType.SingleFamilyResidence" },
      },
      {
        code: "villa",
        parent: "residential",
        label: { ar: "فيلا", en: "Villa" },
        standards: { lbcs: "structure:1100", reso: "PropertySubType.SingleFamilyResidence" },
      },
      {
        code: "chalet",
        parent: "residential",
        label: { ar: "شاليه", en: "Chalet" },
        standards: { lbcs: "structure:1100" },
      },
      {
        code: "residential_building",
        parent: "residential",
        label: { ar: "بناء سكني كامل", en: "Whole residential building" },
        standards: { lbcs: "structure:1200", reso: "PropertySubType.MultiFamily" },
      },
      {
        code: "shop",
        parent: "commercial",
        label: { ar: "محل تجاري", en: "Shop" },
        standards: { lbcs: "structure:2200", reso: "PropertySubType.Retail" },
      },
      {
        code: "showroom",
        parent: "commercial",
        label: { ar: "صالة عرض", en: "Showroom" },
        standards: { lbcs: "structure:2200", reso: "PropertySubType.Retail" },
      },
      {
        code: "office",
        parent: "commercial",
        label: { ar: "مكتب", en: "Office" },
        standards: { lbcs: "structure:2100", reso: "PropertySubType.Office" },
      },
      {
        code: "clinic",
        parent: "commercial",
        label: { ar: "عيادة", en: "Clinic" },
        standards: { lbcs: "function:6500", reso: "PropertySubType.Office" },
      },
      {
        code: "warehouse",
        parent: "commercial",
        label: { ar: "مستودع", en: "Warehouse" },
        standards: { lbcs: "structure:2000", reso: "PropertySubType.Warehouse" },
      },
      {
        code: "workshop",
        parent: "commercial",
        label: { ar: "ورشة", en: "Workshop" },
        standards: { lbcs: "function:3000", reso: "PropertySubType.Industrial" },
      },
      {
        code: "factory",
        parent: "commercial",
        label: { ar: "معمل", en: "Factory" },
        standards: { lbcs: "function:3000", reso: "PropertySubType.Industrial" },
      },
      {
        code: "hotel",
        parent: "commercial",
        label: { ar: "فندق", en: "Hotel" },
        standards: { lbcs: "function:1300", reso: "PropertySubType.HotelMotel" },
      },
      {
        code: "commercial_building",
        parent: "commercial",
        label: { ar: "بناء تجاري كامل", en: "Whole commercial building" },
        standards: { lbcs: "structure:2000" },
      },
      {
        code: "residential_project",
        parent: "projects_investment",
        label: { ar: "مشروع سكني", en: "Residential project" },
        standards: { lbcs: "function:1000" },
      },
      {
        code: "commercial_project",
        parent: "projects_investment",
        label: { ar: "مشروع تجاري", en: "Commercial project" },
        standards: { lbcs: "function:2000" },
      },
      {
        code: "industrial_project",
        parent: "projects_investment",
        label: { ar: "مشروع صناعي", en: "Industrial project" },
        standards: { lbcs: "function:3000" },
      },
      {
        code: "tourism_project",
        parent: "projects_investment",
        label: { ar: "مشروع سياحي", en: "Tourism project" },
        standards: { lbcs: "function:1300" },
      },
      {
        code: "agricultural_project",
        parent: "projects_investment",
        label: { ar: "مشروع زراعي", en: "Agricultural project" },
        standards: { lbcs: "function:9000" },
      },
      {
        code: "investment_opportunity",
        parent: "projects_investment",
        label: { ar: "فرصة استثمارية", en: "Investment opportunity" },
        standards: { reso: "PropertyType.BusinessOpportunity" },
      },
      {
        code: "industrial_land",
        parent: "industrial",
        label: { ar: "أرض في منطقة صناعية", en: "Land in an industrial zone" },
        standards: { lbcs: "function:3000" },
      },
      {
        code: "industrial_facility",
        parent: "industrial",
        label: { ar: "منشأة صناعية", en: "Industrial facility" },
        standards: { lbcs: "function:3000" },
      },
      {
        code: "tourism_land",
        parent: "tourism",
        label: { ar: "أرض سياحية", en: "Tourism land" },
        standards: { lbcs: "function:1300" },
      },
      {
        code: "tourism_facility",
        parent: "tourism",
        label: { ar: "منشأة سياحية", en: "Tourism facility" },
        standards: { lbcs: "function:1300" },
      },
      {
        code: "mixed_use_land",
        parent: "mixed_use",
        label: { ar: "أرض متعددة الاستخدامات", en: "Mixed-use land" },
      },
      {
        code: "mixed_use_building",
        parent: "mixed_use",
        label: { ar: "مبنى متعدد الاستخدامات", en: "Mixed-use building" },
      },
    ],
    deal_type: [
      { code: "sale", label: { ar: "بيع", en: "Sale" } },
      {
        code: "rent",
        label: { ar: "إيجار", en: "Rent" },
        standards: { ladm: "LA_RightType.lease" },
      },
      {
        code: "investment",
        label: { ar: "استثمار طويل الأجل", en: "Long-term investment" },
        standards: { ladm: "LA_RightType.usufruct" },
      },
      { code: "partnership", label: { ar: "تشاركية", en: "Public-private partnership" } },
      { code: "project", label: { ar: "مشروع", en: "Project" } },
    ],
    offer_method: [
      { code: "direct", label: { ar: "عرض مباشر", en: "Direct offer" } },
      { code: "auction", label: { ar: "مزايدة علنية", en: "Public auction" } },
      { code: "tender", label: { ar: "مناقصة", en: "Tender" } },
    ],
    availability: [
      { code: "available", label: { ar: "متاحة", en: "Available" } },
      { code: "under_contract", label: { ar: "عقد سارٍ", en: "Under contract" } },
      { code: "legal_review", label: { ar: "قيد المراجعة القانونية", en: "Under legal review" } },
    ],
    owner_kind: [
      {
        code: "state",
        color: "#1C6B4C",
        label: { ar: "جهة حكومية", en: "State body" },
        standards: { ladm: "LA_PartyType.nonNaturalPerson" },
      },
      {
        code: "municipality",
        color: "#2F7FA3",
        label: { ar: "بلدية", en: "Municipality" },
        standards: { ladm: "LA_PartyType.nonNaturalPerson" },
      },
      {
        code: "waqf",
        color: "#8A5AA8",
        label: { ar: "وقف", en: "Waqf" },
        standards: { ladm: "LA_PartyType.nonNaturalPerson" },
      },
      {
        code: "cooperative",
        color: "#C26B2D",
        label: { ar: "جمعية تعاونية", en: "Cooperative" },
        standards: { ladm: "LA_PartyType.nonNaturalPerson" },
      },
      { code: "private", color: "#78827D", label: { ar: "ملكية خاصة", en: "Private owner" } },
    ],
    // The legal forms of a long-term investment or partnership. A first list to be confirmed
    // by a lawyer or the state property body (docs/plans/v4-plan.md, section 5); the team can
    // extend it, so their answer changes data, not code.
    investment_form: [
      {
        code: "usufruct_lease",
        label: { ar: "استثمار بحق الانتفاع", en: "Usufruct lease" },
        standards: { ladm: "LA_RightType.usufruct" },
      },
      { code: "bot", label: { ar: "بناء وتشغيل ونقل", en: "Build-operate-transfer (BOT)" } },
      {
        code: "ppp_contract",
        label: { ar: "عقد تشاركية (القانون ٥ لعام ٢٠١٦)", en: "PPP contract (Law 5/2016)" },
      },
    ],
    // The five classes of the 1930 real-estate code (decision 3339) plus waqf. LADM has no
    // code for a legal class: it is expressed by the right and the party holding it, so only
    // mulk maps to a LADM right. LBCS ownership gives the restriction level.
    legal_class: [
      {
        code: "mulk",
        label: { ar: "ملك", en: "Freehold (mulk)" },
        standards: { ladm: "LA_RightType.ownership", lbcs: "ownership:1000" },
      },
      {
        code: "amiri",
        label: { ar: "أميرية", en: "State land (amiri)" },
        standards: { lbcs: "ownership:4000" },
      },
      {
        code: "matruka_murfaqa",
        label: { ar: "متروكة مرفقة", en: "Communal (matruka murfaqa)" },
        standards: { lbcs: "ownership:7000" },
      },
      {
        code: "matruka_mahmiya",
        label: { ar: "متروكة محمية", en: "Public (matruka mahmiya)" },
        standards: { lbcs: "ownership:4000" },
      },
      {
        code: "khaliya_mubaha",
        label: { ar: "خالية مباحة", en: "Unclaimed (khaliya mubaha)" },
        standards: { lbcs: "ownership:4000" },
      },
      {
        code: "waqf",
        label: { ar: "وقف", en: "Endowment (waqf)" },
        standards: { lbcs: "ownership:6000" },
      },
    ],
    title_document: [
      {
        code: "green_title",
        label: { ar: "طابو أخضر", en: "Registered title deed" },
        standards: { ladm: "LA_AdministrativeSourceType.title" },
      },
      {
        code: "shares_title",
        label: { ar: "طابو أسهم", en: "Registered title in shares" },
        standards: { ladm: "LA_AdministrativeSourceType.title" },
      },
      { code: "court_ruling", label: { ar: "حكم محكمة", en: "Court ruling" } },
      { code: "notary_agency", label: { ar: "وكالة كاتب عدل", en: "Notarised power of attorney" } },
      {
        code: "sale_contract",
        label: { ar: "عقد بيع", en: "Sale contract" },
        standards: { ladm: "LA_AdministrativeSourceType.deed" },
      },
      {
        code: "housing_allocation",
        label: { ar: "تخصيص جمعية أو مؤسسة إسكان", en: "Housing cooperative or agency allocation" },
      },
      { code: "other", label: { ar: "غير ذلك", en: "Other" } },
    ],
    land_use: [
      {
        code: "agricultural",
        label: { ar: "زراعي", en: "Agricultural" },
        standards: { lbcs: "function:9000" },
      },
      {
        code: "residential",
        label: { ar: "سكني", en: "Residential" },
        standards: { lbcs: "function:1000" },
      },
      {
        code: "commercial",
        label: { ar: "تجاري", en: "Commercial" },
        standards: { lbcs: "function:2000" },
      },
      {
        code: "industrial",
        label: { ar: "صناعي", en: "Industrial" },
        standards: { lbcs: "function:3000" },
      },
      // LBCS records mixed use as several codes on one parcel, so there is no single code.
      {
        code: "mixed",
        label: { ar: "مختلط", en: "Mixed use" },
        standards: { reso: "PropertySubType.MixedUse" },
      },
      {
        code: "public_facility",
        label: { ar: "مرفق عام", en: "Public facility" },
        standards: { lbcs: "function:6000" },
      },
      {
        code: "religious",
        label: { ar: "ديني", en: "Religious" },
        standards: { lbcs: "function:6600" },
      },
      {
        code: "tourism",
        label: { ar: "سياحي", en: "Tourism" },
        standards: { lbcs: "function:1300" },
      },
      {
        code: "infrastructure",
        label: { ar: "بنية تحتية", en: "Infrastructure" },
        standards: { lbcs: "function:4000" },
      },
      {
        code: "green_space",
        label: { ar: "مساحة خضراء", en: "Green space" },
        standards: { lbcs: "function:5000" },
      },
      {
        code: "forest",
        label: { ar: "حراج", en: "Forest" },
        standards: { lbcs: "function:9000" },
      },
      {
        code: "vacant",
        label: { ar: "أرض فضاء", en: "Vacant" },
        standards: { lbcs: "activity:9000" },
      },
    ],
    // Zones of the master plans (المخطط التنظيمي). LBCS function gives the intended use.
    zoning: [
      {
        code: "residential_zone",
        label: { ar: "منطقة سكنية", en: "Residential zone" },
        standards: { lbcs: "function:1000" },
      },
      {
        code: "commercial_zone",
        label: { ar: "منطقة تجارية", en: "Commercial zone" },
        standards: { lbcs: "function:2000" },
      },
      {
        code: "industrial_zone",
        label: { ar: "منطقة صناعية", en: "Industrial zone" },
        standards: { lbcs: "function:3000" },
      },
      {
        code: "agricultural_zone",
        label: { ar: "منطقة زراعية", en: "Agricultural zone" },
        standards: { lbcs: "function:9000" },
      },
      {
        code: "public_services_zone",
        label: { ar: "منطقة خدمات عامة", en: "Public services zone" },
        standards: { lbcs: "function:6000" },
      },
      {
        code: "tourism_zone",
        label: { ar: "منطقة سياحية", en: "Tourism zone" },
        standards: { lbcs: "function:1300" },
      },
      {
        code: "protected_zone",
        label: { ar: "منطقة حماية", en: "Protected zone" },
        standards: { ladm: "LA_RestrictionType.monument" },
      },
      // Areas being redeveloped under Decree 66/2012 or Law 10/2018.
      {
        code: "redevelopment_zone",
        label: { ar: "منطقة تنظيمية قيد التطوير", en: "Redevelopment zone" },
      },
      {
        code: "outside_master_plan",
        label: { ar: "خارج المخطط التنظيمي", en: "Outside the master plan" },
      },
      { code: "informal_area", label: { ar: "منطقة مخالفات", en: "Informal settlement" } },
    ],
    party_kind: [
      {
        code: "person",
        label: { ar: "شخص", en: "Person" },
        standards: { ladm: "LA_PartyType.naturalPerson", lbcs: "ownership:1000" },
      },
      {
        code: "company",
        label: { ar: "شركة", en: "Company" },
        standards: { ladm: "LA_PartyType.nonNaturalPerson", lbcs: "ownership:1000" },
      },
      {
        code: "state_body",
        label: { ar: "جهة حكومية", en: "State body" },
        standards: { ladm: "LA_PartyType.nonNaturalPerson", lbcs: "ownership:4000" },
      },
      {
        code: "municipality",
        label: { ar: "بلدية", en: "Municipality" },
        standards: { ladm: "LA_PartyType.nonNaturalPerson", lbcs: "ownership:4000" },
      },
      {
        code: "waqf",
        label: { ar: "وقف", en: "Waqf" },
        standards: { ladm: "LA_PartyType.nonNaturalPerson", lbcs: "ownership:6000" },
      },
      {
        code: "cooperative",
        label: { ar: "جمعية تعاونية", en: "Cooperative" },
        standards: { ladm: "LA_PartyType.nonNaturalPerson", lbcs: "ownership:6000" },
      },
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
      {
        code: "cadastral_directorate",
        label: {
          ar: "المديرية العامة للمصالح العقارية",
          en: "General Directorate of Cadastral Affairs",
        },
      },
      {
        code: "general_housing_establishment",
        label: { ar: "المؤسسة العامة للإسكان", en: "General Housing Establishment" },
      },
      { code: "damascus_governorate", label: { ar: "محافظة دمشق", en: "Damascus Governorate" } },
      {
        code: "rif_dimashq_governorate",
        label: { ar: "محافظة ريف دمشق", en: "Rif Dimashq Governorate" },
      },
    ],
    right_type: [
      {
        code: "ownership",
        label: { ar: "ملكية", en: "Ownership" },
        standards: { ladm: "LA_RightType.ownership" },
      },
      {
        code: "usufruct",
        label: { ar: "حق انتفاع", en: "Usufruct" },
        standards: { ladm: "LA_RightType.usufruct" },
      },
      {
        code: "mortgage",
        label: { ar: "رهن", en: "Mortgage" },
        standards: { ladm: "LA_RestrictionType.mortgage" },
      },
      {
        code: "easement",
        label: { ar: "حق ارتفاق", en: "Easement" },
        standards: { ladm: "LA_RestrictionType.servitude" },
      },
      // LADM has no code for a recorded lawsuit (إشارة دعوى).
      { code: "dispute", label: { ar: "إشارة دعوى", en: "Dispute" } },
    ],
    amenity: [
      {
        code: "elevator",
        label: { ar: "مصعد", en: "Elevator" },
        standards: { reso: "InteriorFeatures.Elevator" },
      },
      { code: "parking", label: { ar: "موقف سيارات", en: "Parking" } },
      {
        code: "solar_power",
        label: { ar: "طاقة شمسية", en: "Solar power" },
        standards: { reso: "GreenEnergyGeneration.Solar" },
      },
      {
        code: "generator",
        label: { ar: "مولّدة", en: "Generator" },
        standards: { reso: "Electric.Generator" },
      },
      {
        code: "water_well",
        label: { ar: "بئر ماء", en: "Water well" },
        standards: { reso: "WaterSource.Well" },
      },
      {
        code: "furnished",
        label: { ar: "مفروش", en: "Furnished" },
        standards: { reso: "Furnished.Furnished" },
      },
      {
        code: "balcony",
        label: { ar: "شرفة", en: "Balcony" },
        standards: { reso: "ExteriorFeatures.Balcony" },
      },
      {
        code: "garden",
        label: { ar: "حديقة", en: "Garden" },
        standards: { reso: "ExteriorFeatures.Garden" },
      },
      {
        code: "central_heating",
        label: { ar: "تدفئة مركزية", en: "Central heating" },
        standards: { reso: "Heating.Central" },
      },
    ],
  },
} satisfies Catalog;
