'use client';

import { cn } from '@/lib/utils';
import type { Option } from '@/lib/gem/options';
import { bucketOf, dueText } from '@/lib/gem/todo';
import type { Lead } from '@/lib/gem/use-leads';

export const fieldClass =
  'h-9 w-full min-w-0 rounded-lg border border-border bg-background px-2.5 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-60';

export function Chip({
  active,
  className,
  ...props
}: React.ComponentProps<'button'> & { active?: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      className={cn(
        'min-h-9 rounded-full border px-3 text-sm outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50',
        active
          ? 'border-primary bg-primary font-medium text-primary-foreground'
          : 'border-border bg-background text-foreground hover:bg-muted',
        className,
      )}
      {...props}
    />
  );
}

export function Pick({
  label,
  options,
  value,
  onChange,
  empty = 'Not known',
  disabled,
}: {
  label: string;
  options: Option[];
  value: string | null | undefined;
  onChange: (value: string | null) => void;
  empty?: string;
  disabled?: boolean;
}) {
  return (
    <label className="grid gap-1 text-sm text-muted-foreground">
      {label}
      <select
        className={fieldClass}
        value={value ?? ''}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value || null)}
      >
        <option value="">{empty}</option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function DueTag({ lead, now }: { lead: Lead; now: Date }) {
  const isNew = !lead.first_response_at;
  const late = bucketOf(lead, now) === 'late';
  const text = dueText(lead.next_follow_up_at, now);
  return (
    <span
      className={cn(
        'shrink-0 rounded px-1.5 py-0.5 text-xs font-semibold whitespace-nowrap',
        late && isNew && 'bg-red-700 text-white',
        late && !isNew && 'bg-orange-100 text-orange-900 dark:bg-orange-950 dark:text-orange-200',
        !late && 'bg-muted text-foreground',
      )}
    >
      {late && isNew ? text.replace(' late', ' waiting') : text}
    </span>
  );
}

export function ScoreTag({ score }: { score: number | null }) {
  if (score === null) return null;
  return (
    <span
      className={cn(
        'rounded px-1.5 py-0.5 text-xs font-semibold',
        score >= 4
          ? 'bg-pink-100 text-pink-900 dark:bg-pink-950 dark:text-pink-200'
          : 'bg-muted text-foreground',
      )}
    >
      {score >= 4 ? `Hot ${score}` : `Score ${score}`}
    </span>
  );
}

export function rupees(value: number) {
  return `₹${Number(value).toLocaleString('en-IN')}`;
}
