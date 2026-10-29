import type { Listing, ListingInput } from "@damascus/shared";

/** The input to send back for a stored listing: every field, unchanged. */
export function listingInput(listing: Listing): ListingInput {
  return {
    category: listing.category,
    subtype: listing.subtype,
    dealType: listing.dealType,
    title: listing.title,
    description: listing.description,
    price: listing.price,
    rentPeriod: listing.rentPeriod,
    negotiable: listing.negotiable,
    areaM2: listing.areaM2,
    rooms: listing.rooms,
    bathrooms: listing.bathrooms,
    floor: listing.floor,
    buildYear: listing.buildYear,
    titleDocument: listing.titleDocument,
    amenities: listing.amenities,
    parcelId: listing.parcelId,
    unitId: listing.unitId,
    projectId: listing.projectId,
    location: listing.location,
    locationPrecision: listing.locationPrecision,
    contact: listing.contact,
    agencyId: listing.agencyId,
    validFrom: listing.validFrom,
    validUntil: listing.validUntil,
    version: listing.version,
  };
}
