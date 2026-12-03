import { useEffect, useState } from 'react';
import { listBookCategories } from '@/app/document-operations';

export function BookCategoryPicker({ id, value, onChange }: {
  id: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const [labels, setLabels] = useState<string[] | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    void listBookCategories().then(rows => {
      if (current) setLabels(rows.length ? rows.map(row => row.label) : ['Others']);
    }, () => {
      if (current) setError(true);
    });
    return () => { current = false; };
  }, [attempt]);

  if (error) return (
    <p className="text-sm text-stone-600" role="status">
      Could not load categories.{' '}
      <button type="button" className="underline" onClick={() => { setError(false); setAttempt(n => n + 1); }}>
        Retry
      </button>
    </p>
  );
  if (!labels) return <p className="text-sm text-stone-600" role="status">Loading categories…</p>;
  return (
    <div role="group" aria-labelledby={id} className="flex flex-wrap gap-2">
      {labels.map(label => {
        const selected = label === (labels.includes(value) ? value : 'Others');
        return (
          <button key={label} type="button" aria-pressed={selected} onClick={() => onChange(label)}
            className={`rounded-full border px-3 py-1.5 text-xs font-medium ${selected
              ? 'border-stone-900 bg-stone-900 text-white'
              : 'border-stone-200 bg-white text-stone-600 hover:bg-stone-50'}`}>
            {label}
          </button>
        );
      })}
    </div>
  );
}
