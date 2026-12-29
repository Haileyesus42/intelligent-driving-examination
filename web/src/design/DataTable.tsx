import { useState, type ReactNode } from 'react';
import { matches, nextRow, sortBy, type Cell, type SortDir } from './logic';
import { StateView } from './primitives';

export interface Column<T> {
  key: string;
  label: string;
  value: (row: T) => Cell;
  render?: (row: T) => ReactNode;
  numeric?: boolean;
}

/** Dense, sortable, filterable table. One row is in the tab order; arrows move, Enter opens. */
export function DataTable<T>({ label, rows, columns, rowKey, onOpen, search, onSearch, anchors }: { label: string; rows: readonly T[]; columns: Column<T>[]; rowKey: (r: T) => string; onOpen?: (r: T) => void; search?: string; onSearch?: (q: string) => void; /** Give each row an id, so a link can scroll to it. */ anchors?: boolean }) {
  const [sort, setSort] = useState<{ key: string; dir: SortDir } | null>(null);
  // The page may own the search text, to keep it in the address.
  const [own, setOwn] = useState('');
  const query = search ?? own;
  const setQuery = onSearch ?? setOwn;
  const [cursor, setCursor] = useState(0);
  const filtered = rows.filter((r) => matches(columns.map((c) => c.value(r)), query));
  const col = columns.find((c) => c.key === sort?.key);
  const shown = col && sort ? sortBy(filtered, col.value, sort.dir) : filtered;
  const at = Math.min(cursor, Math.max(0, shown.length - 1));

  return (
    <>
      <div className="fx-row" style={{ padding: 'var(--fx-s2) var(--fx-s3)' }}>
        <input className="fx-input" type="search" placeholder="Filter rows" aria-label={`Filter ${label}`} value={query} onChange={(e) => { setQuery(e.target.value); setCursor(0); }} />
        <span className="muted" role="status">{shown.length} of {rows.length}</span>
      </div>
      {shown.length === 0 ? <div style={{ padding: 'var(--fx-s3)' }}><StateView state="empty" detail="No rows match this filter." /></div> : (
        <div className="scroll">
          <table className="grid-t" aria-label={label} role="grid">
            <thead>
              <tr>
                {columns.map((c) => (
                  <th key={c.key} className={c.numeric ? 'fx-num' : undefined} aria-sort={sort?.key === c.key ? sort.dir : 'none'}>
                    <button type="button" style={c.numeric ? { justifyContent: 'flex-end' } : undefined}
                      onClick={() => setSort({ key: c.key, dir: sort?.key === c.key && sort.dir === 'ascending' ? 'descending' : 'ascending' })}>
                      {c.label}<span aria-hidden="true">{sort?.key === c.key ? (sort.dir === 'ascending' ? '▲' : '▼') : ''}</span>
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.map((r, i) => (
                <tr key={rowKey(r)} id={anchors ? rowKey(r) : undefined} data-static={onOpen ? undefined : true} tabIndex={i === at ? 0 : -1} aria-selected={i === at} onClick={() => { setCursor(i); onOpen?.(r); }}
                  onKeyDown={(e) => {
                    const to = nextRow(e.key, i, shown.length);
                    if (to !== null) { e.preventDefault(); setCursor(to); (e.currentTarget.parentElement!.children[to] as HTMLElement).focus(); }
                    else if (e.key === 'Enter') onOpen?.(r);
                  }}>
                  {columns.map((c) => <td key={c.key} data-l={c.label} className={c.numeric ? 'fx-num' : undefined}>{c.render ? c.render(r) : c.value(r) ?? '—'}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
