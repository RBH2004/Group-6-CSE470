import { useState, type FormEvent } from 'react';
import { ShieldCheck, LogIn, UserPlus, CircleCheck } from 'lucide-react';
import { api, roleLabel, type Flash, type Me } from '@/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Field, Input } from '@/components/ui/form';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';

const DEMO_ACCOUNTS = [
  { email: 'nabila@brandtruth.test', label: 'Customer' },
  { email: 'farhana@brandtruth.test', label: 'Trusted customer' },
  { email: 'moderator@brandtruth.test', label: 'Moderator' },
  { email: 'brand@brandtruth.test', label: 'Brand (Samsung)' },
];

/** Log in / register. The session cookie is set by /api/auth/login. */
export function AuthPage({ me, flash, onSignedIn }: { me: Me | null; flash: Flash; onSignedIn: () => void }) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const body = mode === 'login' ? { email, password } : { name, email, password };
    const { ok, data, error } = await api(`/api/auth/${mode}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    setBusy(false);
    flash(ok ? 'success' : 'danger', ok ? data.message : error);
    if (ok) {
      setPassword('');
      onSignedIn();
    }
  };

  if (me) {
    return (
      <div className="mx-auto max-w-md pt-10">
        <Card>
          <CardContent className="flex flex-col items-center gap-2 py-10 text-center">
            <CircleCheck className="size-8 text-emerald-600" />
            <p className="text-sm font-medium">You're signed in as {me.name}</p>
            <p className="text-[13px] text-muted-foreground">{roleLabel[me.role]} · trust score {Number(me.trustScore).toFixed(2)}</p>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[400px] pt-6 sm:pt-12">
      <div className="mb-6 flex flex-col items-center text-center">
        <div className="mb-4 flex size-11 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm">
          <ShieldCheck className="size-6" />
        </div>
        <h1 className="text-xl font-semibold tracking-tight">{mode === 'login' ? 'Welcome back' : 'Create your account'}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {mode === 'login' ? 'Sign in to submit prices, vote and set alerts.' : 'New accounts start with a trust score of 1.0.'}
        </p>
      </div>

      <Card>
        <CardContent className="space-y-5">
          <Tabs value={mode} onValueChange={(v) => setMode(v as 'login' | 'register')}>
            <TabsList className="grid w-full grid-cols-2">
              <TabsTrigger value="login">Log in</TabsTrigger>
              <TabsTrigger value="register">Register</TabsTrigger>
            </TabsList>
          </Tabs>
          <form onSubmit={submit} className="space-y-4">
            {mode === 'register' && (
              <Field label="Name">
                <Input value={name} onChange={(e) => setName(e.target.value)} required minLength={2} autoComplete="name" />
              </Field>
            )}
            <Field label="Email">
              <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" placeholder="you@example.com" />
            </Field>
            <Field label="Password" hint={mode === 'register' ? 'At least 8 characters. Stored as a bcrypt hash.' : undefined}>
              <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={mode === 'register' ? 8 : 1} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} />
            </Field>
            <Button type="submit" className="w-full" disabled={busy}>
              {mode === 'login' ? <LogIn /> : <UserPlus />}
              {mode === 'login' ? 'Log in' : 'Create account'}
            </Button>
          </form>
        </CardContent>
      </Card>

      {mode === 'login' && (
        <div className="mt-6">
          <p className="mb-2 text-center text-xs text-muted-foreground">Demo accounts (password <span className="font-mono">BrandTruth@123</span>)</p>
          <div className="grid grid-cols-2 gap-2">
            {DEMO_ACCOUNTS.map((a) => (
              <button
                key={a.email}
                type="button"
                onClick={() => {
                  setEmail(a.email);
                  setPassword('BrandTruth@123');
                }}
                className="cursor-pointer rounded-lg border border-border bg-surface px-3 py-2 text-left transition-colors hover:bg-muted"
              >
                <div className="text-xs font-medium">{a.label}</div>
                <div className="truncate text-[11px] text-muted-foreground">{a.email}</div>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
