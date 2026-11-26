'use strict';
/**
 * Tegningen som et bilde i kartet – en siktepinne, ikke grunnlag for noe.
 *
 * `new L.TegningLag(bilde, hjorner, {opasitet})`: `bilde` er `{url, bredde,
 * hoyde}` (bredde og høyde i piksler; et lerret går også), `hjorner` er arkets
 * fire hjørner i grader, [øverst venstre, øverst høyre, nederst høyre, nederst
 * venstre]. Bildet er et <img> med transform-origin 0 0 og en affin matrise
 * regnet fra layer-punktene til tre av hjørnene, så det følger både vridning og
 * målestokk uten å tegnes om. Laget eier ikke url-en; den som laget den,
 * gir den tilbake (`URL.revokeObjectURL`).
 *
 * Laget ligger i egen rute `tegning` (zIndex 350: over bakgrunn og overlegg,
 * under linjer og punkt). Ruta slipper musa gjennom (`pointer-events: none`)
 * så lenge ingen tegning kan dras – ellers ville et bilde over hele kartet
 * stjålet hvert klikk fra verktøyene.
 */
(function () {
  if (typeof L === 'undefined') return;

  function rute(kart) {
    let p = kart.getPane('tegning');
    if (!p) {
      p = kart.createPane('tegning');
      p.style.zIndex = 350;
      p.style.pointerEvents = 'none';
      /* Det hvite i tegningen skal ikke dekke kartet: «multiply» lar det hvite
         forsvinne og strekene bli liggende oppå bakgrunnen. */
      p.style.mixBlendMode = 'multiply';
    }
    return p;
  }

  /** Vinkel mot klokka (y opp) fra midten til punktet, i skjermpunkter. */
  function vinkel(m, p) { return Math.atan2(-(p.y - m.y), p.x - m.x); }

  L.TegningLag = L.Layer.extend({
    initialize(bilde, hjorner, valg) {
      this._bilde = bilde && bilde.getContext
        ? { url: bilde.toDataURL('image/png'), bredde: bilde.width, hoyde: bilde.height }
        : bilde;
      this._hjorner = hjorner;
      this._opasitet = valg && valg.opasitet != null ? valg.opasitet : 0.6;
      this._dra = false;
      this._vedFlytt = null;
      this._vedVri = null;
      this._vedSlutt = null;
    },

    getEvents() {
      return { zoomstart: this._skjul, zoomend: this._oppdater, viewreset: this._oppdater, moveend: this._oppdater };
    },

    onAdd(kart) {
      const p = rute(kart);
      const img = this._img = L.DomUtil.create('img', 'tegningbilde', p);
      img.alt = '';
      img.draggable = false;
      img.src = this._bilde.url;
      img.style.width = this._bilde.bredde + 'px';
      img.style.height = this._bilde.hoyde + 'px';
      const h = this._handtak = L.DomUtil.create('div', 'tegninghandtak', p);
      h.title = 'Dra for å vri tegningen';
      L.DomEvent.disableClickPropagation(img);
      L.DomEvent.disableClickPropagation(h);
      L.DomEvent.on(img, 'pointerdown', this._startDra, this);
      L.DomEvent.on(h, 'pointerdown', this._startVri, this);
      this.settOpasitet(this._opasitet);
      this._settDragbar();
      this._oppdater();
    },

    onRemove() {
      this._slutt();
      L.DomUtil.remove(this._img);
      L.DomUtil.remove(this._handtak);
      this._img = this._handtak = null;
      if (this._map) this._oppdaterRute(this._map.getPane('tegning'));
    },

    settHjorner(h) {
      this._hjorner = h;
      if (this._map) this._oppdater();
      return this;
    },

    settOpasitet(o) {
      this._opasitet = o;
      if (this._img) this._img.style.opacity = String(o);
      return this;
    },

    /**
     * `vedFlytt(dLat, dLon, forste)` får flyttingen siden forrige kall, for hver
     * bevegelse; `forste` er sann ved første bevegelse i et drag.
     * `vedVri(dTheta, forste)` får vridningen i radianer mot klokka fra håndtaket.
     * `vedSlutt()` kalles én gang når et drag som flyttet eller vridde noe, er
     * slutt – der lagres det, ikke for hver bevegelse.
     */
    dragbar(pa, vedFlytt, vedVri, vedSlutt) {
      if (!pa) this._slutt();             // et drag som pågår, avsluttes med de gamle kallene
      this._dra = !!pa;
      this._vedFlytt = pa ? vedFlytt || null : null;
      this._vedVri = pa ? vedVri || null : null;
      this._vedSlutt = pa ? vedSlutt || null : null;
      this._settDragbar();
      return this;
    },

    _settDragbar() {
      if (!this._img) return;
      this._img.style.pointerEvents = this._dra ? 'auto' : 'none';
      this._img.classList.toggle('dragbar', this._dra);
      this._handtak.style.display = this._dra && this._vedVri ? '' : 'none';
      this._oppdaterRute(this._map && this._map.getPane('tegning'));
    },

    /* MENS TEGNINGEN KAN DRAS, LIGGER DEN ØVERST AV LINJENE. Vegen, tomta og
       rørene ligger i overlayPane (z 400) og fanger musa der de går – over
       tegningen ville et trykk på en strek midt i den gått til streken, ikke til
       tegningen. Merkene (z 600) ligger fortsatt over. Ellers: 350, og musa går
       rett gjennom. */
    _oppdaterRute(p) {
      if (!p) return;
      const dra = !!p.querySelector('img.tegningbilde.dragbar');
      p.style.pointerEvents = dra ? 'auto' : 'none';
      p.style.zIndex = dra ? 450 : 350;
    },

    _skjul() {
      if (this._img) this._img.style.visibility = 'hidden';
      if (this._handtak) this._handtak.style.visibility = 'hidden';
    },

    _punkter() {
      return this._hjorner.map(c => this._map.latLngToLayerPoint([c.lat, c.lon]));
    },

    _oppdater() {
      if (!this._map || !this._img) return;
      const p = this._punkter();
      const w = this._bilde.bredde, h = this._bilde.hoyde;
      const a = (p[1].x - p[0].x) / w, b = (p[1].y - p[0].y) / w;
      const c = (p[3].x - p[0].x) / h, d = (p[3].y - p[0].y) / h;
      this._img.style.transform = `matrix(${a},${b},${c},${d},${p[0].x},${p[0].y})`;
      this._img.style.visibility = '';
      // håndtaket: 24 px utenfor midten av øverste kant
      const m = p.reduce((s, q) => s.add(q), L.point(0, 0)).divideBy(4);
      const topp = p[0].add(p[1]).divideBy(2);
      const ut = topp.subtract(m), l = Math.hypot(ut.x, ut.y) || 1;
      L.DomUtil.setPosition(this._handtak, topp.add(ut.multiplyBy(24 / l)).round());
      this._handtak.style.visibility = '';
    },

    _startDra(e) {
      if (!this._dra || e.button) return;
      L.DomEvent.preventDefault(e);
      L.DomEvent.stopPropagation(e);
      this._sist = this._map.mouseEventToLatLng(e);
      this._start(e, 'flytt');
    },

    _startVri(e) {
      if (!this._dra || !this._vedVri || e.button) return;
      L.DomEvent.preventDefault(e);
      L.DomEvent.stopPropagation(e);
      this._midt = this._punkter().reduce((s, q) => s.add(q), L.point(0, 0)).divideBy(4);
      this._sistVinkel = vinkel(this._midt, this._map.mouseEventToLayerPoint(e));
      this._start(e, 'vri');
    },

    _start(e, hva) {
      this._slutt();
      this._hva = hva;
      this._forste = true;
      this._flyttet = false;
      this._pekerId = e.pointerId;
      /* Pekeren fanges, så slippet (og klikket etter det) går til det man tok
         tak i. Håndtaket går i en bue pekeren ikke følger, og uten fangsten
         landet klikket på kartet – i «Tegn senterlinje» ble det et punkt. */
      try { if (e.target && e.target.setPointerCapture) e.target.setPointerCapture(e.pointerId); } catch (err) { /* syntetisk peker */ }
      this._kartDro = this._map.dragging && this._map.dragging.enabled();
      if (this._kartDro) this._map.dragging.disable();
      this._flyttFn = ev => this._flytt(ev);
      this._sluttFn = ev => { if (ev.pointerId === this._pekerId) this._slutt(true); };
      document.addEventListener('pointermove', this._flyttFn);
      document.addEventListener('pointerup', this._sluttFn);
      document.addEventListener('pointercancel', this._sluttFn);
      if (this._img) this._img.classList.add('drar');
    },

    _flytt(e) {
      if (!this._map || e.pointerId !== this._pekerId) return;
      this._flyttet = true;
      if (this._hva === 'flytt') {
        const ll = this._map.mouseEventToLatLng(e);
        const dLat = ll.lat - this._sist.lat, dLon = ll.lng - this._sist.lng;
        this._sist = ll;
        if (this._vedFlytt) this._vedFlytt(dLat, dLon, this._forste);
      } else if (this._hva === 'vri') {
        const v = vinkel(this._midt, this._map.mouseEventToLayerPoint(e));
        let d = v - this._sistVinkel;
        if (d > Math.PI) d -= 2 * Math.PI;
        if (d < -Math.PI) d += 2 * Math.PI;
        this._sistVinkel = v;
        if (this._vedVri) this._vedVri(d, this._forste);
      }
      this._forste = false;
    },

    /**
     * `slipp`: pekeren ble sluppet. Flyttet draget noe, er klikket nettleseren
     * sender etter slippet ikke et klikk i kartet. Det stoppes før Leaflet ser
     * det (fangstfasen på window), også når det havner på kartet og ikke på det
     * som ble fanget. Flyttet draget noe, får `vedSlutt` vite det – også når
     * draget avbrytes (A slås av midt i det).
     */
    _slutt(slipp) {
      if (!this._hva) return;
      this._hva = null;
      const flyttet = this._flyttet;
      this._flyttet = false;
      if (slipp && flyttet) {
        // bare klikket som hører til dette slippet: et nytt trykk eller 400 ms gjør slutt på det
        const fjern = () => {
          window.removeEventListener('click', stopp, true);
          window.removeEventListener('pointerdown', fjern, true);
          clearTimeout(tid);
        };
        const stopp = ev => { ev.stopPropagation(); ev.preventDefault(); fjern(); };
        window.addEventListener('click', stopp, true);
        window.addEventListener('pointerdown', fjern, true);
        const tid = setTimeout(fjern, 400);
      }
      document.removeEventListener('pointermove', this._flyttFn);
      document.removeEventListener('pointerup', this._sluttFn);
      document.removeEventListener('pointercancel', this._sluttFn);
      if (this._kartDro && this._map && this._map.dragging) this._map.dragging.enable();
      this._kartDro = false;
      if (this._img) this._img.classList.remove('drar');
      if (flyttet && this._vedSlutt) this._vedSlutt();
    }
  });
})();
