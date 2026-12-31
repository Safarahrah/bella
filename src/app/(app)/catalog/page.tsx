'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Search, LibraryBig, ScanBarcode, Sparkles, ExternalLink, SlidersHorizontal, RefreshCw, Globe, Download,
  ChevronLeft, ChevronRight, FileSearch, CheckCircle2,
} from 'lucide-react';
import { api, errMsg, cx } from '@/lib/client';
import { Alert, Disclaimer, LoadingBlock, PageHeader, ScoreBar } from '@/components/ui';
import { RecommendationsPanel } from '@/components/RecommendationsPanel';

interface CatalogProduct {
  id: string;
  barcode: string | null;
  name: string;
  brand: string;
  category: string;
  categoryLabel?: string;
  routineStep: string | null;
  productType: string | null;
  imageUrl: string | null;
  source: string;
  sourceLabel?: string;
  sourceUrl: string | null;
  dataStatus?: string;
  completeness?: number;
  lastSyncedAt?: string | null;
  missingFields?: string[];
  hasInci?: boolean;
  score: number | null;
  grade: string | null;
  subscores: { safety: number; effectiveness: number; suitability: number } | null;
}

interface ObfResult {
  code: string;
  name: string;
  brand: string;
  category: string;
  categoryLabel?: string;
  routineStep?: string;
  productType?: string;
  inciPreview: string;
  hasInci: boolean;
  imageUrl: string | null;
  sourceUrl: string;
  completeness: number;
  dataStatus: string;
  priority: boolean;
  categoriesText?: string;
  labels?: string[];
  countries?: string[];
  quantity?: string;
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

const FIELD_LABELS: Record<string, string> = {
  name: 'Nom', brand: 'Marque', barcode: 'Code-barres', inci_text: 'INCI', image_url: 'Photo', category: 'Catégorie', source_url: 'Lien source',
};

const DATA_STATUS: Record<string, { label: string; cls: string }> = {
  complete: { label: 'Fiche complète', cls: 'badge' },
  partial: { label: 'Fiche partielle', cls: 'badge badge-gold' },
  missing_inci: { label: 'INCI manquante', cls: 'badge badge-clay' },
  manual: { label: 'Saisie locale', cls: 'badge badge-muted' },
  unknown: { label: 'Statut inconnu', cls: 'badge badge-muted' },
};

const PAGE_SIZE = 12;

function scoreTone(score: number): string {
  return score >= 75 ? 'badge' : score >= 50 ? 'badge badge-gold' : 'badge badge-clay';
}

function missingText(fields?: string[]): string {
  if (!fields || fields.length === 0) return '';
  return fields.map((f) => FIELD_LABELS[f] || f).join(', ');
}

export default function CatalogPage() {
  const router = useRouter();
  const [products, setProducts] = useState<CatalogProduct[]>([]);
  const [total, setTotal] = useState(0);
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Recherche en direct Open Beauty Facts (non importée automatiquement)
  const [obfEnabled, setObfEnabled] = useState(false);
  const [obfQuery, setObfQuery] = useState('');
  const [obfProducts, setObfProducts] = useState<ObfResult[]>([]);
  const [obfTotal, setObfTotal] = useState(0);
  const [obfLoading, setObfLoading] = useState(false);
  const [obfError, setObfError] = useState('');
  const [obfNotice, setObfNotice] = useState('');
  const [obfPage, setObfPage] = useState(1);
  const [obfSource, setObfSource] = useState('');
  const [importing, setImporting] = useState('');
  const [importError, setImportError] = useState('');
  const reqRef = useRef(0);

  const load = useCallback(async (query: string, cat: string, pg: number) => {
    setLoading(true); setError('');
    try {
      const params = new URLSearchParams();
      if (query.trim()) params.set('q', query.trim());
      if (cat) params.set('category', cat);
      params.set('page', String(pg));
      params.set('pageSize', String(PAGE_SIZE));
      const d = await api<{ products: CatalogProduct[]; total: number; page?: number }>(`/api/products?${params.toString()}`);
      setProducts(d.products || []);
      setTotal(d.total || 0);
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => { load(q, category, page); }, 250);
    return () => clearTimeout(t);
  }, [q, category, page, load]);

  // Réinitialise la pagination quand les filtres changent
  useEffect(() => { setPage(1); setObfPage(1); }, [q, category]);

  useEffect(() => {
    if (!obfEnabled) return;
    const query = q.trim();
    if (query.length < 3 && !category) {
      setObfProducts([]); setObfTotal(0); setObfError(''); setObfNotice(''); return;
    }
    const id = ++reqRef.current;
    const t = setTimeout(async () => {
      setObfLoading(true); setObfError(''); setImportError('');
      try {
        const params = new URLSearchParams();
        params.set('scope', 'obf');
        params.set('page', String(obfPage));
        params.set('pageSize', '9');
        if (query) params.set('q', query);
        if (category) params.set('category', category);
        const d = await api<{ products: ObfResult[]; total: number; error?: string; notice?: string; source?: string }>(`/api/products?${params.toString()}`);
        if (id !== reqRef.current) return;
        setObfProducts(d.products || []);
        setObfTotal(d.total || 0);
        setObfSource(d.source || '');
        setObfNotice(d.notice || '');
        if (d.error) setObfError(d.error);
      } catch (e) {
        if (id === reqRef.current) setObfError(errMsg(e));
      } finally {
        if (id === reqRef.current) setObfLoading(false);
      }
    }, 500);
    return () => clearTimeout(t);
  }, [obfEnabled, q, category, obfPage]);

  async function importFromObf(code: string) {
    if (importing) return;
    setImporting(code); setImportError('');
    try {
      const d = await api<{ product: { id: string } | null; notice?: string }>('/api/products/lookup', {
        method: 'POST',
        body: JSON.stringify({ barcode: code }),
      });
      if (d.product?.id) {
        router.push(`/catalog/${d.product.id}`);
      } else {
        setImportError(d.notice || 'Produit identifié sans liste INCI : ajoutez la liste INCI depuis le scanner cosmétique pour l’enregistrer.');
      }
    } catch (e) {
      setImportError(errMsg(e));
    } finally {
      setImporting('');
    }
  }

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const obfHasMore = obfTotal > 9;
  const obfFirst = obfTotal === 0 ? 0 : (obfPage - 1) * 9 + 1;

  return (
    <div>
      <PageHeader
        eyebrow="Analyses"
        title="Catalogue de produits"
        subtitle="Les produits cosmétiques présents dans la base locale (Open Beauty Facts sous licence ODbL + saisies manuelles), classés selon votre profil de peau. Recherchez par nom, marque, code-barres ou catégorie."
        actions={<Link href="/scan/cosmetic" className="btn btn-primary"><ScanBarcode size={16} /> Analyser un produit</Link>}
      />
      {error && <div style={{ marginBottom: 16 }}><Alert kind="danger">{error}</Alert></div>}

      <section className="card" style={{ marginBottom: 18, padding: '16px 18px' }}>
        <div className="row" style={{ gap: 10, flexWrap: 'nowrap', marginBottom: 12 }}>
          <div style={{ position: 'relative', flex: 1, minWidth: 0 }}>
            <Search size={17} color="var(--muted)" style={{ position: 'absolute', left: 13, top: '50%', transform: 'translateY(-50%)' }} aria-hidden="true" />
            <input className="input" style={{ paddingLeft: 38 }} placeholder="Nom, marque, code-barres (ex. 0787734079020), type…" aria-label="Rechercher dans le catalogue" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <button type="button" className="btn btn-secondary btn-icon" onClick={() => { load(q, category, page); if (obfEnabled) setObfPage((p) => p); }} aria-label="Actualiser le catalogue" title="Actualiser"><RefreshCw size={17} /></button>
        </div>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Filtrer par catégorie">
          {CATEGORIES.map((c) => (
            <button key={c.id} type="button" onClick={() => setCategory(c.id)} aria-pressed={category === c.id}
              className={cx('btn btn-sm', category === c.id ? 'btn-primary' : 'btn-secondary')}>
              {c.label}
            </button>
          ))}
        </div>
        <label className="row" style={{ gap: 8, marginTop: 12, fontSize: 13.5, fontWeight: 700, cursor: 'pointer', flexWrap: 'nowrap' }}>
          <input type="checkbox" checked={obfEnabled} onChange={(e) => setObfEnabled(e.target.checked)} />
          <Globe size={15} color="var(--forest)" aria-hidden="true" />
          <span>Étendre la recherche à Open Beauty Facts (base collaborative, non importée automatiquement)</span>
        </label>
      </section>

      {obfEnabled && (
        <section className="card" style={{ marginBottom: 18, borderColor: '#cfe3d7', background: 'linear-gradient(160deg, #fffdf9, #f3f8f5)' }} aria-label="Résultats Open Beauty Facts">
          <div className="row-between" style={{ marginBottom: 8 }}>
            <h2 style={{ fontSize: 22, margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}><Globe size={19} color="var(--forest)" /> Open Beauty Facts en direct</h2>
            {obfSource && <span className="badge badge-muted">{obfSource === 'cache' ? 'Réponse en cache' : 'API Open Beauty Facts'}</span>}
          </div>
          <p style={{ fontSize: 13, color: 'var(--muted)', margin: '0 0 12px' }}>
            Saisissez au moins 3 caractères (nom ou début de code-barres) ou choisissez une catégorie. Les fiches sont priorisées pour la peau, le visage, le corps et l’hygiène ; seules les fiches que vous importez rejoignent le catalogue local.
          </p>
          {obfNotice && <p style={{ fontSize: 12.5, color: 'var(--muted)', margin: '0 0 10px' }}>{obfNotice}</p>}
          {obfError && <div style={{ marginBottom: 12 }}><Alert kind="warning">{obfError}</Alert></div>}
          {importError && <div style={{ marginBottom: 12 }}><Alert kind="danger">{importError}</Alert></div>}
          {obfLoading ? (
            <LoadingBlock label="Recherche Open Beauty Facts…" />
          ) : obfProducts.length === 0 ? (
            <p style={{ fontSize: 13.5, color: 'var(--muted)', margin: 0 }}>Aucun résultat distant à afficher pour le moment.</p>
          ) : (
            <>
              <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
                {obfProducts.map((p) => {
                  const st = DATA_STATUS[p.dataStatus] || DATA_STATUS.unknown;
                  return (
                    <article key={p.code} className="card" style={{ padding: 16, minWidth: 0 }}>
                      <div className="row" style={{ alignItems: 'flex-start', gap: 10, flexWrap: 'nowrap' }}>
                        {p.imageUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={p.imageUrl} alt={`Photo de ${p.name}`} width={56} height={56} referrerPolicy="no-referrer" style={{ width: 56, height: 56, objectFit: 'contain', borderRadius: 12, background: '#fff', border: '1px solid var(--line)', flexShrink: 0 }} />
                        ) : (
                          <div style={{ width: 56, height: 56, borderRadius: 12, background: 'var(--mint)', display: 'grid', placeItems: 'center', flexShrink: 0 }}><Sparkles size={20} color="var(--forest)" /></div>
                        )}
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ fontSize: 11, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '.06em', color: 'var(--muted)' }}>{p.brand || 'Marque inconnue'}</div>
                          <h3 style={{ fontSize: 16.5, margin: '2px 0 4px', lineHeight: 1.25, overflowWrap: 'anywhere' }}>{p.name}</h3>
                          <div className="row" style={{ gap: 5 }}>
                            <span className={st.cls}>{st.label}</span>
                            {p.priority && <span className="badge badge-gold">Priorité peau</span>}
                          </div>
                        </div>
                      </div>
                      <p style={{ fontSize: 12, color: 'var(--muted)', margin: '10px 0 8px', overflowWrap: 'anywhere' }}>
                        {p.code}{p.quantity ? ` · ${p.quantity}` : ''}{p.categoryLabel ? ` · ${p.categoryLabel}` : ''}
                      </p>
                      {p.inciPreview ? (
                        <p style={{ fontSize: 12, color: '#46564f', margin: '0 0 10px', display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{p.inciPreview}</p>
                      ) : (
                        <p style={{ fontSize: 12, color: '#8a4a20', margin: '0 0 10px' }}>Liste INCI absente de la fiche Open Beauty Facts : import possible pour consultation et signalement, mais analyse impossible.</p>
                      )}
                      <div className="row-between" style={{ gap: 8 }}>
                        <a href={p.sourceUrl} target="_blank" rel="noopener noreferrer" style={{ fontSize: 12, fontWeight: 700, color: 'var(--forest)' }}>Voir la source <ExternalLink size={11} style={{ display: 'inline', verticalAlign: '-1px' }} /></a>
                        <button type="button" className="btn btn-primary btn-sm" onClick={() => importFromObf(p.code)} disabled={importing === p.code}>
                          {importing === p.code ? 'Import…' : <><Download size={14} /> Importer la fiche</>}
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
              <div className="row-between" style={{ marginTop: 12 }}>
                <span style={{ fontSize: 12.5, color: 'var(--muted)' }}>
                  {obfTotal > 0 ? `Résultats ${obfFirst}–${obfFirst + obfProducts.length - 1} sur environ ${obfTotal}` : `${obfProducts.length} résultat(s)`}
                </span>
                {obfHasMore && (
                  <div className="row" style={{ gap: 8 }}>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => setObfPage((p) => Math.max(1, p - 1))} disabled={obfPage <= 1 || obfLoading}><ChevronLeft size={14} /> Précédent</button>
                    <span style={{ fontSize: 12.5, fontWeight: 700 }}>Page {obfPage}</span>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => setObfPage((p) => p + 1)} disabled={obfLoading}>Suivant <ChevronRight size={14} /></button>
                  </div>
                )}
              </div>
            </>
          )}
        </section>
      )}

      <div className="row-between" style={{ marginBottom: 12 }}>
        <span style={{ fontSize: 13.5, color: 'var(--muted)' }}>{loading ? 'Chargement…' : `${total} produit${total > 1 ? 's' : ''} dans le catalogue local`}{total > PAGE_SIZE ? ` · page ${Math.min(page, totalPages)} / ${totalPages}` : ''}</span>
        <span style={{ fontSize: 12.5, color: 'var(--muted)', display: 'inline-flex', gap: 6, alignItems: 'center' }}><SlidersHorizontal size={13} /> Les scores sont recalculés à chaque chargement selon votre profil.</span>
      </div>

      {loading && products.length === 0 ? (
        <LoadingBlock />
      ) : products.length === 0 ? (
        <div className="card" style={{ textAlign: 'center', padding: '36px 20px' }}>
          <LibraryBig size={30} color="var(--muted)" />
          <h2 style={{ fontSize: 22, margin: '10px 0 6px' }}>Aucun produit ne correspond</h2>
          <p style={{ color: 'var(--muted)', fontSize: 14, maxWidth: 480, margin: '0 auto 14px' }}>Modifiez votre recherche ou votre catégorie. Vous pouvez aussi analyser un produit par son code-barres ou sa liste INCI, ou étendre la recherche à Open Beauty Facts.</p>
          <div className="row" style={{ justifyContent: 'center' }}>
            <Link href="/scan/cosmetic" className="btn btn-primary btn-sm"><ScanBarcode size={15} /> Scanner un produit</Link>
            {!obfEnabled && <button type="button" className="btn btn-secondary btn-sm" onClick={() => setObfEnabled(true)}><Globe size={15} /> Chercher dans Open Beauty Facts</button>}
          </div>
        </div>
      ) : (
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-5">
          {products.map((p) => {
            const st = DATA_STATUS[p.dataStatus || 'unknown'] || DATA_STATUS.unknown;
            const missing = missingText(p.missingFields);
            return (
              <article key={p.id} className="card card-hover" style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 }}>
                <div className="row" style={{ gap: 12, alignItems: 'flex-start', flexWrap: 'nowrap' }}>
                  {p.imageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={p.imageUrl} alt={`Photo de ${p.name}`} width={74} height={74} referrerPolicy="no-referrer" style={{ width: 74, height: 74, objectFit: 'contain', borderRadius: 14, background: '#fff', border: '1px solid var(--line)', flexShrink: 0 }} />
                  ) : (
                    <div style={{ width: 74, height: 74, borderRadius: 14, background: 'var(--mint)', display: 'grid', placeItems: 'center', flexShrink: 0 }}><Sparkles size={26} color="var(--forest)" /></div>
                  )}
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontSize: 11.5, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '.07em', color: 'var(--muted)' }}>{p.brand || 'Marque inconnue'}</div>
                    <h2 style={{ fontSize: 19, margin: '2px 0 6px', lineHeight: 1.2, overflowWrap: 'anywhere' }}>
                      <Link href={`/catalog/${p.id}`} style={{ textDecoration: 'none' }}>{p.name}</Link>
                    </h2>
                    <div className="row" style={{ gap: 5 }}>
                      {p.score !== null && p.grade ? (
                        <span className={scoreTone(p.score)}>{p.score}/100 · {p.grade}</span>
                      ) : (
                        <span className="badge badge-clay">Non analysable</span>
                      )}
                      <span className={st.cls}>{st.label}</span>
                    </div>
                  </div>
                </div>
                <div className="row" style={{ gap: 6 }}>
                  <span className="badge badge-muted">{p.categoryLabel || CATEGORIES.find((c) => c.id === p.category)?.label || p.category}</span>
                  {p.productType && <span className="badge badge-gold">{p.productType}</span>}
                </div>
                {p.subscores && (
                  <div className="stack" style={{ gap: 9 }}>
                    <ScoreBar label="Sécurité" value={p.subscores.safety} />
                    <ScoreBar label="Efficacité" value={p.subscores.effectiveness} />
                    <ScoreBar label="Adéquation" value={p.subscores.suitability} />
                  </div>
                )}
                {!p.hasInci && (
                  <p style={{ fontSize: 12.5, color: '#8a4a20', margin: 0 }}>Liste INCI manquante : ce produit ne peut pas être analysé tant que la composition n’est pas renseignée.</p>
                )}
                {missing && <p style={{ fontSize: 12, color: 'var(--muted)', margin: 0 }}>Infos manquantes : {missing}</p>}
                <div className="row-between" style={{ marginTop: 'auto', paddingTop: 4 }}>
                  <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>{p.sourceLabel || (p.source === 'open_beauty_facts' ? 'Open Beauty Facts' : 'Saisie locale')}{p.barcode ? ` · ${p.barcode}` : ''}</span>
                  <div className="row" style={{ gap: 10 }}>
                    {p.sourceUrl && <a href={p.sourceUrl} target="_blank" rel="noopener noreferrer" style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--forest)' }}>Source <ExternalLink size={11} style={{ display: 'inline', verticalAlign: '-1px' }} /></a>}
                    <Link href={`/catalog/${p.id}`} className="btn btn-secondary btn-sm"><FileSearch size={14} /> Fiche</Link>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {totalPages > 1 && (
        <div className="row" style={{ justifyContent: 'center', marginTop: 18, gap: 10 }}>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page <= 1 || loading}><ChevronLeft size={15} /> Précédent</button>
          <span style={{ fontSize: 13, fontWeight: 700 }}>Page {Math.min(page, totalPages)} / {totalPages}</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setPage((p) => Math.min(totalPages, p + 1))} disabled={page >= totalPages || loading}>Suivant <ChevronRight size={15} /></button>
        </div>
      )}

      <div style={{ marginTop: 22 }}>
        <RecommendationsPanel compact title="Recommandations pour vous" />
      </div>

      <Disclaimer>
        Les scores du catalogue sont calculés par le moteur de règles BELLA à partir de la liste INCI disponible et de votre profil. Ils ne constituent ni une recommandation d’achat médicale ni une garantie de tolérance : un produit bien noté peut ne pas convenir individuellement. Les données produit proviennent d’Open Beauty Facts (licence ODbL 1.0, base collaborative) et de saisies locales ; elles peuvent être incomplètes, ce qui est signalé sur chaque fiche (<CheckCircle2 size={12} style={{ display: 'inline', verticalAlign: '-1px' }} /> statut de complétude, informations manquantes, source et date de synchronisation).
      </Disclaimer>
    </div>
  );
}
