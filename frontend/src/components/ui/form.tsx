import * as React from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';

const control =
  'w-full rounded-lg border border-border bg-surface px-3 text-sm shadow-xs transition-colors placeholder:text-zinc-400 outline-none focus:border-zinc-400 focus:ring-3 focus:ring-zinc-900/5 disabled:cursor-not-allowed disabled:opacity-50';

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(({ className, type, ...props }, ref) => (
  <input
    ref={ref}
    type={type}
    className={cn(
      control,
      'h-9',
      type === 'file' && 'h-auto py-1.5 file:mr-3 file:rounded-md file:border-0 file:bg-muted file:px-2.5 file:py-1 file:text-xs file:font-medium',
      className,
    )}
    {...props}
  />
));
Input.displayName = 'Input';

export const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(({ className, ...props }, ref) => (
  <textarea ref={ref} className={cn(control, 'min-h-[72px] py-2', className)} {...props} />
));
Textarea.displayName = 'Textarea';

/** Native select styled like the other controls (keeps real <select> semantics and values). */
export const Select = React.forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(({ className, multiple, size, ...props }, ref) => {
  const isList = multiple || (size !== undefined && size > 1);
  if (isList) return <select ref={ref} multiple={multiple} size={size} className={cn(control, 'py-1', className)} {...props} />;
  return (
    <div className={cn('relative', className)}>
      <select ref={ref} className={cn(control, 'h-9 cursor-pointer appearance-none pr-8')} {...props} />
      <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 size-4 -translate-y-1/2 text-zinc-400" />
    </div>
  );
});
Select.displayName = 'Select';

export function Label({ className, ...props }: React.LabelHTMLAttributes<HTMLLabelElement>) {
  return <label className={cn('text-[13px] font-medium text-zinc-700', className)} {...props} />;
}

export function Field({ label, hint, className, children }: { label?: React.ReactNode; hint?: React.ReactNode; className?: string; children: React.ReactNode }) {
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      {label && <Label>{label}</Label>}
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

export function Checkbox({ label, className, ...props }: React.InputHTMLAttributes<HTMLInputElement> & { label: React.ReactNode }) {
  return (
    <label className={cn('inline-flex cursor-pointer select-none items-center gap-2 text-sm', className)}>
      <input type="checkbox" className="size-4 cursor-pointer rounded border-border accent-zinc-900" {...props} />
      {label}
    </label>
  );
}
