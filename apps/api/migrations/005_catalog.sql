-- Apply only with owner approval, first on an isolated Neon test branch.
-- Plan v4, packet V4-2 (docs/plans/v4-plan.md): the code lists move from the compiled seed into
-- the database, so the team edits categories in the back office without a code change.
BEGIN;

CREATE TABLE realestate.catalog_items (
  -- History entries name records by uuid; the key is (list, code).
  id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  list text NOT NULL CHECK (list IN ('listing_category','listing_subtype','deal_type',
    'offer_method','availability','owner_kind','investment_form','legal_class',
    'title_document','land_use','zoning','party_kind','state_body','right_type','amenity')),
  code text NOT NULL CHECK (code ~ '^[a-z][a-z0-9_]{0,47}$'),
  label_ar text NOT NULL CHECK (length(label_ar) BETWEEN 1 AND 120),
  label_en text NOT NULL CHECK (length(label_en) BETWEEN 1 AND 120),
  -- A subtype names its category; no other list takes a parent.
  parent_list text GENERATED ALWAYS AS
    (CASE WHEN list = 'listing_subtype' THEN 'listing_category' END) STORED,
  parent text,
  standards jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(standards) = 'object'),
  color text CHECK (color ~ '^#[0-9A-F]{6}$'),
  icon text CHECK (icon ~ '^[a-z][a-z0-9_]{0,47}$'),
  in_filters boolean NOT NULL DEFAULT true,
  position smallint NOT NULL DEFAULT 0 CHECK (position BETWEEN 0 AND 999),
  -- Codes the contract fixes: labels only.
  fixed boolean GENERATED ALWAYS AS (list IN ('deal_type','offer_method','availability',
    'owner_kind','legal_class','party_kind','right_type')) STORED,
  hidden_at timestamptz,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  -- 'system' for the seed. No foreign key: user ids are kept as text in the history too.
  created_by text NOT NULL DEFAULT 'system',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT 'system',
  PRIMARY KEY (list, code),
  CHECK ((parent_list IS NULL) = (parent IS NULL)),
  FOREIGN KEY (parent_list, parent) REFERENCES realestate.catalog_items(list, code)
);

ALTER TABLE realestate.history DROP CONSTRAINT history_entity_type_check;
ALTER TABLE realestate.history ADD CONSTRAINT history_entity_type_check
  CHECK (entity_type IN ('parcel','party','right','building_unit','listing','project',
    'project_unit','media','agency','setting','catalog_item'));

-- The category is any catalog code now; the API checks it against this table.
ALTER TABLE realestate.listings DROP CONSTRAINT listings_category_check;
ALTER TABLE realestate.listings ADD CONSTRAINT listings_category_check
  CHECK (category ~ '^[a-z][a-z0-9_]{0,47}$');

-- BEGIN catalog seed (generated from catalogSeed; do not edit)
INSERT INTO realestate.catalog_items (list, code, label_ar, label_en, parent, standards,
  color, icon, in_filters, position, hidden_at) VALUES
  ('listing_category', 'land_agricultural', 'أراضٍ وزراعي', 'Land and agricultural', NULL, '{"reso":"PropertyType.Land"}'::jsonb, NULL, NULL, true, 0, NULL),
  ('listing_category', 'residential', 'سكني', 'Residential', NULL, '{"lbcs":"function:1000","reso":"PropertyType.Residential"}'::jsonb, NULL, NULL, true, 1, NULL),
  ('listing_category', 'commercial', 'تجاري', 'Commercial', NULL, '{"lbcs":"function:2000","reso":"PropertyType.CommercialSale"}'::jsonb, NULL, NULL, true, 2, NULL),
  ('listing_category', 'projects_investment', 'مشاريع واستثمار', 'Projects and investment', NULL, '{"reso":"PropertyType.BusinessOpportunity"}'::jsonb, NULL, NULL, true, 3, now()),
  ('listing_category', 'industrial', 'صناعي', 'Industrial', NULL, '{"lbcs":"function:3000"}'::jsonb, NULL, NULL, true, 4, NULL),
  ('listing_category', 'tourism', 'سياحي', 'Tourism', NULL, '{"lbcs":"function:1300"}'::jsonb, NULL, NULL, true, 5, NULL),
  ('listing_category', 'mixed_use', 'متعدد الاستخدامات', 'Mixed use', NULL, '{}'::jsonb, NULL, NULL, true, 6, NULL);
INSERT INTO realestate.catalog_items (list, code, label_ar, label_en, parent, standards,
  color, icon, in_filters, position, hidden_at) VALUES
  ('listing_subtype', 'agricultural_land', 'أرض زراعية', 'Agricultural land', 'land_agricultural', '{"lbcs":"function:9000","reso":"PropertySubType.Agriculture"}'::jsonb, NULL, NULL, true, 0, NULL),
  ('listing_subtype', 'building_plot', 'أرض للبناء', 'Building plot', 'land_agricultural', '{"reso":"PropertySubType.UnimprovedLand"}'::jsonb, NULL, NULL, true, 1, NULL),
  ('listing_subtype', 'orchard', 'بستان', 'Orchard', 'land_agricultural', '{"lbcs":"function:9000","reso":"PropertySubType.Agriculture"}'::jsonb, NULL, NULL, true, 2, NULL),
  ('listing_subtype', 'farm', 'مزرعة', 'Farm', 'land_agricultural', '{"lbcs":"function:9000","reso":"PropertySubType.Farm"}'::jsonb, NULL, NULL, true, 3, NULL),
  ('listing_subtype', 'industrial_plot', 'أرض صناعية', 'Industrial plot', 'land_agricultural', '{"lbcs":"function:3000","reso":"PropertySubType.UnimprovedLand"}'::jsonb, NULL, NULL, true, 4, NULL),
  ('listing_subtype', 'apartment', 'شقة', 'Apartment', 'residential', '{"lbcs":"structure:1200","reso":"PropertySubType.Apartment"}'::jsonb, NULL, NULL, true, 5, NULL),
  ('listing_subtype', 'duplex', 'دوبلكس', 'Duplex apartment', 'residential', '{"lbcs":"structure:1200","reso":"PropertySubType.Apartment"}'::jsonb, NULL, NULL, true, 6, NULL),
  ('listing_subtype', 'studio', 'استوديو', 'Studio', 'residential', '{"lbcs":"structure:1200","reso":"PropertySubType.Apartment"}'::jsonb, NULL, NULL, true, 7, NULL),
  ('listing_subtype', 'courtyard_house', 'بيت عربي', 'Courtyard house', 'residential', '{"lbcs":"structure:1100","reso":"PropertySubType.SingleFamilyResidence"}'::jsonb, NULL, NULL, true, 8, NULL),
  ('listing_subtype', 'villa', 'فيلا', 'Villa', 'residential', '{"lbcs":"structure:1100","reso":"PropertySubType.SingleFamilyResidence"}'::jsonb, NULL, NULL, true, 9, NULL),
  ('listing_subtype', 'chalet', 'شاليه', 'Chalet', 'residential', '{"lbcs":"structure:1100"}'::jsonb, NULL, NULL, true, 10, NULL),
  ('listing_subtype', 'residential_building', 'بناء سكني كامل', 'Whole residential building', 'residential', '{"lbcs":"structure:1200","reso":"PropertySubType.MultiFamily"}'::jsonb, NULL, NULL, true, 11, NULL),
  ('listing_subtype', 'shop', 'محل تجاري', 'Shop', 'commercial', '{"lbcs":"structure:2200","reso":"PropertySubType.Retail"}'::jsonb, NULL, NULL, true, 12, NULL),
  ('listing_subtype', 'showroom', 'صالة عرض', 'Showroom', 'commercial', '{"lbcs":"structure:2200","reso":"PropertySubType.Retail"}'::jsonb, NULL, NULL, true, 13, NULL),
  ('listing_subtype', 'office', 'مكتب', 'Office', 'commercial', '{"lbcs":"structure:2100","reso":"PropertySubType.Office"}'::jsonb, NULL, NULL, true, 14, NULL),
  ('listing_subtype', 'clinic', 'عيادة', 'Clinic', 'commercial', '{"lbcs":"function:6500","reso":"PropertySubType.Office"}'::jsonb, NULL, NULL, true, 15, NULL),
  ('listing_subtype', 'warehouse', 'مستودع', 'Warehouse', 'commercial', '{"lbcs":"structure:2000","reso":"PropertySubType.Warehouse"}'::jsonb, NULL, NULL, true, 16, NULL),
  ('listing_subtype', 'workshop', 'ورشة', 'Workshop', 'commercial', '{"lbcs":"function:3000","reso":"PropertySubType.Industrial"}'::jsonb, NULL, NULL, true, 17, NULL),
  ('listing_subtype', 'factory', 'معمل', 'Factory', 'commercial', '{"lbcs":"function:3000","reso":"PropertySubType.Industrial"}'::jsonb, NULL, NULL, true, 18, NULL),
  ('listing_subtype', 'hotel', 'فندق', 'Hotel', 'commercial', '{"lbcs":"function:1300","reso":"PropertySubType.HotelMotel"}'::jsonb, NULL, NULL, true, 19, NULL),
  ('listing_subtype', 'commercial_building', 'بناء تجاري كامل', 'Whole commercial building', 'commercial', '{"lbcs":"structure:2000"}'::jsonb, NULL, NULL, true, 20, NULL),
  ('listing_subtype', 'residential_project', 'مشروع سكني', 'Residential project', 'projects_investment', '{"lbcs":"function:1000"}'::jsonb, NULL, NULL, true, 21, NULL),
  ('listing_subtype', 'commercial_project', 'مشروع تجاري', 'Commercial project', 'projects_investment', '{"lbcs":"function:2000"}'::jsonb, NULL, NULL, true, 22, NULL),
  ('listing_subtype', 'industrial_project', 'مشروع صناعي', 'Industrial project', 'projects_investment', '{"lbcs":"function:3000"}'::jsonb, NULL, NULL, true, 23, NULL),
  ('listing_subtype', 'tourism_project', 'مشروع سياحي', 'Tourism project', 'projects_investment', '{"lbcs":"function:1300"}'::jsonb, NULL, NULL, true, 24, NULL),
  ('listing_subtype', 'agricultural_project', 'مشروع زراعي', 'Agricultural project', 'projects_investment', '{"lbcs":"function:9000"}'::jsonb, NULL, NULL, true, 25, NULL),
  ('listing_subtype', 'investment_opportunity', 'فرصة استثمارية', 'Investment opportunity', 'projects_investment', '{"reso":"PropertyType.BusinessOpportunity"}'::jsonb, NULL, NULL, true, 26, NULL),
  ('listing_subtype', 'industrial_land', 'أرض في منطقة صناعية', 'Land in an industrial zone', 'industrial', '{"lbcs":"function:3000"}'::jsonb, NULL, NULL, true, 27, NULL),
  ('listing_subtype', 'industrial_facility', 'منشأة صناعية', 'Industrial facility', 'industrial', '{"lbcs":"function:3000"}'::jsonb, NULL, NULL, true, 28, NULL),
  ('listing_subtype', 'tourism_land', 'أرض سياحية', 'Tourism land', 'tourism', '{"lbcs":"function:1300"}'::jsonb, NULL, NULL, true, 29, NULL),
  ('listing_subtype', 'tourism_facility', 'منشأة سياحية', 'Tourism facility', 'tourism', '{"lbcs":"function:1300"}'::jsonb, NULL, NULL, true, 30, NULL),
  ('listing_subtype', 'mixed_use_land', 'أرض متعددة الاستخدامات', 'Mixed-use land', 'mixed_use', '{}'::jsonb, NULL, NULL, true, 31, NULL),
  ('listing_subtype', 'mixed_use_building', 'مبنى متعدد الاستخدامات', 'Mixed-use building', 'mixed_use', '{}'::jsonb, NULL, NULL, true, 32, NULL);
INSERT INTO realestate.catalog_items (list, code, label_ar, label_en, parent, standards,
  color, icon, in_filters, position, hidden_at) VALUES
  ('deal_type', 'sale', 'بيع', 'Sale', NULL, '{}'::jsonb, NULL, NULL, true, 0, NULL),
  ('deal_type', 'rent', 'إيجار', 'Rent', NULL, '{"ladm":"LA_RightType.lease"}'::jsonb, NULL, NULL, true, 1, NULL),
  ('deal_type', 'investment', 'استثمار طويل الأجل', 'Long-term investment', NULL, '{"ladm":"LA_RightType.usufruct"}'::jsonb, NULL, NULL, true, 2, NULL),
  ('deal_type', 'partnership', 'تشاركية', 'Public-private partnership', NULL, '{}'::jsonb, NULL, NULL, true, 3, NULL),
  ('deal_type', 'project', 'مشروع', 'Project', NULL, '{}'::jsonb, NULL, NULL, true, 4, NULL);
INSERT INTO realestate.catalog_items (list, code, label_ar, label_en, parent, standards,
  color, icon, in_filters, position, hidden_at) VALUES
  ('offer_method', 'direct', 'عرض مباشر', 'Direct offer', NULL, '{}'::jsonb, NULL, NULL, true, 0, NULL),
  ('offer_method', 'auction', 'مزايدة علنية', 'Public auction', NULL, '{}'::jsonb, NULL, NULL, true, 1, NULL),
  ('offer_method', 'tender', 'مناقصة', 'Tender', NULL, '{}'::jsonb, NULL, NULL, true, 2, NULL);
INSERT INTO realestate.catalog_items (list, code, label_ar, label_en, parent, standards,
  color, icon, in_filters, position, hidden_at) VALUES
  ('availability', 'available', 'متاحة', 'Available', NULL, '{}'::jsonb, NULL, NULL, true, 0, NULL),
  ('availability', 'under_contract', 'عقد سارٍ', 'Under contract', NULL, '{}'::jsonb, NULL, NULL, true, 1, NULL),
  ('availability', 'legal_review', 'قيد المراجعة القانونية', 'Under legal review', NULL, '{}'::jsonb, NULL, NULL, true, 2, NULL);
INSERT INTO realestate.catalog_items (list, code, label_ar, label_en, parent, standards,
  color, icon, in_filters, position, hidden_at) VALUES
  ('owner_kind', 'state', 'جهة حكومية', 'State body', NULL, '{"ladm":"LA_PartyType.nonNaturalPerson"}'::jsonb, '#1C6B4C', NULL, true, 0, NULL),
  ('owner_kind', 'municipality', 'بلدية', 'Municipality', NULL, '{"ladm":"LA_PartyType.nonNaturalPerson"}'::jsonb, '#2F7FA3', NULL, true, 1, NULL),
  ('owner_kind', 'waqf', 'وقف', 'Waqf', NULL, '{"ladm":"LA_PartyType.nonNaturalPerson"}'::jsonb, '#8A5AA8', NULL, true, 2, NULL),
  ('owner_kind', 'cooperative', 'جمعية تعاونية', 'Cooperative', NULL, '{"ladm":"LA_PartyType.nonNaturalPerson"}'::jsonb, '#C26B2D', NULL, true, 3, NULL),
  ('owner_kind', 'private', 'ملكية خاصة', 'Private owner', NULL, '{}'::jsonb, '#78827D', NULL, true, 4, NULL);
INSERT INTO realestate.catalog_items (list, code, label_ar, label_en, parent, standards,
  color, icon, in_filters, position, hidden_at) VALUES
  ('investment_form', 'usufruct_lease', 'استثمار بحق الانتفاع', 'Usufruct lease', NULL, '{"ladm":"LA_RightType.usufruct"}'::jsonb, NULL, NULL, true, 0, NULL),
  ('investment_form', 'bot', 'بناء وتشغيل ونقل', 'Build-operate-transfer (BOT)', NULL, '{}'::jsonb, NULL, NULL, true, 1, NULL),
  ('investment_form', 'ppp_contract', 'عقد تشاركية (القانون ٥ لعام ٢٠١٦)', 'PPP contract (Law 5/2016)', NULL, '{}'::jsonb, NULL, NULL, true, 2, NULL);
INSERT INTO realestate.catalog_items (list, code, label_ar, label_en, parent, standards,
  color, icon, in_filters, position, hidden_at) VALUES
  ('legal_class', 'mulk', 'ملك', 'Freehold (mulk)', NULL, '{"ladm":"LA_RightType.ownership","lbcs":"ownership:1000"}'::jsonb, NULL, NULL, true, 0, NULL),
  ('legal_class', 'amiri', 'أميرية', 'State land (amiri)', NULL, '{"lbcs":"ownership:4000"}'::jsonb, NULL, NULL, true, 1, NULL),
  ('legal_class', 'matruka_murfaqa', 'متروكة مرفقة', 'Communal (matruka murfaqa)', NULL, '{"lbcs":"ownership:7000"}'::jsonb, NULL, NULL, true, 2, NULL),
  ('legal_class', 'matruka_mahmiya', 'متروكة محمية', 'Public (matruka mahmiya)', NULL, '{"lbcs":"ownership:4000"}'::jsonb, NULL, NULL, true, 3, NULL),
  ('legal_class', 'khaliya_mubaha', 'خالية مباحة', 'Unclaimed (khaliya mubaha)', NULL, '{"lbcs":"ownership:4000"}'::jsonb, NULL, NULL, true, 4, NULL),
  ('legal_class', 'waqf', 'وقف', 'Endowment (waqf)', NULL, '{"lbcs":"ownership:6000"}'::jsonb, NULL, NULL, true, 5, NULL);
INSERT INTO realestate.catalog_items (list, code, label_ar, label_en, parent, standards,
  color, icon, in_filters, position, hidden_at) VALUES
  ('title_document', 'green_title', 'طابو أخضر', 'Registered title deed', NULL, '{"ladm":"LA_AdministrativeSourceType.title"}'::jsonb, NULL, NULL, true, 0, NULL),
  ('title_document', 'shares_title', 'طابو أسهم', 'Registered title in shares', NULL, '{"ladm":"LA_AdministrativeSourceType.title"}'::jsonb, NULL, NULL, true, 1, NULL),
  ('title_document', 'court_ruling', 'حكم محكمة', 'Court ruling', NULL, '{}'::jsonb, NULL, NULL, true, 2, NULL),
  ('title_document', 'notary_agency', 'وكالة كاتب عدل', 'Notarised power of attorney', NULL, '{}'::jsonb, NULL, NULL, true, 3, NULL),
  ('title_document', 'sale_contract', 'عقد بيع', 'Sale contract', NULL, '{"ladm":"LA_AdministrativeSourceType.deed"}'::jsonb, NULL, NULL, true, 4, NULL),
  ('title_document', 'housing_allocation', 'تخصيص جمعية أو مؤسسة إسكان', 'Housing cooperative or agency allocation', NULL, '{}'::jsonb, NULL, NULL, true, 5, NULL),
  ('title_document', 'other', 'غير ذلك', 'Other', NULL, '{}'::jsonb, NULL, NULL, true, 6, NULL);
INSERT INTO realestate.catalog_items (list, code, label_ar, label_en, parent, standards,
  color, icon, in_filters, position, hidden_at) VALUES
  ('land_use', 'agricultural', 'زراعي', 'Agricultural', NULL, '{"lbcs":"function:9000"}'::jsonb, NULL, NULL, true, 0, NULL),
  ('land_use', 'residential', 'سكني', 'Residential', NULL, '{"lbcs":"function:1000"}'::jsonb, NULL, NULL, true, 1, NULL),
  ('land_use', 'commercial', 'تجاري', 'Commercial', NULL, '{"lbcs":"function:2000"}'::jsonb, NULL, NULL, true, 2, NULL),
  ('land_use', 'industrial', 'صناعي', 'Industrial', NULL, '{"lbcs":"function:3000"}'::jsonb, NULL, NULL, true, 3, NULL),
  ('land_use', 'mixed', 'مختلط', 'Mixed use', NULL, '{"reso":"PropertySubType.MixedUse"}'::jsonb, NULL, NULL, true, 4, NULL),
  ('land_use', 'public_facility', 'مرفق عام', 'Public facility', NULL, '{"lbcs":"function:6000"}'::jsonb, NULL, NULL, true, 5, NULL),
  ('land_use', 'religious', 'ديني', 'Religious', NULL, '{"lbcs":"function:6600"}'::jsonb, NULL, NULL, true, 6, NULL),
  ('land_use', 'tourism', 'سياحي', 'Tourism', NULL, '{"lbcs":"function:1300"}'::jsonb, NULL, NULL, true, 7, NULL),
  ('land_use', 'infrastructure', 'بنية تحتية', 'Infrastructure', NULL, '{"lbcs":"function:4000"}'::jsonb, NULL, NULL, true, 8, NULL),
  ('land_use', 'green_space', 'مساحة خضراء', 'Green space', NULL, '{"lbcs":"function:5000"}'::jsonb, NULL, NULL, true, 9, NULL),
  ('land_use', 'forest', 'حراج', 'Forest', NULL, '{"lbcs":"function:9000"}'::jsonb, NULL, NULL, true, 10, NULL),
  ('land_use', 'vacant', 'أرض فضاء', 'Vacant', NULL, '{"lbcs":"activity:9000"}'::jsonb, NULL, NULL, true, 11, NULL);
INSERT INTO realestate.catalog_items (list, code, label_ar, label_en, parent, standards,
  color, icon, in_filters, position, hidden_at) VALUES
  ('zoning', 'residential_zone', 'منطقة سكنية', 'Residential zone', NULL, '{"lbcs":"function:1000"}'::jsonb, NULL, NULL, true, 0, NULL),
  ('zoning', 'commercial_zone', 'منطقة تجارية', 'Commercial zone', NULL, '{"lbcs":"function:2000"}'::jsonb, NULL, NULL, true, 1, NULL),
  ('zoning', 'industrial_zone', 'منطقة صناعية', 'Industrial zone', NULL, '{"lbcs":"function:3000"}'::jsonb, NULL, NULL, true, 2, NULL),
  ('zoning', 'agricultural_zone', 'منطقة زراعية', 'Agricultural zone', NULL, '{"lbcs":"function:9000"}'::jsonb, NULL, NULL, true, 3, NULL),
  ('zoning', 'public_services_zone', 'منطقة خدمات عامة', 'Public services zone', NULL, '{"lbcs":"function:6000"}'::jsonb, NULL, NULL, true, 4, NULL),
  ('zoning', 'tourism_zone', 'منطقة سياحية', 'Tourism zone', NULL, '{"lbcs":"function:1300"}'::jsonb, NULL, NULL, true, 5, NULL),
  ('zoning', 'protected_zone', 'منطقة حماية', 'Protected zone', NULL, '{"ladm":"LA_RestrictionType.monument"}'::jsonb, NULL, NULL, true, 6, NULL),
  ('zoning', 'redevelopment_zone', 'منطقة تنظيمية قيد التطوير', 'Redevelopment zone', NULL, '{}'::jsonb, NULL, NULL, true, 7, NULL),
  ('zoning', 'outside_master_plan', 'خارج المخطط التنظيمي', 'Outside the master plan', NULL, '{}'::jsonb, NULL, NULL, true, 8, NULL),
  ('zoning', 'informal_area', 'منطقة مخالفات', 'Informal settlement', NULL, '{}'::jsonb, NULL, NULL, true, 9, NULL);
INSERT INTO realestate.catalog_items (list, code, label_ar, label_en, parent, standards,
  color, icon, in_filters, position, hidden_at) VALUES
  ('party_kind', 'person', 'شخص', 'Person', NULL, '{"ladm":"LA_PartyType.naturalPerson","lbcs":"ownership:1000"}'::jsonb, NULL, NULL, true, 0, NULL),
  ('party_kind', 'company', 'شركة', 'Company', NULL, '{"ladm":"LA_PartyType.nonNaturalPerson","lbcs":"ownership:1000"}'::jsonb, NULL, NULL, true, 1, NULL),
  ('party_kind', 'state_body', 'جهة حكومية', 'State body', NULL, '{"ladm":"LA_PartyType.nonNaturalPerson","lbcs":"ownership:4000"}'::jsonb, NULL, NULL, true, 2, NULL),
  ('party_kind', 'municipality', 'بلدية', 'Municipality', NULL, '{"ladm":"LA_PartyType.nonNaturalPerson","lbcs":"ownership:4000"}'::jsonb, NULL, NULL, true, 3, NULL),
  ('party_kind', 'waqf', 'وقف', 'Waqf', NULL, '{"ladm":"LA_PartyType.nonNaturalPerson","lbcs":"ownership:6000"}'::jsonb, NULL, NULL, true, 4, NULL),
  ('party_kind', 'cooperative', 'جمعية تعاونية', 'Cooperative', NULL, '{"ladm":"LA_PartyType.nonNaturalPerson","lbcs":"ownership:6000"}'::jsonb, NULL, NULL, true, 5, NULL);
INSERT INTO realestate.catalog_items (list, code, label_ar, label_en, parent, standards,
  color, icon, in_filters, position, hidden_at) VALUES
  ('state_body', 'ministry_agriculture', 'وزارة الزراعة', 'Ministry of Agriculture', NULL, '{}'::jsonb, NULL, NULL, true, 0, NULL),
  ('state_body', 'ministry_finance', 'وزارة المالية', 'Ministry of Finance', NULL, '{}'::jsonb, NULL, NULL, true, 1, NULL),
  ('state_body', 'ministry_public_works_housing', 'وزارة الأشغال العامة والإسكان', 'Ministry of Public Works and Housing', NULL, '{}'::jsonb, NULL, NULL, true, 2, NULL),
  ('state_body', 'ministry_local_administration', 'وزارة الإدارة المحلية والبيئة', 'Ministry of Local Administration and Environment', NULL, '{}'::jsonb, NULL, NULL, true, 3, NULL),
  ('state_body', 'ministry_awqaf', 'وزارة الأوقاف', 'Ministry of Awqaf', NULL, '{}'::jsonb, NULL, NULL, true, 4, NULL),
  ('state_body', 'ministry_defence', 'وزارة الدفاع', 'Ministry of Defence', NULL, '{}'::jsonb, NULL, NULL, true, 5, NULL),
  ('state_body', 'cadastral_directorate', 'المديرية العامة للمصالح العقارية', 'General Directorate of Cadastral Affairs', NULL, '{}'::jsonb, NULL, NULL, true, 6, NULL),
  ('state_body', 'general_housing_establishment', 'المؤسسة العامة للإسكان', 'General Housing Establishment', NULL, '{}'::jsonb, NULL, NULL, true, 7, NULL),
  ('state_body', 'damascus_governorate', 'محافظة دمشق', 'Damascus Governorate', NULL, '{}'::jsonb, NULL, NULL, true, 8, NULL),
  ('state_body', 'rif_dimashq_governorate', 'محافظة ريف دمشق', 'Rif Dimashq Governorate', NULL, '{}'::jsonb, NULL, NULL, true, 9, NULL);
INSERT INTO realestate.catalog_items (list, code, label_ar, label_en, parent, standards,
  color, icon, in_filters, position, hidden_at) VALUES
  ('right_type', 'ownership', 'ملكية', 'Ownership', NULL, '{"ladm":"LA_RightType.ownership"}'::jsonb, NULL, NULL, true, 0, NULL),
  ('right_type', 'usufruct', 'حق انتفاع', 'Usufruct', NULL, '{"ladm":"LA_RightType.usufruct"}'::jsonb, NULL, NULL, true, 1, NULL),
  ('right_type', 'mortgage', 'رهن', 'Mortgage', NULL, '{"ladm":"LA_RestrictionType.mortgage"}'::jsonb, NULL, NULL, true, 2, NULL),
  ('right_type', 'easement', 'حق ارتفاق', 'Easement', NULL, '{"ladm":"LA_RestrictionType.servitude"}'::jsonb, NULL, NULL, true, 3, NULL),
  ('right_type', 'dispute', 'إشارة دعوى', 'Dispute', NULL, '{}'::jsonb, NULL, NULL, true, 4, NULL);
INSERT INTO realestate.catalog_items (list, code, label_ar, label_en, parent, standards,
  color, icon, in_filters, position, hidden_at) VALUES
  ('amenity', 'elevator', 'مصعد', 'Elevator', NULL, '{"reso":"InteriorFeatures.Elevator"}'::jsonb, NULL, NULL, true, 0, NULL),
  ('amenity', 'parking', 'موقف سيارات', 'Parking', NULL, '{}'::jsonb, NULL, NULL, true, 1, NULL),
  ('amenity', 'solar_power', 'طاقة شمسية', 'Solar power', NULL, '{"reso":"GreenEnergyGeneration.Solar"}'::jsonb, NULL, NULL, true, 2, NULL),
  ('amenity', 'generator', 'مولّدة', 'Generator', NULL, '{"reso":"Electric.Generator"}'::jsonb, NULL, NULL, true, 3, NULL),
  ('amenity', 'water_well', 'بئر ماء', 'Water well', NULL, '{"reso":"WaterSource.Well"}'::jsonb, NULL, NULL, true, 4, NULL),
  ('amenity', 'furnished', 'مفروش', 'Furnished', NULL, '{"reso":"Furnished.Furnished"}'::jsonb, NULL, NULL, true, 5, NULL),
  ('amenity', 'balcony', 'شرفة', 'Balcony', NULL, '{"reso":"ExteriorFeatures.Balcony"}'::jsonb, NULL, NULL, true, 6, NULL),
  ('amenity', 'garden', 'حديقة', 'Garden', NULL, '{"reso":"ExteriorFeatures.Garden"}'::jsonb, NULL, NULL, true, 7, NULL),
  ('amenity', 'central_heating', 'تدفئة مركزية', 'Central heating', NULL, '{"reso":"Heating.Central"}'::jsonb, NULL, NULL, true, 8, NULL);
-- END catalog seed

REVOKE ALL ON ALL TABLES IN SCHEMA realestate FROM PUBLIC;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA realestate FROM PUBLIC;
COMMIT;
