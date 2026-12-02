'use strict';
/**
 * Fellesprosjekter (public/js/fellesprosjekter.js): lokal kopi, sending,
 * konflikt og opplasting mot en falsk fellesbase i minnet.
 *
 *   node test/fellesprosjekterprove.js
 *
 * Alt her er oppdiktet.
 */
const { lagFellesprosjekter } = require('../public/js/fellesprosjekter.js');

let feil = 0, ok = 0;
function paastand(navn, sant, detalj) {
  if (sant) { ok++; console.log(`  ok   ${navn}`); }
  else { feil++; console.log(`  FEIL ${navn}${detalj ? '  ' + detalj : ''}`); }
}
const klon = v => (v === undefined ? v : JSON.parse(JSON.stringify(v)));

/* ---------------- falsk fellesbase ----------------
   Samme regler som lagre_prosjekt / slett_prosjekt i
   supabase/migrations/0001_fellesbase.sql. `lager` er tabellen og bøtta;
   hver bruker får sin egen visning med eget nett og egen tilgang. */

function lagFalskLager() {
  return { rader: [], tegninger: new Map(), kall: [] };
}

function lagFalskBase(lager, epost) {
  const levende = navn => lager.rader.find(r => r.navn === navn && !r.slettet) || null;
  const sistSlettet = navn => lager.rader
    .filter(r => r.navn === navn && r.slettet)
    .sort((a, b) => String(b.slettet).localeCompare(String(a.slettet)))[0] || null;
  const konflikt = (lev, slettet) => {
    const r = lev || slettet || {};
    return { ok: false, konflikt: {
      versjon: r.versjon != null ? r.versjon : null,
      endret: r.endret || null,
      endret_av: r.endret_av || null,
      slettet: slettet ? slettet.slettet : null,
      slettet_av: slettet ? slettet.slettet_av : null
    } };
  };
  const svarOk = r => ({ ok: true, versjon: r.versjon, endret: r.endret, endret_av: r.endret_av });
  let klokke = 0;
  const na = () => new Date(Date.UTC(2026, 11, 1, 10, 0, 0) + (++klokke) * 1000 + lager.rader.length * 60000).toISOString();

  const b = {
    nede: false,
    tilgang: true,
    /** Settes av en prøve som vil holde et lagre-kall igjen midt i sendingen. */
    forLagre: null,
    _sjekk() {
      if (b.nede) throw new TypeError('Failed to fetch');
      if (!b.tilgang) throw { code: '42501', message: 'Krever tilgang' };
    },
    async liste() {
      b._sjekk();
      return lager.rader.filter(r => !r.slettet).map(r => ({
        navn: r.navn, versjon: r.versjon, endret: r.endret, endret_av: r.endret_av, innholdsnokkel: r.innholdsnokkel
      }));
    },
    async hent(navn) {
      b._sjekk();
      const r = levende(navn);
      return r ? { data: klon(r.data), versjon: r.versjon, endret: r.endret, endret_av: r.endret_av } : null;
    },
    async lagre(navn, data, forventet, nokkel) {
      b._sjekk();
      lager.kall.push({ hva: 'lagre', epost, navn, forventet });
      if (b.forLagre) await b.forLagre();
      const lev = levende(navn);
      if (forventet == null) {
        if (lev) return konflikt(lev, null);
        const tidligere = lager.rader.filter(r => r.navn === navn).map(r => r.versjon);
        const ny = {
          navn, data: klon(data), versjon: tidligere.length ? Math.max(...tidligere) + 1 : 1,
          innholdsnokkel: nokkel, endret: na(), endret_av: epost, slettet: null, slettet_av: null
        };
        lager.rader.push(ny);
        return svarOk(ny);
      }
      if (lev) {
        if (lev.versjon !== forventet) return konflikt(lev, null);
        Object.assign(lev, { data: klon(data), versjon: lev.versjon + 1, endret: na(), endret_av: epost, innholdsnokkel: nokkel });
        return svarOk(lev);
      }
      return konflikt(null, sistSlettet(navn));
    },
    async slett(navn, forventet) {
      b._sjekk();
      lager.kall.push({ hva: 'slett', epost, navn, forventet });
      const lev = levende(navn);
      if (!lev) return konflikt(null, sistSlettet(navn));
      if (forventet == null || lev.versjon !== forventet) return konflikt(lev, null);
      Object.assign(lev, { slettet: na(), slettet_av: epost });
      return svarOk(lev);
    },
    async lastOppTegning(id, bytes) {
      b._sjekk();
      lager.kall.push({ hva: 'lastOppTegning', epost, id });
      if (lager.tegninger.has(id)) throw { statusCode: '409', error: 'Duplicate', message: 'The resource already exists' };
      lager.tegninger.set(id, new Uint8Array(bytes));
    },
    async hentTegning(id) {
      b._sjekk();
      const t = lager.tegninger.get(id);
      return t ? new Uint8Array(t) : null;
    }
  };
  return b;
}

/** Buffer i et Map, med kopier inn og ut som IndexedDB (structuredClone, som IndexedDB selv). */
function lagMapBuffer() {
  const m = new Map();
  const kopi = v => (v === undefined ? v : structuredClone(v));
  return {
    m,
    async alle() { return [...m.values()].map(kopi); },
    async hent(nokkel) { return m.has(nokkel) ? kopi(m.get(nokkel)) : null; },
    async put(rad) { m.set(rad.nokkel, kopi(rad)); },
    async slett(nokkel) { m.delete(nokkel); }
  };
}

function lagMapTegningslager() {
  const m = new Map();
  return {
    m,
    async hent(id) { return m.has(String(id)) ? new Uint8Array(m.get(String(id))) : null; },
    async lagre(id, bytes) { m.set(String(id), new Uint8Array(bytes)); }
  };
}

const OLA = { id: 'ola-id', epost: 'ola@hm.no' };
const KARI = { id: 'kari-id', epost: 'kari@hm.no' };

/** Én felles base, og Ola og Kari på hver sin maskin. */
function oppsett() {
  const lager = lagFalskLager();
  const olaBase = lagFalskBase(lager, OLA.epost);
  const kariBase = lagFalskBase(lager, KARI.epost);
  const olaBuffer = lagMapBuffer();
  const kariBuffer = lagMapBuffer();
  const olaTegninger = lagMapTegningslager();
  const kariTegninger = lagMapTegningslager();
  const ola = lagFellesprosjekter({ base: olaBase, buffer: olaBuffer, bruker: OLA, tegningslager: olaTegninger });
  const kari = lagFellesprosjekter({ base: kariBase, buffer: kariBuffer, bruker: KARI, tegningslager: kariTegninger });
  const levende = navn => lager.rader.find(r => r.navn === navn && !r.slettet) || null;
  return { lager, olaBase, kariBase, olaBuffer, kariBuffer, olaTegninger, kariTegninger, ola, kari, levende };
}

const rad = (buffer, bruker, navn) => buffer.m.get(bruker.id + '\u0000' + navn) || null;
const prosjekt = (navn, x) => ({ navn, anlegg: [{ x }] });

async function kaster(f) {
  try { await f(); return null; } catch (e) { return e || 'kastet'; }
}

(async () => {
  {
    const s = oppsett();
    const svar = await s.ola.lagre('Prøvevegen', prosjekt('Prøvevegen', 1));
    const r = rad(s.olaBuffer, OLA, 'Prøvevegen');
    paastand('lagre nytt gir versjon 1 og sendt',
      !svar.ikkeSendt && !svar.konflikt && svar.navn === 'Prøvevegen'
      && s.levende('Prøvevegen').versjon === 1 && s.levende('Prøvevegen').endret_av === 'ola@hm.no'
      && r && r.sendt === true && r.versjon === 1 && r.konflikt === null,
      JSON.stringify({ svar, r }));
  }

  {
    const s = oppsett();
    s.olaBase.nede = true;
    const svar = await s.ola.lagre('Prøvevegen', prosjekt('Prøvevegen', 1));
    const r = rad(s.olaBuffer, OLA, 'Prøvevegen');
    paastand('uten nett: lagret i bufferet, ikkeSendt',
      svar.ikkeSendt === true && r && r.sendt === false && r.data.anlegg[0].x === 1
      && (await s.ola.ikkeSendt()) === 1 && !s.levende('Prøvevegen'),
      JSON.stringify({ svar, r }));

    s.olaBase.nede = false;
    const synk = await s.ola.synk();
    paastand('synk sender når nettet er tilbake',
      synk.sendt === 1 && synk.igjen === 0 && synk.konflikter.length === 0
      && s.levende('Prøvevegen') && s.levende('Prøvevegen').versjon === 1
      && rad(s.olaBuffer, OLA, 'Prøvevegen').sendt === true
      && (await s.ola.ikkeSendt()) === 0,
      JSON.stringify(synk));
  }

  {
    const s = oppsett();
    await s.ola.lagre('Prøvevegen', prosjekt('Prøvevegen', 1));
    await s.kari.hent('Prøvevegen');
    await s.kari.lagre('Prøvevegen', prosjekt('Prøvevegen', 'kari'));           // basen: versjon 2
    const svar = await s.ola.lagre('Prøvevegen', prosjekt('Prøvevegen', 'ola')); // bygger på 1
    const r = rad(s.olaBuffer, OLA, 'Prøvevegen');
    paastand('konflikt skriver ikke over',
      svar.konflikt && svar.konflikt.endret_av === 'kari@hm.no' && svar.konflikt.versjon === 2
      && s.levende('Prøvevegen').data.anlegg[0].x === 'kari' && s.levende('Prøvevegen').versjon === 2
      && r.sendt === false && r.konflikt && r.konflikt.endret_av === 'kari@hm.no' && r.data.anlegg[0].x === 'ola',
      JSON.stringify({ svar, r }));

    const forKall = s.lager.kall.length;
    const synk = await s.ola.synk();
    paastand('synk hopper over rader med åpen konflikt',
      synk.sendt === 0 && synk.igjen === 1 && synk.konflikter.includes('Prøvevegen')
      && s.lager.kall.length === forKall && s.levende('Prøvevegen').data.anlegg[0].x === 'kari'
      && synk.slettet.length === 0,
      JSON.stringify(synk));

    const hentet = await s.ola.hentFraBasen('Prøvevegen');
    const r2 = rad(s.olaBuffer, OLA, 'Prøvevegen');
    paastand('hentFraBasen løser konflikten',
      hentet && hentet.anlegg[0].x === 'kari'
      && r2.sendt === true && r2.konflikt === null && r2.versjon === 2 && r2.data.anlegg[0].x === 'kari'
      && (await s.ola.ikkeSendt()) === 0,
      JSON.stringify(r2));

    const ny = await s.ola.lagreSomNy('Prøvevegen', prosjekt('Prøvevegen', 'ola'));
    paastand('lagreSomNy gir (2)',
      ny.navn === 'Prøvevegen (2)' && ny.ok === true && ny.versjon === 1
      && s.levende('Prøvevegen (2)') && s.levende('Prøvevegen (2)').data.anlegg[0].x === 'ola'
      && s.levende('Prøvevegen (2)').data.navn === 'Prøvevegen (2)'
      && s.levende('Prøvevegen').data.anlegg[0].x === 'kari'
      && rad(s.olaBuffer, OLA, 'Prøvevegen (2)').sendt === true,
      JSON.stringify(ny));
  }

  {
    const s = oppsett();
    await s.ola.lagre('Prøvevegen', prosjekt('Prøvevegen', 1));
    await s.kari.hent('Prøvevegen');
    await s.kari.slett('Prøvevegen');
    const svar = await s.ola.lagre('Prøvevegen', prosjekt('Prøvevegen', 2));
    paastand('lagre mot slettet prosjekt gir konflikt med slettet_av',
      svar.konflikt && svar.konflikt.slettet_av === 'kari@hm.no' && svar.konflikt.slettet
      && !s.levende('Prøvevegen'),
      JSON.stringify(svar));
    const synkSlettet = await s.ola.synk();
    paastand('synk sier hvem som slettet, når konflikten er en sletting',
      synkSlettet.konflikter.includes('Prøvevegen')
      && synkSlettet.slettet.length === 1 && synkSlettet.slettet[0].navn === 'Prøvevegen'
      && synkSlettet.slettet[0].av === 'kari@hm.no', JSON.stringify(synkSlettet));

    // «Gjenopprett med mine endringer»: glemKonflikt + lagreSomNy under samme navn
    await s.ola.glemKonflikt('Prøvevegen');
    const r = rad(s.olaBuffer, OLA, 'Prøvevegen');
    const gjen = await s.ola.lagreSomNy('Prøvevegen', prosjekt('Prøvevegen', 2));
    paastand('glemKonflikt og lagreSomNy gjenoppretter under samme navn',
      r.konflikt === null && gjen.navn === 'Prøvevegen' && gjen.ok === true && gjen.versjon === 2
      && s.levende('Prøvevegen').data.anlegg[0].x === 2,
      JSON.stringify(gjen));
  }

  {
    const s = oppsett();
    await s.ola.lagre('Vegen', prosjekt('Vegen', 1));
    const svar = await s.ola.lagre('Vegen 2', prosjekt('Vegen 2', 1), { gammeltNavn: 'Vegen' });
    const levendeNavn = s.lager.rader.filter(r => !r.slettet).map(r => r.navn);
    paastand('navnebytte sletter det gamle navnet i basen',
      !svar.ikkeSendt && !svar.konflikt
      && levendeNavn.length === 1 && levendeNavn[0] === 'Vegen 2'
      && s.lager.rader.find(r => r.navn === 'Vegen').slettet_av === 'ola@hm.no'
      && !rad(s.olaBuffer, OLA, 'Vegen') && rad(s.olaBuffer, OLA, 'Vegen 2').sendt === true
      && rad(s.olaBuffer, OLA, 'Vegen 2').gammeltNavn === null,
      JSON.stringify(levendeNavn));
  }

  {
    const s = oppsett();
    await s.ola.lagre('Vegen', prosjekt('Vegen', 1));
    s.olaBase.nede = true;
    await s.ola.lagre('Vegen 2', prosjekt('Vegen 2', 1), { gammeltNavn: 'Vegen' });
    await s.ola.lagre('Vegen 3', prosjekt('Vegen 3', 1), { gammeltNavn: 'Vegen 2' });
    const mellom = rad(s.olaBuffer, OLA, 'Vegen 3');
    s.olaBase.nede = false;
    const synk = await s.ola.synk();
    const levendeNavn = s.lager.rader.filter(r => !r.slettet).map(r => r.navn);
    paastand('to navnebytter uten nett gir ett prosjekt etter synk',
      mellom.gammeltNavn === 'Vegen' && !rad(s.olaBuffer, OLA, 'Vegen 2')
      && synk.sendt === 1 && levendeNavn.join() === 'Vegen 3' && !rad(s.olaBuffer, OLA, 'Vegen'),
      JSON.stringify({ synk, levendeNavn, buffer: [...s.olaBuffer.m.keys()] }));
  }

  for (const veien of [['A', 'B', 'A'], ['A', 'B', 'C', 'A']]) {
    const s = oppsett();
    await s.ola.lagre('A', prosjekt('A', 1));
    s.olaBase.nede = true;
    for (let i = 1; i < veien.length; i++) {
      await s.ola.lagre(veien[i], prosjekt(veien[i], 'endret'), { gammeltNavn: veien[i - 1] });
    }
    s.olaBase.nede = false;
    const synk = await s.ola.synk();
    const r = rad(s.olaBuffer, OLA, 'A');
    const levendeNavn = s.lager.rader.filter(x => !x.slettet).map(x => x.navn);
    paastand(`navnebytte tilbake til samme navn uten nett sletter ingenting (${veien.join('→')})`,
      levendeNavn.join() === 'A' && s.levende('A').data.anlegg[0].x === 'endret' && s.levende('A').versjon === 2
      && !s.lager.kall.some(k => k.hva === 'slett')
      && r && r.sendt === true && r.gammeltNavn === null && synk.sendt === 1 && s.olaBuffer.m.size === 1,
      JSON.stringify({ synk, levendeNavn, r, buffer: [...s.olaBuffer.m.keys()] }));
  }

  {
    const s = oppsett();
    s.olaBase.nede = true;
    await s.ola.lagre('Stor', prosjekt('Stor', 1));
    await s.ola.lagre('Liten', prosjekt('Liten', 1));
    s.olaBase.nede = false;
    const vanlig = s.olaBase.lagre;
    s.olaBase.lagre = async (navn, ...resten) => {
      s.olaBase._sjekk();
      if (navn === 'Stor') throw { status: 413, message: 'Payload too large' };
      return vanlig(navn, ...resten);
    };
    const synk = await s.ola.synk().catch(e => ({ kastet: e }));
    paastand('én rad som feiler stopper ikke de andre',
      !synk.kastet && synk.sendt === 1 && synk.igjen === 1 && s.levende('Liten')
      && synk.feil.length === 1 && synk.feil[0].navn === 'Stor' && /too large/.test(synk.feil[0].melding)
      && rad(s.olaBuffer, OLA, 'Stor').sendt === false,
      JSON.stringify(synk));
    s.olaBase.tilgang = false;
    const e = await kaster(() => s.ola.synk());
    paastand('synk kaster fortsatt når tilgangen er fjernet', e && e.code === '42501', JSON.stringify(e));
  }

  /** Holder neste base.lagre igjen; gir `inne` (kallet er i gang) og `slipp`. */
  const hold = base => {
    let slipp, inne;
    const holdt = new Promise(r => { slipp = r; });
    const erInne = new Promise(r => { inne = r; });
    base.forLagre = async () => { base.forLagre = null; inne(); await holdt; };
    return { erInne, slipp: () => slipp() };
  };

  {
    // «Hent deres versjon» mens en autolagring står og venter på basen
    const s = oppsett();
    await s.ola.lagre('Prøvevegen', prosjekt('Prøvevegen', 1));
    await s.kari.hent('Prøvevegen');
    await s.kari.lagre('Prøvevegen', prosjekt('Prøvevegen', 'kari'));
    const h = hold(s.olaBase);
    const lagreP = s.ola.lagre('Prøvevegen', prosjekt('Prøvevegen', 'ola'));
    await h.erInne;
    const hentP = s.ola.hentFraBasen('Prøvevegen');
    await new Promise(r => setTimeout(r, 5));
    h.slipp();
    const [svar, hentet] = await Promise.all([lagreP, hentP]);
    const r = rad(s.olaBuffer, OLA, 'Prøvevegen');
    paastand('hentFraBasen venter på en sending som er i gang',
      svar.konflikt && hentet.anlegg[0].x === 'kari'
      && r.sendt === true && r.konflikt === null && r.versjon === 2 && r.data.anlegg[0].x === 'kari',
      JSON.stringify({ svar, r }));
  }

  {
    // Sletting mens en autolagring står og venter på basen
    const s = oppsett();
    await s.ola.lagre('Prøvevegen', prosjekt('Prøvevegen', 1));
    const h = hold(s.olaBase);
    const lagreP = s.ola.lagre('Prøvevegen', prosjekt('Prøvevegen', 2));
    await h.erInne;
    const slettP = s.ola.slett('Prøvevegen').then(() => null, e => e);
    await new Promise(r => setTimeout(r, 5));
    h.slipp();
    const [svar, slettFeil] = await Promise.all([lagreP, slettP]);
    paastand('slett venter på en sending som er i gang',
      !svar.konflikt && !slettFeil && !s.levende('Prøvevegen') && !rad(s.olaBuffer, OLA, 'Prøvevegen')
      && s.lager.rader[0].versjon === 2,
      JSON.stringify({ svar, slettFeil: slettFeil && slettFeil.message, rader: s.lager.rader }));
  }

  {
    const s = oppsett();
    await s.olaBuffer.put({
      nokkel: KARI.id + '\u0000' + 'Karis veg', bruker: KARI.id, navn: 'Karis veg', endret: '2026-12-01T09:00:00.000Z',
      data: prosjekt('Karis veg', 1), versjon: null, sendt: false, konflikt: null, gammeltNavn: null
    });
    const synk = await s.ola.synk();
    paastand('en annen brukers usendte rad sendes ikke',
      synk.sendt === 0 && synk.igjen === 0 && s.lager.rader.length === 0 && s.lager.kall.length === 0
      && (await s.ola.ikkeSendt()) === 0
      && !(await s.ola.liste()).some(p => p.navn === 'Karis veg'),
      JSON.stringify(synk));
    await s.ola.lagre('Olas sendte', prosjekt('Olas sendte', 1));
    s.olaBase.nede = true;
    await s.ola.lagre('Olas usendte', prosjekt('Olas usendte', 1));
    s.olaBase.nede = false;
    await s.ola.fjernLokaleKopier({ bareSendte: true });
    paastand('fjernLokaleKopier med bareSendte lar de usendte ligge',
      !rad(s.olaBuffer, OLA, 'Olas sendte') && rad(s.olaBuffer, OLA, 'Olas usendte')
      && rad(s.olaBuffer, OLA, 'Olas usendte').sendt === false && rad(s.olaBuffer, KARI, 'Karis veg'));
    await s.ola.fjernLokaleKopier();
    paastand('fjernLokaleKopier tar bare denne brukerens rader',
      s.olaBuffer.m.size === 1 && rad(s.olaBuffer, KARI, 'Karis veg'));
  }

  {
    const s = oppsett();
    await s.ola.lagre('Sendt veg', prosjekt('Sendt veg', 1));
    s.olaBase.nede = true;
    await s.ola.lagre('Usendt veg', prosjekt('Usendt veg', 1));
    // en annen brukers rad i samme buffer hører ikke med
    await s.olaBuffer.put({
      nokkel: KARI.id + '\u0000' + 'Karis veg', bruker: KARI.id, navn: 'Karis veg', endret: '2026-12-01T09:00:00.000Z',
      data: prosjekt('Karis veg', 1), versjon: 1, sendt: true, konflikt: null, gammeltNavn: null
    });
    const liste = await s.ola.liste();
    const sendt = liste.find(p => p.navn === 'Sendt veg');
    const usendt = liste.find(p => p.navn === 'Usendt veg');
    paastand('liste uten nett viser hele bufferet til brukeren, sendt og usendt, merket uten nett',
      liste.length === 2 && usendt && usendt.ikkeSendt === true && usendt.utenNett === true
      && sendt && sendt.ikkeSendt === false && sendt.utenNett === true && liste.utenNett === true,
      JSON.stringify(liste));
    paastand('det sendte prosjektet kan åpnes uten nett',
      JSON.stringify(await s.ola.hent('Sendt veg')) === JSON.stringify(prosjekt('Sendt veg', 1)));
    s.olaBase.nede = false;
    const paa = await s.ola.liste();
    paastand('liste med nett fletter basen og usendte',
      paa.map(p => p.navn).sort().join('|') === 'Sendt veg|Usendt veg'
      && paa.find(p => p.navn === 'Sendt veg').endretAv === 'ola@hm.no'
      && !paa.some(p => p.utenNett) && !paa.utenNett,
      JSON.stringify(paa));
  }

  {
    const s = oppsett();
    await s.ola.lagre('Prøvevegen', prosjekt('Prøvevegen', 1));
    await s.kari.hent('Prøvevegen');
    await s.kari.slett('Prøvevegen');
    const liste = await s.ola.liste();
    paastand('slettet av en annen forsvinner fra lista og bufferet',
      !liste.some(p => p.navn === 'Prøvevegen') && !rad(s.olaBuffer, OLA, 'Prøvevegen')
      && !rad(s.kariBuffer, KARI, 'Prøvevegen'),
      JSON.stringify(liste));
  }

  {
    const s = oppsett();
    await s.ola.lagre('Prøvevegen', prosjekt('Prøvevegen', 1));
    s.olaBase.nede = true;
    const e = await kaster(() => s.ola.slett('Prøvevegen'));
    paastand('slett uten nett kaster og beholder alt',
      e && /nett/i.test(e.message) && rad(s.olaBuffer, OLA, 'Prøvevegen') && s.levende('Prøvevegen'),
      String(e && e.message));
    s.olaBase.nede = false;
    await s.ola.slett('Prøvevegen');
    paastand('slett er myk i basen og fjerner bufferraden',
      !s.levende('Prøvevegen') && s.lager.rader[0].slettet_av === 'ola@hm.no'
      && !rad(s.olaBuffer, OLA, 'Prøvevegen'));
  }

  {
    const s = oppsett();
    const bytes = new Uint8Array([37, 80, 68, 70, 1, 2, 3]);
    s.olaTegninger.m.set('t1', bytes);
    const data = prosjekt('Prøvevegen', 1);
    data.tegninger = [{ id: 't1', navn: 'Plan' }];
    const svar = await s.ola.lagre('Prøvevegen', data);
    paastand('tegningen lastes opp når prosjektet sendes',
      !svar.ikkeSendt && s.lager.tegninger.has('t1'));
    const hentet = await s.kari.hent('Prøvevegen');
    const lokal = s.kariTegninger.m.get('t1');
    paastand('hent laster ned tegning som mangler lokalt',
      hentet && hentet.tegninger[0].id === 't1' && lokal && lokal.length === bytes.length && lokal[3] === 70);
  }

  {
    const s = oppsett();
    s.lager.tegninger.set('t9', new Uint8Array([1]));
    s.olaTegninger.m.set('t9', new Uint8Array([1]));
    const data = prosjekt('Prøvevegen', 1);
    data.tegninger = [{ id: 't9' }];
    const svar = await s.ola.lagre('Prøvevegen', data);
    paastand('tegning som finnes fra før er ikke en feil',
      !svar.ikkeSendt && !svar.konflikt && rad(s.olaBuffer, OLA, 'Prøvevegen').sendt === true
      && s.lager.kall.some(k => k.hva === 'lastOppTegning' && k.id === 't9'),
      JSON.stringify(svar));
  }

  {
    const s = oppsett();
    s.olaTegninger.m.set('t2', new Uint8Array([5]));
    s.olaBase.nede = true;
    const data = prosjekt('Prøvevegen', 1);
    data.tegninger = [{ id: 't2' }];
    const svar = await s.ola.lagre('Prøvevegen', data);
    paastand('tegning uten nett gjør raden usendt',
      svar.ikkeSendt === true && rad(s.olaBuffer, OLA, 'Prøvevegen').sendt === false);
  }

  {
    const s = oppsett();
    await s.kari.lagre('Vegen', prosjekt('Vegen', 'kari'));
    const framdrift = [];
    const svar = await s.ola.lastOppAlle([
      { navn: 'Vegen', data: prosjekt('Vegen', 'ola') },
      { navn: 'Bakken', data: prosjekt('Bakken', 1) }
    ], (i, n) => framdrift.push([i, n]));
    paastand('import får løpenummer mot basens navn',
      svar.kopier.length === 1 && svar.kopier[0].fra === 'Vegen' && svar.kopier[0].til === 'Vegen (2)'
      && svar.lastetOpp.includes('Vegen (2)') && svar.lastetOpp.includes('Bakken') && svar.feil.length === 0
      && s.levende('Vegen').data.anlegg[0].x === 'kari'
      && s.levende('Vegen (2)').data.anlegg[0].x === 'ola' && s.levende('Vegen (2)').data.navn === 'Vegen (2)',
      JSON.stringify(svar));
  }

  {
    const s = oppsett();
    await s.kari.lagre('Ydestad demo', { navn: 'Ydestad demo', anlegg: [{ x: 'demo' }] });
    const framdrift = [];
    const svar = await s.ola.lastOppAlle([
      { navn: 'Demo', data: { navn: 'Demo', anlegg: [{ x: 'demo' }] } },
      { navn: 'Bakken', data: prosjekt('Bakken', 1) },
      { navn: 'Haugen', data: prosjekt('Haugen', 1) }
    ], (i, n) => framdrift.push([i, n]));
    paastand('lastOppAlle hopper over likt innhold',
      svar.fantes.length === 1 && svar.fantes[0] === 'Demo' && svar.lastetOpp.length === 2
      && !s.levende('Demo') && s.lager.rader.filter(r => !r.slettet).length === 3,
      JSON.stringify(svar));
    paastand('framdrift kalles n ganger',
      framdrift.length === 3 && framdrift[2][0] === 3 && framdrift.every(f => f[1] === 3),
      JSON.stringify(framdrift));
  }

  {
    // Opplastingen kjøres igjen etter en feil, og Ola har jobbet uten nett i mellomtiden
    const s = oppsett();
    s.olaBase.nede = true;
    await s.ola.lagre('Bakken', prosjekt('Bakken', 'usendt arbeid'));
    s.olaBase.nede = false;
    const svar = await s.ola.lastOppAlle([{ navn: 'Bakken', data: prosjekt('Bakken', 'gammel lokal') }]);
    const r = rad(s.olaBuffer, OLA, 'Bakken');
    paastand('lastOppAlle skriver ikke over en usendt rad med samme navn',
      r.data.anlegg[0].x === 'usendt arbeid' && svar.kopier.length === 1 && svar.kopier[0].til === 'Bakken (2)',
      JSON.stringify({ svar, r }));
  }

  {
    const s = oppsett();
    s.olaBase.nede = true;
    const svar = await s.ola.lastOppAlle([{ navn: 'Bakken', data: prosjekt('Bakken', 1) }]).catch(e => e);
    paastand('lastOppAlle uten nett kaster (ingenting er gjort)', svar instanceof TypeError, String(svar));
  }

  {
    const s = oppsett();
    s.olaBase.tilgang = false;
    const e = await kaster(() => s.ola.lagre('Prøvevegen', prosjekt('Prøvevegen', 1)));
    const r = rad(s.olaBuffer, OLA, 'Prøvevegen');
    paastand('tilgang fjernet kastes, ikke ikkeSendt',
      e && e.code === '42501' && r && r.sendt === false && r.data.anlegg[0].x === 1,
      JSON.stringify(e));
  }

  {
    const s = oppsett();
    await s.ola.lagre('Prøvevegen', prosjekt('Prøvevegen', 1));
    await s.kari.hent('Prøvevegen');
    await s.kari.lagre('Prøvevegen', prosjekt('Prøvevegen', 'kari'));
    const hentet = await s.ola.hent('Prøvevegen');
    paastand('hent gir basens nyere versjon når bufferet er sendt',
      hentet.anlegg[0].x === 'kari' && rad(s.olaBuffer, OLA, 'Prøvevegen').versjon === 2);

    s.olaBase.nede = true;
    await s.ola.lagre('Prøvevegen', prosjekt('Prøvevegen', 'ola uten nett'));
    s.olaBase.nede = false;
    await s.kari.lagre('Prøvevegen', prosjekt('Prøvevegen', 'kari igjen'));
    const usendt = await s.ola.hent('Prøvevegen');
    paastand('hent gir den usendte bufferraden selv om basen er nyere',
      usendt.anlegg[0].x === 'ola uten nett');

    s.olaBase.nede = true;
    paastand('hent uten nett gir bufferet', (await s.ola.hent('Prøvevegen')).anlegg[0].x === 'ola uten nett');
    paastand('hent av ukjent navn gir null', (await s.ola.hent('Finnes ikke')) === null);
  }

  {
    // Autolagring mens synk sender samme rad: den nye endringen skal ikke forsvinne
    const s = oppsett();
    await s.ola.lagre('Prøvevegen', prosjekt('Prøvevegen', 1));
    s.olaBase.nede = true;
    await s.ola.lagre('Prøvevegen', prosjekt('Prøvevegen', 'A1'));
    s.olaBase.nede = false;
    let slipp;
    const holdt = new Promise(r => { slipp = r; });
    let inne;
    const erInne = new Promise(r => { inne = r; });
    s.olaBase.forLagre = async () => { s.olaBase.forLagre = null; inne(); await holdt; };
    const synkP = s.ola.synk();
    await erInne;
    const lagreP = s.ola.lagre('Prøvevegen', prosjekt('Prøvevegen', 'A2'));
    await new Promise(r => setTimeout(r, 5));
    slipp();
    const [synk, svar] = await Promise.all([synkP, lagreP]);
    const r = rad(s.olaBuffer, OLA, 'Prøvevegen');
    paastand('lagre mens synk sender mister ikke den nye endringen',
      !svar.konflikt && !svar.ikkeSendt && synk.konflikter.length === 0
      && s.levende('Prøvevegen').data.anlegg[0].x === 'A2' && s.levende('Prøvevegen').versjon === 3
      && r.sendt === true && r.versjon === 3 && r.data.anlegg[0].x === 'A2',
      JSON.stringify({ synk, svar, r, base: s.levende('Prøvevegen') }));
  }

  console.log(`\n${ok} ok, ${feil} feil`);
  process.exit(feil ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
