import type { ConfidenceBand, KpaMatchResult } from '../types.ts';

export interface ConfidenceEvaluation {
  confidenceScore: number;
  confidenceBand: ConfidenceBand;
  requiresReview: boolean;
  reviewPriority: 'HIGH' | 'MEDIUM' | 'LOW';
  reviewReason: string | null;
}

/**
 * Calibrates final confidence score from LLM confidence, evidence quality,
 * vendor certainty, network layer certainty, and KPA catalog corroboration.
 * Enqueues uncertain or catalog-modifying records into the manual review queue.
 */
export function evaluateConfidenceAndReview(params: {
  llmConfidence: number;
  evidenceText: string;
  vendor: string;
  vendorConfidence: number;
  networkLayer: string;
  kpaMatch: KpaMatchResult;
  occurrenceCount: number;
}): ConfidenceEvaluation {
  let score = params.llmConfidence * 0.55 + params.vendorConfidence * 0.25;

  // Evidence bonus
  if (params.evidenceText.trim().length >= 30) {
    score += 0.12;
  } else if (params.evidenceText.trim().length >= 12) {
    score += 0.06;
  }

  // Layer clarity bonus / penalty
  if (params.networkLayer === 'Requires Review' || params.networkLayer === 'Other / Unknown') {
    score -= 0.18;
  } else {
    score += 0.08;
  }

  // Catalog corroboration bonus
  if (params.kpaMatch.kpaStatus === 'EXISTING' && params.kpaMatch.matchConfidence >= 0.9) {
    score += 0.06;
  }

  // Multi-occurrence corroboration
  if (params.occurrenceCount >= 2) {
    score += 0.03;
  }

  // Penalty for unknown vendor
  if (params.vendor === 'Unknown') {
    score -= 0.14;
  }

  const confidenceScore = Number(Math.max(0.15, Math.min(0.99, score)).toFixed(2));
  const confidenceBand: ConfidenceBand =
    confidenceScore >= 0.82 ? 'High' : confidenceScore >= 0.62 ? 'Medium' : 'Low';

  const reasons: string[] = [];
  let priority: 'HIGH' | 'MEDIUM' | 'LOW' = 'LOW';

  if (params.networkLayer === 'Requires Review') {
    reasons.push('Network layer could not be confirmed from document context.');
    priority = 'HIGH';
  }
  if (params.vendor === 'Unknown') {
    reasons.push('Vendor is unspecified or ambiguous.');
    priority = priority === 'HIGH' ? 'HIGH' : 'MEDIUM';
  }
  if (confidenceBand === 'Low') {
    reasons.push(`Low extraction confidence (${Math.round(confidenceScore * 100)}%).`);
    priority = 'HIGH';
  }
  if (params.kpaMatch.kpaStatus === 'UPDATED') {
    reasons.push(
      `Catalog update detected (${params.kpaMatch.changedAttributes.map((c) => c.field).join(', ')}); requires architect approval before updating master KPA Catalog.`
    );
    priority = priority === 'HIGH' ? 'HIGH' : 'MEDIUM';
  }
  if (params.kpaMatch.kpaStatus === 'NEW') {
    reasons.push('New system not yet present in master KPA Catalog; pending approval.');
  }

  const requiresReview = reasons.length > 0;

  return {
    confidenceScore,
    confidenceBand,
    requiresReview,
    reviewPriority: priority,
    reviewReason: requiresReview ? reasons.join(' ') : null,
  };
}
