import { Suspense } from 'react';
import { LeadWorkspace } from '@/components/gem/lead-workspace';

export default function LeadsPage() {
  return (
    <Suspense>
      <LeadWorkspace />
    </Suspense>
  );
}
