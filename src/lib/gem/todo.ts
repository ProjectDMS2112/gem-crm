export type Bucket = 'late' | 'today' | 'later';

interface Due {
  next_follow_up_at: string | null;
}

/** Late = its time has passed. Today = still to come before midnight. */
export function bucketOf(lead: Due, now: Date): Bucket {
  if (!lead.next_follow_up_at) return 'late'; // no next step is itself a problem
  const due = new Date(lead.next_follow_up_at);
  if (due <= now) return 'late';
  const midnight = new Date(now);
  midnight.setHours(24, 0, 0, 0);
  return due < midnight ? 'today' : 'later';
}

function span(ms: number): string {
  const mins = Math.max(0, Math.round(ms / 60_000));
  if (mins < 60) return `${mins} min`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} h`;
  const days = Math.floor(hours / 24);
  return `${days} ${days === 1 ? 'day' : 'days'}`;
}

export function dueText(at: string | null, now: Date): string {
  if (!at) return 'No next step';
  const due = new Date(at);
  const diff = due.getTime() - now.getTime();
  if (diff <= 0) return `${span(-diff)} late`;
  const time = due.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
  if (bucketOf({ next_follow_up_at: at }, now) === 'today') return time;
  const day = due.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
  return `${day}, ${time}`;
}

export interface QuickTime {
  label: string;
  at: Date;
}

/** One-tap reminder times. Past ones are left out. */
export function quickTimes(now: Date): QuickTime[] {
  const at = (days: number, hour: number) => {
    const d = new Date(now);
    d.setDate(d.getDate() + days);
    d.setHours(hour, 0, 0, 0);
    return d;
  };
  return [
    { label: 'In 15 min', at: new Date(now.getTime() + 15 * 60_000) },
    { label: 'In 2 hours', at: new Date(now.getTime() + 2 * 3_600_000) },
    { label: 'Today 6 pm', at: at(0, 18) },
    { label: 'Tomorrow 11 am', at: at(1, 11) },
    { label: 'In 3 days', at: at(3, 11) },
  ].filter((q) => q.at > now);
}
