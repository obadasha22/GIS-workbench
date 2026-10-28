// Reference values of the international standards the catalog maps to. A catalog mapping
// must name one of these, so a typo or an invented value fails the tests. Only the values
// the catalog uses (or is likely to use) are listed; docs/research/standards-mapping.md
// gives the sources and the reasoning behind each mapping.
//
// Formats stored in CatalogEntry.standards:
// - ladm: "<CodeList>.<value>" from ISO 19152:2012 (LADM), or a bare class name such as
//   "LA_Mortgage" where LADM models the concept as a class instead of a code.
// - lbcs: "<dimension>:<code>" from the APA Land-Based Classification Standards, where the
//   dimension is activity, function, structure, site or ownership.
// - reso: "<Field>.<LookupValue>" from the RESO Data Dictionary 2.0.

export const LADM_VALUES = [
  // LA_PartyType
  "LA_PartyType.naturalPerson",
  "LA_PartyType.nonNaturalPerson",
  "LA_PartyType.group",
  "LA_PartyType.baunitAsParty",
  // LA_RightType
  "LA_RightType.ownership",
  "LA_RightType.commonOwnership",
  "LA_RightType.ownershipAssumed",
  "LA_RightType.usufruct",
  "LA_RightType.lease",
  "LA_RightType.occupation",
  "LA_RightType.informalOccupation",
  "LA_RightType.superficies",
  "LA_RightType.customaryType",
  "LA_RightType.agriActivity",
  "LA_RightType.grazing",
  "LA_RightType.waterrights",
  // LA_RestrictionType
  "LA_RestrictionType.servitude",
  "LA_RestrictionType.servitudePartly",
  "LA_RestrictionType.adminPublicServitude",
  "LA_RestrictionType.monument",
  "LA_RestrictionType.monumentPartly",
  "LA_RestrictionType.noBuilding",
  // LA_AdministrativeSourceType
  "LA_AdministrativeSourceType.title",
  "LA_AdministrativeSourceType.deed",
  "LA_AdministrativeSourceType.mortgage",
  "LA_AdministrativeSourceType.agriLease",
  // Classes
  "LA_Mortgage",
] as const;

export const LBCS_DIMENSIONS = ["activity", "function", "structure", "site", "ownership"] as const;
export type LbcsDimension = (typeof LBCS_DIMENSIONS)[number];

// Codes with their LBCS names, per dimension.
export const LBCS_CODES: Record<LbcsDimension, Record<string, string>> = {
  activity: {
    "1000": "Residential activities",
    "2000": "Shopping, business, or trade activities",
    "3000": "Industrial, manufacturing, and waste-related activities",
    "4000": "Social, institutional, or infrastructure-related activities",
    "8000": "Natural resources-related activities",
    "9000": "No human activity or unclassifiable activity",
  },
  function: {
    "1000": "Residence or accommodation functions",
    "1300": "Hotels, motels, or other accommodation services",
    "2000": "General sales or services",
    "3000": "Manufacturing and wholesale trade",
    "4000": "Transportation, communication, information, and utilities",
    "5000": "Arts, entertainment, and recreation",
    "6000": "Education, public administration, health care, and other institutions",
    "6500": "Health and human services",
    "6600": "Religious institutions",
    "9000": "Agriculture, forestry, fishing, and hunting",
  },
  structure: {
    "1000": "Residential buildings",
    "1100": "Single-family buildings",
    "1200": "Multifamily structures",
    "2000": "Commercial buildings and other specialized structures",
    "2100": "Office or bank building",
    "2200": "Store or shop building",
    "8000": "Sheds, farm buildings, or agricultural facilities",
  },
  site: {
    "1000": "Site in natural state",
    "2000": "Developing site",
    "4000": "Developed site with buildings",
  },
  ownership: {
    "1000": "No constraints, private ownership",
    "2000": "Some constraints, easements or other use restrictions",
    "3000": "Limited restrictions, leased and other tenancy restrictions",
    "4000": "Public restrictions, local, state, and federal ownership",
    "6000": "Nonprofit ownership restrictions",
    "7000": "Joint ownership character, public entities",
  },
};

export const RESO_VALUES = [
  // PropertyType
  "PropertyType.Residential",
  "PropertyType.ResidentialLease",
  "PropertyType.ResidentialIncome",
  "PropertyType.Land",
  "PropertyType.Farm",
  "PropertyType.CommercialSale",
  "PropertyType.CommercialLease",
  "PropertyType.BusinessOpportunity",
  // PropertySubType
  "PropertySubType.Agriculture",
  "PropertySubType.Apartment",
  "PropertySubType.Farm",
  "PropertySubType.HotelMotel",
  "PropertySubType.Industrial",
  "PropertySubType.MixedUse",
  "PropertySubType.MultiFamily",
  "PropertySubType.Office",
  "PropertySubType.Retail",
  "PropertySubType.SingleFamilyResidence",
  "PropertySubType.UnimprovedLand",
  "PropertySubType.Warehouse",
  // Features
  "InteriorFeatures.Elevator",
  "GreenEnergyGeneration.Solar",
  "Electric.Generator",
  "WaterSource.Well",
  "Furnished.Furnished",
  "Heating.Central",
] as const;

const ladmValues = new Set<string>(LADM_VALUES);
const resoValues = new Set<string>(RESO_VALUES);

export function isLadmValue(value: string): boolean {
  return ladmValues.has(value);
}

export function isLbcsValue(value: string): boolean {
  const match = /^([a-z]+):(\d{4})$/.exec(value);
  if (!match) return false;
  const [, dimension, code] = match;
  return (LBCS_DIMENSIONS as readonly string[]).includes(dimension!)
    ? code! in LBCS_CODES[dimension as LbcsDimension]
    : false;
}

export function isResoValue(value: string): boolean {
  return resoValues.has(value);
}
