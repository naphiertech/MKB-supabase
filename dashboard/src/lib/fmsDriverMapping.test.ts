import { describe, expect, it } from 'vitest';
import {
  areRiderNamesIdentical,
  evaluateDriverMappings,
  findAutoMatchRiderId,
  normalizeRiderName,
} from './fmsDriverMapping';

describe('fmsDriverMapping', () => {
  const hubRiders = [
    { id: 'r-naphier', name: 'Naphier Awalie', mkb_id: 'MKB-8343' },
    { id: 'r-james', name: 'James Quinones', mkb_id: 'MKB-1931' },
    { id: 'r-christine', name: 'Christine Joy Aparri', mkb_id: 'MKB-5666' },
  ];

  describe('normalizeRiderName & areRiderNamesIdentical', () => {
    it('normalizes case and extra whitespace accurately', () => {
      expect(normalizeRiderName('  James   Quinones  ')).toBe('james quinones');
      expect(normalizeRiderName(null)).toBe('');
      expect(normalizeRiderName(undefined)).toBe('');
      expect(areRiderNamesIdentical('  naphier  awalie ', 'Naphier Awalie')).toBe(true);
      expect(areRiderNamesIdentical('James Quinones', 'Christine Joy Aparri')).toBe(false);
      expect(areRiderNamesIdentical('', '')).toBe(false);
    });
  });

  describe('findAutoMatchRiderId', () => {
    it('returns the rider ID only for an identical unique Hub name match', () => {
      expect(findAutoMatchRiderId('  james   quinones ', hubRiders)).toBe('r-james');
      expect(findAutoMatchRiderId('Christine Joy Aparri', hubRiders)).toBe('r-christine');
    });

    it('does not auto-match partial names or unknown drivers', () => {
      expect(findAutoMatchRiderId('James', hubRiders)).toBeNull();
      expect(findAutoMatchRiderId('Mark Sheldon', [{ id: 'r-ms', name: 'Mark Sheldon Alconaba' }])).toBeNull();
      expect(findAutoMatchRiderId('', hubRiders)).toBeNull();
    });

    it('returns null when two riders in the same Hub share an identical normalized name', () => {
      const duplicateHubRiders = [
        { id: 'r-1', name: 'Juan Dela Cruz', mkb_id: 'MKB-101' },
        { id: 'r-2', name: 'juan  dela cruz', mkb_id: 'MKB-102' },
      ];
      expect(findAutoMatchRiderId('Juan Dela Cruz', duplicateHubRiders)).toBeNull();
    });
  });

  describe('evaluateDriverMappings', () => {
    it('flags swapped driver-to-rider selections (James <-> Christine) as mismatch instead of matched', () => {
      const result = evaluateDriverMappings(
        [
          { external_driver_id: '999001', external_driver_name: 'Naphier Awalie', rider_id: 'r-naphier' },
          { external_driver_id: '999002', external_driver_name: 'James Quinones', rider_id: 'r-christine' },
          { external_driver_id: '999004', external_driver_name: 'Christine Joy Aparri', rider_id: 'r-james' },
        ],
        {},
        hubRiders,
        new Set(),
      );

      expect(result.byDriverId['999001'].status).toBe('matched');
      expect(result.byDriverId['999002'].status).toBe('mismatch');
      expect(result.byDriverId['999004'].status).toBe('mismatch');
      expect(result.counts).toEqual({
        total: 3,
        needsMapping: 0,
        matched: 1,
        mismatched: 2,
        duplicates: 0,
        issues: 2,
      });
      expect(result.mismatchedRows).toHaveLength(2);
    });

    it('marks newly auto-matched identical unmapped rows as auto_matched', () => {
      const result = evaluateDriverMappings(
        [{ external_driver_id: '999002', external_driver_name: 'James Quinones', rider_id: null }],
        { '999002': 'r-james' },
        hubRiders,
        new Set(['999002']),
      );

      expect(result.byDriverId['999002'].status).toBe('auto_matched');
      expect(result.counts.matched).toBe(1);
      expect(result.counts.needsMapping).toBe(0);
    });

    it('flags duplicate Rider selections across multiple external drivers in the same batch', () => {
      const result = evaluateDriverMappings(
        [
          { external_driver_id: '999001', external_driver_name: 'Naphier Awalie', rider_id: 'r-naphier' },
          { external_driver_id: '999002', external_driver_name: 'James Quinones', rider_id: null },
        ],
        { '999002': 'r-naphier' },
        hubRiders,
        new Set(),
      );

      expect(result.duplicateRiderIds.has('r-naphier')).toBe(true);
      expect(result.byDriverId['999001'].status).toBe('duplicate');
      expect(result.byDriverId['999002'].status).toBe('duplicate');
      expect(result.counts.duplicates).toBe(2);
      expect(result.counts.issues).toBe(2);
    });

    it('honors clearing a previously mapped selection via an empty draft value', () => {
      const result = evaluateDriverMappings(
        [{ external_driver_id: '999001', external_driver_name: 'Naphier Awalie', rider_id: 'r-naphier' }],
        { '999001': '' },
        hubRiders,
        new Set(),
      );

      expect(result.byDriverId['999001'].effectiveRiderId).toBe('');
      expect(result.byDriverId['999001'].status).toBe('unmapped');
      expect(result.counts.needsMapping).toBe(1);
    });
  });
});
