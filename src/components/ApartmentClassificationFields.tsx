import React, { useState } from 'react';
import { Plus, Sparkles } from 'lucide-react';
import {
  findStructurePresetByName,
  getApartmentPresetsForCategory,
  getFeaturePoolForCategory,
  normalizeFeaturesList,
} from '../data/unitStructures';
import type { ApartmentCategory } from '../types/rental';

interface ApartmentClassificationFieldsProps {
  idPrefix: string;
  apartmentCategory: ApartmentCategory;
  apartmentType: string;
  features: string[];
  onChange: (next: {
    apartmentCategory: ApartmentCategory;
    apartmentType: string;
    features: string[];
  }) => void;
  title?: string;
  subtitle?: string;
}

export function ApartmentClassificationFields({
  idPrefix,
  apartmentCategory,
  apartmentType,
  features,
  onChange,
  title = 'Apartment Type & Features',
  subtitle,
}: ApartmentClassificationFieldsProps) {
  const [customFeatureDraft, setCustomFeatureDraft] = useState('');
  const [isCustomMode, setIsCustomMode] = useState<boolean>(() => {
    const trimmed = apartmentType.trim();
    return Boolean(trimmed && !findStructurePresetByName(trimmed));
  });

  const presets = getApartmentPresetsForCategory(apartmentCategory);
  const matchedPreset = findStructurePresetByName(apartmentType);
  const selectValue = isCustomMode
    ? '__CUSTOM__'
    : matchedPreset && matchedPreset.category === apartmentCategory
    ? matchedPreset.name
    : apartmentType.trim()
    ? '__CUSTOM__'
    : '';

  const showFeaturesEditor = Boolean(apartmentType.trim() || isCustomMode || features.length > 0);
  const featurePool = getFeaturePoolForCategory(apartmentCategory, apartmentType, features);

  const handleCategoryChange = (nextCategory: ApartmentCategory) => {
    if (nextCategory === apartmentCategory) return;
    const currentIsPresetInOtherCat =
      matchedPreset && matchedPreset.category !== nextCategory;
    onChange({
      apartmentCategory: nextCategory,
      apartmentType: currentIsPresetInOtherCat ? '' : apartmentType,
      features: currentIsPresetInOtherCat ? [] : features,
    });
    if (currentIsPresetInOtherCat) {
      setIsCustomMode(false);
    }
  };

  const handleSelectType = (val: string) => {
    if (val === '__CUSTOM__') {
      setIsCustomMode(true);
      onChange({
        apartmentCategory,
        apartmentType: matchedPreset ? '' : apartmentType,
        features,
      });
      return;
    }
    setIsCustomMode(false);
    if (!val) {
      onChange({
        apartmentCategory,
        apartmentType: '',
        features: [],
      });
      return;
    }
    const preset = findStructurePresetByName(val);
    onChange({
      apartmentCategory,
      apartmentType: preset?.name || val,
      features: preset ? [...preset.defaultFeatures] : features,
    });
  };

  const handleToggleFeature = (featureLabel: string) => {
    const lower = featureLabel.toLowerCase();
    const exists = features.some((f) => f.toLowerCase() === lower);
    const nextFeatures = exists
      ? features.filter((f) => f.toLowerCase() !== lower)
      : normalizeFeaturesList([...features, featureLabel]);
    onChange({
      apartmentCategory,
      apartmentType,
      features: nextFeatures,
    });
  };

  const handleAddCustomFeature = () => {
    const trimmed = customFeatureDraft.trim();
    if (!trimmed) return;
    const nextFeatures = normalizeFeaturesList([...features, trimmed]);
    setCustomFeatureDraft('');
    onChange({
      apartmentCategory,
      apartmentType,
      features: nextFeatures,
    });
  };

  return (
    <div className="hig-card-inset p-3.5 sm:p-4 space-y-3.5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <span className="hig-subhead font-semibold text-[var(--ink-primary)] block">
            {title}
          </span>
          {subtitle && <span className="hig-caption block mt-0.5">{subtitle}</span>}
        </div>
        <div
          className="hig-segmented w-fit shrink-0"
          role="tablist"
          aria-label="Apartment Category"
        >
          {(['Residential', 'Commercial'] as ApartmentCategory[]).map((cat) => (
            <button
              key={cat}
              type="button"
              role="tab"
              aria-selected={apartmentCategory === cat}
              data-active={apartmentCategory === cat}
              onClick={() => handleCategoryChange(cat)}
              className="hig-segmented-item whitespace-nowrap"
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      <div>
        <label htmlFor={`${idPrefix}-apartment-type`} className="block hig-caption mb-1.5">
          Apartment Assigned ({apartmentCategory})
        </label>
        <select
          id={`${idPrefix}-apartment-type`}
          value={selectValue}
          onChange={(e) => handleSelectType(e.target.value)}
          className="hig-input w-full"
        >
          <option value="">Not classified yet (keep legacy unit label)</option>
          {presets.map((p) => (
            <option key={p.id} value={p.name}>
              {p.name}
            </option>
          ))}
          <option value="__CUSTOM__">Custom {apartmentCategory} Type…</option>
        </select>
      </div>

      {(isCustomMode || selectValue === '__CUSTOM__') && (
        <div>
          <label htmlFor={`${idPrefix}-custom-apartment-type`} className="block hig-caption mb-1.5">
            Custom {apartmentCategory} Apartment Name
          </label>
          <input
            id={`${idPrefix}-custom-apartment-type`}
            type="text"
            value={apartmentType}
            onChange={(e) =>
              onChange({
                apartmentCategory,
                apartmentType: e.target.value,
                features,
              })
            }
            placeholder={
              apartmentCategory === 'Residential'
                ? 'e.g. Mini Flat (Penthouse), 2-Bedroom Flat'
                : 'e.g. Corner Retail Stall, Warehouse Bay'
            }
            className="hig-input w-full"
          />
        </div>
      )}

      {showFeaturesEditor && (
        <div
          className="pt-3 border-t space-y-2.5"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="hig-caption font-semibold uppercase tracking-[0.03em] inline-flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-[var(--accent-ink)]" />
              <span>Available Features for This Apartment</span>
            </span>
            <span className="hig-caption font-mono-nums">
              {features.length} selected
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
            {featurePool.map((feat) => {
              const checked = features.some(
                (f) => f.toLowerCase() === feat.toLowerCase()
              );
              return (
                <label
                  key={feat}
                  className="flex items-center gap-2 px-2.5 py-2 rounded-xl border text-[0.8125rem] cursor-pointer transition-colors min-h-[38px]"
                  style={
                    checked
                      ? {
                          backgroundColor: 'color-mix(in srgb, var(--accent) 10%, var(--bg-surface))',
                          borderColor: 'color-mix(in srgb, var(--accent) 45%, transparent)',
                          color: 'var(--ink-primary)',
                        }
                      : {
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--border-hairline)',
                          color: 'var(--ink-secondary)',
                        }
                  }
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => handleToggleFeature(feat)}
                    className="w-4 h-4 rounded shrink-0"
                  />
                  <span className={checked ? 'font-medium text-[var(--ink-primary)]' : ''}>
                    {feat}
                  </span>
                </label>
              );
            })}
          </div>

          <div className="flex items-center gap-2 pt-1">
            <input
              id={`${idPrefix}-add-feature`}
              type="text"
              value={customFeatureDraft}
              onChange={(e) => setCustomFeatureDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddCustomFeature();
                }
              }}
              placeholder="Add custom feature (e.g. Prepaid Meter, Wardrobe)..."
              aria-label="Add custom apartment feature"
              className="hig-input flex-1 !py-1.5 text-[0.8125rem]"
            />
            <button
              type="button"
              onClick={handleAddCustomFeature}
              disabled={!customFeatureDraft.trim()}
              className="hig-btn-secondary !min-h-[38px] !px-3 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
