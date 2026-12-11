import { useRef, useState } from 'react';
import type { Lang } from '../i18n';
import type { Project } from '../core/types';
import type { AiSettings, ProviderId } from '../ai/generate';

// The AI module (prompt, dataset, retrieval) is loaded only when someone generates a program.
const FREE_ENDPOINT: string = (import.meta.env?.VITE_AI_ENDPOINT as string | undefined) ?? '';
import { usePersisted } from './store';

export const useAiSettings = () =>
  usePersisted<AiSettings>('laddercircus.ai', { provider: FREE_ENDPOINT ? 'free' : 'gemini' });

const T = {
  id: {
    placeholder: 'Contoh: 3 motor conveyor hidup berurutan jeda 5 detik, satu tombol stop dan proteksi overload tiap motor',
    placeholderModify: 'Contoh: tambahkan lampu kedip saat overload trip',
    generate: 'Buat program', modify: 'Ubah program', cancel: 'Batal',
    thinking: 'AI sedang menyusun ladder…', repairing: 'Memperbaiki hasil AI sesuai aturan…',
    settings: 'Pengaturan AI', provider: 'Sumber AI', free: 'Gratis (kuota harian)', gemini: 'Google Gemini, key sendiri', claude: 'Claude (Anthropic), key sendiri',
    key: 'API key', model: 'Model', keyNote: 'Key hanya disimpan di browser ini dan dikirim langsung ke penyedia AI, tidak lewat server kami.',
    noFree: 'AI gratis belum diaktifkan di situs ini. Pakai key Gemini atau Claude milikmu.',
    save: 'Simpan', close: 'Tutup', examples: 'Coba:',
    ex: ['Lampu lalu lintas pejalan kaki dengan tombol penyeberangan', 'Pompa air otomatis dengan pelampung atas-bawah dan alarm kering', 'Motor forward-reverse dengan limit switch di kedua ujung'],
    review: 'Program ini dibuat AI. Jalankan simulasi dan periksa setiap rung sebelum dipakai.',
    errors: { 'no-key': 'Butuh API key.', quota: 'Kuota habis.', network: 'Koneksi gagal.', refused: 'Permintaan ditolak AI.', invalid: 'AI gagal membuat program yang valid.', provider: 'Layanan AI error.' },
  },
  en: {
    placeholder: 'Example: 3 conveyor motors starting in sequence 5 s apart, one stop button and overload protection per motor',
    placeholderModify: 'Example: add a flashing lamp when the overload trips',
    generate: 'Generate program', modify: 'Modify program', cancel: 'Cancel',
    thinking: 'AI is drafting the ladder…', repairing: 'Fixing the AI draft against the rules…',
    settings: 'AI settings', provider: 'AI source', free: 'Free (daily quota)', gemini: 'Google Gemini, your key', claude: 'Claude (Anthropic), your key',
    key: 'API key', model: 'Model', keyNote: 'Keys stay in this browser and go straight to the AI provider, never through our server.',
    noFree: 'Free AI is not enabled on this site. Use your own Gemini or Claude key.',
    save: 'Save', close: 'Close', examples: 'Try:',
    ex: ['Pedestrian crossing traffic light with a request button', 'Automatic water pump with high/low float switches and dry-run alarm', 'Forward-reverse motor with limit switches at both ends'],
    review: 'This program was written by AI. Run the simulation and check every rung before use.',
    errors: { 'no-key': 'API key needed.', quota: 'Quota used up.', network: 'Connection failed.', refused: 'The AI declined the request.', invalid: 'The AI could not produce a valid program.', provider: 'AI service error.' },
  },
};
export const aiText = (lang: Lang) => T[lang];

export function AiSettingsDialog({ lang, onClose }: { lang: Lang; onClose: () => void }) {
  const L = T[lang];
  const [s, setS] = useAiSettings();
  const [draft, setDraft] = useState<AiSettings>(s);
  const providers: ProviderId[] = FREE_ENDPOINT ? ['free', 'gemini', 'claude'] : ['gemini', 'claude'];
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal small" role="dialog" aria-modal="true" aria-labelledby="ai-set-h" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}>
        <header className="modal-h"><h2 id="ai-set-h">{L.settings}</h2><button type="button" className="icon" aria-label={L.close} onClick={onClose} autoFocus>×</button></header>
        <form className="modal-pad" onSubmit={(e) => { e.preventDefault(); setS(draft); onClose(); }}>
          <fieldset className="targets">
            <legend>{L.provider}</legend>
            {providers.map((p) => (
              <label key={p} className={`target ${draft.provider === p ? 'on' : ''}`}>
                <input type="radio" name="prov" checked={draft.provider === p} onChange={() => setDraft({ ...draft, provider: p })} />
                <span className="tsw">{L[p]}</span>
              </label>
            ))}
          </fieldset>
          {!FREE_ENDPOINT && <p className="field-h">{L.noFree}</p>}
          {draft.provider === 'gemini' && (
            <>
              <label className="field"><span className="field-l">{L.key}</span><input type="password" autoComplete="off" value={draft.geminiKey ?? ''} onChange={(e) => setDraft({ ...draft, geminiKey: e.target.value.trim() })} /></label>
              <label className="field"><span className="field-l">{L.model}</span><input value={draft.geminiModel ?? ''} placeholder="gemini-2.5-flash" onChange={(e) => setDraft({ ...draft, geminiModel: e.target.value.trim() })} /></label>
            </>
          )}
          {draft.provider === 'claude' && (
            <>
              <label className="field"><span className="field-l">{L.key}</span><input type="password" autoComplete="off" value={draft.claudeKey ?? ''} onChange={(e) => setDraft({ ...draft, claudeKey: e.target.value.trim() })} /></label>
              <label className="field"><span className="field-l">{L.model}</span><input value={draft.claudeModel ?? ''} placeholder="claude-opus-5-5" onChange={(e) => setDraft({ ...draft, claudeModel: e.target.value.trim() })} /></label>
            </>
          )}
          {draft.provider !== 'free' && <p className="field-h">{L.keyNote}</p>}
          <div className="row gap end"><button type="button" className="ghost" onClick={onClose}>{L.close}</button><button type="submit" className="primary">{L.save}</button></div>
        </form>
      </div>
    </div>
  );
}

interface PromptProps {
  lang: Lang;
  current?: Project;
  onResult: (p: Project, warnings: string[]) => void;
  compact?: boolean;
}

export function PromptBox({ lang, current, onResult, compact }: PromptProps) {
  const L = T[lang];
  const [settings] = useAiSettings();
  const [text, setText] = useState('');
  const [status, setStatus] = useState<'idle' | 'thinking' | 'repairing'>('idle');
  const [error, setError] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const abort = useRef<AbortController | null>(null);

  const run = async () => {
    if (!text.trim() || status !== 'idle') return;
    setError(null);
    const ac = new AbortController();
    abort.current = ac;
    let mod: typeof import('../ai/generate') | null = null;
    try {
      setStatus('thinking');
      mod = await import('../ai/generate');
      const call = mod.callerFor(settings);
      const r = await mod.generateProgram(text.trim(), lang, call, current, ac.signal, setStatus);
      onResult(r.project, r.warnings);
      setText('');
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
      if (mod && e instanceof mod.AiError) {
        setError(`${L.errors[e.code]} ${e.message}`);
        if (e.code === 'no-key') setShowSettings(true);
      } else setError((e as Error).message);
    } finally {
      setStatus('idle');
      abort.current = null;
    }
  };

  const busy = status !== 'idle';
  return (
    <div className={`promptbox ${compact ? 'compact' : ''}`}>
      <label className="sr" htmlFor={`prompt-${compact ? 'm' : 'n'}`}>{current ? L.modify : L.generate}</label>
      <textarea id={`prompt-${compact ? 'm' : 'n'}`} rows={compact ? 3 : 3} value={text} disabled={busy}
        placeholder={current ? L.placeholderModify : L.placeholder}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) run(); }} />
      {!current && !compact && (
        <div className="ex-row">
          <span className="field-h">{L.examples}</span>
          {L.ex.map((x) => <button key={x} type="button" className="chip sm" disabled={busy} onClick={() => setText(x)}>{x}</button>)}
        </div>
      )}
      <div className="row gap wrap pb-actions">
        {busy
          ? <><span className="busy" role="status" aria-live="polite"><span className="spinner" aria-hidden />{status === 'thinking' ? L.thinking : L.repairing}</span>
              <button type="button" className="ghost" onClick={() => abort.current?.abort()}>{L.cancel}</button></>
          : <button type="button" className="primary" disabled={!text.trim()} onClick={run}>{current ? L.modify : L.generate}</button>}
        <button type="button" className="ghost sm" onClick={() => setShowSettings(true)}>{L.settings}</button>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {showSettings && <AiSettingsDialog lang={lang} onClose={() => setShowSettings(false)} />}
    </div>
  );
}
