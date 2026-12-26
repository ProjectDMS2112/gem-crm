'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { createClient } from '@/lib/supabase/client';
import { parseIndianPhone } from '@/lib/gem/lead-input';
import { BUDGETS, LEAD_SOURCES, STONES } from '@/lib/gem/options';
import { Pick, fieldClass } from './ui';

export function NewLeadDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (id: string) => void;
}) {
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [source, setSource] = useState<string | null>('whatsapp');
  const [stone, setStone] = useState<string | null>(null);
  const [budget, setBudget] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const digits = parseIndianPhone(phone);
    if (!digits) {
      setError('Enter a 10-digit mobile number, or start with + and the country code.');
      return;
    }
    setError('');
    setSaving(true);
    const { data, error: failed } = await createClient().rpc('create_lead', {
      p: { phone: digits, name, lead_source: source ?? 'other', stone_interest: stone, budget_band: budget, message },
    });
    setSaving(false);
    if (failed) {
      console.error('[leads] create failed:', failed.message);
      setError("That didn't save. Please try again.");
      return;
    }
    const result = data as { deal_id: string; created: boolean };
    toast.success(result.created ? 'Lead added' : 'This number already has an open lead, so I opened that one');
    setPhone('');
    setName('');
    setStone(null);
    setBudget(null);
    setMessage('');
    onOpenChange(false);
    onCreated(result.deal_id);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Add a lead</DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-4">
          <label className="grid gap-1 text-sm text-muted-foreground">
            Mobile number
            <input
              className={fieldClass}
              type="tel"
              autoFocus
              value={phone}
              aria-invalid={!!error}
              aria-describedby="lead-error"
              onChange={(e) => {
                setPhone(e.target.value);
                setError('');
              }}
            />
          </label>
          <label className="grid gap-1 text-sm text-muted-foreground">
            Name
            <input className={fieldClass} value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <div className="grid grid-cols-2 gap-4">
            <Pick label="Stone" options={STONES} value={stone} onChange={setStone} />
            <Pick label="Budget" options={BUDGETS} value={budget} onChange={setBudget} />
          </div>
          <Pick label="Where did they come from?" empty="Other" options={LEAD_SOURCES} value={source} onChange={setSource} />
          <label className="grid gap-1 text-sm text-muted-foreground">
            What did they ask?
            <textarea rows={2} className={`${fieldClass} h-auto py-2`} value={message} onChange={(e) => setMessage(e.target.value)} />
          </label>
          <p id="lead-error" role="alert" className="text-sm text-destructive empty:hidden">
            {error}
          </p>
          <Button type="submit" size="lg" disabled={saving}>
            {saving ? 'Adding' : 'Add lead'}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
