import { useMemo, useState } from "react";
import { ChevronDown, ChevronUp, ChevronsUpDown } from "lucide-react";
import { Button, EmptyState, Input, Select } from "./ui";

export interface Column<T> {
  key: string;
  header: string;
  sortable?: boolean;
  render: (row: T) => React.ReactNode;
  sortValue?: (row: T) => string | number;
}

interface DataTableProps<T> {
  data: T[];
  columns: Column<T>[];
  searchPlaceholder?: string;
  searchFn?: (row: T, query: string) => boolean;
  filterKey?: keyof T;
  filterOptions?: { label: string; value: string }[];
  pageSize?: number;
  emptyTitle?: string;
  emptyDescription?: string;
  loading?: boolean;
  hideToolbar?: boolean;
}

export function DataTable<T extends object>({
  data,
  columns,
  searchPlaceholder = "Search…",
  searchFn,
  filterKey,
  filterOptions,
  pageSize = 10,
  emptyTitle = "No results",
  emptyDescription,
  loading,
  hideToolbar,
}: DataTableProps<T>) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("");
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [page, setPage] = useState(0);

  const filtered = useMemo(() => {
    let rows = [...data];
    if (query && searchFn) rows = rows.filter((r) => searchFn(r, query.toLowerCase()));
    if (filter && filterKey) rows = rows.filter((r) => String(r[filterKey]) === filter);
    if (sortKey) {
      const col = columns.find((c) => c.key === sortKey);
      rows.sort((a, b) => {
        const av = col?.sortValue?.(a) ?? "";
        const bv = col?.sortValue?.(b) ?? "";
        if (av < bv) return sortDir === "asc" ? -1 : 1;
        if (av > bv) return sortDir === "asc" ? 1 : -1;
        return 0;
      });
    }
    return rows;
  }, [data, query, filter, sortKey, sortDir, columns, searchFn, filterKey]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const pageData = filtered.slice(page * pageSize, page * pageSize + pageSize);

  const toggleSort = (key: string) => {
    if (sortKey === key) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSortKey(key);
      setSortDir("asc");
    }
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 py-16">
        <span className="h-8 w-8 animate-spin rounded-full border-[3px] border-primary/30 border-t-primary" />
        <p className="text-xs text-muted">Loading records…</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {!hideToolbar && (
        <div className="flex flex-col gap-3 rounded-2xl border border-border bg-surface-muted/40 p-3 sm:flex-row sm:items-center">
          {searchFn && (
            <Input
              placeholder={searchPlaceholder}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(0);
              }}
              className="sm:max-w-xs"
            />
          )}
          {filterOptions && filterKey && (
            <Select
              value={filter}
              onChange={(e) => {
                setFilter(e.target.value);
                setPage(0);
              }}
              className="sm:max-w-[180px]"
            >
              <option value="">All statuses</option>
              {filterOptions.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </Select>
          )}
          <p className="ml-auto text-xs font-medium text-muted">{filtered.length} record(s)</p>
        </div>
      )}

      {pageData.length === 0 ? (
        <EmptyState title={emptyTitle} description={emptyDescription} />
      ) : (
        <div className="admin-table-wrap overflow-x-auto">
          <table className="admin-table w-full">
            <thead>
              <tr>
                {columns.map((col) => (
                  <th key={col.key}>
                    {col.sortable ? (
                      <button
                        type="button"
                        className="inline-flex min-h-touch items-center gap-1.5 rounded-lg px-1 transition hover:text-fg"
                        onClick={() => toggleSort(col.key)}
                      >
                        {col.header}
                        {sortKey === col.key ? (
                          sortDir === "asc" ? <ChevronUp className="h-3.5 w-3.5 text-primary" /> : <ChevronDown className="h-3.5 w-3.5 text-primary" />
                        ) : (
                          <ChevronsUpDown className="h-3.5 w-3.5 opacity-40" />
                        )}
                      </button>
                    ) : (
                      col.header
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {pageData.map((row, i) => (
                <tr key={("id" in row && row.id) ? String(row.id) : i}>
                  {columns.map((col) => (
                    <td key={col.key}>{col.render(row)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {filtered.length > pageSize && (
        <div className="flex flex-col gap-3 rounded-xl border border-border bg-surface-muted/30 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs font-medium text-muted">
            Page {page + 1} of {totalPages}
          </p>
          <div className="grid grid-cols-2 gap-2 sm:flex sm:gap-2">
            <Button size="sm" variant="secondary" className="w-full sm:w-auto" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>
              Previous
            </Button>
            <Button size="sm" variant="secondary" className="w-full sm:w-auto" disabled={page >= totalPages - 1} onClick={() => setPage((p) => p + 1)}>
              Next
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
