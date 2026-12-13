import { Children, cloneElement, isValidElement, useEffect, useState, type ReactNode } from 'react';

export function useAction() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  async function run(task: () => Promise<void>) {
    if (pending) return;
    setPending(true);
    setError('');
    setMessage('');
    try {
      await task();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo completar la operación.');
    } finally {
      setPending(false);
    }
  }
  return { pending, error, message, setMessage, run };
}

export function Feedback({ error, message }: { error: string; message?: string }) {
  return <>{error && <p className="feedback error" role="alert">{error}</p>}
    {message && <p className="feedback muted" role="status">{message}</p>}</>;
}

export function useRows<T>(load: (signal: AbortSignal) => Promise<T>) {
  const [value, setValue] = useState<T>();
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  // Cada vista se remonta al cambiar su sesión o el intervalo consultado.
  const [loader] = useState(() => load);
  useEffect(() => {
    const controller = new AbortController();
    setError('');
    loader(controller.signal).then((result) => {
      if (!controller.signal.aborted) setValue(result);
    }).catch((err: unknown) => {
      if (!controller.signal.aborted) setError(err instanceof Error ? err.message : 'No se pudo cargar la información.');
    });
    return () => controller.abort();
  }, [loader, revision]);
  return { value, setValue, error, reload: () => setRevision((previous) => previous + 1) };
}

export function Table({ columns, children, mobileCards = false }: { columns: string[]; children: ReactNode; mobileCards?: boolean }) {
  const rows = mobileCards ? Children.map(children, (row) => {
    if (!isValidElement<{ children: ReactNode; role?: string }>(row) || row.type !== 'tr') return row;
    return cloneElement(row, { role: 'row' }, Children.map(row.props.children, (cell, index) => {
      if (!isValidElement<{ children: ReactNode; role?: string }>(cell) || cell.type !== 'td') return cell;
      return cloneElement(cell, { role: 'cell' }, <span className="cell-label" aria-hidden="true">{columns[index]}</span>,
        <div className="cell-value">{cell.props.children}</div>);
    }));
  }) : children;
  return <div className={mobileCards ? 'table-scroll table-cards' : 'table-scroll'} tabIndex={0} role="region" aria-label="Tabla de resultados">
    <table role="table"><thead role="rowgroup"><tr role="row">{columns.map((column) => <th role="columnheader" key={column} scope="col">{column}</th>)}</tr></thead>
      <tbody role="rowgroup">{rows}</tbody>
    </table>
  </div>;
}
