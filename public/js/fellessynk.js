'use strict';
/**
 * Rene hjelpere for den felles prosjektbasen: ingen nett, ingen lagring.
 * Brukes av Fellesprosjekter (lokal kopi og sending) og av Supabase-adapteret.
 */
const Fellessynk = {
  /** Kanonisk JSON: objektnøkler sortert rekursivt, lister i rekkefølge. */
  _kanonisk(v) {
    if (Array.isArray(v)) return '[' + v.map(x => this._kanonisk(x)).join(',') + ']';
    if (v && typeof v === 'object') {
      return '{' + Object.keys(v).sort()
        .filter(k => v[k] !== undefined)
        .map(k => JSON.stringify(k) + ':' + this._kanonisk(v[k])).join(',') + '}';
    }
    const s = JSON.stringify(v);
    return s === undefined ? 'null' : s;
  },

  /** SHA-256 (hex) av innholdet, uten `navn` og `_tegningsfiler`. */
  async innholdsnokkel(data) {
    const { navn, _tegningsfiler, ...resten } = data || {};
    const bytes = new TextEncoder().encode(this._kanonisk(resten));
    const hash = await globalThis.crypto.subtle.digest('SHA-256', bytes);
    return [...new Uint8Array(hash)].map(b => b.toString(16).padStart(2, '0')).join('');
  },

  /** Samme løpenummerregel som Lager.importer: «grunn», «grunn (2)», «grunn (3)» … */
  ledigNavn(grunn, finnes) {
    const g = String(grunn == null ? '' : grunn).trim() || 'Uten navn';
    let navn = g, n = 2;
    while (finnes(navn)) navn = `${g} (${n++})`;
    return navn;
  },

  /**
   * Hva som skjer med hvert lokale prosjekt ved opplasting til tom/ny base:
   * 'hopp' (samme innhold finnes alt), 'ny' (navnet er ledig) eller 'kopi' (nytt navn).
   */
  planleggOpplasting(lokale, fjern) {
    const harNokkel = k => k != null && k !== '';
    const nokler = new Set((fjern || []).map(r => r.innholdsnokkel).filter(harNokkel));
    const brukt = new Set((fjern || []).map(r => r.navn));
    return (lokale || []).map(l => {
      if (harNokkel(l.nokkel) && nokler.has(l.nokkel)) return { navn: l.navn, handling: 'hopp', nyttNavn: l.navn };
      if (!brukt.has(l.navn)) {
        brukt.add(l.navn);
        return { navn: l.navn, handling: 'ny', nyttNavn: l.navn };
      }
      const nytt = this.ledigNavn(l.navn, n => brukt.has(n));
      brukt.add(nytt);
      return { navn: l.navn, handling: 'kopi', nyttNavn: nytt };
    });
  },

  /**
   * Basens rader og denne brukerens usendte bufferrader i én liste, nyest først.
   * Usendt vinner på samme navn. `storrelse` er som Lager.liste (lengden på
   * JSON-en); basens rader har ikke data her, så de får 0.
   *
   * `fjern === null` betyr uten nett (basens liste kunne ikke hentes): da er
   * den lokale kopien alt vi har, og ALLE denne brukerens rader er med – også
   * de som alt er sendt, så gårsdagens prosjekter kan åpnes ute i felten. Hver
   * rad og lista selv får `utenNett: true`.
   */
  flettListe(fjern, buffer, bruker) {
    const utenNett = fjern === null;
    const samlet = new Map();
    for (const r of fjern || []) {
      if (!r || !r.navn) continue;
      samlet.set(r.navn, {
        navn: r.navn, endret: r.endret, endretAv: r.endret_av,
        ikkeSendt: false, konflikt: false, storrelse: 0
      });
    }
    for (const b of buffer || []) {
      if (!b || !b.navn || b.bruker !== bruker || (b.sendt && !utenNett)) continue;
      const rad = {
        navn: b.navn, endret: b.endret, endretAv: b.sendt ? null : b.bruker,
        ikkeSendt: !b.sendt, konflikt: !!b.konflikt,
        storrelse: JSON.stringify(b.data || {}).length
      };
      if (utenNett) rad.utenNett = true;
      samlet.set(b.navn, rad);
    }
    const liste = [...samlet.values()]
      .sort((a, b) => String(b.endret).localeCompare(String(a.endret)));
    if (utenNett) liste.utenNett = true;
    return liste;
  },

  /** 'nett' | 'tilgang' | 'innlogging' | 'annet' */
  tolkFeil(e) {
    if (!e) return 'annet';
    const melding = String(e.message || '');
    if (e.code === '42501' || /krever tilgang/i.test(melding)) return 'tilgang';
    const status = Number(e.status != null ? e.status : e.statusCode);
    if (status === 401 || /invalid jwt|jwt expired|refresh[ _]token/i.test(melding)
        || /^PGRST30\d$/.test(String(e.code || '')) || String(e.code || '').startsWith('refresh_token')) return 'innlogging';
    // instanceof TypeError fanger også våre egne programmeringsfeil
    if (e.name === 'AbortError' || e instanceof TypeError || /failed to fetch|load failed|fetch failed|networkerror/i.test(melding)) return 'nett';
    if (e.status != null || e.statusCode != null) {
      if (status === 0 || status >= 500) return 'nett';
    }
    return 'annet';
  }
};

if (typeof module !== 'undefined') module.exports = Fellessynk;
