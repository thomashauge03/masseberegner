'use strict';
/**
 * Prosjektlager.
 *
 * Prosjektene ligger i nettleseren sin egen database (IndexedDB), sa
 * programmet virker likt enten det kjøres lokalt eller pa Vercel, og ogsa
 * uten nett nar terrengflisene først er hentet.
 *
 * Fordi lageret hører til nettleseren pa den enkelte maskinen, ligger
 * import og eksport av prosjektfiler tett pa: en fil kan sendes videre til
 * en kollega, legges i prosjektmappen eller tas vare pa som sikkerhetskopi.
 */

const Lager = {
  _db: null,
  _reserve: false,          // sant nar vi ma bruke localStorage i stedet
  DB: 'massekalk',
  BUTIKK: 'prosjekter',
  NOKKEL: 'massekalk:prosjekt:',
  TIDSGRENSE: 8000,
  felles: null,             // satt av innloggingen når den felles basen er på (Fellesprosjekter)

  /**
   * Apner databasen. Blir den blokkert - for eksempel av et annet vindu
   * som star midt i en oppgradering - eller er IndexedDB slatt av, gar vi
   * over til localStorage i stedet for a bli hengende.
   */
  async db() {
    if (this._db) return this._db;
    if (this._reserve) throw new Error('reservelager');
    try {
      this._db = await new Promise((løs, avvis) => {
        if (typeof indexedDB === 'undefined') return avvis(new Error('IndexedDB er ikke tilgjengelig'));
        const b = indexedDB.open(this.DB, 1);
        const klokke = setTimeout(() => avvis(new Error('Databasen svarte ikke')), this.TIDSGRENSE);
        const ferdig = f => (...a) => { clearTimeout(klokke); f(...a); };
        b.onupgradeneeded = () => {
          const d = b.result;
          if (!d.objectStoreNames.contains(this.BUTIKK)) d.createObjectStore(this.BUTIKK, { keyPath: 'navn' });
        };
        b.onsuccess = ferdig(() => løs(b.result));
        b.onerror = ferdig(() => avvis(b.error || new Error('Kunne ikke åpne databasen')));
        b.onblocked = ferdig(() => avvis(new Error('Databasen er låst av et annet vindu')));
      });
      return this._db;
    } catch (e) {
      console.warn('Bruker localStorage til prosjektene:', e.message);
      this._reserve = true;
      throw e;
    }
  },

  async _kjør(modus, arbeid) {
    const db = await this.db();
    return new Promise((løs, avvis) => {
      const t = db.transaction(this.BUTIKK, modus);
      const s = t.objectStore(this.BUTIKK);
      let svar;
      try { svar = arbeid(s); } catch (e) { return avvis(e); }
      const klokke = setTimeout(() => avvis(new Error('Databasen svarte ikke')), this.TIDSGRENSE);
      /* SVARET ER `result` – OGSÅ NÅR DET ER `undefined`. Her sto
         `svar.result !== undefined ? svar.result : svar`: for et navn som ikke
         finnes, er resultatet `undefined`, og da kom selve forespørselen
         tilbake – et objekt, og dermed «funnet». Et prosjekt som bare lå i
         reservelageret, sto i lista, men «Fant ikke prosjektet» da man åpnet
         det; og sjekkene før en overskriving så et prosjekt som ikke var der. */
      const erForesporsel = svar && typeof IDBRequest !== 'undefined' && svar instanceof IDBRequest;
      t.oncomplete = () => { clearTimeout(klokke); løs(erForesporsel ? svar.result : svar); };
      t.onerror = () => { clearTimeout(klokke); avvis(t.error); };
      t.onabort = () => { clearTimeout(klokke); avvis(t.error || new Error('Avbrutt')); };
    });
  },

  /* ---------------- reservelager i localStorage ---------------- */

  _reserveRader() {
    const ut = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k.startsWith(this.NOKKEL)) continue;
      try { ut.push(JSON.parse(localStorage.getItem(k))); } catch (e) { /* hopp over */ }
    }
    return ut;
  },

  /* ---------------- felles grensesnitt ---------------- */

  /**
   * Alle prosjekter, fra begge lagrene.
   *
   * Reservelageret ma leses hver gang, ikke bare nar databasen svarer med
   * feil. En skriving kan slaa feil - full kvote er det vanligste - selv om
   * lesing gaar fint. Da havnet prosjektet i localStorage, mens listen ble
   * hentet fra databasen som svarte pent at der var det ingenting. Brukeren
   * fikk «Lagret», og prosjektet kom aldri fram igjen.
   */
  async liste() { return this.felles ? this.felles.liste() : this._liste(); },

  async _liste() {
    let rader = null, dbSvarte = false;
    try { rader = await this._kjør('readonly', s => s.getAll()); dbSvarte = true; }
    catch (e) { rader = null; }

    const samlet = new Map();
    for (const r of (rader || [])) if (r && r.navn) samlet.set(r.navn, r);
    // det som ligger i reserven vinner bare nar det er nyere
    for (const r of this._reserveRader()) {
      if (!r || !r.navn) continue;
      const før = samlet.get(r.navn);
      if (!før || String(r.endret) > String(før.endret)) samlet.set(r.navn, r);
    }
    this._dbSvarte = dbSvarte;
    return [...samlet.values()]
      .map(r => ({ navn: r.navn, endret: r.endret, storrelse: JSON.stringify(r.data || {}).length }))
      .sort((a, b) => String(b.endret).localeCompare(String(a.endret)));
  },

  /**
   * Prosjektet med navnet, eller null når det ikke finnes.
   *
   * «FINNES IKKE» OG «FIKK IKKE LEST» ER IKKE DET SAMME. Her ble en feil fra
   * databasen svelget, og svaret ble null – «finnes ikke». Sjekkene før en
   * overskriving (Lagre, importen) skrev da rett over et prosjekt med samme
   * navn. Nå kastes feilen når databasen ikke svarte og reservelageret heller
   * ikke har prosjektet; den som kaller, avgjør hva som da er trygt.
   * Står lageret i reservemodus, er reservelageret svaret, og det er ingen feil.
   */
  async hent(navn) { return this.felles ? this.felles.hent(navn) : this._hent(navn); },

  async _hent(navn) {
    let fraDb = null, dbFeil = null;
    try {
      const rad = await this._kjør('readonly', s => s.get(navn));
      fraDb = rad || null;
    } catch (e) { if (!this._reserve) dbFeil = e; }

    let fraReserve = null;
    try {
      const rå = localStorage.getItem(this.NOKKEL + navn);
      if (rå) fraReserve = JSON.parse(rå);
    } catch (e) { /* ødelagt oppføring skal gi null, ikke kaste */ }

    if (fraDb && fraReserve) {
      // begge har den: den nyeste gjelder
      return String(fraReserve.endret) > String(fraDb.endret) ? fraReserve.data : fraDb.data;
    }
    if (fraDb) return fraDb.data;
    if (fraReserve) return fraReserve.data;
    if (dbFeil) throw new Error('Fikk ikke lest prosjektlageret: ' + (dbFeil.message || dbFeil));
    return null;
  },

  /**
   * @returns {Promise<{navn,endret,data,reserve:boolean}>} reserve er sant nar
   *   det bare ble lagret i localStorage, sa den som kaller kan si fra.
   */
  /** `valg.gammeltNavn`: navnebytte i fellesbasen (det gamle navnet slettes der). Lokalt brukes det ikke. */
  async lagre(navn, data, valg) { return this.felles ? this.felles.lagre(navn, data, valg) : this._lagre(navn, data); },

  async _lagre(navn, data) {
    const rad = { navn, endret: new Date().toISOString(), data };
    try {
      await this._kjør('readwrite', s => s.put(rad));
      /* Kom prosjektet i databasen, skal ikke en gammel reservekopi bli
         liggende og seire pa dato senere. */
      try { localStorage.removeItem(this.NOKKEL + navn); } catch (e) { /* ingen reserve */ }
      return rad;
    } catch (e) {
      try {
        localStorage.setItem(this.NOKKEL + navn, JSON.stringify(rad));
        return Object.assign({}, rad, { reserve: true });
      } catch (e2) {
        // begge lagrene sa nei - da ma den som kaller fa vite det
        throw new Error('Klarte ikke lagre: ' + (e2.message || e.message));
      }
    }
  },

  /**
   * RESERVEKOPIEN SKAL BORT UANSETT, akkurat som `lagre` gjør på suksessgrenen.
   *
   * Her sto `removeItem` bare i `catch`. Blandingstilstanden er den vanligste
   * som finnes – databasen leser fint, men en skriving slår feil på kvoten, og
   * prosjektet havner i localStorage; det er nettopp den `lagre` er skrevet
   * for. Så kaller `slett` `s.delete(navn)` på en nøkkel som ikke finnes i
   * databasen, og det er en VELLYKKET transaksjon. `catch` kjører aldri,
   * reservekopien blir liggende, og prosjektet dukker opp i lista igjen etter
   * «Dette kan ikke angres». Klikker man på raden, står det «Fant ikke
   * prosjektet» – en spøkelsesrad man ikke blir kvitt uansett hvor mange
   * ganger man trykker Slett.
   */
  async slett(navn) { return this.felles ? this.felles.slett(navn) : this._slett(navn); },

  async _slett(navn) {
    try { await this._kjør('readwrite', s => s.delete(navn)); }
    finally { try { localStorage.removeItem(this.NOKKEL + navn); } catch (e) { /* ingen reserve */ } }
  },

  /**
   * Legger inn demoprosjektet første gang programmet apnes.
   *
   * «Ingen prosjekter» og «klarte ikke lese» er ikke det samme. Svarte
   * databasen med feil, ga listen null rader, og demoen ble skrevet inn - rett
   * over brukerens eget prosjekt om det tilfeldigvis het det samme. Derfor
   * saas det bare nar lageret svarte, og svarte at det var tomt.
   */
  async saFrø() {
    if (this.felles) return this.liste();         // basen eier prosjektene; ingen demo å så
    const nå = await this.liste();
    if (nå.length) return nå;
    if (!this._dbSvarte) return nå;             // vi vet ikke om det er tomt
    try {
      const r = await fetch('demo/ydestad-demo.json');
      if (r.ok) {
        const p = await r.json();
        const navn = p.navn || 'Ydestad demo';
        // en siste kontroll: ingenting skal overskrives av et demoprosjekt
        if (!await this.hent(navn)) await this.lagre(navn, p);
      }
    } catch (e) { /* uten demo gar det ogsa */ }
    return this.liste();
  },

  /* ---------------- filer ---------------- */

  /** `innhold`: en tekst, eller en liste med biter (blir aldri én stor tekst i minnet). */
  lastNed(navn, innhold) {
    const blob = new Blob(Array.isArray(innhold) ? innhold : [innhold], { type: 'application/json;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = navn;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  },

  /** Tegningenes PDF-byte med i eksporten. Svikter lageret, eksporteres bare opplysningene. */
  async _medTegninger(data) {
    if (typeof Tegningslager === 'undefined') return data;
    try { return await Tegningslager.leggVed(data); } catch (e) { return data; }
  },

  async eksporter(navn) {
    const data = await this.hent(navn);
    if (!data) return;
    this.lastNed(filnavn(navn) + '.massekalk.json', JSON.stringify(await this._medTegninger(data), null, 1));
  },

  /**
   * Alle prosjektene i én fil. Et prosjekt som ikke lot seg hente, legges ikke
   * i fila som `null` – det ble telt med som eksportert, og importen hoppet
   * over det uten et ord – men står i svaret, så det kan sies.
   *
   * TEGNINGENE LIGGER ÉN GANG, ØVERST I FILA (`_tegningsfiler`, id → base64).
   * Importerte kopier av et prosjekt deler id med tegningene sine; med bytene
   * inne i hvert prosjekt kom den samme PDF-en med flere ganger, og alt ble
   * bygd til én tekst – nok til å sprenge minnet på et nettbrett. Fila lages
   * av biter (`Blob`), så hver PDF bare finnes som sin egen tekst.
   *
   * `prosjekter`: lagt ved av den som allerede har dem (det usendte når
   * tilgangen til fellesbasen er fjernet) – da hentes ingenting fra lageret.
   *
   * @returns {Promise<{antall:number, mangler:string[]}>}
   */
  async eksporterAlle(prosjekter) {
    const liste = Array.isArray(prosjekter) ? [] : await this.liste();
    const alle = Array.isArray(prosjekter) ? prosjekter.filter(Boolean) : [], mangler = [];
    for (const p of liste) {
      let data = null;
      try { data = await this.hent(p.navn); } catch (e) { data = null; }
      if (data) alle.push(data); else mangler.push(p.navn);
    }
    /* Lot ingen seg hente, lages det ingen fil: en sikkerhetskopi uten et
       eneste prosjekt i, lastet ned som om alt gikk bra, er verre enn ingen. */
    if (!alle.length && liste.length) return { antall: 0, mangler };
    const biter = ['{"massekalk":1,"eksportert":', JSON.stringify(new Date().toISOString()),
      ',"prosjekter":', JSON.stringify(alle, null, 1), ',"_tegningsfiler":{'];
    if (typeof Tegningslager !== 'undefined' && Tegningslager.tilgjengelig()) {
      const ider = new Set();
      for (const p of alle) for (const t of (p && p.tegninger) || []) if (t && t.id != null) ider.add(String(t.id));
      let forste = true;
      for (const id of ider) {
        let b = null;
        try { b = await Tegningslager.hent(id); } catch (e) { b = null; }   // en fil som ikke lot seg hente, stopper ikke eksporten
        if (!b) continue;
        biter.push((forste ? '' : ',') + JSON.stringify(id) + ':"', Tegningslager._tilBase64(b), '"');
        forste = false;
      }
    }
    biter.push('}}');
    this.lastNed('massekalk-alle-prosjekt-' + new Date().toISOString().slice(0, 10) + '.json', biter);
    return { antall: alle.length, mangler };
  },

  /**
   * Leser inn en prosjektfil. Tar bade en enkelt fil og en samlefil.
   * Finnes navnet fra før, far det nye et løpenummer.
   */
  async importer(fil) {
    const tekst = await fil.text();
    const data = JSON.parse(tekst);
    const prosjekter = Array.isArray(data.prosjekter) ? data.prosjekter : [data];
    /* Tegningene i en samlefil ligger én gang, øverst (`_tegningsfiler`); i en
       enkelt fil, og i eldre samlefiler, ligger de i hvert prosjekt (taUt). */
    const felles = Array.isArray(data.prosjekter) && data._tegningsfiler && typeof data._tegningsfiler === 'object'
      ? data._tegningsfiler : null;
    const lagtInn = new Set();
    const lagreFelles = async p => {
      if (!felles || typeof Tegningslager === 'undefined' || !Tegningslager.tilgjengelig()) return;
      for (const t of (p && p.tegninger) || []) {
        const id = t && t.id != null ? String(t.id) : null;
        if (!id || lagtInn.has(id) || typeof felles[id] !== 'string') continue;
        try { await Tegningslager.lagre(id, Tegningslager._fraBase64(felles[id])); lagtInn.add(id); }
        catch (e) { /* metadata beholdes; panelet ber om fila */ }
      }
    };
    const lagt = [];
    /* ETT PROSJEKT SOM IKKE LOT SEG LAGRE, STOPPER IKKE RESTEN. Her kastet
       første feil hele importen midt i fila – de foran var alt lagt inn, men
       meldingen sa bare «klarte ikke lese», og lista ble ikke oppdatert. Nå
       står feilene på svaret (`lagt.feil`). */
    lagt.feil = [];
    for (const p of prosjekter) {
      /* Et prosjekt kan ha to former: den nye med `anlegg`, og den gamle med
         `ip` rett pa toppniva. Her sto det bare kravet om `ip`, og da ble hver
         eneste fil med en tomt i stille hoppet over - importen svarte at null
         prosjekter ble lagt inn, uten a si hvorfor. */
      const gyldig = p && (Array.isArray(p.anlegg) ? p.anlegg.length > 0 : Array.isArray(p.ip));
      if (!gyldig) continue;
      // løpenummeret bygges på det trimmede navnet – « Vegen » ble «Vegen  (2)» med doble mellomrom
      const grunn = String(p.navn || '').trim() || 'Uten navn';
      try {
        let navn = grunn;
        let n = 2;
        while (await this.hent(navn)) navn = `${grunn} (${n++})`;
        p.navn = navn;
        if (typeof Tegningslager !== 'undefined') await Tegningslager.taUt(p);
        await lagreFelles(p);
        await this.lagre(navn, p);
        lagt.push(navn);
      } catch (e) {
        lagt.feil.push(`${grunn}: ${e.message}`);
      }
    }
    return lagt;
  }
};

function filnavn(s) {
  return String(s).replace(/[^\wæøåÆØÅ -]/g, '_').replace(/\s+/g, '_').slice(0, 80) || 'prosjekt';
}
/* Ett filnavn, ett sted. Eksporten hadde sin egen `replace(/\W+/g, '_')`, og
   `\w` er ASCII-only uansett flagg: «Ydestad Sør» ble til «Ydestad_S_r». */
Lager.filnavn = filnavn;
