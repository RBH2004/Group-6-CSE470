import type { ComponentType } from 'react';
import { LogIn } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/misc';

export function SignInPrompt({ icon, text, description, onSignIn }: { icon: ComponentType<{ className?: string }>; text: string; description?: string; onSignIn?: () => void }) {
  return (
    <Card>
      <EmptyState
        icon={icon}
        title={text}
        description={description ?? 'You need an account for this. It only takes a moment.'}
        action={onSignIn && <Button size="sm" onClick={onSignIn}><LogIn /> Sign in</Button>}
      />
    </Card>
  );
}
