import type { ApartmentCategory, Unit, UnitType } from '../types/rental';

export interface UnitStructurePreset {
  id: string;
  category: ApartmentCategory;
  name: string;
  legacyUnitType: UnitType;
  defaultFeatures: string[];
}

export const UNIT_STRUCTURE_PRESETS: UnitStructurePreset[] = [
  // Residential
  {
    id: 'res-mini-flat-balcony',
    category: 'Residential',
    name: 'Mini Flat (Self-Contained with Balcony)',
    legacyUnitType: 'Room & Parlour',
    defaultFeatures: [
      'Room & Parlor',
      'Private Kitchen',
      'Private Toilet & Bathroom',
      'Balcony',
    ],
  },
  {
    id: 'res-mini-flat-no-balcony',
    category: 'Residential',
    name: 'Mini Flat (Self-Contained without Balcony)',
    legacyUnitType: 'Room & Parlour',
    defaultFeatures: [
      'Room & Parlor',
      'Private Kitchen',
      'Private Toilet & Bathroom',
    ],
  },
  {
    id: 'res-mini-flat',
    category: 'Residential',
    name: 'Mini Flat',
    legacyUnitType: 'Room & Parlour',
    defaultFeatures: [
      'Room & Parlor',
      'Private Kitchen',
      'Private Toilet & Bathroom',
    ],
  },
  {
    id: 'res-room-parlor-ensuite',
    category: 'Residential',
    name: 'Room & Parlor (En-suite, No Kitchen)',
    legacyUnitType: 'Room & Parlour',
    defaultFeatures: [
      'Room & Parlor',
      'Internal Toilet & Bathroom (En-suite)',
      'No Kitchen',
    ],
  },
  {
    id: 'res-room-parlor-shared',
    category: 'Residential',
    name: 'Room & Parlor (Shared Facilities)',
    legacyUnitType: 'Room & Parlour',
    defaultFeatures: [
      'Room & Parlor',
      'Shared Kitchen',
      'Shared Bathroom',
      'Shared Toilet',
    ],
  },
  {
    id: 'res-single-room-standard',
    category: 'Residential',
    name: 'Single Room (Standard)',
    legacyUnitType: 'Room',
    defaultFeatures: [
      'Single Room',
      'Shared Kitchen',
      'Shared Bathroom',
      'Shared Toilet',
    ],
  },
  {
    id: 'res-single-room-gate',
    category: 'Residential',
    name: 'Single Room (Gate-Adjacent)',
    legacyUnitType: 'Room',
    defaultFeatures: [
      'Single Room',
      'Gate-Adjacent',
      'Shared Kitchen',
      'Shared Bathroom',
      'Shared Toilet',
    ],
  },
  // Commercial
  {
    id: 'com-lock-up-shop',
    category: 'Commercial',
    name: 'Lock-Up Shop',
    legacyUnitType: 'Shop',
    defaultFeatures: ['Lock-Up Shop Space', 'Commercial Frontage'],
  },
  {
    id: 'com-container-space',
    category: 'Commercial',
    name: 'Commercial Container Space',
    legacyUnitType: 'Container Shop',
    defaultFeatures: ['Commercial Container Space', 'Courtyard Access'],
  },
  {
    id: 'com-small-kiosk',
    category: 'Commercial',
    name: 'Small Kiosk',
    legacyUnitType: 'Kiosk',
    defaultFeatures: ['Small Kiosk', 'Gatehouse / Frontage Spot'],
  },
];

export const RESIDENTIAL_FEATURE_POOL: string[] = [
  'Room & Parlor',
  'Single Room',
  'Private Kitchen',
  'Shared Kitchen',
  'No Kitchen',
  'Private Toilet & Bathroom',
  'Internal Toilet & Bathroom (En-suite)',
  'Shared Bathroom',
  'Shared Toilet',
  'Balcony',
  'Gate-Adjacent',
  'Prepaid Meter',
  'Tiled Floor',
  'Separate Entrance',
];

export const COMMERCIAL_FEATURE_POOL: string[] = [
  'Lock-Up Shop Space',
  'Commercial Container Space',
  'Small Kiosk',
  'Commercial Frontage',
  'Courtyard Access',
  'Gatehouse / Frontage Spot',
  'POS / Frontage Counter',
  'Prepaid Meter',
  'Roll-Up Shutter',
];

export function inferApartmentCategoryFromUnitType(type?: UnitType): ApartmentCategory {
  if (type === 'Shop' || type === 'Kiosk' || type === 'Container Shop') {
    return 'Commercial';
  }
  return 'Residential';
}

export function getApartmentPresetsForCategory(category: ApartmentCategory): UnitStructurePreset[] {
  return UNIT_STRUCTURE_PRESETS.filter((p) => p.category === category);
}

export function findStructurePresetByName(name?: string): UnitStructurePreset | undefined {
  const normalized = (name || '').trim().toLowerCase();
  if (!normalized) return undefined;
  return UNIT_STRUCTURE_PRESETS.find((p) => p.name.toLowerCase() === normalized);
}

export function normalizeFeaturesList(features?: string[] | string): string[] {
  const rawList = Array.isArray(features)
    ? features
    : typeof features === 'string'
    ? features.split(/[|,;]+/)
    : [];

  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of rawList) {
    const trimmed = String(item || '').trim().slice(0, 80);
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
    if (out.length >= 20) break;
  }
  return out;
}

export function getFeaturePoolForCategory(
  category: ApartmentCategory,
  presetName?: string,
  currentFeatures?: string[]
): string[] {
  const basePool = category === 'Commercial' ? COMMERCIAL_FEATURE_POOL : RESIDENTIAL_FEATURE_POOL;
  const preset = findStructurePresetByName(presetName);
  return normalizeFeaturesList([
    ...(preset?.defaultFeatures || []),
    ...basePool,
    ...(currentFeatures || []),
  ]);
}

export function syncLegacyUnitType(
  currentType: UnitType,
  category: ApartmentCategory,
  apartmentType?: string
): UnitType {
  const preset = findStructurePresetByName(apartmentType);
  if (preset) return preset.legacyUnitType;

  const isCurrentCommercial =
    currentType === 'Shop' || currentType === 'Kiosk' || currentType === 'Container Shop';
  if (category === 'Commercial' && !isCurrentCommercial) {
    return 'Shop';
  }
  if (category === 'Residential' && isCurrentCommercial) {
    return 'Room';
  }
  return currentType;
}

export function getUnitDisplayType(
  unit: Pick<Unit, 'name' | 'type' | 'apartmentType'>
): string {
  return unit.apartmentType?.trim() || unit.type;
}

export function formatUnitSummaryLabel(
  unit: Pick<Unit, 'code' | 'name' | 'apartmentType'>
): string {
  const descriptor = unit.apartmentType?.trim() || unit.name;
  return descriptor && descriptor.toLowerCase() !== unit.code.toLowerCase()
    ? `${unit.code} · ${descriptor}`
    : unit.code;
}
