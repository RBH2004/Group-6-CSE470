import type { ComponentType } from 'react';
import {
  Award,
  BadgeCheck,
  Database,
  Gavel,
  GitMerge,
  LayoutDashboard,
  Lock,
  ScrollText,
  BadgePercent,
  Bell,
  Building2,
  Calculator,
  ChartNoAxesCombined,
  CreditCard,
  Cpu,
  FilePlus2,
  Megaphone,
  MessageSquareText,
  PackageCheck,
  Route,
  Scale,
  Search,
  ShieldAlert,
  ShieldCheck,
  ShoppingBasket,
  Smile,
  Stamp,
  Users,
} from 'lucide-react';

export type PageId =
  | 'catalog'
  | 'discount'
  | 'basket'
  | 'watchlist'
  | 'submit'
  | 'verify'
  | 'concerns'
  | 'moderation'
  | 'python'
  | 'calculator'
  | 'reputation'
  | 'my-decisions'
  | 'privacy'
  | 'matching'
  | 'admin'
  | 'master-data'
  | 'audit'
  | 'account'
  | 'brand-account'
  | 'brand-approvals'
  | 'brand-workspace'
  | 'brand-catalog'
  | 'brand-competitors'
  | 'brand-compliance'
  | 'brand-trends'
  | 'brand-gateway'
  | 'brand-promotions'
  | 'brand-sentiment'
  | 'brand-simulator'
  | 'brand-billing';

/** Who sees a sidebar item (everyone when not set). */
export type Audience = 'moderator' | 'admin' | 'brand' | 'customer' | 'signed-in';

export interface NavItem {
  id: PageId;
  label: string;
  icon: ComponentType<{ className?: string }>;
  description: string;
  audience?: Audience;
}

export const NAV_GROUPS: Array<{ label: string; items: NavItem[] }> = [
  {
    label: 'Shop',
    items: [
      { id: 'catalog', label: 'Products', icon: Search, description: 'Search and compare verified prices' },
      { id: 'discount', label: 'Discount checker', icon: BadgePercent, description: 'Check if a sale is real' },
      { id: 'basket', label: 'Smart basket', icon: ShoppingBasket, description: 'Find the cheapest way to buy a list' },
      { id: 'calculator', label: 'Unit price calculator', icon: Calculator, description: 'VAT, multipacks and delivery in one price' },
      { id: 'watchlist', label: 'Price alerts', icon: Bell, description: 'Your watchlist and notifications' },
    ],
  },
  {
    label: 'Community',
    items: [
      { id: 'submit', label: 'Submit a price', icon: FilePlus2, description: 'Report a price you saw' },
      { id: 'verify', label: 'Verify prices', icon: BadgeCheck, description: 'Confirm or dispute reports' },
      { id: 'concerns', label: 'Concerns', icon: MessageSquareText, description: 'Talk to brands' },
      { id: 'reputation', label: 'Reputation', icon: Award, description: 'Trust levels, badges and store reliability' },
      { id: 'my-decisions', label: 'Decisions & appeals', icon: Gavel, description: 'Moderator decisions about your content', audience: 'signed-in' },
      { id: 'privacy', label: 'Privacy centre', icon: Lock, description: 'Download or delete your data', audience: 'signed-in' },
    ],
  },
  {
    label: 'Brand',
    items: [
      { id: 'brand-workspace', label: 'Workspace', icon: Users, description: 'Verification, team and invites', audience: 'brand' },
      { id: 'brand-catalog', label: 'Catalog & price feed', icon: PackageCheck, description: 'Variants, SKUs and official prices', audience: 'brand' },
      { id: 'brand-competitors', label: 'Competitors', icon: Scale, description: 'Price index against competitors', audience: 'brand' },
      { id: 'brand-compliance', label: 'Price compliance', icon: ShieldCheck, description: 'MAP and MSRP violations', audience: 'brand' },
      { id: 'brand-trends', label: 'Market trends', icon: ChartNoAxesCombined, description: 'Prices and demand by category', audience: 'brand' },
      { id: 'brand-gateway', label: 'Gateway products', icon: Route, description: 'Products that start customer journeys', audience: 'brand' },
      { id: 'brand-promotions', label: 'Promotions', icon: Megaphone, description: 'Honesty pre-check and results', audience: 'brand' },
      { id: 'brand-sentiment', label: 'Sentiment', icon: Smile, description: 'How customers talk about you', audience: 'brand' },
      { id: 'brand-simulator', label: 'Pricing simulator', icon: Calculator, description: 'What-if price changes', audience: 'brand' },
      { id: 'brand-billing', label: 'Plan & billing', icon: CreditCard, description: 'Free and Pro plans, invoices', audience: 'brand' },
    ],
  },
  {
    label: 'Platform',
    items: [
      { id: 'admin', label: 'Admin dashboard', icon: LayoutDashboard, description: 'Platform health and user roles', audience: 'admin' },
      { id: 'moderation', label: 'Moderation', icon: ShieldAlert, description: 'One queue for every case, with appeals', audience: 'moderator' },
      { id: 'matching', label: 'Product matching', icon: GitMerge, description: 'Match store listings to the catalog', audience: 'moderator' },
      { id: 'brand-approvals', label: 'Brand approvals', icon: Stamp, description: 'Verify brand applications', audience: 'admin' },
      { id: 'master-data', label: 'Master data', icon: Database, description: 'Categories, units, regions, channels, stores', audience: 'admin' },
      { id: 'audit', label: 'Audit log', icon: ScrollText, description: 'Append-only record of every change', audience: 'admin' },
      { id: 'brand-account', label: 'For brands', icon: Building2, description: 'Apply for a verified brand account', audience: 'customer' },
      { id: 'python', label: 'ML services', icon: Cpu, description: 'Python models and their accuracy' },
    ],
  },
];

export const ALL_PAGES: PageId[] = [...NAV_GROUPS.flatMap((g) => g.items.map((i) => i.id)), 'account'];

export const BRAND_PAGES = NAV_GROUPS.find((g) => g.label === 'Brand')!.items.map((i) => i.id);

export const findNav = (id: PageId) => NAV_GROUPS.flatMap((g) => g.items.map((i) => ({ ...i, group: g.label }))).find((i) => i.id === id);

