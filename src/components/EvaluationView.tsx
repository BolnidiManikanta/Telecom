import { useState } from 'react';
import { CheckCircle2, Loader2, Play, XCircle } from 'lucide-react';
import { runLiveBenchmarkApi, runUnitTestsApi } from '../api';
import type { LiveBenchmarkReport, UnitTestSuiteReport } from '../types';

interface EvaluationViewProps {
  selectedModel: string;
}

export function EvaluationView({ selectedModel }: EvaluationViewProps) {
  const [unitReport, setUnitReport] = useState<UnitTestSuiteReport | null>(null);
  const [runningUnit, setRunningUnit] = useState(false);

  const [benchReport, setBenchReport] = useState<LiveBenchmarkReport | null>(null);
  const [runningBench, setRunningBench] = useState(false);
  const [benchError, setBenchError] = useState<string | null>(null);

  const handleRunUnitTests = async () => {
    setRunningUnit(true);
    try {
      const res = await runUnitTestsApi();
      setUnitReport(res);
    } finally {
      setRunningUnit(false);
    }
  };

  const handleRunLiveBenchmark = async () => {
    setRunningBench(true);
    setBenchError(null);
    try {
      const res = await runLiveBenchmarkApi(selectedModel);
      setBenchReport(res);
    } catch (err) {
      setBenchError(err instanceof Error ? err.message : 'Live benchmark execution failed.');
    } finally {
      setRunningBench(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="pb-4 border-b border-[#DCDBD4]">
        <h1 className="text-2xl font-semibold tracking-[-0.025em] text-[#17191E]">
          Accuracy Verification &amp; Audit Benchmarks
        </h1>
        <p className="text-sm text-[#5A5F6B] mt-1">
          Measure real two-pass Gemini Precision, Recall, F1-score, Adapter accuracy, Network Layer accuracy, and KPA Matching accuracy against labeled telecom ground truth.
        </p>
      </div>

      {/* Benchmark Controls Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white border border-[#DCDBD4] rounded-[3px] p-5 flex flex-col justify-between">
          <div>
            <h2 className="text-[15px] font-semibold text-[#17191E]">
              Deterministic Pipeline Verification Suite
            </h2>
            <p className="text-xs text-[#5A5F6B] mt-1.5 leading-relaxed">
              Executes 11 deterministic unit tests covering protocol decoy rejection, model normalization (ASR 9000 / ASR9K), multi-chunk deduplication, ambiguous adapter guardrails, layer mapping, and KPA diff detection.
            </p>
          </div>
          <div className="mt-4 pt-4 border-t border-[#ECEAE3] flex items-center justify-between">
            <span className="text-xs font-mono text-[#6B707B] tabular-nums">
              {unitReport
                ? `${unitReport.passed}/${unitReport.total} passed (${unitReport.passRate}%)`
                : 'Local deterministic assertions'}
            </span>
            <button
              onClick={handleRunUnitTests}
              disabled={runningUnit}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-[#17191E] bg-white hover:bg-[#F3F2EE] border border-[#CECDC5] rounded-[3px] transition-colors whitespace-nowrap"
            >
              {runningUnit ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Play className="w-3.5 h-3.5" />
              )}
              Run Unit Tests
            </button>
          </div>
        </section>

        <section className="bg-white border border-[#DCDBD4] rounded-[3px] p-5 flex flex-col justify-between">
          <div>
            <h2 className="text-[15px] font-semibold text-[#17191E]">
              Live Two-Pass Gemini Ground-Truth Benchmark
            </h2>
            <p className="text-xs text-[#5A5F6B] mt-1.5 leading-relaxed">
              Executes Pass-1 extraction + Pass-2 verification using <span className="font-mono text-[#17191E]">{selectedModel}</span> against a curated 8-system telecom specification with Existing, Updated, New, ambiguous-adapter entries, and 10+ protocol decoys.
            </p>
          </div>
          <div className="mt-4 pt-4 border-t border-[#ECEAE3] flex items-center justify-between">
            <span className="text-xs font-mono text-[#6B707B] tabular-nums">
              {benchReport
                ? `F1: ${benchReport.f1Score}% · ${benchReport.durationMs}ms`
                : 'Live API verification run'}
            </span>
            <button
              onClick={handleRunLiveBenchmark}
              disabled={runningBench}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-[#0F766E] hover:bg-[#115E59] rounded-[3px] transition-colors disabled:opacity-50 whitespace-nowrap"
            >
              {runningBench ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Running 2-Pass Audit...
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5" />
                  Run Live Benchmark
                </>
              )}
            </button>
          </div>
        </section>
      </div>

      {benchError && (
        <div className="bg-[#FDF4F4] border border-[#EBC7C7] rounded-[3px] p-4 text-xs text-[#991B1B]">
          <span className="font-semibold">Benchmark Error:</span> {benchError}
        </div>
      )}

      {/* Live Benchmark Ledger */}
      {benchReport && (
        <section className="bg-white border border-[#DCDBD4] rounded-[3px] overflow-hidden">
          <div className="px-5 py-4 border-b border-[#DCDBD4] bg-[#FAF9F6] flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-[15px] font-semibold text-[#17191E]">
              Live Ground-Truth Scorecard ({benchReport.modelUsed})
            </h3>
            <span className="text-xs font-mono tabular-nums text-[#5A5F6B]">
              TP: {benchReport.truePositives} · FP: {benchReport.falsePositives} · FN: {benchReport.falseNegatives} · Latency: {benchReport.durationMs}ms
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 divide-y sm:divide-y-0 sm:divide-x divide-[#E6E4DD] border-b border-[#DCDBD4]">
            {[
              { label: 'Precision', value: `${benchReport.precision}%` },
              { label: 'Recall', value: `${benchReport.recall}%` },
              { label: 'F1-Score', value: `${benchReport.f1Score}%` },
              { label: 'Exact Name', value: `${benchReport.exactSystemMatchAccuracy}%` },
              { label: 'Adapter Acc.', value: `${benchReport.vendorAccuracy}%` },
              { label: 'Layer Acc.', value: `${benchReport.networkLayerAccuracy}%` },
              { label: 'KPA Match', value: `${benchReport.kpaMatchingAccuracy}%` },
            ].map((m) => (
              <div key={m.label} className="p-3.5 text-center">
                <div className="text-[11px] text-[#6B707B]">{m.label}</div>
                <div className="text-lg font-semibold font-mono tabular-nums text-[#17191E] mt-1">
                  {m.value}
                </div>
              </div>
            ))}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#DCDBD4] bg-[#FAF9F6] text-[11px] text-[#6B707B] font-medium">
                  <th className="py-2.5 px-4">Expected System</th>
                  <th className="py-2.5 px-3">Predicted System</th>
                  <th className="py-2.5 px-3">Adapter (Exp / Pred)</th>
                  <th className="py-2.5 px-3">Network Layer (Exp / Pred)</th>
                  <th className="py-2.5 px-4">KPA Status (Exp / Pred)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFECE6]">
                {benchReport.comparisons.map((c, idx) => (
                  <tr key={idx} className="hover:bg-[#F9F8F5]">
                    <td className="py-2.5 px-4 font-medium text-[#17191E]">{c.expectedName}</td>
                    <td className="py-2.5 px-3 font-mono">
                      <span className={c.matched ? 'text-[#15803D]' : 'text-[#B91C1C]'}>
                        {c.predictedName || 'MISSED'}
                      </span>
                    </td>
                    <td className="py-2.5 px-3">
                      <span className={c.vendorCorrect ? 'text-[#15803D]' : 'text-[#B91C1C]'}>
                        {c.expectedVendor} / {c.predictedVendor || '—'}
                      </span>
                    </td>
                    <td className="py-2.5 px-3">
                      <span className={c.layerCorrect ? 'text-[#15803D]' : 'text-[#B91C1C]'}>
                        {c.expectedLayer} / {c.predictedLayer || '—'}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 font-mono">
                      <span className={c.kpaCorrect ? 'text-[#15803D] font-semibold' : 'text-[#B91C1C] font-semibold'}>
                        {c.expectedKpa} / {c.predictedKpa || '—'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {benchReport.unexpectedExtractions.length > 0 && (
            <div className="px-5 py-3 bg-[#FDFBF5] border-t border-[#E6D5A9] text-xs text-[#78350F]">
              <span className="font-semibold">Extra / False Positive Extractions:</span>{' '}
              {benchReport.unexpectedExtractions.join(', ')}
            </div>
          )}
        </section>
      )}

      {/* Unit Test Ledger */}
      {unitReport && (
        <section className="bg-white border border-[#DCDBD4] rounded-[3px] overflow-hidden">
          <div className="px-5 py-4 border-b border-[#DCDBD4] bg-[#FAF9F6] flex items-center justify-between">
            <h3 className="text-[15px] font-semibold text-[#17191E]">
              Deterministic Unit Test Results
            </h3>
            <span className="text-xs font-mono tabular-nums text-[#15803D] font-semibold">
              {unitReport.passed}/{unitReport.total} Passed ({unitReport.passRate}%)
            </span>
          </div>
          <div className="divide-y divide-[#EFECE6]">
            {unitReport.results.map((r, i) => (
              <div key={i} className="px-5 py-3 flex items-start justify-between gap-4 text-xs">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    {r.passed ? (
                      <CheckCircle2 className="w-4 h-4 text-[#15803D] shrink-0" />
                    ) : (
                      <XCircle className="w-4 h-4 text-[#B91C1C] shrink-0" />
                    )}
                    <span className="font-semibold text-[#17191E]">
                      {r.suite} · {r.name}
                    </span>
                  </div>
                  <p className="text-[#5A5F6B] pl-6">{r.details}</p>
                </div>
                <span
                  className={`font-mono font-semibold shrink-0 ${
                    r.passed ? 'text-[#15803D]' : 'text-[#B91C1C]'
                  }`}
                >
                  {r.passed ? 'PASS' : 'FAIL'}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
