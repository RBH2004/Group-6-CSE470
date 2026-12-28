import { useEffect, useState } from 'react';
import { Flag, MessageSquareText, Star } from 'lucide-react';
import { api, jsonBody, type Flash, type Me } from '../api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/form';
import { EmptyState, Stars } from '@/components/ui/misc';
import { cn } from '@/lib/utils';

interface ReviewView {
  id: number;
  user: string;
  rating: number;
  valueRating: number | null;
  comment: string;
  sentiment: 'positive' | 'neutral' | 'negative' | null;
  sentimentSource: 'ml' | 'rules' | null;
  createdAt: string;
  edited: boolean;
  mine: boolean;
}

interface ReviewData {
  summary: { average: number | null; count: number; distribution: Record<string, number>; sentiment: Record<'positive' | 'neutral' | 'negative', number> };
  myReview: ReviewView | null;
  reviews: ReviewView[];
}

const sentimentTone = { positive: 'success', negative: 'danger', neutral: 'neutral' } as const;

/** Reviews: average, 1–5 distribution, your own (editable) review, and a report button. */
export function ReviewsPanel({ productId, me, flash }: { productId: number; me: Me | null; flash: Flash }) {
  const [data, setData] = useState<ReviewData | null>(null);
  const [rating, setRating] = useState(5);
  const [hover, setHover] = useState(0);
  const [comment, setComment] = useState('');
  const [reporting, setReporting] = useState<number | null>(null);
  const [reason, setReason] = useState('');

  const load = async () => {
    const { ok, data } = await api<ReviewData>(`/api/products/${productId}/reviews`);
    if (!ok) return;
    setData(data);
    setRating(data.myReview?.rating ?? 5);
    setComment(data.myReview?.comment ?? '');
  };

  useEffect(() => {
    load();
  }, [productId, me?.id]);

  const save = async () => {
    const { ok, data: res, error } = await api(`/api/products/${productId}/reviews`, jsonBody('POST', { rating, comment }));
    flash(ok ? 'success' : 'danger', ok ? (res.edited ? 'Your review was updated.' : 'Thanks for your review!') : error);
    if (ok) load();
  };

  const report = async () => {
    if (!reporting || !reason.trim()) return;
    const { ok, data: res, error } = await api(`/api/reviews/${reporting}/report`, jsonBody('POST', { reason }));
    flash(ok ? 'info' : 'danger', ok ? res.message : error);
    setReporting(null);
    setReason('');
  };

  if (!data) return null;
  const total = Math.max(1, data.summary.count);
  const mood = data.summary.sentiment;

  return (
    <div className="space-y-6">
      <div className="grid gap-6 sm:grid-cols-[180px_1fr]">
        <div>
          <div className="tabular text-4xl font-semibold tracking-tight">{data.summary.average ?? '—'}</div>
          <Stars value={Math.round(Number(data.summary.average ?? 0))} className="mt-1" />
          <div className="mt-1 text-xs text-muted-foreground">{data.summary.count} review{data.summary.count === 1 ? '' : 's'}</div>
          <div className="mt-3 flex flex-wrap gap-1">
            <Badge tone="success">{mood.positive} positive</Badge>
            <Badge tone="neutral">{mood.neutral} neutral</Badge>
            <Badge tone="danger">{mood.negative} negative</Badge>
          </div>
        </div>
        <div className="space-y-1.5">
          {[5, 4, 3, 2, 1].map((star) => (
            <div key={star} className="flex items-center gap-3 text-xs">
              <span className="tabular w-3 text-muted-foreground">{star}</span>
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                <div className="h-full rounded-full bg-zinc-900" style={{ width: `${((data.summary.distribution[star] ?? 0) / total) * 100}%` }} />
              </div>
              <span className="tabular w-6 text-right text-muted-foreground">{data.summary.distribution[star] ?? 0}</span>
            </div>
          ))}
        </div>
      </div>

      {me ? (
        <div className="rounded-xl border border-border bg-background p-4">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-[13px] font-medium">{data.myReview ? 'Your review' : 'Write a review'}</span>
            <div className="flex" onMouseLeave={() => setHover(0)}>
              {[1, 2, 3, 4, 5].map((r) => (
                <button key={r} type="button" aria-label={`${r} stars`} className="cursor-pointer p-0.5" onMouseEnter={() => setHover(r)} onClick={() => setRating(r)}>
                  <Star className={cn('size-5 transition-colors', (hover || rating) >= r ? 'fill-zinc-900 text-zinc-900' : 'text-zinc-300')} />
                </button>
              ))}
            </div>
          </div>
          <Textarea rows={2} placeholder="Was it good value for the price?" value={comment} onChange={(e) => setComment(e.target.value)} />
          <div className="mt-2 flex items-center justify-between gap-2">
            <span className="text-xs text-muted-foreground">One review per product. Posting again updates it.</span>
            <Button size="sm" onClick={save}>{data.myReview ? 'Update review' : 'Post review'}</Button>
          </div>
        </div>
      ) : (
        <p className="text-[13px] text-muted-foreground">Sign in to write a review. You can edit it later.</p>
      )}

      {data.reviews.length === 0 ? (
        <EmptyState icon={MessageSquareText} title="No reviews yet" className="py-6" />
      ) : (
        <ul className="divide-y divide-border">
          {data.reviews.map((r) => (
            <li key={r.id} className="py-3.5 first:pt-0">
              <div className="flex items-center gap-2">
                <span className="flex size-6 items-center justify-center rounded-full bg-muted text-[10px] font-semibold text-zinc-600">{(r.mine ? 'You' : r.user).slice(0, 1).toUpperCase()}</span>
                <span className="text-[13px] font-medium">{r.mine ? 'You' : r.user}</span>
                <Stars value={r.rating} />
                {r.edited && <span className="text-xs text-muted-foreground">· edited</span>}
                <span className="ml-auto flex items-center gap-1.5">
                  {r.sentiment && (
                    <Badge tone={sentimentTone[r.sentiment]} title={r.sentimentSource === 'ml' ? 'Python Naive Bayes model' : 'Keyword fallback (Python offline)'}>
                      {r.sentiment}
                    </Badge>
                  )}
                  {me && !r.mine && (
                    <Button variant="ghost" size="xs" className="text-muted-foreground" onClick={() => setReporting(r.id)} aria-label="Report review">
                      <Flag />
                    </Button>
                  )}
                </span>
              </div>
              <p className="mt-1.5 pl-8 text-sm text-zinc-700">{r.comment}</p>
            </li>
          ))}
        </ul>
      )}

      <Dialog open={reporting !== null} onOpenChange={(open) => !open && setReporting(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Report this review</DialogTitle>
            <DialogDescription>Why should a moderator look at it?</DialogDescription>
          </DialogHeader>
          <Textarea rows={3} autoFocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. spam, abusive language, not about the product" />
          <DialogFooter>
            <Button variant="outline" onClick={() => setReporting(null)}>Cancel</Button>
            <Button onClick={report} disabled={!reason.trim()}>Send report</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
