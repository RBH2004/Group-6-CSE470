import { useState, type ReactNode } from 'react';
import { Bell, LogIn, LogOut, Menu, ShieldCheck } from 'lucide-react';
import { initials, roleLabel, type Me } from '@/api';
import { NAV_GROUPS, findNav, type NavItem, type PageId } from '@/lib/nav';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';

interface ShellProps {
  page: PageId;
  onNavigate: (page: PageId) => void;
  me: Me | null;
  onLogout: () => void;
  unread: number;
  moderationCount: number;
  nestOnline: boolean;
  pythonOnline: boolean;
  children: ReactNode;
}

function Logo() {
  return (
    <div className="flex items-center gap-2.5">
      <div className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-sm">
        <ShieldCheck className="size-[18px]" strokeWidth={2.25} />
      </div>
      <div className="leading-tight">
        <div className="text-[15px] font-semibold tracking-tight">BrandTruth</div>
        <div className="text-[11px] text-muted-foreground">Price transparency</div>
      </div>
    </div>
  );
}

/** Sidebar items follow the role: Brand tools for brand teams, approvals for admins, "For brands" for customers. */
export function canSee(item: NavItem, me: Me | null) {
  switch (item.audience) {
    case 'moderator':
      return me?.role === 'moderator' || me?.role === 'admin';
    case 'admin':
      return me?.role === 'admin';
    case 'brand':
      return me?.role === 'brand_admin' || me?.role === 'brand_analyst';
    case 'customer':
      return !me || me.role === 'customer';
    case 'signed-in':
      return !!me;
    default:
      return true;
  }
}

function SidebarNav({ page, onNavigate, me, unread, moderationCount, nestOnline, pythonOnline }: Omit<ShellProps, 'children' | 'onLogout'>) {
  return (
    <div className="flex h-full flex-col">
      <button type="button" className="cursor-pointer px-5 pb-5 pt-5 text-left" onClick={() => onNavigate('catalog')}>
        <Logo />
      </button>
      <nav className="flex-1 space-y-6 overflow-y-auto px-3 pb-4">
        {NAV_GROUPS.map((group) => {
          const items = group.items.filter((i) => canSee(i, me));
          if (items.length === 0) return null;
          return (
            <div key={group.label}>
              <div className="px-2 pb-1.5 text-[11px] font-medium uppercase tracking-wider text-zinc-400">{group.label}</div>
              <ul className="space-y-0.5">
                {items.map((item) => {
                  const active = page === item.id;
                  const count = item.id === 'watchlist' ? unread : item.id === 'moderation' ? moderationCount : 0;
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => onNavigate(item.id)}
                        className={cn(
                          'group flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 text-[13.5px] font-medium transition-colors',
                          active ? 'bg-muted text-foreground' : 'text-zinc-600 hover:bg-zinc-100/70 hover:text-foreground',
                        )}
                      >
                        <item.icon className={cn('size-4 shrink-0', active ? 'text-foreground' : 'text-zinc-400 group-hover:text-zinc-600')} />
                        <span className="flex-1 truncate text-left">{item.label}</span>
                        {count > 0 && (
                          <span className="tabular flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-[10.5px] font-semibold text-primary-foreground">{count}</span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </nav>
      <div className="m-3 rounded-xl border border-border bg-background p-3">
        <div className="mb-2 text-[11px] font-medium uppercase tracking-wider text-zinc-400">Services</div>
        <ServiceRow label="API server" online={nestOnline} />
        <ServiceRow label="ML engine" online={pythonOnline} />
      </div>
    </div>
  );
}

function ServiceRow({ label, online }: { label: string; online: boolean }) {
  return (
    <div className="flex items-center justify-between py-0.5 text-xs">
      <span className="text-zinc-600">{label}</span>
      <span className={cn('inline-flex items-center gap-1.5 font-medium', online ? 'text-emerald-700' : 'text-zinc-400')}>
        <span className={cn('size-1.5 rounded-full', online ? 'bg-emerald-500 shadow-[0_0_0_3px_rgba(16,185,129,0.15)]' : 'bg-zinc-300')} />
        {online ? 'Online' : 'Offline'}
      </span>
    </div>
  );
}

export function AppShell(props: ShellProps) {
  const { page, onNavigate, me, onLogout, unread, children } = props;
  const [mobileOpen, setMobileOpen] = useState(false);
  const current = findNav(page);
  const navigate = (p: PageId) => {
    setMobileOpen(false);
    onNavigate(p);
  };

  return (
    <div className="min-h-screen">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 border-r border-border bg-surface lg:block">
        <SidebarNav {...props} onNavigate={navigate} />
      </aside>

      <Dialog open={mobileOpen} onOpenChange={setMobileOpen}>
        <DialogContent side="left" aria-describedby={undefined}>
          <DialogTitle className="sr-only">Navigation</DialogTitle>
          <SidebarNav {...props} onNavigate={navigate} />
        </DialogContent>
      </Dialog>

      <div className="lg:pl-60">
        <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-border bg-background/80 px-4 backdrop-blur-md sm:px-6">
          <Button variant="ghost" size="icon-sm" className="lg:hidden" onClick={() => setMobileOpen(true)} aria-label="Open navigation">
            <Menu />
          </Button>
          <div className="flex min-w-0 items-center gap-1.5 text-sm">
            {current ? (
              <>
                <span className="hidden text-muted-foreground sm:inline">{current.group}</span>
                <span className="hidden text-zinc-300 sm:inline">/</span>
                <span className="truncate font-medium">{current.label}</span>
              </>
            ) : (
              <span className="font-medium">Account</span>
            )}
          </div>

          <div className="ml-auto flex items-center gap-1.5">
            {me && (
              <Button variant="ghost" size="icon-sm" className="relative" onClick={() => navigate('watchlist')} aria-label="Notifications">
                <Bell />
                {unread > 0 && <span className="absolute right-1.5 top-1.5 size-2 rounded-full bg-red-500 ring-2 ring-background" />}
              </Button>
            )}
            {me ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button type="button" className="flex cursor-pointer items-center gap-2 rounded-lg py-1 pl-1 pr-2 outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring">
                    <span className="flex size-7 items-center justify-center rounded-full bg-zinc-900 text-[11px] font-semibold text-white">{initials(me.name)}</span>
                    <span className="hidden text-left leading-tight sm:block">
                      <span className="block text-[13px] font-medium">{me.name}</span>
                      <span className="block text-[11px] text-muted-foreground">{roleLabel[me.role]}</span>
                    </span>
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuLabel>
                    <div className="text-sm font-medium">{me.name}</div>
                    <div className="truncate text-xs text-muted-foreground">{me.email}</div>
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  <div className="grid grid-cols-2 gap-2 px-2 py-1.5 text-xs">
                    <div>
                      <div className="text-muted-foreground">Role</div>
                      <div className="font-medium">{roleLabel[me.role]}</div>
                    </div>
                    <div>
                      <div className="text-muted-foreground">Trust score</div>
                      <div className="tabular font-medium">{Number(me.trustScore).toFixed(2)}</div>
                    </div>
                  </div>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={() => navigate('watchlist')}>
                    <Bell /> Price alerts {unread > 0 && <span className="ml-auto text-xs text-muted-foreground">{unread} new</span>}
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={onLogout}>
                    <LogOut /> Log out
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : (
              <Button size="sm" onClick={() => navigate('account')}>
                <LogIn /> Sign in
              </Button>
            )}
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1400px] px-4 py-8 sm:px-6 lg:px-8">
          <div key={page} className="animate-in">
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}

