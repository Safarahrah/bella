'use client';

import type { ReactNode } from 'react';
import { AlertTriangle, Info, CheckCircle2, ShieldAlert } from 'lucide-react';
import { cx } from '@/lib/client';

export function Spinner({ label }: { label?: string }) {
  return (
    <span className="inline-flex items-center gap-2 text-sm" role="status" aria-live="polite">
      <span className="spin" aria-hidden="true" />
      {label && <span>{label}</span>}
    </span>
  );
}

export function LoadingBlock({ label = 'Chargement…' }: { label?: string }) {
  return (
    <div className="stack" aria-busy="true" aria-label={label}>
      <div className="skeleton" style={{ height: 34, width: '42%' }} />
      <div className="skeleton" style={{ height: 130 }} />
      <div className="grid-3">
        <div className="skeleton" style={{ height: 120 }} />
        <div className="skeleton" style={{ height: 120 }} />
        <div className="skeleton" style={{ height: 120 }} />
      </div>
    </div>
  );
}

export function Alert({ kind = 'info', title, children }: { kind?: 'info' | 'success' | 'warning' | 'danger'; title?: string; children: ReactNode }) {
  const Icon = kind === 'success' ? CheckCircle2 : kind === 'warning' ? AlertTriangle : kind === 'danger' ? ShieldAlert : Info;
  return (
    <div className={cx('alert', `alert-${kind}`)} role={kind === 'danger' ? 'alert' : 'status'}>
      <Icon size={18} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
      <div style={{ minWidth: 0 }}>
        {title && <div style={{ fontWeight: 800, marginBottom: 2 }}>{title}</div>}
        <div>{children}</div>
      </div>
    </div>
  );
}

export function PageHeader({ title, subtitle, actions, eyebrow }: { title: string; subtitle?: string; actions?: ReactNode; eyebrow?: string }) {
  return (
    <header className="row-between" style={{ marginBottom: 24, alignItems: 'flex-end' }}>
      <div style={{ maxWidth: 720 }}>
        {eyebrow && <div className="eyebrow" style={{ marginBottom: 8 }}>{eyebrow}</div>}
        <h1 style={{ fontSize: 'clamp(30px, 4vw, 42px)', margin: 0 }}>{title}</h1>
        {subtitle && <p style={{ color: 'var(--muted)', margin: '8px 0 0', fontSize: 15 }}>{subtitle}</p>}
      </div>
      {actions && <div className="row">{actions}</div>}
    </header>
  );
}

function colorFor(score: number): string {
  if (score >= 75) return '#1f5c4a';
  if (score >= 55) return '#b8862b';
  return '#b3402f';
}

export function ScoreRing({ value, size = 128, stroke = 11, label, sublabel }: { value: number; size?: number; stroke?: number; label?: string; sublabel?: string }) {
  const v = Math.max(0, Math.min(100, Math.round(value)));
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const offset = c * (1 - v / 100);
  const color = colorFor(v);
  return (
    <div className="score-ring" style={{ width: size, height: size }} role="img" aria-label={`${label || 'Score'} : ${v} sur 100`}>
      <svg width={size} height={size}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#ece6da" strokeWidth={stroke} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeDasharray={c} strokeDashoffset={offset} />
      </svg>
      <div className="val">
        <strong style={{ fontSize: size * 0.3, color }}>{v}</strong>
        <span style={{ fontSize: Math.max(10, size * 0.085), color: 'var(--muted)', fontWeight: 700, marginTop: 3 }}>{sublabel || '/ 100'}</span>
      </div>
    </div>
  );
}

export function ScoreBar({ label, value, hint }: { label: string; value: number; hint?: string }) {
  const v = Math.max(0, Math.min(100, Math.round(value)));
  return (
    <div>
      <div className="row-between" style={{ marginBottom: 5, gap: 8 }}>
        <span style={{ fontSize: 13.5, fontWeight: 700 }}>{label}</span>
        <span style={{ fontSize: 13, fontWeight: 800, color: colorFor(v) }}>{v}/100</span>
      </div>
      <div style={{ height: 8, borderRadius: 99, background: '#ece6da', overflow: 'hidden' }}>
        <div style={{ width: `${v}%`, height: '100%', borderRadius: 99, background: colorFor(v), transition: 'width .5s ease' }} />
      </div>
      {hint && <div className="hint">{hint}</div>}
    </div>
  );
}

export function Badge({ children, tone = 'green' }: { children: ReactNode; tone?: 'green' | 'clay' | 'gold' | 'muted' | 'danger' }) {
  const cls = tone === 'clay' ? 'badge badge-clay' : tone === 'gold' ? 'badge badge-gold' : tone === 'muted' ? 'badge badge-muted' : tone === 'danger' ? 'badge badge-danger' : 'badge';
  return <span className={cls}>{children}</span>;
}

export function EmptyState({ icon, title, children, action }: { icon?: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="card" style={{ textAlign: 'center', padding: '40px 24px' }}>
      {icon && <div style={{ display: 'inline-flex', padding: 14, borderRadius: 18, background: 'var(--mint)', color: 'var(--forest)', marginBottom: 12 }}>{icon}</div>}
      <h3 style={{ fontSize: 22, margin: '0 0 6px' }}>{title}</h3>
      {children && <div style={{ color: 'var(--muted)', maxWidth: 520, margin: '0 auto 16px', fontSize: 14.5 }}>{children}</div>}
      {action}
    </div>
  );
}

export function Disclaimer({ children }: { children: ReactNode }) {
  return (
    <p style={{ fontSize: 12.5, color: 'var(--muted)', lineHeight: 1.55, margin: '14px 0 0' }}>
      <strong style={{ color: 'var(--ink)' }}>À savoir :</strong> {children}
    </p>
  );
}
