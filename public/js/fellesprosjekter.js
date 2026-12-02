'use strict';
/**
 * Prosjektene i den felles basen, bak det samme grensesnittet som `Lager`
 * (`liste`, `hent`, `lagre`, `slett`).
 *
 * Alt skrives først til en lokal kopi (`buffer`, IndexedDB `massekalk-felles`)
 * og sendes så til basen. Ute i felten uten nett blir raden liggende som
 * «ikke sendt» til `synk()` får den fram. Ingenting skrives over i basen:
 * stemmer ikke versjonen, blir konflikten stående på raden til brukeren har
 * valgt (`hentFraBasen`, `lagreSomNy`, `glemKonflikt`).
 *
 * Bufferrad: { nokkel: bruker + '\u0000' + navn, bruker, navn, endret, data,
 *   versjon (basens versjon endringene bygger på, null = ny), sendt,
 *   konflikt (siste konfliktsvar), gammeltNavn (navnebytte som ikke er sendt) }
 */

/**
 * @param {{base, buffer, bruker: {id, epost}, tegningslager}} oppsett
 *   `base`: liste, hent, lagre, slett, lastOppTegning, hentTegning (se planen).
 *   `buffer`: alle, hent(nokkel), put(rad), slett(nokkel).
 *   `tegningslager`: hent(id), lagre(id, bytes) – kan mangle.
 */
function lagFellesprosjekter({ base, buffer, bruker, tegningslager }) {
  const Synk = typeof Fellessynk !== 'undefined' ? Fellessynk : require('./fellessynk.js');
  const id = bruker.id;
  const nokkel = navn => id + '\u0000' + navn;
  const erNett = e => Synk.tolkFeil(e) === 'nett';

  /* To køer. `radKo` holder les-endre-skriv på en bufferrad samlet, så en
     lagring og et svar fra basen ikke skriver over hverandre; den venter
     aldri på nettet. `sendKo` sender én rad om gangen, så autolagring og
     synk ikke sender samme rad samtidig og får konflikt med seg selv. */
  const lagKo = () => {
    let hale = Promise.resolve();
    return f => {
      const p = hale.then(f, f);
      hale = p.catch(() => {});
      return p;
    };
  };
  const iRad = lagKo();
  const iSend = lagKo();

  // Tidsstempelet skiller to lagringer av samme rad, så det må aldri bli likt
  let sist = '';
  const tidNa = () => {
    let t = new Date().toISOString();
    if (t <= sist) t = new Date(Date.parse(sist) + 1).toISOString();
    return (sist = t);
  };

  /* ---------------- tegninger ---------------- */

  const oppe = new Set();   // tegninger lastet opp i denne økta
  const finnesFraFor = e => !!e && (String(e.statusCode != null ? e.statusCode : e.status) === '409'
    || /duplicate|already exists/i.test(String(e.message || e.error || '')));
  const tegningIder = data => ((data && data.tegninger) || [])
    .map(t => (t && t.id != null ? String(t.id) : null)).filter(Boolean);

  /** Kaster basens feil videre; den som kaller, avgjør om det er nett. */
  async function lastOppTegninger(data) {
    if (!tegningslager) return;
    for (const tid of tegningIder(data)) {
      if (oppe.has(tid)) continue;
      let bytes = null;
      try { bytes = await tegningslager.hent(tid); } catch (e) { continue; }   // prøves igjen neste gang
      if (!bytes) continue;
      try { await base.lastOppTegning(tid, bytes); }
      catch (e) { if (!finnesFraFor(e)) throw e; }
      oppe.add(tid);
    }
  }

  /** Henter tegninger som mangler lokalt. En tegning som ikke kom, stopper ikke åpningen. */
  async function hentTegninger(data) {
    if (!tegningslager) return;
    for (const tid of tegningIder(data)) {
      try {
        if (await tegningslager.hent(tid)) continue;
        const bytes = await base.hentTegning(tid);
        if (bytes) await tegningslager.lagre(tid, bytes);
      } catch (e) { /* panelet ber om fila */ }
    }
  }

  /* ---------------- sending ---------------- */

  /** Svaret til den som lagret, i formen `Lager.lagre` gir, pluss basens felt. */
  const svarFor = (rad, ekstra) => Object.assign({ navn: rad.navn, endret: rad.endret, data: rad.data }, ekstra);

  /**
   * Skriver svaret fra basen inn i raden slik den er NÅ. Har brukeren lagret
   * på nytt mens vi sendte, bygger den nye endringen på versjonen vi nettopp
   * fikk, og den er fortsatt ikke sendt.
   */
  function skrivTilbake(sendtRad, endring, ferdig) {
    return iRad(async () => {
      const naa = await buffer.hent(sendtRad.nokkel);
      if (!naa) return;
      const uendret = naa.endret === sendtRad.endret;
      await buffer.put(Object.assign({}, naa, endring, { sendt: uendret && ferdig }));
    });
  }

  /**
   * Sender raden for `navn` slik den ligger i bufferet nå. Kalles alltid i `iSend`.
   * @returns {Promise<{rad, svar: null|object}>} `svar` er null når det ikke var noe å sende.
   */
  async function send(navn) {
    const rad = await buffer.hent(nokkel(navn));
    if (!rad || rad.sendt) return { rad, svar: null };

    let svar;
    try {
      await lastOppTegninger(rad.data);
      svar = await base.lagre(rad.navn, rad.data, rad.versjon, await Synk.innholdsnokkel(rad.data));
    } catch (e) {
      if (erNett(e)) return { rad, svar: { ok: false, ikkeSendt: true } };
      throw e;                                       // tilgang, innlogging: raden blir liggende usendt
    }

    if (!svar || !svar.ok) {
      const konflikt = (svar && svar.konflikt) || {};
      await skrivTilbake(rad, { konflikt }, false);
      return { rad, svar: { ok: false, konflikt } };
    }

    // et «gammelt navn» som er raden sitt eget, er ikke et navnebytte – det ville slettet prosjektet
    const bytte = rad.gammeltNavn && rad.gammeltNavn !== rad.navn;
    await skrivTilbake(rad, bytte ? { versjon: svar.versjon, konflikt: null }
      : { versjon: svar.versjon, konflikt: null, gammeltNavn: null }, !bytte);
    if (!bytte) return { rad, svar };

    // Navnebytte: det gamle navnet slettes bare med versjonen vi kjenner
    const gammel = await buffer.hent(nokkel(rad.gammeltNavn));
    if (gammel && gammel.versjon != null) {
      try { await base.slett(rad.gammeltNavn, gammel.versjon); }
      catch (e) {
        if (erNett(e)) return { rad, svar: { ok: false, ikkeSendt: true } };   // prøves igjen ved synk
        throw e;
      }
      /* Et konfliktsvar her betyr at en annen har endret eller slettet det
         gamle prosjektet; det får stå. Begge finnes, ingenting er tapt. */
    }
    if (gammel) await iRad(() => buffer.slett(gammel.nokkel));
    await iRad(async () => {
      const naa = await buffer.hent(rad.nokkel);
      if (!naa || naa.gammeltNavn !== rad.gammeltNavn) return;
      await buffer.put(Object.assign({}, naa, { gammeltNavn: null, sendt: naa.endret === rad.endret }));
    });
    return { rad, svar };
  }

  const sendNa = navn => iSend(() => send(navn));

  /** Svaret etter en sending, i formen `lagre` og `lagreSomNy` gir det. */
  async function svarEtter(navn, sendt) {
    if (sendt.svar) return svarFor(sendt.rad, sendt.svar);
    const rad = sendt.rad || await buffer.hent(nokkel(navn));
    return svarFor(rad || { navn }, { ok: true, versjon: rad ? rad.versjon : null });
  }

  /** Skriver en usendt rad. Les og skriv i `iRad`, så et svar fra basen ikke kommer imellom. */
  function skrivUsendt(navn, data, endringer) {
    return iRad(async () => {
      const forrige = await buffer.hent(nokkel(navn));
      const rad = Object.assign({
        nokkel: nokkel(navn), bruker: id, navn, endret: tidNa(), data,
        versjon: forrige ? forrige.versjon : null,
        sendt: false,
        konflikt: forrige ? forrige.konflikt || null : null,
        gammeltNavn: forrige ? forrige.gammeltNavn || null : null
      }, endringer);
      await buffer.put(rad);
      return rad;
    });
  }

  /** Slettingen selv. Kalles alltid i `iSend`. */
  async function slettNa(navn) {
    const rad = await buffer.hent(nokkel(navn));
    if (rad && rad.versjon == null) {           // aldri sendt: bare lokalt
      await iRad(() => buffer.slett(rad.nokkel));
      return;
    }
    try {
      let versjon = rad ? rad.versjon : null;
      if (versjon == null) {
        const fra = await base.hent(navn);
        if (!fra) return;
        versjon = fra.versjon;
      }
      const svar = await base.slett(navn, versjon);
      if (svar && !svar.ok && !(svar.konflikt && svar.konflikt.slettet)) {
        const k = svar.konflikt || {};
        const feil = new Error(`«${navn}» er endret${k.endret_av ? ' av ' + k.endret_av : ''} etter at du åpnet det – ikke slettet.`);
        feil.konflikt = k;
        throw feil;
      }
    } catch (e) {
      if (erNett(e)) throw new Error('Sletting krever nett – prøv igjen når nettet er tilbake.');
      throw e;
    }
    if (rad) await iRad(() => buffer.slett(rad.nokkel));
  }

  /* ---------------- grensesnittet ---------------- */

  return {
    /**
     * Basens prosjekter og denne brukerens usendte rader. Uten nett: alle
     * brukerens rader i bufferet, sendt eller ikke, merket `utenNett`.
     */
    async liste() {
      // bufferet leses FØRST: en rad som sendes etterpå, er da ennå usendt her og blir ikke ryddet bort
      const rader = await buffer.alle();
      let fjern = null;
      try { fjern = await base.liste(); }
      catch (e) { if (!erNett(e)) throw e; }
      if (fjern) {
        // sendt og borte fra basen: slettet av en annen
        const levende = new Set(fjern.map(r => r.navn));
        for (const r of rader) {
          if (r.bruker !== id || !r.sendt || levende.has(r.navn)) continue;
          await iRad(async () => {
            const naa = await buffer.hent(r.nokkel);
            if (naa && naa.sendt && naa.versjon === r.versjon) await buffer.slett(r.nokkel);
          });
        }
      }
      return Synk.flettListe(fjern, rader, id);
    },

    /** Usendt lokalt vinner; ellers basen hvis den er nyere; uten nett bufferet. */
    async hent(navn) {
      const rad = await buffer.hent(nokkel(navn));
      if (rad && !rad.sendt) {
        await hentTegninger(rad.data);
        return rad.data;
      }
      let fra;
      try { fra = await base.hent(navn); }
      catch (e) {
        if (!erNett(e)) throw e;
        if (!rad) return null;
        await hentTegninger(rad.data);
        return rad.data;
      }
      if (!fra) {
        // sendt før, men borte fra basen nå: slettet av en annen
        if (rad) await iRad(async () => {
          const naa = await buffer.hent(rad.nokkel);
          if (naa && naa.sendt) await buffer.slett(rad.nokkel);
        });
        return null;
      }
      let data = rad ? rad.data : null;
      if (!rad || fra.versjon !== rad.versjon) {
        data = fra.data;
        await iRad(async () => {
          const naa = await buffer.hent(nokkel(navn));
          if (naa && !naa.sendt) { data = naa.data; return; }   // lagret lokalt i mellomtiden
          await buffer.put({
            nokkel: nokkel(navn), bruker: id, navn, endret: fra.endret, data: fra.data,
            versjon: fra.versjon, sendt: true, konflikt: null, gammeltNavn: null
          });
        });
      }
      await hentTegninger(data);
      return data;
    },

    /**
     * Skriver lokalt først, sender så.
     * @returns {Promise<{navn, endret, data, ok, versjon?, ikkeSendt?: true, konflikt?}>}
     */
    async lagre(navn, data, { gammeltNavn } = {}) {
      const endringer = {};
      let mellomrad = null;
      if (gammeltNavn && gammeltNavn !== navn) {
        endringer.gammeltNavn = gammeltNavn;
        const gammel = await buffer.hent(nokkel(gammeltNavn));
        /* Det gamle navnet kom aldri til basen (byttet to ganger uten nett):
           det er navnet FØR det som skal slettes der, og mellomraden fjernes. */
        if (gammel && !gammel.sendt && gammel.versjon == null) {
          endringer.gammeltNavn = gammel.gammeltNavn || null;
          mellomrad = gammel.nokkel;
        }
        /* Tilbake til navnet basen har (A → B → A uten nett): ikke noe
           navnebytte lenger. Som «gammelt navn» ville A slettet seg selv. */
        if (endringer.gammeltNavn === navn) endringer.gammeltNavn = null;
      }
      await skrivUsendt(navn, data, endringer);
      if (mellomrad) await iRad(() => buffer.slett(mellomrad));
      return svarEtter(navn, await sendNa(navn));
    },

    /**
     * Sletter i basen (mykt) og lokalt. Krever nett. Går i `iSend`, så en
     * sending av samme prosjekt som er i gang, blir ferdig først.
     */
    slett(navn) {
      return iSend(() => slettNa(navn));
    },

    /** Sender denne brukerens usendte rader uten åpen konflikt. */
    async synk() {
      const mine = (await buffer.alle()).filter(r => r.bruker === id && !r.sendt);
      let sendt = 0;
      const konflikter = [], feil = [], slettet = [];
      // `slettet`: konfliktene der prosjektet er slettet av en annen (ikke endret)
      const merk = (navn, k) => {
        konflikter.push(navn);
        if (k && k.slettet) slettet.push({ navn, av: k.slettet_av || null });
      };
      for (const r of mine) {
        if (r.konflikt) { merk(r.navn, r.konflikt); continue; }
        let svar;
        try { ({ svar } = await sendNa(r.navn)); }
        catch (e) {
          const slag = Synk.tolkFeil(e);
          if (slag === 'tilgang' || slag === 'innlogging') throw e;
          /* Én rad basen ikke vil ha (for stor, ugyldig), skal ikke stoppe de
             andre: rekkefølgen er den samme hver gang, så den ville stått først. */
          feil.push({ navn: r.navn, melding: String((e && e.message) || e) });
          continue;
        }
        if (!svar) continue;                       // sendt av en lagring i mellomtiden
        if (svar.ok) sendt++;
        else if (svar.konflikt) merk(r.navn, svar.konflikt);
        else if (svar.ikkeSendt) break;            // uten nett venter resten
      }
      return { sendt, igjen: await this.ikkeSendt(), konflikter, feil, slettet };
    },

    /** Telles i bufferet uten å lese prosjektene når det kan (`antallUsendt`). */
    async ikkeSendt() {
      if (typeof buffer.antallUsendt === 'function') return buffer.antallUsendt(id);
      return (await buffer.alle()).filter(r => r.bruker === id && !r.sendt).length;
    },

    /**
     * Basens versjon inn i bufferet som sendt; den lokale endringen forkastes.
     * I `iSend`: et svar fra en sending som er i gang, skal ikke skrive over det vi henter.
     */
    hentFraBasen(navn) {
      return iSend(async () => {
        const fra = await base.hent(navn);
        if (!fra) return null;
        await iRad(() => buffer.put({
          nokkel: nokkel(navn), bruker: id, navn, endret: fra.endret, data: fra.data,
          versjon: fra.versjon, sendt: true, konflikt: null, gammeltNavn: null
        }));
        await hentTegninger(fra.data);
        return fra.data;
      });
    },

    /**
     * Lagrer som et nytt prosjekt under et ledig navn (`navn`, `navn (2)` …).
     * Navnet selv er ledig når basen ikke har det – også når bufferet har en
     * usendt rad med det: det er «Gjenopprett med mine endringer».
     */
    async lagreSomNy(navn, data) {
      const grunn = String(navn == null ? '' : navn).trim();
      const rader = (await buffer.alle()).filter(r => r.bruker === id);
      let fjern = null;
      try { fjern = new Set((await base.liste()).map(r => r.navn)); }
      catch (e) { if (!erNett(e)) throw e; }
      // uten nett er bufferet det beste bildet av basen
      const kjent = fjern || new Set(rader.map(r => r.navn));
      const usendte = new Set(rader.filter(r => !r.sendt && r.navn !== grunn).map(r => r.navn));
      const nytt = Synk.ledigNavn(grunn, n => kjent.has(n) || usendte.has(n));
      const medNavn = data && typeof data === 'object' ? Object.assign({}, data, { navn: nytt }) : data;
      await skrivUsendt(nytt, medNavn, { versjon: null, konflikt: null, gammeltNavn: null });
      return svarEtter(nytt, await sendNa(nytt));
    },

    /** Konflikten glemmes; raden sendes igjen ved neste lagring eller synk. */
    async glemKonflikt(navn) {
      await iRad(async () => {
        const rad = await buffer.hent(nokkel(navn));
        if (rad && rad.konflikt) await buffer.put(Object.assign({}, rad, { konflikt: null }));
      });
    },

    /**
     * Denne brukerens lokale kopier (tilgangen er fjernet). `bareSendte`: de
     * usendte blir liggende – brukeren har ikke bekreftet at de er i en fil.
     */
    async fjernLokaleKopier({ bareSendte = false } = {}) {
      for (const r of await buffer.alle()) {
        if (r.bruker !== id || (bareSendte && !r.sendt)) continue;
        await iRad(async () => {
          const naa = await buffer.hent(r.nokkel);
          if (naa && (!bareSendte || naa.sendt)) await buffer.slett(r.nokkel);
        });
      }
    },

    /**
     * Første innlogging: de lokale prosjektene opp i basen. Likt innhold hoppes
     * over, samme navn med annet innhold får løpenummer. Kaster hvis basens
     * liste ikke kan hentes – da er ingenting gjort.
     */
    async lastOppAlle(lokale, framdrift) {
      const fjern = await base.liste();
      /* Usendte rader i bufferet er arbeid som ikke er i basen ennå (en ny
         runde etter en feil, med arbeid uten nett imellom): navnene er
         opptatt, ellers ville den lokale fila skrevet over dem. */
      const usendte = (await buffer.alle()).filter(r => r.bruker === id && !r.sendt)
        .map(r => ({ navn: r.navn, innholdsnokkel: null }));
      const liste = lokale || [];
      const medNokkel = [];
      for (const l of liste) medNokkel.push({ navn: l.navn, nokkel: await Synk.innholdsnokkel(l.data) });
      const plan = Synk.planleggOpplasting(medNokkel, fjern.concat(usendte));
      const ut = { lastetOpp: [], fantes: [], kopier: [], feil: [] };
      for (let i = 0; i < plan.length; i++) {
        const p = plan[i];
        if (p.handling === 'hopp') ut.fantes.push(p.navn);
        else {
          const data = liste[i].data;
          const medNavn = data && typeof data === 'object' ? Object.assign({}, data, { navn: p.nyttNavn }) : data;
          try {
            await skrivUsendt(p.nyttNavn, medNavn, {});
            const { svar } = await sendNa(p.nyttNavn);
            if (svar && !svar.ok) ut.feil.push(p.navn);   // konflikt eller uten nett: raden ligger i bufferet
            else {
              ut.lastetOpp.push(p.nyttNavn);
              if (p.handling === 'kopi') ut.kopier.push({ fra: p.navn, til: p.nyttNavn });
            }
          } catch (e) {
            const slag = Synk.tolkFeil(e);
            if (slag === 'tilgang' || slag === 'innlogging') throw e;
            ut.feil.push(p.navn);
          }
        }
        if (framdrift) framdrift(i + 1, plan.length);
      }
      return ut;
    }
  };
}

/**
 * Den lokale kopien i nettleseren: IndexedDB `massekalk-felles`, butikk
 * `prosjekter`, nøkkel `nokkel`. Samme mønster som Tegningslager (åpne,
 * transaksjon, lukk), med tidsgrense som Lager.
 */
const Fellesbuffer = {
  DB: 'massekalk-felles',
  BUTIKK: 'prosjekter',
  /* Indeksen `usendtAv` har bare de usendte radene (feltet settes av `put`),
     så «ikke sendt»-tallet telles uten å lese prosjektene. */
  INDEKS: 'usendtAv',
  VERSJON: 2,
  TIDSGRENSE: 8000,

  _apne() {
    return new Promise((ok, avvis) => {
      if (typeof indexedDB === 'undefined' || !indexedDB) return avvis(new Error('IndexedDB er ikke tilgjengelig'));
      let b;
      try { b = indexedDB.open(this.DB, this.VERSJON); } catch (e) { return avvis(e); }
      const klokke = setTimeout(() => avvis(new Error('Den lokale kopien svarte ikke')), this.TIDSGRENSE);
      const ferdig = f => (...a) => { clearTimeout(klokke); f(...a); };
      b.onupgradeneeded = () => {
        const butikk = b.result.objectStoreNames.contains(this.BUTIKK)
          ? b.transaction.objectStore(this.BUTIKK)
          : b.result.createObjectStore(this.BUTIKK, { keyPath: 'nokkel' });
        if (!butikk.indexNames.contains(this.INDEKS)) {
          butikk.createIndex(this.INDEKS, this.INDEKS);
          // rader fra versjon 1 får feltet, så de telles
          const peker = butikk.openCursor();
          peker.onsuccess = () => {
            const c = peker.result;
            if (!c) return;
            c.update(this._medIndeks(c.value));
            c.continue();
          };
        }
      };
      b.onsuccess = ferdig(() => ok(b.result));
      b.onerror = ferdig(() => avvis(b.error || new Error('Kunne ikke åpne den lokale kopien')));
      b.onblocked = ferdig(() => avvis(new Error('Den lokale kopien er låst av et annet vindu')));
    });
  },

  async _kjor(modus, f) {
    const db = await this._apne();
    try {
      return await new Promise((ok, avvis) => {
        const tx = db.transaction(this.BUTIKK, modus);
        let svar;
        try { svar = f(tx.objectStore(this.BUTIKK)); } catch (e) { return avvis(e); }
        const klokke = setTimeout(() => avvis(new Error('Den lokale kopien svarte ikke')), this.TIDSGRENSE);
        tx.oncomplete = () => { clearTimeout(klokke); ok(svar && 'result' in svar ? svar.result : undefined); };
        tx.onerror = () => { clearTimeout(klokke); avvis(tx.error || new Error('Feil i den lokale kopien')); };
        tx.onabort = () => { clearTimeout(klokke); avvis(tx.error || new Error('Den lokale kopien avbrøt')); };
      });
    } finally {
      db.close();
    }
  },

  /** Raden med `usendtAv` satt (usendt) eller fjernet (sendt). */
  _medIndeks(rad) {
    const r = Object.assign({}, rad);
    if (r.sendt) delete r[this.INDEKS]; else r[this.INDEKS] = r.bruker;
    return r;
  },

  async alle() { return (await this._kjor('readonly', b => b.getAll())) || []; },
  async hent(nokkel) { return (await this._kjor('readonly', b => b.get(nokkel))) || null; },
  async put(rad) { await this._kjor('readwrite', b => b.put(this._medIndeks(rad))); },
  async slett(nokkel) { await this._kjor('readwrite', b => b.delete(nokkel)); },
  /** Antall usendte rader for brukeren, uten å lese dem. */
  async antallUsendt(bruker) {
    return (await this._kjor('readonly', b => b.index(this.INDEKS).count(IDBKeyRange.only(bruker)))) || 0;
  }
};

if (typeof module !== 'undefined') module.exports = { lagFellesprosjekter };
