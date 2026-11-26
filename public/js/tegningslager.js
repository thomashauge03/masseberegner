'use strict';
/**
 * Lagring av PDF-bytene til tegningene.
 *
 * Prosjektet lagres som JSON ofte (autolagring), så bytene kan ikke ligge i
 * `App.P`. De ligger i en egen IndexedDB, `massekalk-tegninger`, og
 * `P.tegninger` har bare opplysningene om hver tegning.
 *
 * I prosjektfilen (eksport) ligger bytene som base64 under `_tegningsfiler`.
 */
const Tegningslager = {
  DB: 'massekalk-tegninger',
  BUTIKK: 'filer',

  tilgjengelig() {
    try { return typeof indexedDB !== 'undefined' && !!indexedDB; } catch (e) { return false; }
  },

  _apne() {
    return new Promise((ok, avvis) => {
      if (!this.tilgjengelig()) return avvis(new Error('IndexedDB er ikke tilgjengelig'));
      let b;
      try { b = indexedDB.open(this.DB, 1); } catch (e) { return avvis(e); }
      b.onupgradeneeded = () => {
        if (!b.result.objectStoreNames.contains(this.BUTIKK)) {
          b.result.createObjectStore(this.BUTIKK, { keyPath: 'id' });
        }
      };
      b.onsuccess = () => ok(b.result);
      b.onerror = () => avvis(b.error || new Error('Kunne ikke åpne tegningslageret'));
      b.onblocked = () => avvis(new Error('Tegningslageret er blokkert'));
    });
  },

  async _kjor(modus, f) {
    const db = await this._apne();
    try {
      return await new Promise((ok, avvis) => {
        const tx = db.transaction(this.BUTIKK, modus);
        let svar;
        try { svar = f(tx.objectStore(this.BUTIKK)); } catch (e) { return avvis(e); }
        tx.oncomplete = () => ok(svar && 'result' in svar ? svar.result : undefined);
        tx.onerror = () => avvis(tx.error || new Error('Feil i tegningslageret'));
        tx.onabort = () => avvis(tx.error || new Error('Tegningslageret avbrøt'));
      });
    } finally {
      db.close();
    }
  },

  /** @param {string} id  @param {Uint8Array} bytes */
  async lagre(id, bytes) {
    const kopi = new Uint8Array(bytes); // egen kopi: kalleren kan gjenbruke bufferen
    // `lagret`: oppryddingen (TegningUI.ryddLager) lar ferske filer stå
    await this._kjor('readwrite', b => b.put({ id: String(id), bytes: kopi, lagret: Date.now() }));
  },

  /** `[{id, lagret}]` for alle filene (lagret er null for filer fra før tidsstempelet fantes). */
  async oversikt() {
    const ut = [];
    await this._kjor('readonly', b => {
      const c = b.openCursor();
      c.onsuccess = () => {
        const k = c.result;
        if (!k) return;
        const v = k.value || {};
        ut.push({ id: String(v.id != null ? v.id : k.key), lagret: typeof v.lagret === 'number' ? v.lagret : null });
        k.continue();
      };
    });
    return ut;
  },

  /** @returns {Promise<Uint8Array|null>} */
  async hent(id) {
    const r = await this._kjor('readonly', b => b.get(String(id)));
    if (!r || !r.bytes) return null;
    return r.bytes instanceof Uint8Array ? r.bytes : new Uint8Array(r.bytes);
  },

  async slett(id) {
    await this._kjor('readwrite', b => b.delete(String(id)));
  },

  /**
   * Sletter fila bare hvis den fortsatt har tidsstempelet `lagret` (null = uten
   * tidsstempel) og ikke er nyere enn `grense`. Leser og sletter i SAMME
   * transaksjon, så en `lagre` som kommer imellom, ikke kan slettes.
   * @returns {Promise<boolean>} true hvis fila ble slettet
   */
  async slettHvisUendret(id, lagret, grense) {
    let slettet = false;
    await this._kjor('readwrite', b => {
      const g = b.get(String(id));
      g.onsuccess = () => {
        const v = g.result;
        if (!v) return;
        const na = typeof v.lagret === 'number' ? v.lagret : null;
        if (na !== (lagret == null ? null : lagret) || na > grense) return;
        b.delete(String(id));
        slettet = true;
      };
    });
    return slettet;
  },

  _tilBase64(bytes) {
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
      s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }
    return btoa(s);
  },

  _fraBase64(t) {
    const s = atob(t);
    const b = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
    return b;
  },

  /**
   * En kopi av prosjektet med bytene til tegningene som base64 under
   * `_tegningsfiler`. Prosjekter uten tegninger, og tegninger som ikke finnes
   * i lageret, gir ingen oppføring. Uten IndexedDB kommer bare metadataene med.
   */
  async leggVed(prosjekt) {
    const tegninger = prosjekt && Array.isArray(prosjekt.tegninger) ? prosjekt.tegninger : [];
    if (!tegninger.length || !this.tilgjengelig()) return prosjekt;
    const filer = {};
    for (const t of tegninger) {
      try {
        const b = await this.hent(t.id);
        if (b) filer[t.id] = this._tilBase64(b);
      } catch (e) { /* en fil som ikke lot seg hente, stopper ikke eksporten */ }
    }
    return Object.assign({}, prosjekt, { _tegningsfiler: filer });
  },

  /** Lagrer bytene fra `_tegningsfiler` og fjerner feltet fra prosjektet. */
  async taUt(prosjekt) {
    if (!prosjekt || !prosjekt._tegningsfiler) return prosjekt;
    const filer = prosjekt._tegningsfiler;
    delete prosjekt._tegningsfiler;
    if (!this.tilgjengelig()) return prosjekt;
    for (const id of Object.keys(filer)) {
      try { await this.lagre(id, this._fraBase64(filer[id])); } catch (e) { /* metadata beholdes */ }
    }
    return prosjekt;
  }
};

if (typeof module !== 'undefined') module.exports = Tegningslager;
