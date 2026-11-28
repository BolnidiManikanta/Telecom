import { ChevronLeft, ChevronRight } from 'lucide-react';

interface PaginationBarProps {
  currentPage: number;
  totalItems: number;
  pageSize: number;
  itemLabel: string;
  onPageChange: (page: number) => void;
}

function buildPageRange(current: number, totalPages: number): Array<number | 'ellipsis'> {
  if (totalPages <= 5) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }
  const pages: Array<number | 'ellipsis'> = [1];
  if (current > 3) {
    pages.push('ellipsis');
  }
  const start = Math.max(2, current - 1);
  const end = Math.min(totalPages - 1, current + 1);
  for (let p = start; p <= end; p++) {
    pages.push(p);
  }
  if (current < totalPages - 2) {
    pages.push('ellipsis');
  }
  pages.push(totalPages);
  return pages;
}

export function PaginationBar({
  currentPage,
  totalItems,
  pageSize,
  itemLabel,
  onPageChange,
}: PaginationBarProps) {
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(Math.max(1, currentPage), totalPages);
  const startIdx = totalItems === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const endIdx = Math.min(safePage * pageSize, totalItems);
  const pageItems = buildPageRange(safePage, totalPages);

  return (
    <div className="px-6 py-4 bg-white border-t border-[#ECEAE3] flex flex-col sm:flex-row items-center justify-between gap-3">
      <div className="text-[13px] text-[#374151] tabular-nums">
        {totalItems === 0
          ? `Showing 0 ${itemLabel}`
          : `Showing ${startIdx} – ${endIdx} of ${totalItems} ${itemLabel}`}
      </div>

      <div className="flex items-center gap-1.5">
        <button
          onClick={() => onPageChange(safePage - 1)}
          disabled={safePage <= 1}
          className="inline-flex items-center gap-1 px-3 py-1.5 text-[13px] font-medium text-[#374151] bg-white hover:bg-[#F5F4F0] border border-[#E2E0D8] rounded-lg transition-colors disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
        >
          <ChevronLeft className="w-3.5 h-3.5" />
          Previous
        </button>

        {pageItems.map((entry, idx) =>
          entry === 'ellipsis' ? (
            <span
              key={`ellipsis-${idx}`}
              className="px-2 py-1 text-[13px] text-[#6B7280] select-none"
            >
              ...
            </span>
          ) : (
            <button
              key={entry}
              onClick={() => onPageChange(entry)}
              className={`min-w-[34px] h-[34px] px-2 text-[13px] font-medium rounded-lg transition-colors tabular-nums ${
                entry === safePage
                  ? 'bg-[#12352C] text-white border border-[#12352C]'
                  : 'bg-white text-[#1F2937] border border-[#E2E0D8] hover:bg-[#F5F4F0]'
              }`}
            >
              {entry}
            </button>
          )
        )}

        <button
          onClick={() => onPageChange(safePage + 1)}
          disabled={safePage >= totalPages}
          className="inline-flex items-center gap-1 px-3 py-1.5 text-[13px] font-medium text-[#1F2937] bg-white hover:bg-[#F5F4F0] border border-[#E2E0D8] rounded-lg transition-colors disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
        >
          Next
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
