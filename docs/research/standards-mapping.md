# Catalog categories and their mapping to LADM, LBCS and RESO

Track A (research), 2026-10-28. Code lists live in `packages/shared/src/catalog/seed.ts`; the
standard values they may name are in `packages/shared/src/catalog/standards.ts`, and a unit test
rejects any mapping not listed there.

## Why three standards

| Standard                                                      | What it describes                                                                                                     | Used for                                                                    |
| ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| **LADM**, ISO 19152-1:2024 (Land Administration Domain Model) | Parties, rights, restrictions, responsibilities and the source documents behind them                                  | `party_kind`, `right_type`, `title_document`, part of `legal_class`         |
| **LBCS**, American Planning Association                       | Land use in five separate dimensions: activity, function, structure, site, ownership; four-digit codes in each        | `land_use`, `zoning`, `listing_subtype`, the ownership level of legal class |
| **RESO Data Dictionary 2.0**                                  | Field names and lookup values that listing portals exchange (`PropertyType`, `PropertySubType`, `Heating`, and so on) | `listing_category`, `listing_subtype`, `amenity`                            |

Stored formats: `LA_RightType.ownership` (LADM code list and value), `function:1000` (LBCS dimension and code), `PropertySubType.Apartment` (RESO
field and lookup value).

**Rule:** a mapping is left out where no standard value fits. A wrong mapping would mislead a
future export or import; an empty one only says "no equivalent".

## Legal classes (the core of the platform)

Syrian real estate falls into five classes set by the 1930 real-estate code (decision 3339 of
the High Commissioner, still the base of the land registry), plus waqf, which is recorded
separately.

| Code              | Arabic       | Meaning                                                                                           | LADM                     | LBCS ownership                      |
| ----------------- | ------------ | ------------------------------------------------------------------------------------------------- | ------------------------ | ----------------------------------- |
| `mulk`            | ملك          | Full private ownership of the land itself (رقبة) inside the built-up area                         | `LA_RightType.ownership` | 1000 no constraints, private        |
| `amiri`           | أميرية       | The state owns the land; a private holder has the right of disposal (حق التصرف), mostly farm land | none (see below)         | 4000 public                         |
| `matruka_murfaqa` | متروكة مرفقة | Owned by the state, left for the use of a community (village pasture, threshing floor)            | none                     | 7000 joint ownership, public bodies |
| `matruka_mahmiya` | متروكة محمية | Public domain: roads, squares, river banks                                                        | none                     | 4000 public                         |
| `khaliya_mubaha`  | خالية مباحة  | Unclaimed state land, can be acquired by reclaiming it with permission                            | none                     | 4000 public                         |
| `waqf`            | وقف          | Endowment, held by the Awqaf administration                                                       | none                     | 6000 nonprofit                      |

LADM has no "legal class" code: it expresses the same thing as a right (`LA_RRR`) held by a
party. In the platform each parcel already stores both its `legal_class` and its rights, so an
export to LADM would turn amiri into a state `ownership` right plus a private right for the
holder. No LADM right type matches حق التصرف exactly (`usufruct` is narrower, `superficies` is
about buildings), so the catalog does not force one.

**To check with a specialist:** whether "communal" is the best English for متروكة مرفقة, and
whether LBCS 7000 (joint ownership by public bodies) or 4000 suits it better.

## Rights, parties and documents (LADM)

| List             | Code                                                           | LADM                                | Note                                                                          |
| ---------------- | -------------------------------------------------------------- | ----------------------------------- | ----------------------------------------------------------------------------- |
| `right_type`     | `ownership`                                                    | `LA_RightType.ownership`            |                                                                               |
|                  | `usufruct`                                                     | `LA_RightType.usufruct`             |                                                                               |
|                  | `mortgage`                                                     | `LA_RestrictionType.mortgage`       | A mortgage burdens the parcel, so LADM files it under restrictions            |
|                  | `easement`                                                     | `LA_RestrictionType.servitude`      | An easement burdens the parcel, so LADM files it under restrictions           |
|                  | `dispute`                                                      | none                                | A recorded lawsuit (إشارة دعوى) has no LADM code                              |
| `party_kind`     | `person`                                                       | `LA_PartyType.naturalPerson`        |                                                                               |
|                  | all the others                                                 | `LA_PartyType.nonNaturalPerson`     | Company, state body, municipality, waqf and cooperative are all legal persons |
| `title_document` | `green_title`                                                  | `LA_AdministrativeSourceType.title` | طابو أخضر: the land registry title                                            |
|                  | `shares_title`                                                 | `LA_AdministrativeSourceType.title` | طابو أسهم: a title for shares of a parcel that is not yet divided             |
|                  | `sale_contract`                                                | `LA_AdministrativeSourceType.deed`  | عقد بيع not yet registered                                                    |
|                  | `court_ruling`, `notary_agency`, `housing_allocation`, `other` | none                                | No matching value in the 2012 code list                                       |
| `deal_type`      | `rent`                                                         | `LA_RightType.lease`                | Sale, investment and project are market terms, not rights                     |
| `zoning`         | `protected_zone`                                               | `LA_RestrictionType.monument`       | Heritage protection, e.g. Old Damascus                                        |

## Land use and zoning (LBCS)

LBCS keeps what people do (activity), what the place is for (function), what is built
(structure), the state of the site and ownership apart. `land_use` and `zoning` use the
**function** dimension, building subtypes use **structure**, and land subtypes use
**function**. `vacant` uses activity 9000 (no human activity), because function describes a use
that a vacant plot does not have.

| Code                     | LBCS          | Name                                                              |
| ------------------------ | ------------- | ----------------------------------------------------------------- |
| `residential`            | function:1000 | Residence or accommodation functions                              |
| `tourism`                | function:1300 | Hotels, motels, or other accommodation services                   |
| `commercial`             | function:2000 | General sales or services                                         |
| `industrial`             | function:3000 | Manufacturing and wholesale trade                                 |
| `infrastructure`         | function:4000 | Transportation, communication, information, and utilities         |
| `green_space`            | function:5000 | Arts, entertainment, and recreation                               |
| `public_facility`        | function:6000 | Education, public administration, health care, other institutions |
| `religious`              | function:6600 | Religious institutions                                            |
| `agricultural`, `forest` | function:9000 | Agriculture, forestry, fishing, and hunting                       |
| `vacant`                 | activity:9000 | No human activity                                                 |
| `mixed`                  | none          | LBCS records mixed use as several codes on one parcel             |

Zones follow the same function codes. `redevelopment_zone` (areas under Decree 66/2012 or Law
10/2018), `outside_master_plan` and `informal_area` describe planning status, not use, and
have no LBCS code.

## Listings (RESO)

RESO is American, so several Syrian types have only an approximate match:

- بيت عربي (courtyard house) and villa → `SingleFamilyResidence`; LBCS structure 1100.
- دوبلكس in Syria is a two-level apartment, not RESO's `Duplex` (a two-unit building), so it
  maps to `Apartment`.
- Clinic → `Office` (RESO has no clinic value); LBCS function 6500 health services.
- Workshop and factory → `Industrial`; warehouse → `Warehouse`.
- Projects have no RESO property type except `BusinessOpportunity` for the investment
  opportunity and the projects category as a whole.
- Rent is a RESO property type (`ResidentialLease`, `CommercialLease`), not a deal type, so
  `deal_type` does not map to RESO; an exporter picks the lease type from the category.

Amenities mapped: elevator (`InteriorFeatures.Elevator`), solar (`GreenEnergyGeneration.Solar`),
generator (`Electric.Generator`), well (`WaterSource.Well`), furnished (`Furnished.Furnished`),
central heating (`Heating.Central`), balcony and garden (`ExteriorFeatures.Balcony`,
`ExteriorFeatures.Garden`). Parking is left unmapped (RESO spreads it over several fields such
as `ParkingFeatures` and `GarageYN`).

**Keep data entry light (owner, 2026-10-28).** Amenities matter little to the team, so the
amenity list stays at the nine from the contract and is not extended. The back office should
make amenities optional and out of the way (for example a folded section), never required.

## Additions in catalog version 2

The five lists fixed by the contract are unchanged. New codes in the free lists:

- `listing_subtype`: industrial plot, duplex, studio, chalet, showroom, clinic, factory, hotel,
  whole commercial building, industrial, tourism and agricultural projects.
- `title_document`: طابو أسهم, عقد بيع, تخصيص جمعية أو مؤسسة إسكان.
- `land_use`: religious, tourism, infrastructure, forest.
- `zoning`: public services, tourism, redevelopment, outside the master plan.
- `state_body`: المديرية العامة للمصالح العقارية, المؤسسة العامة للإسكان, محافظة دمشق,
  محافظة ريف دمشق.
- `amenity`: none (see "Keep data entry light" above).

## Verification (2026-10-28)

Every value in `standards.ts` was checked against a published source:

- **LADM:** the ISO/TC 211 XML schema of ISO 19152-1:2024 (`lad` 1.0.0), files
  [administrative.xsd](https://github.com/ISO-TC211/XML/blob/master/schemas.isotc211.org/19152/-1/lad/1.0.0/administrative.xsd)
  and [party.xsd](https://github.com/ISO-TC211/XML/blob/master/schemas.isotc211.org/19152/-1/lad/1.0.0/party.xsd).
  `standards.ts` holds the four code lists in full. Two corrections came from this check: the
  party value is `baunit` (not `baunitAsParty`), and a mortgage is the restriction value
  `mortgage` (the 2024 schema has no `LA_Mortgage` class).
- **LBCS:** the [summary tables](https://www.landrecords.us/documentation/lbcs/summary-tables)
  and the APA [function dimension](https://www.planning.org/lbcs/standards/function). All codes
  used were confirmed; the name of site 4000 was corrected ("developed site, no buildings and no
  structures"; the catalog does not use it).
- **RESO Data Dictionary 2.0:** the lookup pages on [dd.reso.org](https://dd.reso.org/DD2.0/)
  for PropertyType, PropertySubType, InteriorOrRoomFeatures, GreenEnergyGeneration, Electric,
  WaterSource, Furnished, Heating and ExteriorFeatures. All values used exist and are
  active.

## Open points

1. **Arabic legal terms** and the English labels of the legal classes need a Syrian property
   lawyer or a land registry official.
2. **State bodies:** ministry names must be checked against the current government; ministries
   may have been merged or renamed since 2024.
3. **LADM part 2** (ISO 19152-2:2025, land registration) refines the code lists further; its
   schema is not yet in the ISO/TC 211 repository. Revisit it for disputes (إشارة دعوى) and for
   حق التصرف on amiri land.
