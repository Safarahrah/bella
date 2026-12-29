'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  MessageCircle, Plus, Send, Trash2, Sparkles, ShieldAlert, Bot, User as UserIcon, Lock, Server, Info, RefreshCw,
} from 'lucide-react';
import { api, errMsg, formatDateTimeFR, cx } from '@/lib/client';
import { Alert, LoadingBlock, PageHeader, Spinner } from '@/components/ui';
import { ASSISTANT_FAQ, type AssistantFaqItem } from '@/lib/assistant-faq';

interface Conversation {
  id: string;
  title: string;
  provider: string | null;
  model: string | null;
  created_at: string;
  updated_at: string;
  last_message?: string | null;
  message_count?: number;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  safety_flag: string | null;
  created_at: string;
  /** Réponse standard BELLA affichée localement, sans appel à l'IA ni persistance serveur. */
  standard?: boolean;
}

interface ProfileInfo {
  consentAIAt: string | null;
}

const providerLabel = (p: string | null | undefined): string => {
  if (!p) return '—';
  if (p === 'ollama') return 'Ollama (local)';
  if (p === 'gemini') return 'Gemini';
  if (p === 'openai') return 'OpenAI-compatible';
  if (p === 'fallback') return 'Réponse de sécurité (IA indisponible)';
  return p;
};

const flagLabel: Record<string, string> = {
  urgence_psychologique: 'Orientation urgente — détresse psychologique',
  urgence_allergique: 'Orientation urgente — réaction allergique',
  orientation_medicale: 'Orientation vers un professionnel de santé',
  reponse_securite: 'Réponse de sécurité prédéfinie (fournisseur IA indisponible) — ne remplace pas un avis médical',
};

const SUGGESTIONS = [
  'Comment hydrater ma peau grasse sans la rendre brillante ?',
  'Puis-je utiliser un rétinoïde et de la vitamine C dans la même routine ?',
  'Quels gestes simples pour réduire l’apparence de mes pores ?',
  'Comment introduire un exfoliant sans irriter ma peau ?',
];

export default function AssistantPage() {
  const [loading, setLoading] = useState(true);
  const [profile, setProfile] = useState<ProfileInfo | null>(null);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [currentMeta, setCurrentMeta] = useState<Conversation | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loadingConv, setLoadingConv] = useState(false);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const textRef = useRef<HTMLTextAreaElement | null>(null);

  const loadConversations = useCallback(async () => {
    const d = await api<{ conversations: Conversation[] }>('/api/assistant/conversations');
    setConversations(d.conversations || []);
    return d.conversations || [];
  }, []);

  useEffect(() => {
    Promise.all([
      api<{ profile: ProfileInfo | null }>('/api/profile').then((d) => setProfile(d.profile)).catch(() => setProfile(null)),
      loadConversations().catch((e) => setError(errMsg(e))),
    ]).finally(() => setLoading(false));
  }, [loadConversations]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, sending]);

  function newConversation() {
    setCurrentId(null); setCurrentMeta(null); setMessages([]); setError(''); setNotice('');
    textRef.current?.focus();
  }

  async function openConversation(id: string) {
    if (sending) return;
    setCurrentId(id); setError(''); setNotice(''); setLoadingConv(true);
    try {
      const d = await api<{ conversation: Conversation; messages: ChatMessage[] }>(`/api/assistant/conversations/${id}`);
      setCurrentMeta(d.conversation);
      setMessages(d.messages || []);
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setLoadingConv(false);
    }
  }

  async function deleteConversation(id: string, ev: React.MouseEvent) {
    ev.stopPropagation();
    if (!window.confirm('Supprimer définitivement cette conversation et tous ses messages ?')) return;
    try {
      await api(`/api/assistant/conversations/${id}`, { method: 'DELETE' });
      setConversations((prev) => prev.filter((c) => c.id !== id));
      if (currentId === id) newConversation();
    } catch (e) {
      setError(errMsg(e));
    }
  }

  function answerStandard(item: AssistantFaqItem) {
    if (sending) return;
    const now = new Date().toISOString();
    const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setError(''); setNotice('');
    setMessages((prev) => [
      ...prev,
      { id: `faq-q-${stamp}`, role: 'user', content: item.question, safety_flag: null, created_at: now },
      { id: `faq-a-${stamp}`, role: 'assistant', content: item.answer, safety_flag: null, created_at: now, standard: true },
    ]);
  }

  async function send(textRaw?: string) {
    const text = (textRaw ?? input).trim();
    if (!text || sending) return;
    setError(''); setNotice(''); setSending(true); setInput('');
    const optimisticId = `tmp-${Date.now()}`;
    setMessages((prev) => [...prev, { id: optimisticId, role: 'user', content: text, safety_flag: null, created_at: new Date().toISOString() }]);
    try {
      const d = await api<{
        conversationId: string;
        userMessage: ChatMessage;
        assistantMessage: ChatMessage;
        provider: string;
        model: string;
        fallback: boolean;
        notice?: string;
      }>('/api/assistant/messages', { method: 'POST', body: JSON.stringify({ content: text, conversationId: currentId || undefined }) });
      setMessages((prev) => [...prev.filter((m) => m.id !== optimisticId), d.userMessage, d.assistantMessage]);
      setCurrentId(d.conversationId);
      setCurrentMeta((m) => ({ ...(m || { id: d.conversationId, title: '', provider: null, model: null, created_at: new Date().toISOString(), updated_at: new Date().toISOString() }), id: d.conversationId, provider: d.provider, model: d.model }));
      if (d.notice) setNotice(d.notice);
      await loadConversations().catch(() => undefined);
      textRef.current?.focus();
    } catch (e) {
      setMessages((prev) => prev.filter((m) => m.id !== optimisticId));
      setInput(text);
      setError(errMsg(e));
    } finally {
      setSending(false);
    }
  }

  if (loading) return <LoadingBlock />;

  if (!profile) {
    return (
      <div>
        <PageHeader eyebrow="Quotidien" title="Assistant IA" subtitle="Un vrai modèle de langage, conscient de votre profil, sans diagnostic médical." />
        <div className="card" style={{ textAlign: 'center', padding: '40px 24px' }}>
          <div style={{ width: 62, height: 62, borderRadius: 20, background: 'var(--mint)', display: 'grid', placeItems: 'center', margin: '0 auto 12px' }}><Sparkles size={26} color="var(--forest)" /></div>
          <h2 style={{ fontSize: 24, margin: '0 0 6px' }}>Complétez d’abord votre profil de peau</h2>
          <p style={{ color: 'var(--muted)', fontSize: 14.5, maxWidth: 520, margin: '0 auto 16px' }}>L’assistant s’appuie sur un résumé de votre profil (type de peau, sensibilité, objectifs, précautions) pour personnaliser ses réponses. Sans profil, il ne peut pas répondre de façon pertinente.</p>
          <Link href="/profile" className="btn btn-primary">Compléter mon profil</Link>
        </div>
      </div>
    );
  }

  if (!profile.consentAIAt) {
    return (
      <div>
        <PageHeader eyebrow="Quotidien" title="Assistant IA" subtitle="Un vrai modèle de langage, conscient de votre profil, sans diagnostic médical." />
        <div className="card" style={{ textAlign: 'center', padding: '40px 24px' }}>
          <div style={{ width: 62, height: 62, borderRadius: 20, background: 'var(--gold-soft)', display: 'grid', placeItems: 'center', margin: '0 auto 12px' }}><Lock size={26} color="#8a6417" /></div>
          <h2 style={{ fontSize: 24, margin: '0 0 6px' }}>Consentement requis pour l’assistant IA</h2>
          <p style={{ color: 'var(--muted)', fontSize: 14.5, maxWidth: 560, margin: '0 auto 16px' }}>
            Pour utiliser l’assistant, autorisez-le dans « Profil de peau → Consentements ». Le fournisseur d’IA configuré sur cette instance reçoit un résumé <strong>textuel</strong> de votre profil et l’historique de la conversation. Aucune photo ne lui est transmise. Vous pouvez retirer ce consentement à tout moment.
          </p>
          <Link href="/profile" className="btn btn-primary">Ouvrir mes consentements</Link>
        </div>
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        eyebrow="Quotidien"
        title="Assistant IA"
        subtitle="Réponses d’un modèle de langage réel, nourries d’un résumé de votre profil et de l’historique. Des fins d’information bien-être, jamais un diagnostic."
        actions={<button className="btn btn-secondary" onClick={newConversation}><Plus size={16} /> Nouvelle conversation</button>}
      />
      {error && <div style={{ marginBottom: 14 }}><Alert kind="danger">{error}</Alert></div>}
      {notice && <div style={{ marginBottom: 14 }}><Alert kind="warning">{notice}</Alert></div>}

      <div className="grid lg:grid-cols-[300px_1fr] gap-5" style={{ alignItems: 'start' }}>
        <aside className="card" style={{ padding: 14 }}>
          <div className="row-between" style={{ padding: '4px 6px 10px' }}>
            <strong style={{ fontSize: 12, textTransform: 'uppercase', letterSpacing: '.07em', color: 'var(--muted)' }}>Conversations</strong>
            <span style={{ fontSize: 12, color: 'var(--muted)' }}>{conversations.length}</span>
          </div>
          {conversations.length === 0 ? (
            <p style={{ fontSize: 13, color: 'var(--muted)', padding: '4px 6px', margin: 0 }}>Aucune conversation. Posez votre première question : elle sera conservée ici et vous pourrez la supprimer à tout moment.</p>
          ) : (
            <div className="stack" style={{ gap: 6 }}>
              {conversations.map((c) => (
                <div key={c.id} role="button" tabIndex={0} onClick={() => openConversation(c.id)} onKeyDown={(e) => { if (e.key === 'Enter') openConversation(c.id); }}
                  className={cx('row-between', currentId === c.id && 'active')}
                  style={{ cursor: 'pointer', padding: '9px 10px', borderRadius: 13, gap: 8, background: currentId === c.id ? '#eef6f1' : 'transparent', border: currentId === c.id ? '1px solid #c6e0d3' : '1px solid transparent', alignItems: 'flex-start' }}>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontSize: 13.5, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.title || 'Conversation'}</div>
                    <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>{formatDateTimeFR(c.updated_at)} · {c.provider ? providerLabel(c.provider) : 'en attente'}</div>
                  </div>
                  <button type="button" onClick={(e) => deleteConversation(c.id, e)} aria-label={`Supprimer la conversation ${c.title}`} title="Supprimer" style={{ border: 0, background: 'none', cursor: 'pointer', color: 'var(--muted)', padding: 4, flexShrink: 0 }}><Trash2 size={15} /></button>
                </div>
              ))}
            </div>
          )}
          <div className="divider" style={{ margin: '14px 0' }} />
          <div style={{ fontSize: 12, color: 'var(--muted)', lineHeight: 1.55, padding: '0 4px' }}>
            <Info size={13} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 4 }} />
            L’assistant ne voit jamais vos photos. Le fournisseur réellement utilisé est affiché pour chaque conversation.
          </div>
        </aside>

        <section className="card" style={{ padding: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column', minHeight: 560 }}>
          <div className="row-between" style={{ padding: '14px 18px', borderBottom: '1px solid var(--line)', background: 'rgba(255,253,249,.7)' }}>
            <div className="row" style={{ gap: 8 }}>
              <span style={{ width: 34, height: 34, borderRadius: 11, background: 'var(--forest)', display: 'grid', placeItems: 'center', color: '#fff' }}><Bot size={18} /></span>
              <div>
                <div style={{ fontWeight: 800, fontSize: 14.5 }}>{currentMeta?.title || (currentId ? 'Conversation' : 'Nouvelle conversation')}</div>
                <div style={{ fontSize: 12, color: 'var(--muted)' }}>{currentMeta?.provider ? <>Fournisseur : {providerLabel(currentMeta.provider)}{currentMeta.model ? ` · ${currentMeta.model}` : ''}</> : 'Le fournisseur sera indiqué après la première réponse'}</div>
              </div>
            </div>
            <span className="badge badge-gold"><ShieldAlert size={12} /> Pas de diagnostic médical</span>
          </div>

          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 12, padding: '18px', overflowY: 'auto', maxHeight: '58vh', background: 'linear-gradient(180deg, #fffdf9, #f8f4ec)' }}>
            {loadingConv ? (
              <div style={{ padding: 20 }}><Spinner label="Chargement de la conversation…" /></div>
            ) : messages.length === 0 ? (
              <div style={{ margin: 'auto 0', textAlign: 'center', padding: '12px 4px' }}>
                <div style={{ width: 56, height: 56, borderRadius: 18, background: 'var(--mint)', display: 'grid', placeItems: 'center', margin: '0 auto 10px' }}><MessageCircle size={25} color="var(--forest)" /></div>
                <h2 style={{ fontSize: 23, margin: '0 0 6px' }}>Comment puis-je vous aider aujourd’hui ?</h2>
                <p style={{ fontSize: 13.5, color: 'var(--muted)', maxWidth: 470, margin: '0 auto 16px' }}>Votre profil est transmis sous forme de résumé texte au fournisseur d’IA configuré. Posez une question sur votre routine, un ingrédient, une habitude…</p>
                <div style={{ fontSize: 12, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '.06em', color: 'var(--muted)', marginBottom: 8 }}>Questions fréquentes · réponse immédiate sans IA</div>
                <div className="row" style={{ justifyContent: 'center', gap: 8, marginBottom: 16 }}>
                  {ASSISTANT_FAQ.slice(0, 3).map((f) => (
                    <button key={f.id} type="button" className="btn btn-primary btn-sm" style={{ whiteSpace: 'normal', textAlign: 'left', height: 'auto' }} onClick={() => answerStandard(f)}>{f.question}</button>
                  ))}
                </div>
                <div style={{ fontSize: 12, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '.06em', color: 'var(--muted)', marginBottom: 8 }}>Ou posez votre question à l’IA</div>
                <div className="row" style={{ justifyContent: 'center', gap: 8 }}>
                  {SUGGESTIONS.map((s) => (
                    <button key={s} type="button" className="btn btn-secondary btn-sm" style={{ whiteSpace: 'normal', textAlign: 'left', height: 'auto' }} onClick={() => send(s)}>{s}</button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((m) => (
                <div key={m.id} style={{ display: 'flex', flexDirection: 'column', alignItems: m.role === 'user' ? 'flex-end' : 'flex-start', gap: 4 }}>
                  <div className={cx('chat-bubble', m.role === 'user' ? 'chat-user' : 'chat-assistant')}>
                    {m.role === 'assistant' && m.safety_flag === 'reponse_securite' && (
                      <div className="row" style={{ gap: 6, marginBottom: 8, fontSize: 11.5, fontWeight: 800, color: '#8a2f21', background: 'var(--danger-soft)', borderRadius: 8, padding: '5px 9px', alignItems: 'flex-start' }}>
                        <ShieldAlert size={13} style={{ flexShrink: 0, marginTop: 2 }} /> Réponse de sécurité prédéfinie — le fournisseur IA était indisponible. Ceci n’est pas une réponse d’IA.
                      </div>
                    )}
                    {m.standard && (
                      <div className="row" style={{ gap: 6, marginBottom: 8, fontSize: 11.5, fontWeight: 800, color: 'var(--forest)', background: 'var(--mint)', borderRadius: 8, padding: '5px 9px', alignItems: 'flex-start' }}>
                        <Info size={13} style={{ flexShrink: 0, marginTop: 2 }} /> Réponse standard BELLA — sans appel à l’IA
                      </div>
                    )}
                    {m.content}
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--muted)', display: 'flex', gap: 5, alignItems: 'center', padding: '0 4px' }}>
                    {m.role === 'user' ? <UserIcon size={11} /> : <Bot size={11} />}
                    {formatDateTimeFR(m.created_at)}
                    {m.role === 'assistant' && m.safety_flag && flagLabel[m.safety_flag] && m.safety_flag !== 'reponse_securite' ? ` · ${flagLabel[m.safety_flag]}` : ''}
                  </div>
                </div>
              ))
            )}
            {sending && (
              <div className="chat-bubble chat-assistant" style={{ display: 'inline-flex', alignItems: 'center', gap: 9 }}>
                <span className="spin" aria-hidden="true" /> <span style={{ fontSize: 13.5 }}>L’assistant réfléchit…</span>
              </div>
            )}
            <div ref={bottomRef} />
          </div>

          <div style={{ padding: '9px 14px', borderTop: '1px solid var(--line)', background: '#f8f4ec', display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            <span style={{ fontSize: 11.5, fontWeight: 800, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '.05em' }}>Réponses immédiates sans IA :</span>
            {ASSISTANT_FAQ.map((f) => (
              <button key={f.id} type="button" className="btn btn-ghost btn-sm" style={{ height: 'auto', whiteSpace: 'normal', textAlign: 'left' }} onClick={() => answerStandard(f)} disabled={sending}>{f.question}</button>
            ))}
          </div>

          <form onSubmit={(e) => { e.preventDefault(); send(); }} style={{ padding: '12px 14px', borderTop: '1px solid var(--line)', background: '#fffdf9' }}>
            <div className="row" style={{ gap: 8, flexWrap: 'nowrap', alignItems: 'flex-end' }}>
              <label htmlFor="assistant-input" style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>Votre message</label>
              <textarea ref={textRef} id="assistant-input" className="textarea" rows={2} maxLength={4000} placeholder="Écrivez votre question… (Entrée pour envoyer, Maj+Entrée pour un retour à la ligne)"
                style={{ minHeight: 52, maxHeight: 150, flex: 1 }} value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }}
                disabled={sending} />
              <button type="submit" className="btn btn-primary btn-icon" disabled={sending || !input.trim()} aria-label="Envoyer le message" style={{ width: 48, height: 48 }}>
                {sending ? <span className="spin" aria-hidden="true" /> : <Send size={18} />}
              </button>
            </div>
            <div className="hint" style={{ marginTop: 6, display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
              <span>Réponses générées par IA, susceptibles d’être inexactes. En cas d’urgence médicale, contactez les secours (15 / 112) ou le 3114.</span>
              <span>{input.length}/4000</span>
            </div>
          </form>
        </section>
      </div>

      {currentMeta?.provider === 'fallback' && (
        <p style={{ fontSize: 12.5, color: 'var(--danger)', marginTop: 12, display: 'flex', gap: 6, alignItems: 'center' }}>
          <RefreshCw size={13} /> La dernière réponse a été produite par le mécanisme de sécurité (hors IA) car aucun fournisseur n’était disponible. <Server size={13} />
        </p>
      )}
    </div>
  );
}
