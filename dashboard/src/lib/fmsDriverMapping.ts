export type DriverMappingStatus =
  | 'unmapped'
  | 'matched'
  | 'auto_matched'
  | 'mismatch'
  | 'duplicate';

export interface DriverMappingRowInput {
  external_driver_id: string;
  external_driver_name: string;
  rider_id: string | null;
  rider_name?: string | null;
  rider_mkb_id?: string | null;
}

export interface MappingRiderCandidate {
  id: string;
  name: string;
  mkb_id?: string | null;
}

export interface EvaluatedDriverMapping {
  effectiveRiderId: string;
  selectedRiderName: string | null;
  selectedRiderMkbId: string | null;
  status: DriverMappingStatus;
}

export interface MismatchedDriverSummary {
  external_driver_id: string;
  external_driver_name: string;
  selectedRiderName: string;
  selectedRiderMkbId: string | null;
}

export interface DriverMappingEvaluation {
  byDriverId: Record<string, EvaluatedDriverMapping>;
  duplicateRiderIds: Set<string>;
  mismatchedRows: MismatchedDriverSummary[];
  counts: {
    total: number;
    needsMapping: number;
    matched: number;
    mismatched: number;
    duplicates: number;
    issues: number;
  };
}

/**
 * Normalizes a Rider display name for strict equality checks: trims edges,
 * collapses repeated whitespace to single spaces, and lowercases.
 */
export function normalizeRiderName(value: string | null | undefined): string {
  if (!value) return '';
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

/**
 * Returns true only when both names are non-empty and identical after normalization.
 */
export function areRiderNamesIdentical(
  externalName: string | null | undefined,
  riderName: string | null | undefined,
): boolean {
  const left = normalizeRiderName(externalName);
  const right = normalizeRiderName(riderName);
  return Boolean(left && right && left === right);
}

/**
 * Returns the unique Rider ID in the active Hub matching an external driver name
 * identically after normalization, or null when 0 or 2+ riders match.
 */
export function findAutoMatchRiderId(
  externalName: string | null | undefined,
  hubRiders: ReadonlyArray<MappingRiderCandidate>,
): string | null {
  const target = normalizeRiderName(externalName);
  if (!target) return null;

  const matches = hubRiders.filter((rider) => normalizeRiderName(rider.name) === target);
  return matches.length === 1 ? matches[0].id : null;
}

/**
 * Evaluates effective Rider mappings across all drivers in a Step 3 batch,
 * detecting unmapped drivers, duplicate Rider selections, identical-name mismatches,
 * and unconfirmed identical auto-matches.
 */
export function evaluateDriverMappings(
  rows: ReadonlyArray<DriverMappingRowInput>,
  mappingDrafts: Readonly<Record<string, string>>,
  hubRiders: ReadonlyArray<MappingRiderCandidate>,
  autoMatchedDriverIds: ReadonlySet<string>,
): DriverMappingEvaluation {
  const riderById = new Map<string, MappingRiderCandidate>();
  hubRiders.forEach((rider) => {
    riderById.set(rider.id, rider);
  });

  const effectiveByDriver = new Map<string, string>();
  const riderCounts = new Map<string, number>();

  rows.forEach((row) => {
    const hasDraft = Object.prototype.hasOwnProperty.call(mappingDrafts, row.external_driver_id);
    const effectiveRiderId = hasDraft ? mappingDrafts[row.external_driver_id] : (row.rider_id || '');
    effectiveByDriver.set(row.external_driver_id, effectiveRiderId);
    if (effectiveRiderId) {
      riderCounts.set(effectiveRiderId, (riderCounts.get(effectiveRiderId) ?? 0) + 1);
    }
  });

  const duplicateRiderIds = new Set<string>();
  riderCounts.forEach((count, riderId) => {
    if (count > 1) {
      duplicateRiderIds.add(riderId);
    }
  });

  const byDriverId: Record<string, EvaluatedDriverMapping> = {};
  const mismatchedRows: MismatchedDriverSummary[] = [];

  let needsMapping = 0;
  let matched = 0;
  let mismatched = 0;
  let duplicates = 0;

  rows.forEach((row) => {
    const effectiveRiderId = effectiveByDriver.get(row.external_driver_id) || '';
    const candidate = effectiveRiderId ? riderById.get(effectiveRiderId) : undefined;
    const isRowPersistedRider = Boolean(effectiveRiderId && effectiveRiderId === row.rider_id);

    const selectedRiderName = candidate?.name ?? (isRowPersistedRider ? (row.rider_name ?? null) : null);
    const selectedRiderMkbId = candidate?.mkb_id ?? (isRowPersistedRider ? (row.rider_mkb_id ?? null) : null);

    let status: DriverMappingStatus;
    if (!effectiveRiderId) {
      status = 'unmapped';
      needsMapping += 1;
    } else if (duplicateRiderIds.has(effectiveRiderId)) {
      status = 'duplicate';
      duplicates += 1;
    } else if (selectedRiderName && !areRiderNamesIdentical(row.external_driver_name, selectedRiderName)) {
      status = 'mismatch';
      mismatched += 1;
      mismatchedRows.push({
        external_driver_id: row.external_driver_id,
        external_driver_name: row.external_driver_name,
        selectedRiderName,
        selectedRiderMkbId,
      });
    } else if (!row.rider_id && autoMatchedDriverIds.has(row.external_driver_id)) {
      status = 'auto_matched';
      matched += 1;
    } else {
      status = 'matched';
      matched += 1;
    }

    byDriverId[row.external_driver_id] = {
      effectiveRiderId,
      selectedRiderName,
      selectedRiderMkbId,
      status,
    };
  });

  return {
    byDriverId,
    duplicateRiderIds,
    mismatchedRows,
    counts: {
      total: rows.length,
      needsMapping,
      matched,
      mismatched,
      duplicates,
      issues: mismatched + duplicates,
    },
  };
}
