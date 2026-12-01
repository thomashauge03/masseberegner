'use strict';
/**
 * Adapter mot den felles Supabase-basen. Tynn: all logikk for lokal kopi,
 * sending og konflikt ligger i Fellesprosjekter; her er bare nettkallene.
 *
 * REGEL: EN FEIL ER ALDRI ET «NEI». Hver feil fra Supabase kastes (med `code`,
 * `message` og HTTP-`status`, så Fellessynk.tolkFeil kan skille nett fra
 * innlogging og tilgang). `harTilgang()` gir bare `false` når basen selv svarte
 * `false`; `hent` gir bare `null` når raden ikke finnes.
 *
 * Biblioteket lastes først når /api/konfig sier at basen er på, så lokal
 * modus er uberørt.
 */
const Fellesbase = {
  CDN: 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.112.3/dist/umd/supabase.js',
  SRI: 'sha384-qafw21c/iciq0VXsi9FzkfoQv5I/V0iqE4lSNcKXPnW9/UTJLnv5CcN4FHxVLnKg',
  KONFIG_NOKKEL: 'massekalk.fellesbase.konfig',
  BRUKER_NOKKEL: 'massekalk.fellesbase.sistebruker',
  klient: null,
  _bruker: null,

  /* ---------------- hjelpere ---------------- */

  _les(nokkel) {
    try { return JSON.parse(localStorage.getItem(nokkel)); } catch (e) { return null; }
  },
  _skriv(nokkel, verdi) {
    try {
      if (verdi == null) localStorage.removeItem(nokkel);
      else localStorage.setItem(nokkel, JSON.stringify(verdi));
    } catch (e) { /* ingen lagring: det går også */ }
  },

  /** Gjør `{error, status}` fra supabase-js om til en Error som bærer statusen. */
  _feil(feil, status) {
    const e = feil instanceof Error ? feil : new Error(String((feil && feil.message) || feil || 'Ukjent feil'));
    if (feil && !(feil instanceof Error)) {
      if (feil.code != null) e.code = feil.code;
      if (feil.details != null) e.details = feil.details;
      if (feil.hint != null) e.hint = feil.hint;
    }
    if (e.status == null && status != null) e.status = status;
    return e;
  },

  /** Kaster feilen i et supabase-js-svar, ellers gir `data`. */
  _data(svar) {
    if (svar.error) throw this._feil(svar.error, svar.status);
    return svar.data;
  },

  _lastBibliotek() {
    if (typeof supabase !== 'undefined' && supabase.createClient) return Promise.resolve();
    return new Promise((løs, avvis) => {
      const s = document.createElement('script');
      s.src = this.CDN;
      s.integrity = this.SRI;
      s.crossOrigin = 'anonymous';
      s.onload = () => (typeof supabase !== 'undefined' && supabase.createClient)
        ? løs() : avvis(new Error('Supabase-biblioteket mangler etter lasting'));
      s.onerror = () => { s.remove(); avvis(new Error('Fikk ikke lastet Supabase-biblioteket')); };
      document.head.appendChild(s);
    });
  },

  async _konfig() {
    try {
      const r = await fetch('/api/konfig', { cache: 'no-store' });
      if (!r.ok) throw new Error('konfig ' + r.status);
      const k = await r.json();
      this._skriv(this.KONFIG_NOKKEL, k);
      return k;
    } catch (e) {
      return this._les(this.KONFIG_NOKKEL);
    }
  },

  /* ---------------- oppstart og innlogging ---------------- */

  /** @returns {Promise<'lokal'|'utlogget'|'innlogget'|'uten-nett'>} */
  async start() {
    const k = await this._konfig();
    if (!k || !k.fellesbase) return 'lokal';
    const sist = this._les(this.BRUKER_NOKKEL);
    try { await this._lastBibliotek(); }
    catch (e) { return sist ? 'uten-nett' : 'utlogget'; }
    if (!this.klient) {
      this.klient = supabase.createClient(k.supabaseUrl, k.anonNokkel, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false }
      });
    }
    let svar;
    try { svar = await this.klient.auth.getSession(); }
    catch (e) { svar = { data: { session: null }, error: e }; }
    const økt = svar && svar.data && svar.data.session;
    if (økt && økt.user) {
      this._bruker = { id: økt.user.id, epost: økt.user.email };
      this._skriv(this.BRUKER_NOKKEL, this._bruker);
      return 'innlogget';
    }
    const nettNede = (typeof navigator !== 'undefined' && navigator.onLine === false)
      || (svar && svar.error && Fellessynk.tolkFeil(svar.error) === 'nett');
    return sist && nettNede ? 'uten-nett' : 'utlogget';
  },

  async loggInn(epost, passord) {
    if (!this.klient) throw new Error('Felles base er ikke startet');
    let svar;
    try { svar = await this.klient.auth.signInWithPassword({ email: epost, password: passord }); }
    catch (e) { throw new Error('Fikk ikke kontakt – sjekk nettet'); }
    if (svar.error) {
      const t = Fellessynk.tolkFeil(this._feil(svar.error, svar.error.status));
      throw new Error(t === 'nett' ? 'Fikk ikke kontakt – sjekk nettet' : 'Feil e-post eller passord');
    }
    const u = svar.data && svar.data.user;
    this._bruker = { id: u.id, epost: u.email };
    this._skriv(this.BRUKER_NOKKEL, this._bruker);
  },

  async loggUt() {
    this._bruker = null;
    if (!this.klient) return;
    try { await this.klient.auth.signOut(); }
    catch (e) { /* uten nett: økta ryddes lokalt uansett */ }
  },

  /** {id, epost} fra økta, ellers sist kjente bruker. */
  bruker() {
    return this._bruker || this._les(this.BRUKER_NOKKEL) || null;
  },

  /** `false` bare når basen svarte `false`; alle feil kastes. */
  async harTilgang() {
    return (this._data(await this.klient.rpc('har_tilgang'))) === true;
  },

  /* ---------------- basegrensesnittet til Fellesprosjekter ---------------- */

  async liste() {
    return this._data(await this.klient.from('prosjekter')
      .select('navn,versjon,endret,endret_av,innholdsnokkel').is('slettet', null)) || [];
  },

  /** {data, versjon, endret, endret_av} eller null når prosjektet ikke finnes. */
  async hent(navn) {
    return this._data(await this.klient.from('prosjekter')
      .select('data,versjon,endret,endret_av').eq('navn', navn).is('slettet', null).maybeSingle()) || null;
  },

  async lagre(navn, data, forventetVersjon, innholdsnokkel) {
    return this._data(await this.klient.rpc('lagre_prosjekt', {
      p_navn: navn, p_data: data, p_forventet_versjon: forventetVersjon, p_innholdsnokkel: innholdsnokkel
    }));
  },

  async slett(navn, forventetVersjon) {
    return this._data(await this.klient.rpc('slett_prosjekt', {
      p_navn: navn, p_forventet_versjon: forventetVersjon
    }));
  },

  /** Finnes tegningen fra før, er det ikke en feil. */
  async lastOppTegning(id, bytes) {
    const { error } = await this.klient.storage.from('tegninger')
      .upload(String(id), bytes, { contentType: 'application/pdf', upsert: false });
    if (!error) return;
    if (Number(error.status) === 409 || Number(error.statusCode) === 409 || /duplicate|already exists/i.test(error.message || '')) return;
    throw this._feil(error);
  },

  /** @returns {Promise<Uint8Array|null>} null bare når tegningen ikke finnes. */
  async hentTegning(id) {
    const { data, error } = await this.klient.storage.from('tegninger').download(String(id));
    if (error) {
      if (Number(error.status) === 404 || Number(error.statusCode) === 404 || /not found/i.test(error.message || '')) return null;
      throw this._feil(error);
    }
    return data ? new Uint8Array(await data.arrayBuffer()) : null;
  }
};

if (typeof module !== 'undefined') module.exports = Fellesbase;
