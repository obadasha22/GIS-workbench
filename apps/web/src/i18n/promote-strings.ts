import { gisLang, type GisLang } from "@damascus/ui";

/**
 * Typed bilingual UI dictionary for GP-13 Part 2 (Promote GIS Feature -> Parcel / Listing).
 * Kept self-contained so it stays isolated from shared locale JSON files.
 */
export interface PromoteStrings {
  inspector: {
    linkedParcelTitle: string;
    linkedParcelIdPrefix: string;
    openInParcels: string;
    promoteButton: string;
    promoteListingButton: string;
    promoteTooltip: string;
  };
  modal: {
    title: string;
    subtitle: string;
    close: string;
    cancel: string;
    tabsLabel: string;
    tabParcel: string;
    tabListing: string;
    accessDeniedTitle: string;
    accessDeniedBody: string;
    noSessionNotice: string;
    geometryBadge: {
      polygon: string;
      multiPolygon: string;
      point: string;
      line: string;
      areaLabel: string;
      dunumLabel: string;
      verticesLabel: string;
      cadCodeLabel: string;
      squareMetersUnit: string;
      dunumsUnit: string;
      centroidLabel: string;
    };
    eligibility: {
      polygonRequiredTitle: string;
      polygonRequiredBody: string;
      switchToListing: string;
      pointOrPolygonRequiredTitle: string;
      pointOrPolygonRequiredBody: string;
      outsideRegion: string;
      invalidGeometry: string;
    };
    alreadyLinked: {
      title: string;
      body: string;
      openParcel: string;
      createListingInstead: string;
    };
    parcelForm: {
      parcelCodeLabel: string;
      parcelCodePlaceholder: string;
      parcelCodeHint: string;
      cadastralZoneLabel: string;
      cadastralZonePlaceholder: string;
      titleArLabel: string;
      titleArPlaceholder: string;
      titleEnLabel: string;
      titleEnPlaceholder: string;
      ownerKindLabel: string;
      legalClassLabel: string;
      legalClassUnknown: string;
      sourceLabel: string;
      confidenceLabel: string;
      zoningNotesLabel: string;
      zoningNotesPlaceholder: string;
      sources: Record<
        "team_trace" | "gps_survey" | "owner_plan" | "registry" | "import" | "agent_trace",
        string
      >;
      confidenceLevels: Record<"low" | "medium" | "high", string>;
      submit: string;
      submitting: string;
    };
    listingForm: {
      linkedStatusExistingTitle: string;
      linkedStatusExistingBody: string;
      linkedStatusAutoParcelLabel: string;
      linkedStatusAutoParcelHint: string;
      linkedStatusPointTitle: string;
      linkedStatusPointBody: string;
      titleArLabel: string;
      titleArPlaceholder: string;
      titleEnLabel: string;
      titleEnPlaceholder: string;
      categoryLabel: string;
      subtypeLabel: string;
      dealTypeLabel: string;
      rentPeriodLabel: string;
      rentPeriodMonth: string;
      rentPeriodYear: string;
      offerMethodLabel: string;
      offerDeadlineLabel: string;
      ownerKindLabel: string;
      areaLabel: string;
      areaPlaceholder: string;
      contactNameLabel: string;
      contactNamePlaceholder: string;
      contactPhoneLabel: string;
      contactPhonePlaceholder: string;
      notesLabel: string;
      notesPlaceholder: string;
      submit: string;
      submitting: string;
    };
    success: {
      parcelCreatedTitle: string;
      parcelCreatedBody: string;
      parcelLinkWarning: string;
      listingCreatedTitle: string;
      listingCreatedBody: string;
      openParcels: string;
      openParcelDetail: string;
      openListings: string;
      openListingDetail: string;
      createListingNow: string;
      done: string;
    };
    errors: {
      generic: string;
      parcel_overlap: string;
      access_denied: string;
      invalid_input: string;
      unknown_code: string;
      conflict: string;
      storage_unavailable: string;
      outside_region: string;
      invalid_geometry: string;
      polygon_required: string;
      point_or_polygon_required: string;
      zone_required: string;
      title_required: string;
      area_required: string;
      phone_invalid: string;
      deadline_required: string;
      parcel_unavailable: string;
    };
  };
}

const AR_STRINGS: PromoteStrings = {
  inspector: {
    linkedParcelTitle: "مرتبط بمقسم عقاري",
    linkedParcelIdPrefix: "المعرّف:",
    openInParcels: "فتح في المقاسم",
    promoteButton: "ترقية إلى مقسم / إعلان",
    promoteListingButton: "إنشاء مسودة إعلان للمقسم",
    promoteTooltip: "ترقية هذا المعلم الجغرافي إلى مقسم عقاري أو مسودة إعلان",
  },
  modal: {
    title: "ترقية المعلم الجغرافي",
    subtitle: "تحويل الشكل المختار إلى مقسم عقاري رسمي أو مسودة إعلان في لوحة الإدارة.",
    close: "إغلاق",
    cancel: "إلغاء",
    tabsLabel: "نوع الترقية",
    tabParcel: "إنشاء مقسم عقاري",
    tabListing: "إنشاء مسودة إعلان",
    accessDeniedTitle: "صلاحية غير كافية",
    accessDeniedBody: "يتطلب إنشاء المقاسم أو مسودات الإعلانات صلاحية تحرير فعّالة في لوحة الإدارة.",
    noSessionNotice: "جلسة الإدارة غير متوفرة حالياً. يرجى تسجيل الدخول عبر لوحة الإدارة.",
    geometryBadge: {
      polygon: "مضلّع",
      multiPolygon: "متعدد المضلّعات",
      point: "نقطة",
      line: "خط",
      areaLabel: "المساحة",
      dunumLabel: "الدونم",
      verticesLabel: "الرؤوس",
      cadCodeLabel: "رمز المخطط",
      squareMetersUnit: "م²",
      dunumsUnit: "دونم",
      centroidLabel: "الإحداثيات",
    },
    eligibility: {
      polygonRequiredTitle: "يتطلب المقسم العقاري حدوداً مضلّعة",
      polygonRequiredBody:
        "المعلم المختار ليس مضلّعاً صالحاً لحدود مقسم عقاري. يمكنك إنشاء مسودة إعلان موقّعة على هذه النقطة.",
      switchToListing: "الانتقال إلى مسودة الإعلان",
      pointOrPolygonRequiredTitle: "نوع الشكل غير مدعوم للترقية",
      pointOrPolygonRequiredBody:
        "تقتصر الترقية إلى مقسم أو إعلان على المعالم النقطية والمضلّعات ضمن نطاق دمشق وريفها.",
      outsideRegion: "إحداثيات المعلم خارج نطاق محافظة دمشق وريف دمشق.",
      invalidGeometry: "الشكل الهندسي غير صالح للحفظ (تقاطع ذاتي أو مساحة أقل من 1 م²).",
    },
    alreadyLinked: {
      title: "هذا المعلم مرتبط مسبقاً بمقسم عقاري",
      body: "يمكنك فتح المقسم المرتبط مباشرة أو إنشاء مسودة إعلان مرتبطة به دون تكرار المقسم.",
      openParcel: "فتح المقسم العقاري",
      createListingInstead: "إنشاء مسودة إعلان",
    },
    parcelForm: {
      parcelCodeLabel: "رقم العقار / رمز المقسم",
      parcelCodePlaceholder: "مثال: 1234/5 أو S115",
      parcelCodeHint:
        "الأرقام الرسمية (مثل 1234/5) تُحفظ في رقم العقار، ورموز المخططات (مثل S115) تُوثّق في الملاحظات.",
      cadastralZoneLabel: "المنطقة العقارية / ملخص الموقع",
      cadastralZonePlaceholder: "مثال: المزة — دمشق",
      titleArLabel: "الاسم بالعربية",
      titleArPlaceholder: "مثال: مقسم سكني S115",
      titleEnLabel: "الاسم بالإنكليزية (اختياري)",
      titleEnPlaceholder: "Example: Residential Parcel S115",
      ownerKindLabel: "جهة الملكية",
      legalClassLabel: "التصنيف القانوني",
      legalClassUnknown: "غير محدد",
      sourceLabel: "مصدر الحدود",
      confidenceLabel: "مستوى الدقة",
      zoningNotesLabel: "ملاحظات الصفة التنظيمية والاستعمال",
      zoningNotesPlaceholder: "الصفة التنظيمية، عدد الطوابق، أو ملاحظات إضافية للفريق…",
      sources: {
        team_trace: "رسم الفريق",
        gps_survey: "رفع ميداني GPS",
        owner_plan: "مخطط المالك",
        registry: "السجل العقاري",
        import: "استيراد مخطط CAD/GIS",
        agent_trace: "رسم وسيط",
      },
      confidenceLevels: {
        low: "منخفضة",
        medium: "متوسطة",
        high: "عالية",
      },
      submit: "إنشاء المقسم العقاري",
      submitting: "جارٍ إنشاء المقسم…",
    },
    listingForm: {
      linkedStatusExistingTitle: "مرتبط بمقسم عقاري قائم",
      linkedStatusExistingBody: "ستُربط مسودة الإعلان تلقائياً بالمقسم المرتبط بهذا المعلم.",
      linkedStatusAutoParcelLabel: "إنشاء مقسم عقاري وربطه تلقائياً قبل حفظ المسودة",
      linkedStatusAutoParcelHint:
        "يُنشئ سجلاً جديداً في المقاسم ويربط المعلم الجغرافي به قبل حفظ مسودة الإعلان.",
      linkedStatusPointTitle: "موقع نقطي دون حدود مقسم",
      linkedStatusPointBody:
        "ستُحفظ مسودة الإعلان عند إحداثيات هذه النقطة ويمكن ربطها بمقسم لاحقاً من صفحة الإعلانات.",
      titleArLabel: "عنوان الإعلان بالعربية",
      titleArPlaceholder: "مثال: أرض للبناء في المزة — مقسم S115",
      titleEnLabel: "عنوان الإعلان بالإنكليزية (اختياري)",
      titleEnPlaceholder: "Example: Building Plot in Mezzeh — Parcel S115",
      categoryLabel: "الفئة",
      subtypeLabel: "النوع الفرعي",
      dealTypeLabel: "نوع العرض",
      rentPeriodLabel: "فترة الإيجار",
      rentPeriodMonth: "شهري",
      rentPeriodYear: "سنوي",
      offerMethodLabel: "طريقة الطرح",
      offerDeadlineLabel: "تاريخ إغلاق العروض",
      ownerKindLabel: "جهة الملكية",
      areaLabel: "المساحة (م²)",
      areaPlaceholder: "أدخل المساحة بالمتر المربع",
      contactNameLabel: "اسم جهة التواصل",
      contactNamePlaceholder: "اسم الموظف أو الفريق",
      contactPhoneLabel: "هاتف التواصل (اختياري للمسودة)",
      contactPhonePlaceholder: "+963944123456 أو 0944123456",
      notesLabel: "وصف مختصر للمسودة",
      notesPlaceholder: "تفاصيل إضافية تظهر في مسودة الإعلان…",
      submit: "إنشاء مسودة الإعلان",
      submitting: "جارٍ إنشاء المسودة…",
    },
    success: {
      parcelCreatedTitle: "تم إنشاء المقسم العقاري بنجاح",
      parcelCreatedBody: "أُضيف المقسم بحالة مسودة ورُبط بالمعلم الجغرافي على الخريطة.",
      parcelLinkWarning:
        "تم إنشاء المقسم العقاري بنجاح، لكن تعذّر تحديث رابط المعلم تلقائياً في الطبقة.",
      listingCreatedTitle: "تم إنشاء مسودة الإعلان بنجاح",
      listingCreatedBody: "يمكنك الآن استكمال السعر والصور وإرسال الإعلان للمراجعة من لوحة الإدارة.",
      openParcels: "فتح صفحة المقاسم",
      openParcelDetail: "فتح المقسم مباشرة",
      openListings: "فتح صفحة الإعلانات",
      openListingDetail: "تعديل المسودة الآن",
      createListingNow: "إنشاء مسودة إعلان لهذا المقسم",
      done: "تم",
    },
    errors: {
      generic: "تعذّر إتمام العملية. يرجى مراجعة البيانات والمحاولة مجدداً.",
      parcel_overlap: "تتداخل حدود هذا الشكل مع مقسم عقاري قائم في السجل.",
      access_denied: "لا تملك صلاحية كافية لتنفيذ هذا الإجراء.",
      invalid_input: "بعض الحقول غير صالحة أو ناقصة. يرجى التحقق من القيم المدخلة.",
      unknown_code: "الفئة أو النوع الفرعي المختار غير موجود في الدليل المعتمد.",
      conflict: "تعارض في رقم النسخة. يرجى تحديث الخريطة وإعادة المحاولة.",
      storage_unavailable: "تعذّر الاتصال بخدمة التخزين حالياً. يرجى المحاولة لاحقاً.",
      outside_region: "إحداثيات المعلم خارج نطاق دمشق وريف دمشق.",
      invalid_geometry: "الشكل الهندسي غير صالح (تقاطع ذاتي أو مساحة أقل من 1 م²).",
      polygon_required: "إنشاء المقسم العقاري يتطلب شكلاً مضلّعاً.",
      point_or_polygon_required: "إنشاء مسودة الإعلان يتطلب نقطة أو مضلّعاً.",
      zone_required: "يرجى إدخال المنطقة العقارية عند تحديد رقم العقار.",
      title_required: "يرجى إدخال عنوان عربي للمسودة.",
      area_required: "يرجى إدخال مساحة صحيحة أكبر من صفر.",
      phone_invalid: "يرجى إدخال رقم هاتف صحيح بصيغة دولية أو محلية (مثال: 0944123456).",
      deadline_required: "يرجى تحديد تاريخ إغلاق للمزايدة أو المناقصة.",
      parcel_unavailable: "المقسم المرتبط غير متاح لإنشاء إعلان بهذه الصلاحية.",
    },
  },
};

const EN_STRINGS: PromoteStrings = {
  inspector: {
    linkedParcelTitle: "Linked to Parcel",
    linkedParcelIdPrefix: "ID:",
    openInParcels: "Open in Parcels",
    promoteButton: "Promote to Parcel / Listing",
    promoteListingButton: "Create Listing Draft",
    promoteTooltip: "Promote this GIS feature to a real-estate parcel or listing draft",
  },
  modal: {
    title: "Promote GIS Feature",
    subtitle:
      "Convert the selected map feature into a real-estate parcel or listing draft in Back Office.",
    close: "Close",
    cancel: "Cancel",
    tabsLabel: "Promotion mode",
    tabParcel: "Create Parcel",
    tabListing: "Create Listing Draft",
    accessDeniedTitle: "Insufficient Permissions",
    accessDeniedBody:
      "Creating parcels or listing drafts requires active Back Office write permissions.",
    noSessionNotice: "Back Office session is unavailable. Please sign in through the Admin console.",
    geometryBadge: {
      polygon: "Polygon",
      multiPolygon: "MultiPolygon",
      point: "Point",
      line: "Line",
      areaLabel: "Area",
      dunumLabel: "Dunums",
      verticesLabel: "Vertices",
      cadCodeLabel: "CAD Code",
      squareMetersUnit: "m²",
      dunumsUnit: "dunum",
      centroidLabel: "Coordinates",
    },
    eligibility: {
      polygonRequiredTitle: "Polygon boundary required for parcels",
      polygonRequiredBody:
        "The selected feature is not a valid polygon boundary. You can still create a listing draft at this point.",
      switchToListing: "Switch to Listing Draft",
      pointOrPolygonRequiredTitle: "Geometry type not eligible",
      pointOrPolygonRequiredBody:
        "Only Point, Polygon, and MultiPolygon features inside Damascus & Rif Dimashq can be promoted.",
      outsideRegion: "Feature coordinates lie outside Damascus & Rif Dimashq.",
      invalidGeometry: "Geometry is invalid for saving (self-intersection or area under 1 m²).",
    },
    alreadyLinked: {
      title: "Already linked to a parcel",
      body: "Open the linked parcel in Back Office or create a listing draft attached to it without duplicating the parcel.",
      openParcel: "Open Parcel",
      createListingInstead: "Create Listing Draft",
    },
    parcelForm: {
      parcelCodeLabel: "Parcel Number / CAD Code",
      parcelCodePlaceholder: "e.g. 1234/5 or S115",
      parcelCodeHint:
        "Numeric registry codes (e.g. 1234/5) populate parcel number; CAD codes (e.g. S115) are preserved in notes.",
      cadastralZoneLabel: "Cadastral Zone / Location Summary",
      cadastralZonePlaceholder: "e.g. Mezzeh — Damascus",
      titleArLabel: "Arabic Title",
      titleArPlaceholder: "e.g. مقسم سكني S115",
      titleEnLabel: "English Title (optional)",
      titleEnPlaceholder: "e.g. Residential Parcel S115",
      ownerKindLabel: "Owner Kind",
      legalClassLabel: "Legal Class",
      legalClassUnknown: "Unspecified",
      sourceLabel: "Boundary Source",
      confidenceLabel: "Confidence",
      zoningNotesLabel: "Zoning & Land-Use Notes",
      zoningNotesPlaceholder: "Zoning classification, floors, or internal notes for staff…",
      sources: {
        team_trace: "Team trace",
        gps_survey: "GPS survey",
        owner_plan: "Owner plan",
        registry: "Official registry",
        import: "CAD/GIS import",
        agent_trace: "Agent trace",
      },
      confidenceLevels: {
        low: "Low",
        medium: "Medium",
        high: "High",
      },
      submit: "Create Parcel",
      submitting: "Creating parcel…",
    },
    listingForm: {
      linkedStatusExistingTitle: "Linked to existing parcel",
      linkedStatusExistingBody:
        "The listing draft will automatically attach to this feature's linked parcel.",
      linkedStatusAutoParcelLabel: "Create and link parcel automatically before saving draft",
      linkedStatusAutoParcelHint:
        "Creates a new parcel record and links the GIS feature to it before creating the listing draft.",
      linkedStatusPointTitle: "Point location (no parcel polygon)",
      linkedStatusPointBody:
        "The listing draft will be created at these coordinates and can be linked to a parcel later.",
      titleArLabel: "Arabic Listing Title",
      titleArPlaceholder: "e.g. أرض للبناء في المزة — مقسم S115",
      titleEnLabel: "English Listing Title (optional)",
      titleEnPlaceholder: "e.g. Building Plot in Mezzeh — Parcel S115",
      categoryLabel: "Category",
      subtypeLabel: "Subtype",
      dealTypeLabel: "Deal Type",
      rentPeriodLabel: "Rent Period",
      rentPeriodMonth: "Monthly",
      rentPeriodYear: "Yearly",
      offerMethodLabel: "Offer Method",
      offerDeadlineLabel: "Offer Deadline",
      ownerKindLabel: "Owner Kind",
      areaLabel: "Area (m²)",
      areaPlaceholder: "Enter area in square metres",
      contactNameLabel: "Contact Name",
      contactNamePlaceholder: "Staff member or team name",
      contactPhoneLabel: "Contact Phone (optional for draft)",
      contactPhonePlaceholder: "+963944123456 or 0944123456",
      notesLabel: "Draft Description",
      notesPlaceholder: "Summary details for the listing draft…",
      submit: "Create Listing Draft",
      submitting: "Creating listing draft…",
    },
    success: {
      parcelCreatedTitle: "Parcel Created Successfully",
      parcelCreatedBody:
        "The draft parcel was saved and linked to this GIS feature on the map.",
      parcelLinkWarning:
        "The parcel was created, but persisting the linked parcel ID back onto the GIS feature failed.",
      listingCreatedTitle: "Listing Draft Created",
      listingCreatedBody:
        "Open Back Office to add pricing, photos, and submit the listing for review.",
      openParcels: "Open Parcels",
      openParcelDetail: "Open Created Parcel",
      openListings: "Open Listings",
      openListingDetail: "Edit Listing Draft",
      createListingNow: "Create Listing for This Parcel",
      done: "Done",
    },
    errors: {
      generic: "Could not complete the operation. Please check the fields and try again.",
      parcel_overlap: "This polygon overlaps an existing active parcel in the registry.",
      access_denied: "You do not have permission to perform this action.",
      invalid_input: "Some fields are invalid or missing. Please review your entries.",
      unknown_code: "The selected category or subtype is not in the active catalog.",
      conflict: "Version conflict detected. Refresh the map and try again.",
      storage_unavailable: "Storage service is currently unavailable. Please try again later.",
      outside_region: "Feature coordinates are outside Damascus & Rif Dimashq.",
      invalid_geometry: "Geometry is invalid (self-intersecting or under 1 m²).",
      polygon_required: "A Polygon or MultiPolygon feature is required to create a parcel.",
      point_or_polygon_required:
        "A Point, Polygon, or MultiPolygon feature is required to create a listing draft.",
      zone_required: "Cadastral zone is required when a numeric parcel number is specified.",
      title_required: "An Arabic title is required for the listing draft.",
      area_required: "Please enter a valid area greater than zero.",
      phone_invalid: "Please enter a valid phone number (e.g. +963944123456 or 0944123456).",
      deadline_required: "Please choose an offer deadline for auctions and tenders.",
      parcel_unavailable: "The linked parcel is unavailable for creating a listing with this role.",
    },
  },
};

const DICTIONARIES: Record<GisLang, PromoteStrings> = {
  ar: AR_STRINGS,
  en: EN_STRINGS,
};

export function getPromoteStrings(language: string): PromoteStrings {
  return DICTIONARIES[gisLang(language)];
}
