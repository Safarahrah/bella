import Link from 'next/link';
import {
  Sparkles, Camera, ScanBarcode, Apple, MessageCircle, LineChart, ShieldCheck, LockKeyhole,
  ArrowRight, Check, Leaf, Droplets, Sun, HeartPulse, FileSearch, UserRound,
} from 'lucide-react';
import { PublicHeader, PublicFooter } from '@/components/PublicChrome';
import { PLANS, formatPrice, DISCLAIMER_MEDICAL } from '@/lib/constants';
import { LogoMark } from '@/components/Logo';

const features = [
  {
    icon: UserRound,
    title: 'Un profil qui vous ressemble',
    text: 'Type de peau, sensibilité, objectifs, habitudes, allergies, grossesse : votre profil sert de boussole à chaque recommandation.',
    tone: 'var(--mint)',
  },
  {
    icon: Sparkles,
    title: 'Une routine réaliste, pas un catalogue',
    text: 'Notre moteur de règles compose le matin et le soir à partir d’un catalogue réel, avec fréquences, gestes et précautions.',
    tone: 'var(--gold-soft)',
  },
  {
    icon: Camera,
    title: 'Un scan visage explicable',
    text: 'Des mesures de couleur et de texture par zone, calculées localement avec des points de repère du visage. Rien n’est inventé.',
    tone: 'var(--clay-soft)',
  },
  {
    icon: ScanBarcode,
    title: 'Cosmétiques : lisez avant d’appliquer',
    text: 'Code-barres ou liste INCI : nous croisons la formule avec votre profil et affichons sécurité, efficacité et adéquation.',
    tone: 'var(--mint)',
  },
  {
    icon: Apple,
    title: 'Aliments : des repères, pas des interdits',
    text: 'Nutri-Score, NOVA, additifs, sucres et allergènes issus d’Open Food Facts, replacés dans le contexte de votre peau.',
    tone: 'var(--gold-soft)',
  },
  {
    icon: MessageCircle,
    title: 'Un assistant IA qui vous connaît',
    text: 'Un vrai modèle de langage, nourri de votre profil et de l’historique de la conversation. Sans diagnostic médical.',
    tone: 'var(--clay-soft)',
  },
];

const steps = [
  { n: '01', title: 'Décrivez votre peau', text: 'Un questionnaire clair sur votre quotidien, vos objectifs et vos contraintes. Deux minutes suffisent.' },
  { n: '02', title: 'Recevez votre routine', text: 'Des étapes matin et soir argumentées, des alertes de compatibilité et un catalogue trié selon votre profil.' },
  { n: '03', title: 'Scannez, testez, apprenez', text: 'Visage, cosmétiques, aliments : chaque analyse est accompagnée de sa méthode et de ses limites.' },
  { n: '04', title: 'Suivez vos tendances', text: 'Journal, habitudes et scans dans le temps pour voir ce qui fonctionne vraiment pour vous.' },
];

const faqs = [
  {
    q: 'BELLA est-elle une application médicale ?',
    a: 'Non. BELLA est un outil de bien-être et de cosmétique. Nos indices ne posent aucun diagnostic et ne remplacent pas un médecin ou un dermatologue. En cas de lésion inhabituelle, de douleur ou de doute, consultez un professionnel de santé.',
  },
  {
    q: 'Comment le scan visage calcule-t-il ses indices ?',
    a: 'Le navigateur détecte d’abord 478 points de repère du visage avec MediaPipe Face Landmarker, puis mesure la couleur (espace Lab), la luminosité, la texture et les reflets dans des zones précises (front, joues, nez, contour des yeux). Les indices sont des indicateurs esthétiques subjectifs à la photo, pas des mesures cliniques.',
  },
  {
    q: 'D’où viennent les données cosmétiques et alimentaires ?',
    a: 'Les fiches produits sont récupérées depuis Open Beauty Facts et Open Food Facts, deux bases ouvertes et collaboratives. Notre base interne d’ingrédients s’appuie sur des sources réglementaires et scientifiques générales citées. Les données peuvent être incomplètes : nous affichons le taux de reconnaissance.',
  },
  {
    q: 'Mes photos et mes données sont-elles protégées ?',
    a: 'Les photos sont réencodées pour retirer leurs métadonnées, chiffrées au repos (AES-256-GCM) et accessibles uniquement par vous. Vous pouvez exporter toutes vos données ou supprimer définitivement votre compte à tout moment.',
  },
  {
    q: 'L’assistant IA voit-il mes photos ?',
    a: 'Non. L’assistant reçoit un résumé textuel de votre profil et l’historique de la conversation. Il ne reçoit aucune image. Vous devez donner votre consentement explicite dans votre profil avant de l’utiliser.',
  },
  {
    q: 'Puis-je utiliser BELLA gratuitement ?',
    a: 'Oui. Le plan Découverte comprend le profil, la routine, un scan visage par mois, des scans produits quotidiens et l’assistant IA avec un quota journalier. Les plans payants augmentent les quotas et débloquent la comparaison et les graphiques avancés.',
  },
];

function FaceGraphic() {
  return (
    <div style={{ position: 'relative', width: '100%', maxWidth: 460, marginInline: 'auto' }}>
      <div style={{ background: 'linear-gradient(160deg, #1f5c4a 0%, #173f34 70%)', borderRadius: 34, padding: 26, boxShadow: '0 34px 80px -30px rgba(23,63,52,.65)', position: 'relative', overflow: 'hidden' }}>
        <div style={{ position: 'absolute', width: 260, height: 260, borderRadius: '50%', background: 'rgba(232,195,123,.25)', top: -90, right: -80 }} />
        <div className="row-between" style={{ position: 'relative', marginBottom: 18 }}>
          <span style={{ color: 'rgba(255,255,255,.72)', fontSize: 12, fontWeight: 700, letterSpacing: '.1em', textTransform: 'uppercase' }}>Aperçu indicatif — Lumière du jour</span>
          <span className="badge" style={{ background: 'rgba(255,255,255,.14)', color: '#fff' }}>Scan local</span>
        </div>
        <div style={{ position: 'relative', height: 300, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <svg viewBox="0 0 260 300" width="240" height="278" aria-hidden="true" style={{ filter: 'drop-shadow(0 12px 24px rgba(0,0,0,.18))' }}>
            <defs>
              <linearGradient id="faceFill" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stopColor="#f7d9c4" />
                <stop offset="1" stopColor="#e7b397" />
              </linearGradient>
            </defs>
            <ellipse cx="130" cy="148" rx="86" ry="112" fill="url(#faceFill)" />
            <path d="M42 132c0-68 32-112 88-112s88 44 88 112c-18-34-32-48-88-48s-70 14-88 48Z" fill="#2c221d" />
            <ellipse cx="94" cy="142" rx="11" ry="6" fill="#2b211c" />
            <ellipse cx="166" cy="142" rx="11" ry="6" fill="#2b211c" />
            <path d="M110 196c12 9 28 9 40 0" stroke="#a85e50" strokeWidth="4" fill="none" strokeLinecap="round" />
            <ellipse cx="82" cy="178" rx="16" ry="10" fill="#e98877" opacity=".32" />
            <ellipse cx="178" cy="178" rx="16" ry="10" fill="#e98877" opacity=".32" />
          </svg>
          <div style={{ position: 'absolute', inset: '14px 40px', border: '1.5px dashed rgba(232,195,123,.75)', borderRadius: 26 }} />
          {[
            { top: '17%', left: '10%', name: 'Éclat', value: 78 },
            { top: '34%', right: '4%', name: 'Uniformité', value: 71 },
            { bottom: '22%', left: '2%', name: 'Confort', value: 82 },
            { bottom: '7%', right: '8%', name: 'Texture', value: 64 },
          ].map((m) => (
            <div key={m.name} style={{ position: 'absolute', top: m.top, left: m.left, right: m.right, bottom: m.bottom, background: 'rgba(255,253,249,.95)', color: 'var(--ink)', borderRadius: 14, padding: '8px 12px', boxShadow: '0 8px 22px -12px rgba(0,0,0,.35)', minWidth: 104 }}>
              <div style={{ fontSize: 10.5, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '.06em', color: 'var(--muted)' }}>{m.name}</div>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 4 }}>
                <span className="font-display" style={{ fontSize: 24, fontWeight: 600 }}>{m.value}</span>
                <span style={{ fontSize: 10, color: 'var(--muted)' }}>/100</span>
              </div>
            </div>
          ))}
        </div>
        <div style={{ position: 'relative', marginTop: 12, color: 'rgba(255,255,255,.75)', fontSize: 12.5, lineHeight: 1.5 }}>
          Exemple d’affichage. Les valeurs réelles dépendent de votre photo, de la lumière et de votre appareil.
        </div>
      </div>
    </div>
  );
}

export default function LandingPage() {
  const featured = PLANS.find((p) => p.featured) || PLANS[1];
  return (
    <div>
      <div className="hero-wrap">
        <div className="hero-glow" />
        <PublicHeader />
        <section className="shell" style={{ position: 'relative', paddingTop: 42, paddingBottom: 64 }}>
          <div className="grid lg:grid-cols-[1.05fr_.95fr] gap-14 items-center">
            <div>
              <div className="badge" style={{ marginBottom: 20 }}>
                <Leaf size={14} /> Bien-être cutané · plateforme indépendante
              </div>
              <h1 style={{ fontSize: 'clamp(42px, 6.3vw, 76px)', margin: '0 0 22px', letterSpacing: '-0.035em' }}>
                Votre peau a une histoire.
                <br />
                <em style={{ color: 'var(--forest)', fontWeight: 500 }}>Apprenons à la lire.</em>
              </h1>
              <p style={{ fontSize: 'clamp(16px, 1.7vw, 19px)', color: '#40514a', maxWidth: 580, marginBottom: 28 }}>
                BELLA réunit un profil de peau sérieux, une routine personnalisée, des scans explicables et un assistant IA prudent — pour arrêter de deviner ce que votre peau attend.
              </p>
              <div className="row" style={{ gap: 12, marginBottom: 26 }}>
                <Link href="/register" className="btn btn-primary btn-lg">
                  Créer mon profil gratuit <ArrowRight size={18} />
                </Link>
                <Link href="#fonctionnalites" className="btn btn-secondary btn-lg">Découvrir la méthode</Link>
              </div>
              <div className="marquee">
                <span className="tick"><Check size={15} color="var(--forest)" /> Sans carte bancaire</span>
                <span className="tick"><Check size={15} color="var(--forest)" /> Photos chiffrées</span>
                <span className="tick"><Check size={15} color="var(--forest)" /> Aucune promesse de miracle</span>
              </div>
            </div>
            <FaceGraphic />
          </div>
        </section>
      </div>

      <section style={{ background: 'var(--surface)', borderTop: '1px solid var(--line)', borderBottom: '1px solid var(--line)' }}>
        <div className="shell grid sm:grid-cols-2 lg:grid-cols-4 gap-6" style={{ padding: '30px 0' }}>
          {[
            { icon: Camera, title: '9 indices expliqués', text: 'Couleur, texture, reflets : chaque chiffre a une méthode.' },
            { icon: FileSearch, title: '3 scans complémentaires', text: 'Visage, cosmétique et alimentation, reliés à votre profil.' },
            { icon: ShieldCheck, title: 'Zéro diagnostic médical', text: 'Des repères bien-être, avec orientation vers les soins.' },
            { icon: LockKeyhole, title: 'Données maîtrisées', text: 'Chiffrement au repos, export et suppression inclus.' },
          ].map((s) => (
            <div key={s.title} className="row" style={{ alignItems: 'flex-start', gap: 12 }}>
              <div style={{ padding: 10, borderRadius: 14, background: 'var(--mint)', color: 'var(--forest)', flexShrink: 0 }}><s.icon size={19} /></div>
              <div>
                <div style={{ fontWeight: 800, fontSize: 14.5 }}>{s.title}</div>
                <div style={{ fontSize: 13, color: 'var(--muted)', lineHeight: 1.5 }}>{s.text}</div>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section id="methode" className="shell" style={{ padding: '86px 0 40px' }}>
        <div style={{ maxWidth: 700, marginBottom: 40 }}>
          <div className="eyebrow" style={{ marginBottom: 10 }}>Notre méthode</div>
          <h2 style={{ fontSize: 'clamp(32px, 4.6vw, 52px)', margin: '0 0 14px' }}>Quatre temps, pas de raccourci.</h2>
          <p style={{ color: 'var(--muted)', fontSize: 16.5 }}>
            Nous préférons une réponse claire et nuancée à une promesse spectaculaire. Voici comment BELLA vous accompagne.
          </p>
        </div>
        <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-5">
          {steps.map((s) => (
            <div key={s.n} className="card card-hover" style={{ padding: 24 }}>
              <div className="font-display" style={{ fontSize: 40, color: 'var(--clay)', lineHeight: 1 }}>{s.n}</div>
              <h3 style={{ fontSize: 21, margin: '14px 0 8px' }}>{s.title}</h3>
              <p style={{ color: 'var(--muted)', fontSize: 14.5, margin: 0 }}>{s.text}</p>
            </div>
          ))}
        </div>
      </section>

      <section id="fonctionnalites" className="shell" style={{ padding: '56px 0 80px' }}>
        <div className="row-between" style={{ alignItems: 'flex-end', marginBottom: 34 }}>
          <div style={{ maxWidth: 680 }}>
            <div className="eyebrow" style={{ marginBottom: 10 }}>Fonctionnalités</div>
            <h2 style={{ fontSize: 'clamp(32px, 4.6vw, 52px)', margin: '0 0 12px' }}>Tout ce qu’il faut pour comprendre, sans surpromettre.</h2>
          </div>
          <Link href="/register" className="btn btn-clay">Essayer maintenant <ArrowRight size={16} /></Link>
        </div>
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-5">
          {features.map((f) => (
            <article key={f.title} className="card card-hover" style={{ padding: 26 }}>
              <div style={{ width: 46, height: 46, borderRadius: 15, background: f.tone, display: 'grid', placeItems: 'center', color: 'var(--forest-dark)', marginBottom: 16 }}>
                <f.icon size={22} />
              </div>
              <h3 style={{ fontSize: 23, margin: '0 0 8px' }}>{f.title}</h3>
              <p style={{ color: 'var(--muted)', fontSize: 14.5, margin: 0 }}>{f.text}</p>
            </article>
          ))}
        </div>
      </section>

      <section style={{ background: '#173f34', color: '#eef6f1', padding: '84px 0' }}>
        <div className="shell grid lg:grid-cols-[1fr_1fr] gap-14 items-center">
          <div>
            <div style={{ color: '#e8c37b', fontSize: 12, fontWeight: 800, letterSpacing: '.14em', textTransform: 'uppercase', marginBottom: 12 }}>Transparence & confiance</div>
            <h2 style={{ fontSize: 'clamp(32px, 4.6vw, 52px)', margin: '0 0 18px', color: '#fff' }}>Une photo de visage mérite mieux qu’un score mystère.</h2>
            <p style={{ color: 'rgba(238,246,241,.78)', fontSize: 16, marginBottom: 26 }}>
              Nous détaillons la méthode derrière chaque indice, nous distinguons ce qui est mesuré de ce qui est estimé, et nous n’affichons jamais de résultat aléatoire.
            </p>
            <div className="stack" style={{ gap: 12 }}>
              {[
                'Mesures réelles en espace colorimétrique Lab, effectuées dans votre navigateur.',
                'Photos réencodées sans EXIF, chiffrées au repos (AES-256-GCM).',
                'Assistant IA réel avec consentement explicite et historique que vous pouvez supprimer.',
                'Analyse de formulations avec taux de reconnaissance et sources affichées.',
              ].map((t) => (
                <div key={t} className="row" style={{ alignItems: 'flex-start', gap: 10, flexWrap: 'nowrap' }}>
                  <span style={{ width: 22, height: 22, borderRadius: 99, background: 'rgba(232,195,123,.2)', color: '#e8c37b', display: 'grid', placeItems: 'center', flexShrink: 0, marginTop: 1 }}><Check size={13} /></span>
                  <span style={{ fontSize: 14.5, color: 'rgba(238,246,241,.9)' }}>{t}</span>
                </div>
              ))}
            </div>
          </div>
          <div className="grid sm:grid-cols-2 gap-4">
            {[
              { icon: Droplets, title: 'Ce que nous mesurons', text: 'Luminosité, composantes colorimétriques, variation locale de texture, reflets spéculaires, symétrie gauche/droite.' },
              { icon: HeartPulse, title: 'Ce que nous estimons', text: 'Le confort hydratant et l’éclat du contour des yeux sont des estimations composites, jamais des mesures cliniques.' },
              { icon: Sun, title: 'Ce que la photo influence', text: 'La lumière, l’appareil, le maquillage et l’angle modifient les indices : nous affichons la qualité de la photo.' },
              { icon: ShieldCheck, title: 'Ce que nous ne faisons pas', text: 'Pas de diagnostic de maladie, pas de détection de mélanome, pas de notation de beauté, pas de résultats inventés.' },
            ].map((c) => (
              <div key={c.title} style={{ background: 'rgba(255,255,255,.07)', border: '1px solid rgba(255,255,255,.12)', borderRadius: 22, padding: 22 }}>
                <c.icon size={22} color="#e8c37b" />
                <h3 style={{ fontSize: 20, margin: '12px 0 6px', color: '#fff' }}>{c.title}</h3>
                <p style={{ fontSize: 13.5, color: 'rgba(238,246,241,.74)', margin: 0 }}>{c.text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="confidentialite" className="shell grid lg:grid-cols-2 gap-12 items-center" style={{ padding: '84px 0 40px' }}>
        <div>
          <div className="eyebrow" style={{ marginBottom: 10 }}>Vos données vous appartiennent</div>
          <h2 style={{ fontSize: 'clamp(32px, 4.3vw, 48px)', margin: '0 0 16px' }}>Conçue pour la confiance, pas pour la collecte.</h2>
          <p style={{ color: 'var(--muted)', fontSize: 16, marginBottom: 20 }}>
            BELLA est une application indépendante. Vos photos de visage ne sont jamais envoyées à un tiers pour analyse : le calcul a lieu dans votre navigateur. Seuls les indicateurs et l’image chiffrée sont enregistrés, pour vous.
          </p>
          <ul className="stack" style={{ gap: 10, listStyle: 'none', padding: 0, margin: '0 0 24px' }}>
            {['Export JSON complet de vos données en un clic', 'Suppression définitive du compte et des fichiers chiffrés', 'Consentements séparés pour la photo et l’assistant IA', 'Journal d’audit administrateur sans donnée sensible'].map((t) => (
              <li key={t} className="row" style={{ gap: 9, flexWrap: 'nowrap' }}><Check size={17} color="var(--forest)" style={{ flexShrink: 0 }} /><span style={{ fontSize: 14.5 }}>{t}</span></li>
            ))}
          </ul>
          <Link href="/legal/privacy" className="btn btn-secondary">Lire la politique de confidentialité</Link>
        </div>
        <div className="card" style={{ padding: 28, background: 'linear-gradient(145deg, #fffdf9, #f1ece2)' }}>
          <div className="row" style={{ gap: 10, marginBottom: 18 }}>
            <LogoMark size={38} />
            <div>
              <div style={{ fontWeight: 800 }}>Centre de contrôle des données</div>
              <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>Paramètres → Confidentialité</div>
            </div>
          </div>
          {[
            { label: 'Photos de visage', value: 'Chiffrées AES-256-GCM', tone: 'badge' },
            { label: 'Analyse faciale', value: '100 % locale (navigateur)', tone: 'badge' },
            { label: 'Assistant IA', value: 'Consentement explicite requis', tone: 'badge badge-gold' },
            { label: 'Partage avec des tiers', value: 'Aucun par défaut', tone: 'badge' },
            { label: 'Suppression du compte', value: 'Immédiate et définitive', tone: 'badge badge-clay' },
          ].map((r) => (
            <div key={r.label} className="row-between" style={{ padding: '11px 0', borderBottom: '1px solid var(--line)' }}>
              <span style={{ fontSize: 14, fontWeight: 600 }}>{r.label}</span>
              <span className={r.tone}>{r.value}</span>
            </div>
          ))}
          <p style={{ fontSize: 12.5, color: 'var(--muted)', margin: '14px 0 0' }}>
            Le fournisseur d’IA reçoit un résumé textuel du profil, jamais vos photos. Vous choisissez quand l’utiliser.
          </p>
        </div>
      </section>

      <section id="tarifs" className="shell" style={{ padding: '56px 0 40px' }}>
        <div style={{ textAlign: 'center', maxWidth: 650, margin: '0 auto 38px' }}>
          <div className="eyebrow" style={{ marginBottom: 10 }}>Tarifs simples</div>
          <h2 style={{ fontSize: 'clamp(32px, 4.6vw, 52px)', margin: '0 0 12px' }}>Commencez gratuitement. Évoluez si utile.</h2>
          <p style={{ color: 'var(--muted)', fontSize: 16 }}>Paiements traités par Stripe. Aucun engagement, résiliable à tout moment.</p>
        </div>
        <div className="grid md:grid-cols-3 gap-5 items-stretch">
          {PLANS.map((p) => (
            <div key={p.id} className="card card-hover" style={{ padding: 28, position: 'relative', borderColor: p.featured ? 'var(--forest)' : 'var(--line)', borderWidth: p.featured ? 2 : 1, display: 'flex', flexDirection: 'column' }}>
              {p.featured && <span className="badge" style={{ position: 'absolute', top: -13, left: 28 }}>Le plus choisi</span>}
              <div className="eyebrow" style={{ color: p.featured ? 'var(--clay)' : 'var(--forest)' }}>{p.name}</div>
              <div className="font-display" style={{ fontSize: 42, margin: '10px 0 4px' }}>{formatPrice(p.priceMonthly)}</div>
              <p style={{ color: 'var(--muted)', fontSize: 14, minHeight: 44 }}>{p.tagline}</p>
              <div className="divider" />
              <ul className="stack" style={{ gap: 9, listStyle: 'none', padding: 0, margin: '0 0 24px', flex: 1 }}>
                {p.highlights.map((h) => (
                  <li key={h} className="row" style={{ gap: 8, alignItems: 'flex-start', flexWrap: 'nowrap' }}>
                    <Check size={16} color="var(--forest)" style={{ flexShrink: 0, marginTop: 3 }} />
                    <span style={{ fontSize: 14 }}>{h}</span>
                  </li>
                ))}
              </ul>
              <Link href="/register" className={p.featured ? 'btn btn-primary' : 'btn btn-secondary'} style={{ width: '100%' }}>
                {p.id === 'free' ? 'Créer mon compte' : `Choisir ${p.name}`}
              </Link>
            </div>
          ))}
        </div>
        <p style={{ textAlign: 'center', fontSize: 12.5, color: 'var(--muted)', marginTop: 18 }}>
          Les plans payants nécessitent la configuration Stripe de l’instance. À défaut, l’application l’indique clairement et aucun paiement n’est simulé.
        </p>
      </section>

      <section id="faq" className="shell-narrow" style={{ padding: '64px 0 80px' }}>
        <div style={{ textAlign: 'center', marginBottom: 30 }}>
          <div className="eyebrow" style={{ marginBottom: 10 }}>Questions fréquentes</div>
          <h2 style={{ fontSize: 'clamp(32px, 4.6vw, 48px)', margin: 0 }}>Ce que vous voulez savoir avant de commencer.</h2>
        </div>
        <div className="stack" style={{ gap: 12 }}>
          {faqs.map((f) => (
            <details key={f.q} className="card" style={{ padding: '18px 22px' }}>
              <summary style={{ cursor: 'pointer', fontWeight: 800, fontSize: 16, listStyle: 'none', display: 'flex', justifyContent: 'space-between', gap: 14 }}>
                <span>{f.q}</span>
                <span style={{ color: 'var(--clay)', fontSize: 22, lineHeight: 1 }} aria-hidden="true">+</span>
              </summary>
              <p style={{ color: 'var(--muted)', fontSize: 14.5, margin: '12px 0 0' }}>{f.a}</p>
            </details>
          ))}
        </div>
      </section>

      <section className="shell" style={{ paddingBottom: 84 }}>
        <div style={{ borderRadius: 34, padding: 'clamp(30px, 5vw, 60px)', background: 'linear-gradient(135deg, #e9785b 0%, #d96548 55%, #c5523a 100%)', color: '#fff', position: 'relative', overflow: 'hidden' }}>
          <div style={{ position: 'absolute', width: 380, height: 380, borderRadius: '50%', border: '56px solid rgba(255,255,255,.1)', right: -110, top: -140 }} />
          <div style={{ position: 'relative', maxWidth: 640 }}>
            <div style={{ fontSize: 12, fontWeight: 800, letterSpacing: '.14em', textTransform: 'uppercase', marginBottom: 12, color: 'rgba(255,255,255,.8)' }}>Votre peau, sans injonctions</div>
            <h2 style={{ fontSize: 'clamp(32px, 4.8vw, 54px)', color: '#fff', margin: '0 0 16px' }}>Prenez deux minutes pour faire connaissance avec votre peau.</h2>
            <p style={{ fontSize: 16, color: 'rgba(255,255,255,.88)', marginBottom: 26 }}>
              Profil, routine et première analyse sont inclus dans le plan gratuit. Vous gardez le contrôle de vos données à chaque étape.
            </p>
            <div className="row">
              <Link href="/register" className="btn btn-secondary btn-lg" style={{ color: 'var(--ink)' }}>Commencer gratuitement <ArrowRight size={18} /></Link>
              <Link href="/login" className="btn btn-lg" style={{ color: '#fff', border: '1.5px solid rgba(255,255,255,.5)' }}>J’ai déjà un compte</Link>
            </div>
          </div>
        </div>
        <p style={{ fontSize: 12.5, color: 'var(--muted)', marginTop: 22, lineHeight: 1.6 }}>{DISCLAIMER_MEDICAL}</p>
      </section>

      <PublicFooter />
    </div>
  );
}
