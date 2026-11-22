import assert from 'node:assert/strict';
import test from 'node:test';
import {
  formatUnitSummaryLabel,
  getApartmentPresetsForCategory,
  getFeaturePoolForCategory,
  getUnitDisplayType,
  inferApartmentCategoryFromUnitType,
  normalizeFeaturesList,
  syncLegacyUnitType,
} from './unitStructures';

test('inferApartmentCategoryFromUnitType maps legacy UnitType cleanly', () => {
  assert.equal(inferApartmentCategoryFromUnitType('Room'), 'Residential');
  assert.equal(inferApartmentCategoryFromUnitType('Bedroom'), 'Residential');
  assert.equal(inferApartmentCategoryFromUnitType('Room & Parlour'), 'Residential');
  assert.equal(inferApartmentCategoryFromUnitType('Shop'), 'Commercial');
  assert.equal(inferApartmentCategoryFromUnitType('Container Shop'), 'Commercial');
  assert.equal(inferApartmentCategoryFromUnitType('Kiosk'), 'Commercial');
});

test('getApartmentPresetsForCategory separates Residential and Commercial structures', () => {
  const resPresets = getApartmentPresetsForCategory('Residential');
  const comPresets = getApartmentPresetsForCategory('Commercial');

  assert.equal(resPresets.some((p) => p.name === 'Mini Flat (Self-Contained with Balcony)'), true);
  assert.equal(resPresets.some((p) => p.name === 'Single Room (Gate-Adjacent)'), true);
  assert.equal(resPresets.some((p) => p.name === 'Lock-Up Shop'), false);

  assert.equal(comPresets.some((p) => p.name === 'Lock-Up Shop'), true);
  assert.equal(comPresets.some((p) => p.name === 'Commercial Container Space'), true);
  assert.equal(comPresets.some((p) => p.name === 'Small Kiosk'), true);
  assert.equal(comPresets.some((p) => p.name === 'Mini Flat'), false);
});

test('syncLegacyUnitType preserves backwards-compatible UnitType enum values', () => {
  assert.equal(
    syncLegacyUnitType('Room', 'Residential', 'Mini Flat (Self-Contained with Balcony)'),
    'Room & Parlour'
  );
  assert.equal(
    syncLegacyUnitType('Room & Parlour', 'Commercial', 'Small Kiosk'),
    'Kiosk'
  );
  assert.equal(
    syncLegacyUnitType('Shop', 'Residential', 'Custom Studio Flat'),
    'Room'
  );
  assert.equal(
    syncLegacyUnitType('Room', 'Commercial', 'Custom Warehouse Bay'),
    'Shop'
  );
});

test('normalizeFeaturesList deduplicates case-insensitively and limits length', () => {
  const normalized = normalizeFeaturesList([
    ' Balcony ',
    'balcony',
    'Prepaid Meter',
    '  ',
    'Private Kitchen',
  ]);
  assert.deepEqual(normalized, ['Balcony', 'Prepaid Meter', 'Private Kitchen']);

  const pool = getFeaturePoolForCategory('Residential', 'Mini Flat (Self-Contained with Balcony)', [
    'Solar Inverter',
  ]);
  assert.equal(pool.includes('Balcony'), true);
  assert.equal(pool.includes('Solar Inverter'), true);
});

test('getUnitDisplayType and formatUnitSummaryLabel prefer apartmentType while supporting legacy units', () => {
  assert.equal(
    getUnitDisplayType({ name: 'Room 1 (Single Room)', type: 'Room', apartmentType: undefined }),
    'Room'
  );
  assert.equal(
    getUnitDisplayType({
      name: 'Room 1 (Single Room)',
      type: 'Room & Parlour',
      apartmentType: 'Mini Flat (Self-Contained with Balcony)',
    }),
    'Mini Flat (Self-Contained with Balcony)'
  );
  assert.equal(
    formatUnitSummaryLabel({
      code: 'Room 1',
      name: 'Room 1 (Single Room)',
      apartmentType: 'Single Room (Gate-Adjacent)',
    }),
    'Room 1 · Single Room (Gate-Adjacent)'
  );
});
