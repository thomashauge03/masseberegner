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
  OKT_NOKKEL: 'massekalk.fellesbase.okt',      // økta til supabase-js (og -user, -code-verifier)
  SKJEMA: 'hm_grunnlag',     // tabellene og funksjonene i navet – se supabase/migrations
  BOTTE: 'hm-grunnlag-tegninger',   // de opplastede tegningene (PDF), privat
  TIDSGRENSE: 8000,          // ms; en hengende forbindelse skal ikke stoppe oppstarten
  /* Hvert kall til basen har en frist, så en forbindelse som henger (dårlig
     dekning) ikke holder lagringen igjen for alltid. 30 s for vanlige kall;
     tegningene (Storage) får 2 min pluss 1 s per 50 kB, så en stor PDF på
     svakt mobilnett rekker fram. Et kall som når fristen, er en nettfeil. */
  NETTFRIST: 30000,
  TEGNINGFRIST: 120000,
  BYTE_PER_MS: 50,
  klient: null,
  _bruker: null,

  /* ---------------- hjelpere ---------------- */

  /**
   * Klienten, eller en nettfeil med vilje: uten nett ved oppstart er den aldri
   * laget, og da skal kallene feile som nett (status 0), ikke som en TypeError.
   */
  _k() {
    if (this.klient) return this.klient;
    const e = new Error('Failed to fetch: fellesbasen er ikke nådd ennå (uten nett)');
    e.status = 0;
    throw e;
  },

  /** Frist i ms for ett kall. */
  _frist(inn, init) {
    const url = String((inn && inn.url) || inn || '');
    if (!/\/storage\/v1\//.test(url)) return this.NETTFRIST;
    const b = init && init.body;
    const bytes = !b ? 0 : (b.byteLength != null ? b.byteLength : (b.size != null ? b.size : (typeof b === 'string' ? b.length : 0)));
    return this.TEGNINGFRIST + Math.ceil(bytes / this.BYTE_PER_MS);
  },

  /**
   * fetch med frist, til `createClient(…, {global: {fetch}})`. Når fristen går
   * ut, avbrytes kallet med en AbortError som Fellessynk.tolkFeil kaller 'nett'
   * – også etter at supabase-js har pakket den inn (meldingen sier «Failed to fetch»).
   */
  _fetchMedFrist() {
    return (inn, init) => {
      const valg = Object.assign({}, init);
      const frist = this._frist(inn, valg);
      const styring = new AbortController();
      const ytre = valg.signal;
      const videre = () => styring.abort(ytre.reason);
      if (ytre) { if (ytre.aborted) videre(); else ytre.addEventListener('abort', videre, { once: true }); }
      let utløpt = false;
      const klokke = setTimeout(() => { utløpt = true; styring.abort(); }, frist);
      valg.signal = styring.signal;
      return Promise.resolve().then(() => fetch(inn, valg)).then(svar => {
        clearTimeout(klokke);
        return svar;
      }, e => {
        clearTimeout(klokke);
        if (!utløpt) throw e;
        const tid = new Error(`Failed to fetch: fellesbasen svarte ikke innen ${Math.round(frist / 1000)} s`);
        tid.name = 'AbortError';
        throw tid;
      });
    };
  },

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
      const klokke = setTimeout(() => { s.remove(); avvis(new Error('Supabase-biblioteket svarte ikke')); }, this.TIDSGRENSE);
      s.onload = () => { clearTimeout(klokke); (typeof supabase !== 'undefined' && supabase.createClient)
        ? løs() : avvis(new Error('Supabase-biblioteket mangler etter lasting')); };
      s.onerror = () => { clearTimeout(klokke); s.remove(); avvis(new Error('Fikk ikke lastet Supabase-biblioteket')); };
      document.head.appendChild(s);
    });
  },

  async _konfig() {
    try {
      const styring = typeof AbortController !== 'undefined' ? new AbortController() : null;
      let klokke;
      const frist = new Promise((_, avvis) => {
        klokke = setTimeout(() => { if (styring) styring.abort(); avvis(new Error('konfig svarte ikke')); }, this.TIDSGRENSE);
      });
      let k;
      try {
        k = await Promise.race([(async () => {
          const r = await fetch('/api/konfig', { cache: 'no-store', signal: styring ? styring.signal : undefined });
          if (!r.ok) throw new Error('konfig ' + r.status);
          return r.json();
        })(), frist]);
      } finally { clearTimeout(klokke); }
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
      /* I NAVET, VED SIDEN AV ADMINBORDET: tabellene og funksjonene står i
         skjemaet hm_grunnlag, ikke i public – navet har sin egen
         public.prosjekter (prosjektlista fra SmartDok). */
      this.klient = supabase.createClient(k.supabaseUrl, k.anonNokkel, {
        db: { schema: this.SKJEMA },
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: this.OKT_NOKKEL },
        global: { fetch: this._fetchMedFrist() }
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
    this._skriv(this.BRUKER_NOKKEL, null);   // ut er ut: en senere start uten nett skal ikke se ut som innlogget
    if (this.klient) {
      /* BARE HER. Innloggingen er felles med Hauge Maskin-appen og
         adminbordet; signOut() uten scope logger ut overalt. */
      try { await this.klient.auth.signOut({ scope: 'local' }); }
      catch (e) { /* uten nett: økta ryddes nedenfor */ }
    }
    /* signOut lar økta ligge når den ikke når basen med et utgått token (den
       vil fornye først). Ut er ut: økta fjernes her, uansett hva signOut svarte. */
    for (const n of [this.OKT_NOKKEL, this.OKT_NOKKEL + '-user', this.OKT_NOKKEL + '-code-verifier']) {
      try { localStorage.removeItem(n); } catch (e) { /* ingen lagring */ }
    }
  },

  /** {id, epost} fra økta, ellers sist kjente bruker. */
  bruker() {
    return this._bruker || this._les(this.BRUKER_NOKKEL) || null;
  },

  /**
   * `true`/`false` bare når basen svarte med en ekte boolsk verdi. Alt annet
   * (null, tomt svar) er ikke et svar på tilgangen, og kastes som alle feil.
   */
  async harTilgang() {
    const svar = this._data(await this._k().rpc('har_tilgang'));
    if (svar === true || svar === false) return svar;
    throw new Error('Uventet svar på tilgangen: ' + (svar === undefined ? 'tomt' : JSON.stringify(svar)));
  },

  /* ---------------- basegrensesnittet til Fellesprosjekter ---------------- */

  async liste() {
    return this._data(await this._k().from('prosjekter')
      .select('navn,versjon,endret,endret_av,innholdsnokkel').is('slettet', null)) || [];
  },

  /** {data, versjon, endret, endret_av} eller null når prosjektet ikke finnes. */
  async hent(navn) {
    return this._data(await this._k().from('prosjekter')
      .select('data,versjon,endret,endret_av').eq('navn', navn).is('slettet', null).maybeSingle()) || null;
  },

  async lagre(navn, data, forventetVersjon, innholdsnokkel) {
    return this._data(await this._k().rpc('lagre_prosjekt', {
      p_navn: navn, p_data: data, p_forventet_versjon: forventetVersjon, p_innholdsnokkel: innholdsnokkel
    }));
  },

  async slett(navn, forventetVersjon) {
    return this._data(await this._k().rpc('slett_prosjekt', {
      p_navn: navn, p_forventet_versjon: forventetVersjon
    }));
  },

  /** Finnes tegningen fra før, er det ikke en feil. */
  async lastOppTegning(id, bytes) {
    const { error } = await this._k().storage.from(this.BOTTE)
      .upload(String(id), bytes, { contentType: 'application/pdf', upsert: false });
    if (!error) return;
    if (Number(error.status) === 409 || Number(error.statusCode) === 409 || /duplicate|already exists/i.test(error.message || '')) return;
    throw this._feil(error);
  },

  /** @returns {Promise<Uint8Array|null>} null bare når tegningen ikke finnes. */
  async hentTegning(id) {
    const { data, error } = await this._k().storage.from(this.BOTTE).download(String(id));
    if (error) {
      if (Number(error.status) === 404 || Number(error.statusCode) === 404 || /not found/i.test(error.message || '')) return null;
      throw this._feil(error);
    }
    return data ? new Uint8Array(await data.arrayBuffer()) : null;
  }
};

if (typeof module !== 'undefined') module.exports = Fellesbase;
