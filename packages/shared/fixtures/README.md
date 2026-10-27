# Sample data (fictional)

These files are **sample data** for building the back office and the portal before the API
exists, and for tests. Every file carries `"sample": true` and a notice. Never import them
into a live database or show them as real listings.

- People, companies, agencies, parcel numbers, prices, deeds and phone numbers are invented
  ("Sample owner 1", "+963110000001"). Real names of people or companies must never appear here.
- Positions are real places inside Damascus and Rif Dimashq (checked against
  `apps/web/public/data/damascus-rif-union.geojson`), and `buildingSourceId` values are real
  `source_id`s of basemap buildings at z14, so a unit can be matched to its footprint.
- Ids follow a readable pattern: `00000000-0000-4000-8000-000000000NNN`, where 1xx are parcels,
  2xx parties, 3xx rights, 4xx building units, 5xx listings, 6xx projects, 7xx project units
  and 8xx agencies. Users have ids like `sample-agent-1`.
- Records are in their stored form (`parcelSchema`, `listingSchema`, …). The test
  `packages/shared/src/realestate/fixtures.test.ts` parses every record, checks references and
  share totals, and checks every position against the region.

| File                  | Contents                                                                       |
| --------------------- | ------------------------------------------------------------------------------ |
| `parcels.json`        | 6 parcels: Mezzeh (two sharing an edge), Ghouta, Darayya, Zabadani, Kafr Sousa |
| `parties.json`        | 8 parties: persons, companies, a waqf, a cooperative, a municipality           |
| `rights.json`         | 12 rights: ownership in shares of 2400, mortgage, easement, usufruct, dispute  |
| `building-units.json` | 4 units in basemap buildings                                                   |
| `listings.json`       | 8 listings across the four categories, deal types and statuses                 |
| `projects.json`       | 1 project with 4 units                                                         |
| `people.json`         | One user per role and one agency                                               |

Import from an app with `@damascus/shared/fixtures/<file>.json`.
