'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Search, LibraryBig, ScanBarcode, Sparkles, ExternalLink, SlidersHorizontal, RefreshCw } from 'lucide-react';
import { api, errMsg, cx } from '@/lib/client';
import { Alert, Disclaimer, LoadingBlock, PageHeader, ScoreBar, Spinner } from '@/components/ui';

interface CatalogProduct {
  id: string;
  barcode: string | null;
  name: string;
  brand: string;
  category: string;
  routineStep: string | null;
  productType: string | null;
  imageUrl: string | null;
  source: string;
  sourceUrl: string | null;
  score: number;
  grade: string;
  subscores: { safety: number; effectiveness: number; suitability: number };
}

const CATEGORIES = [
  { id: '', label: 'Tous' },
  { id: 'cleanser', label: 'Nettoyants' },
  { id: 'moisturizer', label: 'Hydratants' },
  { id: 'sunscreen', label: 'Solaires' },
  { id: 'treatment', label: 'Soins ciblés' },
  { id: 'eye', label: 'Contour des yeux' },
  { id: 'toner', label: 'Toniques' },
  { id: 'mask', label: 'Masques' },
  { id: 'other', label: 'Autres' },
];

const STEP_LABELS: Record<string, string> = { am: 'Matin', pm: 'Soir', both: 'Matin et soir' };

function scoreTone(score: number): string {
  return score >= 75 ? 'badge' : score >= 50 ? 'badge badge-gold' : 'badge badge-clay';
}

export default function CatalogPage() {
  const [products, setProducts] = useState<CatalogProduct[]>([]);
  const [total, setTotal] = useState(0);
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async (query: string, cat: string) => {
    setLoading(true); setError('');
    try {
      const params = new URLSearchParams();
      if (query.trim()) params.set('q', query.trim());
      if (cat) params.set('category', cat);
      const d = await api<{ products: CatalogProduct[]; total: number }>(`/api/products?${params.toString()}`);
      setProducts(d.products || []);
      setTotal(d.total || 0);
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => { load(q, category); }, 250);
    return () => clearTimeout(t);
  }, [q, category, load]);

  return (
    <div>
      <PageHeader
        eyebrow="Analyses"
        title="Catalogue de produits"
        subtitle="Les produits cosmétiques présents dans la base locale (Open Beauty Facts, licence ODbL + saisies manuelles), classés selon votre profil de peau et vos objectifs."
        actions={<Link href="/scan/cosmetic" className="btn btn-primary"><ScanBarcode size={16} /> Analyser un produit</Link>}
      />
      {error && <div style={{ marginBottom: 16 }}><Alert kind="danger">{error}</Alert></div>}

      <section className="card" style={{ marginBottom: 18, padding: '16px 18px' }}>
        <div className="row" style={{ gap: 10, flexWrap: 'nowrap', marginBottom: 12 }}>
          <div style={{ position: 'relative', flex: 1 }}>
            <Search size={17} color="var(--muted)" style={{ position: 'absolute', left: 13, top: '50%', transform: 'translateY(-50%)' }} aria-hidden="true" />
            <input className="input" style={{ paddingLeft: 38 }} placeholder="Rechercher un produit, une marque, un type…" aria-label="Rechercher dans le catalogue" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <button type="button" className="btn btn-secondary btn-icon" onClick={() => load(q, category)} aria-label="Actualiser le catalogue" title="Actualiser"><RefreshCw size={17} /></button>
        </div>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Filtrer par catégorie">
          {CATEGORIES.map((c) => (
            <button key={c.id} type="button" onClick={() => setCategory(c.id)} aria-pressed={category === c.id}
              className={cx('btn btn-sm', category === c.id ? 'btn-primary' : 'btn-secondary')}>
              {c.label}
            </button>
          ))}
        </div>
      </section>

      <div className="row-between" style={{ marginBottom: 12 }}>
        <span style={{ fontSize: 13.5, color: 'var(--muted)' }}>{loading ? 'Chargement…' : `${total} produit${total > 1 ? 's' : ''} analysé${total > 1 ? 's' : ''} avec votre profil actuel`}</span>
        <span style={{ fontSize: 12.5, color: 'var(--muted)', display: 'inline-flex', gap: 6, alignItems: 'center' }}><SlidersHorizontal size={13} /> Les scores sont recalculés à chaque chargement selon votre profil.</span>
      </div>

      {loading && products.length === 0 ? (
        <LoadingBlock />
      ) : products.length === 0 ? (
        <div className="card" style={{ textAlign: 'center', padding: '36px 20px' }}>
          <LibraryBig size={30} color="var(--muted)" />
          <h2 style={{ fontSize: 22, margin: '10px 0 6px' }}>Aucun produit ne correspond</h2>
          <p style={{ color: 'var(--muted)', fontSize: 14, maxWidth: 480, margin: '0 auto 14px' }}>Modifiez votre recherche ou votre catégorie. Vous pouvez aussi analyser un produit par son code-barres ou sa liste INCI : il rejoindra automatiquement le catalogue.</p>
          <Link href="/scan/cosmetic" className="btn btn-primary btn-sm"><ScanBarcode size={15} /> Scanner un produit</Link>
        </div>
      ) : (
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-5">
          {products.map((p) => (
            <article key={p.id} className="card card-hover" style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="row" style={{ gap: 12, alignItems: 'flex-start', flexWrap: 'nowrap' }}>
                {p.imageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={p.imageUrl} alt={`Photo de ${p.name}`} width={74} height={74} referrerPolicy="no-referrer" style={{ width: 74, height: 74, objectFit: 'contain', borderRadius: 14, background: '#fff', border: '1px solid var(--line)', flexShrink: 0 }} />
                ) : (
                  <div style={{ width: 74, height: 74, borderRadius: 14, background: 'var(--mint)', display: 'grid', placeItems: 'center', flexShrink: 0 }}><Sparkles size={26} color="var(--forest)" /></div>
                )}
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontSize: 11.5, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '.07em', color: 'var(--muted)' }}>{p.brand || 'Marque inconnue'}</div>
                  <h2 style={{ fontSize: 19, margin: '2px 0 6px', lineHeight: 1.2 }}>{p.name}</h2>
                  <div className="row" style={{ gap: 5 }}>
                    <span className={scoreTone(p.score)}>{p.score}/100 · {p.grade}</span>
                  </div>
                </div>
              </div>
              <div className="row" style={{ gap: 6 }}>
                <span className="badge badge-muted">{CATEGORIES.find((c) => c.id === p.category)?.label || p.category}</span>
                {p.routineStep && <span className="badge badge-gold">{STEP_LABELS[p.routineStep] || p.routineStep}</span>}
                {p.productType && <span className="badge badge-muted">{p.productType}</span>}
              </div>
              {p.subscores && (
                <div className="stack" style={{ gap: 9 }}>
                  <ScoreBar label="Sécurité" value={p.subscores.safety} />
                  <ScoreBar label="Efficacité" value={p.subscores.effectiveness} />
                  <ScoreBar label="Adéquation" value={p.subscores.suitability} />
                </div>
              )}
              <div className="row-between" style={{ marginTop: 'auto', paddingTop: 4 }}>
                <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>{p.source === 'openbeautyfacts' ? 'Open Beauty Facts' : 'Saisie locale'}{p.barcode ? ` · ${p.barcode}` : ''}</span>
                {p.sourceUrl && <a href={p.sourceUrl} target="_blank" rel="noopener noreferrer" style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--forest)' }}>Fiche source <ExternalLink size={11} style={{ display: 'inline', verticalAlign: '-1px' }} /></a>}
              </div>
            </article>
          ))}
        </div>
      )}

      <Disclaimer>
        Les scores du catalogue sont calculés par le moteur de règles BELLA à partir de la liste INCI disponible et de votre profil. Ils ne constituent ni une recommandation d’achat médicale ni une garantie de tolérance : un produit bien noté peut ne pas convenir individuellement. Les données produit proviennent d’Open Beauty Facts (ODbL) et peuvent être incomplètes.
      </Disclaimer>
    </div>
  );
}
