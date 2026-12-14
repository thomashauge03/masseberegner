'use strict';
/** Kartdelen: bakgrunnskart, tegning av senterlinje og observasjonspunkt. */

/**
 * Bakgrunnene og overleggene som ET REGISTER, ikke som kall spredt i init.
 *
 * Grunnen er en felle som var innebygd i den gamle koden: bytteren fjernet det
 * gamle laget FØR den slo opp det nye. En knapp med en verdi som ikke fantes i
 * ordboka kastet da på `undefined.addTo` etter at bakgrunnen alt var borte, og
 * `gjeldendeBakgrunn` sto igjen ugyldig – så NESTE bytte kastet allerede på
 * `removeLayer(undefined)`. Kartet ble aldri friskt igjen uten å laste siden på
 * nytt. Nå bygges både knappene og lagene fra det samme registeret, så de to kan
 * ikke drive fra hverandre i det hele tatt.
 *
 * FLYFOTO – HVA SOM FINNES OG HVA SOM IKKE GJØR DET
 * Norge i bilder er stengt for oss. Kartverkets åpne WMTS-cache har bare topo,
 * toporaster, topograatone og sjokartraster – null ortofoto. `wms.nib` svarer
 * med BAAT-autentiseringsfeil, `tilecache.norgeibilder.no` med «Token
 * Required», og gamle `opencache.statkart.no` svarer ikke i det hele tatt. Det
 * som står igjen uten nøkkel er Esri World Imagery, og det er brukt her til det
 * ene Esri uttrykkelig gir rett til: å tegne omriss oppå bildet. Derfor tre
 * betingelser som er bygd inn nedenfor og ikke kan skrus av: attribusjonen står
 * alltid, flisene når aldri et canvas eller en fil, og bildet er
 * orienteringsgrunnlag – ikke målegrunnlag. Kilden oppgir 5 m horisontal
 * nøyaktighet, så man plasserer en tomt etter det, men måler ikke på det.
 */
const KARTLAG = {
  /* HVOR LANGT INN MAN KAN ZOOME. Et rør måles på centimeteren, og på zoom 21
     er en skjermpiksel fire–fem centimeter her til lands – for grovt til å
     legge et stikk på riktig side av en muffe. 23 er omkring én centimeter.
     Bakgrunnene strekkes forbi sitt siste ekte nivå (maxNativeZoom); det som
     er tegnet – rør, punkt, veg – er vektor og forblir skarpt. ALLE lagene
     skal ha denne som maxZoom: et lag med lavere slutter å hente fliser og
     blir borte nettopp der man har zoomet inn for å se nøye. */
  maksZoom: 23,
  bakgrunner: [
    { navn: 'topo', tekst: 'Kart', tittel: 'Kartverkets topografiske kart', kv: 'topo' },
    { navn: 'toporaster', tekst: 'Turkart', tittel: 'Turkart (raster)', kv: 'toporaster' },
    { navn: 'graatone', tekst: 'Gråtone', tittel: 'Dempet gråtonekart – tegningen kommer tydelig fram', kv: 'topograatone' },
    {
      navn: 'flyfoto', tekst: 'Flyfoto', tittel: 'Flyfoto – for å se hva som står der i dag',
      url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      /* maxNativeZoom er IKKE en finjustering her. Fra zoom 19 og oppover svarer
         tjenesten `200 image/jpeg` med en grå rute der det står «Map data not
         yet available» – 2 521 byte, samme bilde over hele distrikts-Norge.
         Leaflet ser ingen feil og viser den. Uten grensen ville man zoomet inn
         for å plassere et hjørne og fått grå skjerm med sin egen tegning
         svevende oppå. maxZoom (KARTLAG.maksZoom) gjør at Leaflet strekker
         zoom 18-flisen i stedet; tegningen er vektor og forblir skarp. */
      maksEkte: 18,
      attribusjon: 'Flyfoto © Esri, Vantor, Microsoft, Earthstar Geographics',
      /* crossOrigin settes bevisst IKKE på denne. Tjenestens egen metadata sier
         `exportTilesAllowed: false`, og et canvas som aldri kan lese pikslene
         kan heller ikke komme til å legge dem i en PDF eller en fil. */
      moerkt: true
    }
  ],
  overlegg: [
    {
      navn: 'skygge', tekst: 'Terrengskygge', standard: true, zIndex: 200,
      tittel: 'Skyggerelieff av laserdataene – viser terrengformene',
      arcgis: 'las_dtm_somlos', opacity: 0.45,
      /* Halv styrke om noen slår den på oppå et flyfoto. */
      opacityFoto: 0.25,
      /* AV AV SEG SJØL PÅ FLYFOTO.
         Skyggen finnes for å lese terrengformer ut av et flatt kart. Et foto
         viser bakken i seg selv, og skyggen oppå gjør to ting galt: den legger
         et grønngrått slør over bildet, og – verre – tjenesten strekker
         kontrasten PER FLIS, så over et foto ser man rutene som lysere og
         mørkere firkanter. Det ser ut som en feil i programmet. Slår man den på
         igjen mens fotoet står, blir den stående. */
      avPaaFoto: true
    },
    {
      navn: 'matrikkel', tekst: 'Eiendomsgrenser', standard: false, zIndex: 400,
      tittel: 'Eiendomsgrenser og teiger fra matrikkelen',
      wms: 'https://wms.geonorge.no/skwms1/wms.matrikkelkart',
      /* Begge lag må bes om samtidig: grensene kommer på vanlig arbeidszoom,
         mens teigene med matrikkelnummer først slår inn lenger inn. */
      lag: 'eiendomsgrense,teig', opacity: 0.85, attribusjon: '© Kartverket (matrikkel)',
      /* RØDE GRENSER. Tjenesten tegner dem i sin egen mørke farge, og en WMS
         leverer et ferdig bilde – man kan ikke be om en annen. Fargen settes
         derfor i stilarket, på flisene. */
      klasse: 'kartlag-matrikkel'
    },
    {
      navn: 'vegnavn', tekst: 'Vegnavn', standard: true, zIndex: 500, kunFoto: true,
      tittel: 'Vegnavn og skiltnummer – topokartet har dem innebygd',
      wms: 'https://wms.geonorge.no/skwms1/wms.vegnett2',
      /* Bare navnene, ikke veglinjene. De fargede linjene konkurrerer med
         brukerens egen vegtegning og gjør bildet uleselig. */
      lag: 'vegnavn,vegnavn_nr', opacity: 1, attribusjon: '© Kartverket (vegnett)'
    },
    {
      navn: 'losmasse', tekst: 'Løsmasser', standard: false, zIndex: 300,
      tittel: 'Løsmassekart fra NGU',
      wms: 'https://geo.ngu.no/mapserver/LosmasserWMS2',
      lag: 'Losmasse_flate', opacity: 0.45, attribusjon: '© NGU'
    }
  ]
};

const Kart = {
  kart: null,
  lag: {},
  ipMarkorer: [],
  fjellMarkorer: [],
  plassMarkorer: [],
  modus: 'rediger',
  app: null,

  /* ---------------- bakgrunn og overlegg ---------------- */

  /** Lagene, laget én gang fra registeret. Ingen av dem er lagt på kartet ennå. */
  byggLag() {
    this.bakgrunner = {};
    for (const b of KARTLAG.bakgrunner) {
      const url = b.kv
        ? `https://cache.kartverket.no/v1/wmts/1.0.0/${b.kv}/default/webmercator/{z}/{y}/{x}.png`
        : b.url;
      const o = {
        maxZoom: KARTLAG.maksZoom,
        maxNativeZoom: b.maksEkte || 18,
        zIndex: 100,
        attribution: b.attribusjon || '© Kartverket'
      };
      /* crossOrigin må settes FØR src for at nettleseren skal gjøre en
         CORS-henting i det hele tatt – serverens header alene hjelper ikke.
         Uten den blir et canvas som tegner flisen «tainted», og toDataURL
         kaster. Den står derfor på alt vi selv har lov til å ta bilde av, og
         bevisst ikke på flyfotoet. */
      if (!b.moerkt) o.crossOrigin = 'anonymous';
      this.bakgrunner[b.navn] = L.tileLayer(url, o);
    }

    this.overlegg = {};
    for (const v of KARTLAG.overlegg) {
      let lag;
      if (v.arcgis) {
        /* Laserdataene har én meter mellom punktene. Zoom 20 er alt under en
           desimeter per piksel – finere fliser viser ikke mer, de er bare
           flere forespørsler. Lenger inn strekkes 20-flisen. */
        lag = L.tileLayer.arcgisBilde(v.arcgis, { opacity: v.opacity, zIndex: v.zIndex,
          maxZoom: KARTLAG.maksZoom, maxNativeZoom: 20 });
      } else {
        /* maxZoom MÅ SETTES.
           Leaflets standard for et flislag er 18, og kartet går til 21 fordi
           bakgrunnene ber om det. Fra zoom 19 sluttet Leaflet derfor å be om
           fliser til overleggene, og eiendomsgrensene forsvant nettopp der man
           trenger dem mest – når man zoomer helt inn for å legge et hjørne
           nøyaktig på en grense.
           En WMS er ikke en flispyramide: den tegner på forespørsel i den
           målestokken man ber om. Å be om zoom 21 gir altså SKARPERE grenser,
           ikke oppblåste. Lenger inn enn 21 strekkes flisen: grensene er ikke
           målt nøyere enn det, og hver zoom til ganger antallet forespørsler. */
        lag = L.tileLayer.wms(v.wms, {
          layers: v.lag, format: 'image/png', transparent: true,
          opacity: v.opacity, zIndex: v.zIndex, maxZoom: KARTLAG.maksZoom, maxNativeZoom: 21,
          attribution: v.attribusjon, crossOrigin: 'anonymous',
          /* Klassen lar stilarket farge laget. Se `.kartlag-matrikkel` i
             app.css: eiendomsgrensene kommer som et ferdig bilde fra
             Kartverket, i deres egen farge, og kan ikke bes om i en annen. */
          className: v.klasse || ''
        });
      }
      this.overlegg[v.navn] = lag;
    }
    // gamle navn, så ingenting utenfor denne fila trenger å vite om omskrivingen
    this.skygge = this.overlegg.skygge;
    this.losmasse = this.overlegg.losmasse;
  },

  /** Det brukeren valgte sist, validert mot registeret. */
  lagreteValg() {
    const fallback = { bakgrunn: 'topo' };
    for (const v of KARTLAG.overlegg) fallback[v.navn] = !!v.standard;
    try {
      const raa = localStorage.getItem('massekalk.kartvalg');
      if (!raa) return fallback;
      const j = JSON.parse(raa);
      /* Valideres mot registeret, ikke bare mot at det er et objekt. Er et lag
         fjernet eller omdøpt siden sist, ville en lagret nøkkel ellers gitt
         nøyaktig den døde tilstanden hele denne omskrivingen skal hindre. */
      const ut = Object.assign({}, fallback);
      if (this.bakgrunner && this.bakgrunner[j.bakgrunn]) ut.bakgrunn = j.bakgrunn;
      for (const v of KARTLAG.overlegg) if (typeof j[v.navn] === 'boolean') ut[v.navn] = j[v.navn];
      return ut;
    } catch (e) { return fallback; }
  },

  lagreValg() {
    try {
      const v = { v: 1, bakgrunn: this.gjeldendeBakgrunn };
      for (const o of KARTLAG.overlegg) v[o.navn] = this.kart.hasLayer(this.overlegg[o.navn]);
      localStorage.setItem('massekalk.kartvalg', JSON.stringify(v));
    } catch (e) { /* privat modus eller fullt lager: valget huskes bare ikke */ }
  },

  /** Knappene og avkryssingsboksene, bygd fra det samme registeret som lagene. */
  byggKartvalg() {
    const rad = document.getElementById('bakgrunnsvalg');
    const boks = document.getElementById('overleggsvalg');
    if (!rad || !boks) return;
    const valg = this.lagreteValg();

    rad.innerHTML = '';
    for (const b of KARTLAG.bakgrunner) {
      const k = document.createElement('button');
      k.className = 'kartknapp';
      k.dataset.bakgrunn = b.navn;
      k.textContent = b.tekst;
      k.title = b.tittel;
      k.setAttribute('role', 'radio');
      k.onclick = () => this.settBakgrunn(b.navn);
      rad.appendChild(k);
    }

    boks.innerHTML = '';
    for (const v of KARTLAG.overlegg) {
      const l = document.createElement('label');
      l.className = 'kartbrikke';
      l.dataset.overlegg = v.navn;
      l.title = v.tittel;
      const i = document.createElement('input');
      i.type = 'checkbox';
      i.id = 'vis_' + v.navn;
      i.checked = !!valg[v.navn];
      i.onchange = () => {
        // brukeren har tatt over dette laget: da skal vi ikke slå det på igjen selv
        if (this._avAvOss) delete this._avAvOss[v.navn];
        /* Rører han bryteren mens fotoet står, er det et svar på nettopp det
           spørsmålet, og det huskes. */
        if (this.erMoerk(this.gjeldendeBakgrunn)) {
          this._paaFoto = this._paaFoto || {};
          this._paaFoto[v.navn] = i.checked;
        }
        this.settOverlegg(v.navn, i.checked);
        this.lagreValg();
      };
      l.appendChild(i);
      l.appendChild(document.createTextNode(' ' + v.tekst));
      boks.appendChild(l);
      this.settOverlegg(v.navn, i.checked, true);
    }
  },

  /**
   * Lagvelgeren åpner og lukker seg.
   *
   * Den ligger oppå kartet, så den MÅ lukke seg selv – ellers står den i veien
   * for nettopp det man skulle se på. Lukkes ved klikk utenfor, ved Escape, og
   * når man har valgt en bakgrunn (da er man ferdig). Overleggene lukker den
   * ikke: der skrur folk gjerne på to ting etter hverandre.
   */
  koblLagvelger() {
    const knapp = document.getElementById('kartlagknapp');
    const panel = document.getElementById('kartlagpanel');
    if (!knapp || !panel) return;
    const sett = pa => {
      panel.classList.toggle('skjult', !pa);
      knapp.setAttribute('aria-expanded', pa ? 'true' : 'false');
    };
    knapp.onclick = e => { e.stopPropagation(); sett(panel.classList.contains('skjult')); };
    document.addEventListener('click', e => {
      if (!panel.classList.contains('skjult') && !panel.contains(e.target) && e.target !== knapp) sett(false);
    });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') sett(false); });
    this._lukkLagvelger = () => sett(false);
  },

  /** Navnet på knappen skal si hva som vises nå, uten å åpne noe. */
  visLagnavn() {
    const e = document.getElementById('kartlagnavn');
    if (!e) return;
    const b = KARTLAG.bakgrunner.find(x => x.navn === this.gjeldendeBakgrunn);
    const paa = KARTLAG.overlegg.filter(v => this.overlegg[v.navn] && this.kart.hasLayer(this.overlegg[v.navn])).length;
    e.textContent = (b ? b.tekst : 'Kart') + (paa ? ' +' + paa : '');
  },

  settOverlegg(navn, pa, stille) {
    const lag = this.overlegg[navn];
    if (!lag) return;
    if (pa) { lag.addTo(this.kart); lag.setZIndex((KARTLAG.overlegg.find(v => v.navn === navn) || {}).zIndex || 200); }
    else if (this.kart.hasLayer(lag)) this.kart.removeLayer(lag);
    if (!stille) { this.lagreValg(); this.visLagnavn(); }
  },

  /**
   * Bytter bakgrunn.
   *
   * SLÅ OPP FØRST, FJERN ETTERPÅ. Den gamle rekkefølgen – fjern, så slå opp –
   * gjorde at en ukjent nøkkel etterlot kartet uten bakgrunn OG med en ugyldig
   * `gjeldendeBakgrunn`, slik at også neste bytte kastet. Det finnes ingen vei
   * tilbake fra det uten å laste siden på nytt.
   */
  settBakgrunn(navn, forste) {
    const nytt = this.bakgrunner[navn];
    if (!nytt) return;                          // ukjent navn: la alt stå som det står
    if (!forste && this.gjeldendeBakgrunn === navn) return;
    const gammelt = this.bakgrunner[this.gjeldendeBakgrunn];
    nytt.addTo(this.kart);
    nytt.setZIndex(100);
    if (gammelt && gammelt !== nytt && this.kart.hasLayer(gammelt)) this.kart.removeLayer(gammelt);
    this.gjeldendeBakgrunn = navn;

    document.querySelectorAll('#bakgrunnsvalg .kartknapp').forEach(k => {
      const pa = k.dataset.bakgrunn === navn;
      k.classList.toggle('aktiv', pa);
      k.setAttribute('aria-checked', pa ? 'true' : 'false');
    });
    this.settKontrast(navn);
    if (!forste && this._lukkLagvelger) this._lukkLagvelger();
    /* Vegnavn hører til flyfotoet. Topokartet har navnene innebygd, og to sett
       navn oppå hverandre er verre enn ingen. */
    const foto = this.erMoerk(navn);
    for (const v of KARTLAG.overlegg) {
      const l = document.querySelector(`#overleggsvalg [data-overlegg="${v.navn}"]`);
      const i = document.getElementById('vis_' + v.navn);
      if (v.kunFoto) {
        if (l) l.classList.toggle('skjult', !foto);
        this.settOverlegg(v.navn, foto && i && i.checked, true);
      }
      if (v.opacityFoto != null && this.overlegg[v.navn]) {
        this.overlegg[v.navn].setOpacity(foto ? v.opacityFoto : v.opacity);
      }
      /* Slås av når fotoet kommer, og PÅ IGJEN når kartet kommer tilbake – men
         bare så lenge brukeren ikke har sagt noe selv. Rører han bryteren MENS
         fotoet står, har han uttalt seg om nettopp dette tilfellet, og da
         gjelder det fra da av. Uten det siste ble valget hans overstyrt igjen
         ved neste bakgrunnsbytte, og bryteren så ut til å ha sitt eget liv. */
      if (v.avPaaFoto && i) {
        const vil = this._paaFoto ? this._paaFoto[v.navn] : undefined;
        if (foto) {
          if (vil !== undefined) i.checked = vil;
          else if (i.checked) {
            this._avAvOss = this._avAvOss || {};
            this._avAvOss[v.navn] = true;
            i.checked = false;
          }
        } else if (this._avAvOss && this._avAvOss[v.navn]) {
          i.checked = true;
          delete this._avAvOss[v.navn];
        }
        this.settOverlegg(v.navn, i.checked, true);
      }
    }
    this.visLagnavn();
    if (!forste) this.lagreValg();
  },

  erMoerk(navn) {
    const b = KARTLAG.bakgrunner.find(x => x.navn === navn);
    return !!(b && b.moerkt);
  },

  /**
   * Tegningen må kunne ses mot bakgrunnen den ligger på.
   *
   * Streken og tomta er stilt for et hvitt topokart. Verre er haloen under
   * senterlinjen: den er SVART, og forsvinner mot skog og asfalt akkurat som
   * linjen selv gjør. Ett sted skal vite om dette, og det er her.
   */
  settKontrast(navn) {
    const foto = this.erMoerk(navn);
    if (this.lag.linjeSkygge) {
      this.lag.linjeSkygge.setStyle(foto
        ? { color: '#ffffff', opacity: 0.85, weight: 7 }
        : { color: '#0b0b0c', opacity: 0.55, weight: 6 });
    }
    if (this.lag.linje) this.lag.linje.setStyle({ weight: foto ? 4 : 3 });
    // fotoet under trenger mindre fyll for at tomta skal leses som en flate
    if (this.lag.tomt) this.lag.tomt.setStyle({ fillOpacity: foto ? 0.10 : 0.18 });
  },

  init(app) {
    this.app = app;
    const kart = L.map('kart', { zoomControl: true, doubleClickZoom: false, maxZoom: KARTLAG.maksZoom }).setView([58.48, 7.21], 13); // Eiken
    this.kart = kart;

    this.byggLag();

    /* Senterlinjen far svart omriss under den lyse streken. Uten det
       forsvinner den i lyse partier av kartet. */
    this.lag.linjeSkygge = L.polyline([], { color: '#0b0b0c', weight: 6, opacity: .55 }).addTo(kart);
    this.lag.linje = L.polyline([], { color: Farger.veg, weight: 3 }).addTo(kart);
    this.lag.hjelpelinje = L.polyline([], { color: Farger.veg, weight: 1, dashArray: '4 4', opacity: .5 }).addTo(kart);
    this.lag.venstreFot = L.polyline([], { color: Farger.skjaering, weight: 1.8, opacity: .95 }).addTo(kart);
    this.lag.hoyreFot = L.polyline([], { color: Farger.skjaering, weight: 1.8, opacity: .95 }).addTo(kart);
    /* Tomta. Fyllet er halvgjennomsiktig sa terrengskyggen under fortsatt
       synes - det er den man leser tomta ut fra nar man velger hvor den skal
       ligge. Hjørnene er en egen gruppe, sa de kan tegnes om for seg nar man
       drar i ett av dem uten a bygge hele laget pa nytt. */
    this.lag.tomt = L.polygon([], {
      color: Farger.veg, weight: 2.5, fillColor: Farger.veg, fillOpacity: 0.18
    }).addTo(kart);
    this.lag.tomtHjelp = L.polyline([], {
      color: Farger.veg, weight: 1.5, dashArray: '5 5', opacity: 0.7
    }).addTo(kart);
    this.lag.tomtHjorner = L.layerGroup().addTo(kart);
    this.lag.vegkant = L.layerGroup().addTo(kart);
    // stikkrennene: merket i krysset og streken fra ende til ende – se tegnStikkrenner
    this.lag.stikkrenner = L.layerGroup().addTo(kart);
    this.lag.stasjoner = L.layerGroup().addTo(kart);
    this.lag.markorPos = L.layerGroup().addTo(kart);
    /* MÅLESTREKENE.
       Et eget lag, over alt annet: de er en skisse man sikter med, ikke en del
       av prosjektet. De regnes ikke inn i noe, de lagres ikke, og de forsvinner
       når man tømmer dem. Nettopp derfor er de nyttige – man kan strekke en
       strek tvers over kartet for å se hvor langt det er til bekken uten å
       røre en eneste linje som betyr noe. */
    this.lag.maal = L.layerGroup().addTo(kart);
    // stikkpunktene man setter selv – se settStikkpunkt
    this.lag.stikk = L.layerGroup().addTo(kart);

    this.byggKartvalg();
    this.koblLagvelger();
    this.settBakgrunn(this.lagreteValg().bakgrunn, true);

    // Kartet lages før panelene har fatt endelig størrelse
    setTimeout(() => kart.invalidateSize(), 60);
    new ResizeObserver(() => kart.invalidateSize()).observe(document.getElementById('kart'));

    /* Et klikk pa selve linjen i Rediger setter inn et knekkpunkt der. Har man
       glemt en sving, eller vil ha mer sving pa et strekk som alt er tegnet,
       er det denne veien.

       Bare i Rediger. Mens man tegner skal punktet alltid pa enden - ellers
       havner et klikk som tilfeldigvis ligger nær et tidligere strekk midt i
       rekken, og linjen gar i sikksakk. */
    /* SKYGGELINJA ER EN DEL AV LINJA. Den ligger under, tre piksler bredere på
       hver side, og et klikk der traff skyggen – ingenting skjedde, og halve
       klikkflaten var borte. Begge får samme lytter. */
    const settInn = e => {
      if (this.modus !== 'rediger') return;
      L.DomEvent.stop(e);
      this.settInnPunkt(e.latlng, 40);
    };
    this.lag.linje.on('click', settInn);
    this.lag.linjeSkygge.on('click', settInn);

    /* Et dobbeltklikk gir to click-hendelser før dblclick kommer. Mens man
       tegnet ble derfor det siste punktet lagt inn to ganger: ett for klikket
       man mente, og ett til for det som bare skulle avslutte tegningen.
       Derfor holdes klikket igjen et øyeblikk, sa dblclick rekker a stanse
       det. Utenfor tegnemodus er det ingen grunn til a vente. */
    kart.on('click', e => {
      if (this.modus !== 'tegn' && this.modus !== 'tegnTomt' && this.modus !== 'tegnTrase') { this.klikk(e); return; }
      /* Det andre klikket i et dobbeltklikk er ikke et punkt – heller ikke når
         det kom for sent til at ventetiden under fanget det. */
      if (e.originalEvent && e.originalEvent.detail > 1) { clearTimeout(this._klikkVent); this._klikkVent = null; return; }
      clearTimeout(this._klikkVent);
      const kopi = { latlng: e.latlng };
      this._klikkVent = setTimeout(() => { this._klikkVent = null; this.klikk(kopi); }, 220);
    });
    kart.on('mousemove', e => this.visInfo(e));
    kart.on('dblclick', () => {
      clearTimeout(this._klikkVent);            // det andre klikket skal ikke bli et punkt
      this._klikkVent = null;
      if (this.modus === 'tegn') this.settModus('rediger');
      else if (this.modus === 'tegnTomt') this.avsluttTomt();
      else if (this.modus === 'tegnTrase') RorPlanUI.avsluttTrase();
      else if (this.modus === 'maal') this._avsluttMaal();
    });
    // høyreklikk – eller hold inne på telefonen – gir koordinatene til punktet der
    kart.on('contextmenu', e => this.visKoordinater(e.latlng));

    this.koblingerUI();
    return this;
  },

  koblingerUI() {
    const p = id => document.getElementById(id);
    p('verktoyTegn').onclick = () => this.settModus('tegn');
    if (p('verktoyTomt')) p('verktoyTomt').onclick = () => this.settModus('tegnTomt');
    p('verktoyFlytt').onclick = () => this.settModus('rediger');
    p('verktoySondering').onclick = () => this.settModus('sondering');
    p('verktoyPlass').onclick = () => this.settModus('plass');
    if (p('verktoyStikkrenne')) p('verktoyStikkrenne').onclick = () => this.settModus(this.modus === 'stikkrenne' ? 'rediger' : 'stikkrenne');
    if (p('verktoyMaal')) p('verktoyMaal').onclick = () => this.settModus('maal');
    if (p('verktoyMaalTom')) p('verktoyMaalTom').onclick = () => this.tomMaal();
    if (p('verktoyStikk')) p('verktoyStikk').onclick = () => this.settModus(this.modus === 'settPunkt' ? 'rediger' : 'settPunkt');
    if (p('verktoyStikkSkriv')) p('verktoyStikkSkriv').onclick = () => this.skrivInnStikkpunkt();
    if (p('verktoyStikkFlate')) p('verktoyStikkFlate').onclick = () => this.lagStikkflate();
    if (p('modusVeg')) p('modusVeg').onclick = () => this.app.settModus('veg');
    if (p('modusTomt')) p('modusTomt').onclick = () => this.app.settModus('tomt');
    /* Anleggslista. Samme oppførsel som lagvelgeren på kartet: lukker seg ved
       klikk utenfor og ved Escape, men IKKE når man trykker inne i den – der
       gir man ofte et navn og legger til noe rett etterpå. */
    const ak = p('anleggsknapp'), ap = p('anleggspanel');
    if (ak && ap) {
      const sett = pa => {
        ap.classList.toggle('skjult', !pa);
        ak.setAttribute('aria-expanded', pa ? 'true' : 'false');
        if (pa) {
          const r = ak.getBoundingClientRect();
          ap.style.top = (r.bottom + 5) + 'px';
          ap.style.left = Math.max(8, Math.min(r.left, window.innerWidth - ap.offsetWidth - 8)) + 'px';
        }
      };
      ak.onclick = e => { e.stopPropagation(); sett(ap.classList.contains('skjult')); };
      document.addEventListener('click', e => {
        if (!ap.classList.contains('skjult') && !ap.contains(e.target) && e.target !== ak) sett(false);
      });
      document.addEventListener('keydown', e => { if (e.key === 'Escape') sett(false); });
    }
    if (p('visTomtefarger')) p('visTomtefarger').onchange = () => this.tegnTomtefarger();
    if (p('tp_retning')) p('tp_retning').onchange = e => {
      Tomteprofil.retning = e.target.value;
      Tomteprofil.tegn();
    };
    if (p('tp_skyver')) p('tp_skyver').oninput = e => {
      Tomteprofil.forskyvning = (+e.target.value) / 100;
      Tomteprofil.tegn();
    };
    const flyttSnitt = steg => {
      const sk = p('tp_skyver');
      if (!sk) return;
      sk.value = Math.max(0, Math.min(100, (+sk.value) + steg));
      Tomteprofil.forskyvning = (+sk.value) / 100;
      Tomteprofil.tegn();
    };
    if (p('tp_forrige')) p('tp_forrige').onclick = () => flyttSnitt(-5);
    if (p('tp_neste')) p('tp_neste').onclick = () => flyttSnitt(5);
    /* Bare tm_kote finnes. Lista hadde fire id-er til – tm_nivaamodus, tm_fall,
       tm_fallretning og tm_rutestorrelse – som alle ble flyttet til
       Høyde-fanen. Vakten «if (!e) continue» gjorde at løkka gikk stille rundt
       fire ganger uten å finne noe. */
    {
      const e = p('tm_kote');
      if (e) e.onchange = () => {
        this.app.merk('endret ferdig nivå');
        this.app.skjemaTilTomt();
        this.app.tomtTilSkjema();
        this.app.beregnTomt();
      };
    }
    if (p('tm_foreslaKote')) p('tm_foreslaKote').onclick = async () => {
      const k = this.app.foreslaKote();
      if (k == null) { this.app.status('Tegn tomta først, så terrenget kan leses'); return; }
      this.app.merk('foreslå kote');
      this.app.P.tomt.nivaa.kote = k;
      this.app.tomtTilSkjema();
      await this.app.beregnTomt();
      this.app.status(`Foreslo kote ${k.toFixed(2)} – middelhøyden i terrenget pluss overbygningen`);
    };
    if (p('tm_balanser')) p('tm_balanser').onclick = () => this.app.balanserTomt();
    p('knappAngre').onclick = () => this.app.angre();
    if (p('knappGjorOm')) p('knappGjorOm').onclick = () => this.app.gjorOm();
    /* Bakgrunnsknappene og overleggsboksene kobles i byggKartvalg(), fordi de
       lages derfra. Her sto tre uvernede oppslag – `p('bakgrunnskart').onchange`
       uten `if (p(...))` – som tok hele oppstarten med seg om noen døpte om en
       id i HTML-en. */

    const sok = p('sokefelt'), liste = p('sokeliste');
    let tidsavbrudd = null;
    sok.oninput = () => {
      clearTimeout(tidsavbrudd);
      const q = sok.value.trim();
      if (q.length < 2) { liste.classList.add('skjult'); return; }
      tidsavbrudd = setTimeout(async () => {
        try {
          const r = await fetch('api/sok?q=' + encodeURIComponent(q));
          const d = await r.json();
          liste.innerHTML = '';
          (d.treff || []).slice(0, 12).forEach(t => {
            const el = document.createElement('div');
            el.innerHTML = `${t.navn}<small>${t.type}${t.kommune ? ' · ' + t.kommune : ''}</small>`;
            el.onclick = () => {
              this.kart.setView([t.lat, t.lon], 16);
              liste.classList.add('skjult');
              sok.value = t.navn;
            };
            liste.appendChild(el);
          });
          liste.classList.toggle('skjult', !(d.treff || []).length);
        } catch (e) { liste.classList.add('skjult'); }
      }, 320);
    };
    document.addEventListener('click', e => {
      if (!e.target.closest('.kartsok')) liste.classList.add('skjult');
    });
  },

  settModus(m) {
    this.modus = m;
    /* Et verktøy i kartet er valgt: A på en tegning slås av, så klikkene går
       til verktøyet og ikke til tegningen som ligger over kartet. */
    if (typeof TegningUI !== 'undefined' && TegningUI.avsluttA) TegningUI.avsluttA();
    for (const [id, navn] of [['verktoyTegn', 'tegn'], ['verktoyFlytt', 'rediger'],
      ['verktoySondering', 'sondering'], ['verktoyPlass', 'plass'], ['verktoyStikkrenne', 'stikkrenne'], ['verktoyTomt', 'tegnTomt'],
      ['verktoyMaal', 'maal'], ['verktoyRorAv', 'rorAv'], ['verktoyRorBryt', 'rorBryt'], ['verktoyRorNavn', 'rorNavn'], ['verktoyRorObjekt', 'rorObjekt'],
      ['verktoyRorKoble', 'rorKoble'], ['verktoyRorEndre', 'rorEndre'], ['verktoyRorStikk', 'rorStikk'], ['verktoyRorPunkt', 'rorPunkt'], ['verktoyRorRett', 'rorRett'], ['verktoyGroftStrekning', 'groftStrekning'], ['verktoyGroftSammen', 'groftSammen'],
      ['verktoyTrase', 'tegnTrase'], ['verktoyKum', 'kum'], ['verktoySnu', 'snuTrase'], ['verktoyStikk', 'settPunkt']]) {
      const el = document.getElementById(id);
      if (el) {
        el.classList.toggle('aktiv', navn === m);
        if (el.hasAttribute('aria-pressed')) el.setAttribute('aria-pressed', navn === m ? 'true' : 'false');
      }
    }
    document.getElementById('kart').style.cursor = (m === 'rediger') ? '' : 'crosshair';
    if (m === 'tegnTomt') {
      this.app.status('Klikk rundt tomta. Dobbeltklikk eller Enter for å lukke den.');
    }
    if (m === 'settSluk') {
      this.app.status('Klikk der sluket skal stå – flaten kommer til å falle mot det punktet.');
    }
    if (m === 'maal') {
      this.app.status('Klikk for å måle. Hvert strekk får lengden sin, og summen står til slutt. '
        + 'Dobbeltklikk eller Esc avslutter streken.');
    } else if (this._maalNa && this._maalNa.length) {
      // bytter man verktøy midt i en strek, blir den stående som den er
      this._avsluttMaal();
    }
    if (m === 'stikkrenne') this.app.status('Klikk på vegen der stikkrenna skal krysse.');
    // førstevalget viker for «Sett punkt», og kommer tilbake om man går ut uten et punkt
    if (this.app.P && this.app.P.ubestemt) this.app.visAnleggsvalg();
    if (m === 'settPunkt') {
      this.app.status('Klikk der du vil ha et punkt. Klikk på et punkt for koordinatene, dra det for å flytte. Rediger avslutter.');
    }
    if (m === 'rorAv') this.app.status('Klikk på et målt punkt for å slå det av eller på. Rediger avslutter.');
    if (m === 'rorBryt') this.app.status('Klikk på rørstreken der den ikke skal henge sammen.');
    if (m === 'rorObjekt') {
      this.app.status('Klikk der kummen, pumpestasjonen eller punktet står – så velger du hva det er og høyden. Rediger avslutter.');
    }
    if (m === 'rorNavn') {
      this.app.status('Klikk på biten som skal hete noe annet – klipp den først ut med ✂ Bryt. '
        + 'Et klikk på et punkt som står alene, gir bare det punktet navn. Rediger avslutter.');
    }
    if (m === 'rorKoble') this.app.status('Klikk på det ene røret nær enden, så på det andre – endene nærmest der du klikker, kobles.');
    if (m === 'rorEndre') {
      this.app.status('Klikk på røret du vil legge punkt til – så legger hvert klikk et punkt til det røret. '
        + 'Dra et punkt for å flytte det. Rediger avslutter.');
    }
    if (m === 'rorPunkt') this.app.status(RorUI.PUNKT_HJELP);
    if (m === 'rorStikk') this.app.status(RorUI.STIKK_HJELP);
    if (m === 'rorRett') {
      this.app.status('Klikk på røret der det skal begynne å gå rett, så der det skal slutte – punktene imellom flyttes inn på '
        + 'den rette linja mellom dem. Høydene står. Rediger avslutter.');
    }
    if (m === 'groftStrekning') {
      this.app.status('Klikk på et målt punkt, så på et annet på samme rør – mellom dem kan grøfta få egne mål.');
    }
    if (m === 'groftSammen') {
      this.app.status('Klikk på det ene røret, så på det andre – de får én grøft med flat bunn der de går side om side.');
    }
    if (typeof GroftUI !== 'undefined') {
      if (m !== 'groftStrekning') GroftUI._strekFra = null;
      if (m !== 'groftSammen') GroftUI._sammenFra = null;
    }
    if (m === 'tegnTrase') {
      this.app.status('Klikk punktene langs traseen. Dobbeltklikk eller Enter avslutter, tilbaketasten tar bort det siste, Esc avbryter.');
    }
    if (m === 'kum') this.app.status('Klikk et punkt på en trase for å sette en kum – eller ta den bort.');
    if (m === 'snuTrase') this.app.status('Klikk en trase for å snu fallretningen for rørene i den.');
    // bytter man verktøy midt i en trase, er den ikke lagret
    if (m !== 'tegnTrase' && typeof RorPlanUI !== 'undefined' && RorPlanUI._ny) RorPlanUI.avbryt();
    /* De målte punktene vises bare mens man retter – ellers ville fire hundre
       prikker druknet rørene. */
    if (m !== 'rorKoble' && typeof RorUI !== 'undefined') RorUI._kobleFra = null;
    if (m !== 'rorRett' && typeof RorUI !== 'undefined') RorUI._rettFra = null;
    // et stikk er lagret punkt for punkt – å gå ut av verktøyet avslutter det der det står
    if (m !== 'rorStikk' && typeof RorUI !== 'undefined') RorUI._stikk = null;
    if (m !== 'rorNavn' && typeof RorUI !== 'undefined') RorUI._navnValgt = null;
    // «Endre rør» begynner alltid med å velge røret – også når man slår det på igjen
    if (typeof RorUI !== 'undefined') RorUI._leggTil = null;
    if (this.app && this.app.erRor && this.app.erRor()) this.tegnRor();
  },

  /* ---------------- måling ---------------- */

  /**
   * Frihåndsstreker med mål, tegnet oppå kartet.
   *
   * Dette er ikke prosjektering – det er å sikte. Skal vegen treffe mellom to
   * hus, skal fyllingsfoten holde seg innenfor et jorde, eller er det langt nok
   * fra bekken til at man slipper å søke? Alt det er spørsmål man svarer på ved
   * å strekke en strek og lese et tall, og uten et slikt verktøy blir svaret
   * enten en gjetning eller en linje man tegner og angrer.
   *
   * LENGDEN REGNES I UTM, ikke med Leaflets geodetiske avstand. Det er den samme
   * regningen som resten av programmet bruker, så et mål her og en stasjon der
   * er det samme tallet. To målestokker på samme kart er verre enn ingen.
   */
  _maalLengde(a, b) {
    const sone = this.app.sone || Geo.sone(a.lng);
    const p1 = Geo.tilUtm(a.lat, a.lng, sone);
    const p2 = Geo.tilUtm(b.lat, b.lng, sone);
    return Math.hypot(p2.x - p1.x, p2.y - p1.y);
  },

  /** Kompassretningen fra a til b, i grader fra nord. */
  _maalRetning(a, b) {
    const sone = this.app.sone || Geo.sone(a.lng);
    const p1 = Geo.tilUtm(a.lat, a.lng, sone);
    const p2 = Geo.tilUtm(b.lat, b.lng, sone);
    const g = Math.atan2(p2.x - p1.x, p2.y - p1.y) * 180 / Math.PI;
    return (g + 360) % 360;
  },

  _maalKlikk(latlng) {
    if (!this._maalNa) this._maalNa = [];
    this._maalNa.push(latlng);
    this._tegnMaal();
  },

  /**
   * Tegner streken som er under arbeid, og alle de ferdige.
   *
   * Etikettene er L.marker med et tomt ikon og en permanent tooltip. Det er
   * Leaflets egen måte å feste tekst til et sted på – en divIcon ville fulgt
   * med i zoom som et bilde, mens tooltipen holder skriftstørrelsen.
   */
  _tegnMaal() {
    this.lag.maal.clearLayers();
    const strekene = (this._maalFerdige || []).concat(
      this._maalNa && this._maalNa.length ? [this._maalNa] : []);
    for (const punkt of strekene) {
      if (punkt.length < 1) continue;
      const paagaar = punkt === this._maalNa;
      L.polyline(punkt, {
        color: '#ffffff', weight: 5, opacity: 0.5, interactive: false
      }).addTo(this.lag.maal);
      L.polyline(punkt, {
        color: Farger.skjaering, weight: 2, opacity: 1,
        dashArray: paagaar ? '6 4' : null, interactive: false
      }).addTo(this.lag.maal);
      for (const q of punkt) {
        L.circleMarker(q, {
          radius: 3, color: Farger.skjaering, fillColor: '#ffffff',
          fillOpacity: 1, weight: 1.5, interactive: false
        }).addTo(this.lag.maal);
      }
      /* HVERT STREKK FÅR SITT EGET TALL, ikke bare summen.
         Sikter man mellom to hus, er det avstanden til HVERT av dem man vil
         vite; en total sier bare hvor langt man har dratt musa. */
      let sum = 0;
      for (let i = 1; i < punkt.length; i++) {
        const d = this._maalLengde(punkt[i - 1], punkt[i]);
        sum += d;
        const midt = L.latLng((punkt[i - 1].lat + punkt[i].lat) / 2,
          (punkt[i - 1].lng + punkt[i].lng) / 2);
        L.marker(midt, { icon: L.divIcon({ className: 'maaltomt', html: '' }), interactive: false })
          .bindTooltip(Rapport.tall(d, d < 100 ? 1 : 0) + ' m', {
            permanent: true, direction: 'center', className: 'maaletikett'
          }).addTo(this.lag.maal);
      }
      if (punkt.length > 2) {
        L.marker(punkt[punkt.length - 1], {
          icon: L.divIcon({ className: 'maaltomt', html: '' }), interactive: false
        }).bindTooltip('sum ' + Rapport.tall(sum, 0) + ' m', {
          permanent: true, direction: 'right', offset: [8, 0], className: 'maaletikett maalsum'
        }).addTo(this.lag.maal);
      }
      /* Retningen på det siste strekket mens man tegner: det er den man sikter
         etter når man skal legge en veg parallelt med noe. */
      if (paagaar && punkt.length > 1) {
        const a = punkt[punkt.length - 2], b = punkt[punkt.length - 1];
        L.marker(b, { icon: L.divIcon({ className: 'maaltomt', html: '' }), interactive: false })
          .bindTooltip(Rapport.tall(this._maalRetning(a, b), 0) + '°', {
            permanent: true, direction: 'bottom', offset: [0, 6], className: 'maaletikett maalgrad'
          }).addTo(this.lag.maal);
      }
    }
  },

  /** Legger streken som er under arbeid til side, og starter en ny. */
  _avsluttMaal() {
    if (this._maalNa && this._maalNa.length > 1) {
      if (!this._maalFerdige) this._maalFerdige = [];
      this._maalFerdige.push(this._maalNa);
    }
    this._maalNa = [];
    this._tegnMaal();
  },

  /** Tømmer alle målestreker. */
  tomMaal() {
    this._maalFerdige = [];
    this._maalNa = [];
    this._tegnMaal();
    this.app.status('Målestrekene er borte');
  },

  /**
   * Avslutter tegningen av en tomt.
   *
   * Polygonet lukkes av seg selv - siste hjørne henger sammen med det første -
   * sa brukeren skal ikke klikke pa startpunktet igjen. Gjør man det, star to
   * hjørner pa samme sted, og kanten mellom dem har ingen retning a marsjere
   * skraningen langs.
   */
  avsluttTomt() {
    if (this.modus !== 'tegnTomt') return;
    const t = this.app.P.tomt;
    if (t && t.punkter.length >= 3) {
      this.settModus('rediger');
      this.app.tomtEndret();
    } else if (t) {
      this.app.status(`Tomta trenger minst tre hjørner – du har ${t.punkter.length}.`);
    }
  },

  /**
   * Setter inn et knekkpunkt der klikket traff linjen.
   *
   * Har man glemt en sving, eller vil ha mer sving pa et strekk som alt er
   * tegnet, er det ingen vei utenom a fa punktet inn pa riktig plass i
   * rekkefølgen - a legge det til pa slutten gir en linje som gar tilbake
   * dit den kom fra. Punktet havner mellom de to knekkpunktene strekket
   * ligger mellom, og far prosjektets standardradius sa svingen blir myk med
   * en gang.
   *
   * @returns {number} plassen punktet fikk, eller -1 om klikket var for langt unna
   */
  settInnPunkt(latlng, maksAvstand = 40) {
    const app = this.app, P = app.P;
    if (P.ip.length < 2) return -1;
    /* Bygg linjen pa nytt først. `linjeEndret` er utsatt noen hundredels
       sekund, sa rett etter at et punkt er slettet eller flyttet kan
       `app.linje` fortsatt vaere den gamle - og da regnes plassen i rekken ut
       fra en linje som ikke finnes lenger. */
    app.byggLinje();
    if (!app.linje || app.linje.lengde <= 0) return -1;
    const utm = Geo.tilUtm(latlng.lat, latlng.lng, app.sone);
    const pr = app.linje.projiser(utm.x, utm.y);
    if (!isFinite(pr.s) || pr.avstand > maksAvstand) return -1;

    /* Hvilket strekk traff vi? Knekkpunktene har hvert sitt profilnummer
       langs linjen, og punktet skal inn mellom de to som omslutter treffet.
       Kurvene gjør at knekkpunktet ikke ligger pa linjen selv, sa det males
       til tangentskjæringen - der punktet faktisk er. */
    const ipUtm = app.ipTilUtm();
    const langs = ipUtm.map((q, i) => {
      if (i === 0) return 0;
      if (i === ipUtm.length - 1) return app.linje.lengde;
      const kurve = (app.linje.kurver || []).find(k => k.ip === i);
      return kurve ? (kurve.sBC + kurve.sEC) / 2 : app.linje.projiser(q.x, q.y).s;
    });
    let plass = ipUtm.length - 1;
    for (let i = 1; i < langs.length; i++) {
      if (pr.s <= langs[i] + 1e-9) { plass = i; break; }
    }
    // radiene som bygges nå, før punktet settes inn – naboene skal ikke miste sine
    const for_ = app.linje.oppnaddeRadier ? app.linje.oppnaddeRadier(P.ip.length) : [];
    app.merk('sett inn knekkpunkt');
    const nytt = { lat: latlng.lat, lon: latlng.lng, r: P.standardRadius || 0 };
    P.ip.splice(plass, 0, nytt);

    /* Settes punktet inn midt i en kurve som alt finnes, far tre kurver
       plutselig dele pa den samme strekningen. Linjeføringen korter dem inn
       for a fa dem til a passe, og resultatet kan bli en radius pa under en
       meter - en sving ingen kjører. Da er det bedre a gi det nye punktet en
       radius som faktisk far plass.
       OG NABOENE SKAL BEHOLDE SINE. Her ble bare det nye punktets kurve
       sjekket, og en 30-meterskurve ved siden av kunne falle til under en
       meter uten et ord. */
    const naboTap = () => {
      const l = app.linje;
      const etter = l && l.oppnaddeRadier ? l.oppnaddeRadier(P.ip.length) : [];
      const tap = [];
      for (const ny of [plass - 1, plass + 1]) {
        const gammel = ny < plass ? ny : ny - 1;
        const r0 = for_[gammel], r1 = etter[ny];
        if (r0 > 0 && !(r1 >= r0 * 0.75)) tap.push({ nr: ny + 1, fra: r0, til: r1 || 0 });
      }
      return tap;
    };
    const passer = () => {
      const l = app.byggLinje();
      if (!l) return true;
      if (naboTap().length) return false;
      const kurve = (l.kurver || []).find(k => k.ip === plass);
      // ingen kurve i det hele tatt er greit ved radius 0
      if (!kurve) return !nytt.r;
      return kurve.r >= nytt.r * 0.75;
    };
    let kortet = false;
    while (nytt.r > 5 && !passer()) { nytt.r = Math.round(nytt.r / 2); kortet = true; }
    if (nytt.r <= 5 && !passer()) { nytt.r = 0; kortet = true; app.byggLinje(); }
    const tap = naboTap();

    app.linjeEndret();
    if (tap.length) {
      // selve knekken i kurven flytter naboen – det går ikke å unngå, men det skal sies
      app.status(`Satte inn knekkpunkt ${plass + 1} – kurven i knekkpunkt `
        + tap.map(t => `${t.nr} gikk fra radius ${Math.round(t.fra)} til ${Math.round(t.til)} m`).join(', og i ')
        + '. Angre (Ctrl+Z) om det ikke var meningen.');
    } else if (kortet) {
      app.status(nytt.r
        ? `Satte inn knekkpunkt ${plass + 1} med radius ${nytt.r} m – det var ikke plass til mer`
        : `Satte inn knekkpunkt ${plass + 1} uten kurve – det var ikke plass til en radius her`);
    } else app.status(`Satte inn knekkpunkt ${plass + 1} – dra det dit du vil ha svingen`);
    return plass;
  },

  klikk(e) {
    const P = this.app.P;
    // rektangelet til stikning dras med musa – klikket etter at man slipper, er ikke et punkt
    if (this.modus === 'utsnitt') return;
    if (this.modus === 'settPunkt') { this.settStikkpunkt(e.latlng); return; }
    if (this.modus === 'tegnTrase') { RorPlanUI.tegnKlikk(e.latlng); return; }
    if (this.modus === 'kum' || this.modus === 'snuTrase') { RorPlanUI.kartklikk(this.modus, e.latlng); return; }
    if (this.modus === 'rorAv' || this.modus === 'rorBryt' || this.modus === 'rorKoble' || this.modus === 'rorEndre'
      || this.modus === 'rorRett' || this.modus === 'rorNavn' || this.modus === 'rorObjekt' || this.modus === 'rorStikk') {
      RorUI.kartklikk(this.modus, e.latlng);
      return;
    }
    /* «ENDRE PUNKT»: bare punktene som finnes. Et klikk ved siden av setter
       ikke inn noe – det er det «Endre rør» gjør. */
    if (this.modus === 'rorPunkt') { this.app.varsle(RorUI.PUNKT_HJELP); return; }
    if (this.modus === 'groftStrekning' || this.modus === 'groftSammen') {
      GroftUI.kartklikk(this.modus, e.latlng);
      return;
    }
    if (this.modus === 'tegn') {
      /* Nar man tegner, skal punktet pa enden. Alltid.

         Her sto det et forsøk pa a vaere hjelpsom: traff klikket linjen, ble
         punktet satt inn der i stedet. Det ødela tegningen fullstendig. Følger
         man en veg som svinger tilbake mot seg selv, havner neste klikk ofte
         nær et tidligere strekk - og da ble punktet lagt inn midt i rekken.
         Rekkefølgen ble stokket om, og linjen gikk i sikksakk uten at noen
         hadde bedt om det.

         Vil man sette inn et punkt pa et strekk som alt er tegnet, klikker
         man pa selve linjen i Rediger. Det er en egen handling, og den skal
         ikke skje ved et uhell. */
      /* Et røranlegg har også `ip` – en tom liste, så kartet ikke faller – og
         uten denne sperren havnet klikket der som et vegpunkt. */
      if (this.app.erPlan()) { this.settModus('tegnTrase'); RorPlanUI.tegnKlikk(e.latlng); return; }
      if (this.app.erRor()) {
        this.settModus('rediger');
        this.app.status('Innmålte rør tegnes ikke for hånd – de kommer fra innmålingen. Tegn nye rør i et planlagt anlegg');
        return;
      }
      /* Tegner man, har man valgt. Flagget skal ikke bli hengende og be om et
         valg man alt har tatt med hånda. */
      if (this.app.P.ubestemt) this.app.velgAnleggstype('veg');
      /* Et punkt under en meter fra det forrige er et dobbelt klikk, ikke et
         nytt knekkpunkt – to punkt oppå hverandre gir et strekk uten retning. */
      const forrige = P.ip[P.ip.length - 1];
      if (forrige) {
        const a = Geo.tilUtm(forrige.lat, forrige.lon, this.app.sone), b = Geo.tilUtm(e.latlng.lat, e.latlng.lng, this.app.sone);
        if (Math.hypot(a.x - b.x, a.y - b.y) < 1) return;
      }
      this.app.merk('nytt knekkpunkt');
      P.ip.push({ lat: e.latlng.lat, lon: e.latlng.lng, r: P.standardRadius || 0 });
      this.app.linjeEndret();
    } else if (this.modus === 'tegnTomt') {
      if (!this.app.erTomt()) { this.app.status('Bytt til et tomteanlegg først'); return; }
      /* Samme regel som for veglinjen: nar man tegner, skal hjørnet pa enden.
         Alltid. Et forsøk pa a vaere hjelpsom og sette punktet inn der klikket
         traff en kant ville stokket om rekkefølgen, og polygonet ville krysset
         seg selv uten at noen hadde bedt om det. */
      this.app.merk('nytt tomtehjørne');
      P.tomt.punkter.push({ lat: e.latlng.lat, lon: e.latlng.lng });
      this.app.tomtEndret();
    } else if (this.modus === 'maal') {
      this._maalKlikk(e.latlng);
    } else if (this.modus === 'settSluk') {
      /* Sluket er ferdig regnet i tre filer – i beregningen, i HTML-rapporten
         og i PDF-en – men ingenting skrev noen gang punktet. `nivaa.punkt` sto
         på null i hver eneste tomt, så modusen kunne ikke velges og ville ikke
         virket om den ble det. En grusplass med sluk måtte legges som «flat». */
      if (!this.app.erTomt()) { this.app.status('Bytt til et tomteanlegg først'); return; }
      this.app.merk('satte sluket');
      const t = this.app.P.tomt;
      t.nivaa.punkt = { lat: e.latlng.lat, lon: e.latlng.lng };
      t.nivaa.modus = 'sluk';
      this.settModus('rediger');
      this.app.tomthoydeTilSkjema();
      this.app.beregnTomt();
      this.app.status('Sluket er satt – flaten faller mot det punktet');
    } else if (this.modus === 'plass') {
      /* PUNKTET BLIR EN STASJON, IKKE EN KOORDINAT.
         En snuplass hører til et sted PÅ vegen. Lagret man klikket som x/y,
         ville plassen blitt liggende igjen i terrenget neste gang linja ble
         flyttet – og da lå den ikke på vegen lenger. `projiser` gir stasjonen
         på nærmeste punkt, og det er den som lagres. */
      if (!this.app.linje || !(this.app.linje.lengde > 0)) {
        this.app.status('Tegn veglinjen først – en snuplass ligger på vegen');
        return;
      }
      const utm = Geo.tilUtm(e.latlng.lat, e.latlng.lng, this.app.sone);
      const tr = this.app.linje.projiser(utm.x, utm.y);
      this.app.merk('ny snuplass');
      /* GRENSENE MÅ BITE DER TALLET BLIR LEST.
         `plassLengde` og `plassBredde` står i MALGRENSER, men klemmingen skjer
         inne i `beregnMasser`, på en kopi av malen – og motoren leser aldri de
         to feltene. Eneste leser er linja her, og den leste prosjektets mal
         uklemt. Et tomt eller vilt forvalg ble dermed til en plass med lengde
         NaN eller null, og en plass uten lengde finnes ikke: `plassUtvidelse`
         filtrerer den bort i stillhet, og snuplassen man nettopp satte ut var
         borte fra både tallene og tegningen. */
      const gr = (typeof MALGRENSER !== 'undefined') ? MALGRENSER : null;
      /* `minst` er ikke det samme som nedre grense i MALGRENSER. Der står 0 for
         bredden, og en plass som er null meter bredere enn vegen er ingen
         plass – den blir filtrert bort av `plassUtvidelse` uten et ord. Her
         settes derfor et gulv som holder plassen synlig, og brukeren kan heller
         slette den om han ikke ville ha den. */
      const innenfor = (v, standard, felt, minst) => {
        let t = Number(v);
        if (!Number.isFinite(t) || t <= 0) t = standard;
        const g = gr && gr[felt];
        if (g) t = Math.min(Math.max(t, g[0]), g[1]);
        return Math.max(t, minst);
      };
      this.app.P.plasser.push({
        s: +tr.s.toFixed(2),
        lengde: innenfor(this.app.P.mal.plassLengde, 20, 'plassLengde', 1),
        bredde: innenfor(this.app.P.mal.plassBredde, 5.5, 'plassBredde', 0.5),
        navn: 'Snuplass'
      });
      this.settModus('rediger');
      this.app.plasserTilSkjema();
      /* Foer brukeren til tallene som styrer plassen han nettopp satte ut.
         Uten dette ligger de bak et lukket panel, en fane og fire skjermer
         rulling - se App.visPlassliste. */
      this.app.visPlassliste(this.app.P.plasser.length - 1);
      this.app.planlegg(30);
      this.app.status(`Snuplass lagt inn ved profil ${tr.s.toFixed(0)} – `
        + 'lengde og bredde kan endres i listen under Mal');
    } else if (this.modus === 'stikkrenne') {
      /* SOM SNUPLASSEN: en stasjon på vegen, ikke en koordinat. Klikket står
         sjelden midt på senterlinja, og renna krysser der den gjør. Målene
         kommer fra malen – lengden og høydene regnes av vegen. */
      if (!this.app.linje || !(this.app.linje.lengde > 0)) {
        this.app.status('Tegn veglinjen først – en stikkrenne krysser vegen');
        return;
      }
      const utm = Geo.tilUtm(e.latlng.lat, e.latlng.lng, this.app.sone);
      const tr = this.app.linje.projiser(utm.x, utm.y);
      const liste = this.app.P.stikkrenner, anlegg = this.app.anlegg();
      const k = Stikkrenner.fraMal(this.app.P.mal);
      /* ET NUMMER BRUKES ALDRI OM IGJEN I EN VEG. Her fikk en ny renne det
         minste ledige, og en slettet renne kunne stå i en stikkingsfil som alt
         var ute – to renner med samme navn på to steder. Telleren står i
         anlegget, så den følger med i fila og i angre. */
      const hoyest = liste.reduce((m, r) => Math.max(m, +(/^sr(\d+)$/.exec(r.id || '') || [])[1] || 0), 0);
      const n = Math.max(hoyest + 1, Number.isInteger(anlegg.nesteStikkrenne) ? anlegg.nesteStikkrenne : 1);
      this.app.merk('ny stikkrenne');
      anlegg.nesteStikkrenne = n + 1;
      // navnet bærer nummeret i id-en, som KOF-punktene (SR3I/SR3U) – det endres ikke når en annen slettes
      liste.push({ id: 'sr' + n, navn: 'Stikkrenne ' + n, s: +tr.s.toFixed(2),
        dim: k.dim, vinkel: 0, innlop: 'auto', fall: k.fall });
      this.settModus('rediger');
      this.app.stikkrennerTilSkjema();
      this.app.visPlassliste(liste.length - 1, { liste: 'stikkrenneliste', rad: '.srrad', navn: '.srnavn' });
      this.app.planlegg(30);
      this.app.status(`Stikkrenne Ø${k.dim} lagt inn ved profil ${tr.s.toFixed(0)} – lengden og høydene regnes av vegen; `
        + 'endres i listen under Mal');
    } else if (this.modus === 'sondering') {
      this.app.merk('ny fjellobservasjon');
      const punkt = { lat: e.latlng.lat, lon: e.latlng.lng, dybde: P.fjell.standarddybde };
      /* Står Grunnforhold på kote, starter et nytt punkt på den samme koten –
         det er den man retter fra. */
      const k = this.app.aktivFjellkote ? this.app.aktivFjellkote() : null;
      if (k !== null) {
        punkt.kote = k;
        const dyp = this.app.dybdeForKote(punkt.lat, punkt.lon, k);
        if (dyp !== null) punkt.dybde = dyp;
      }
      P.fjell.punkter.push(punkt);
      this.app.grunnEndret();
      // apne redigeringsboksen med en gang, sa dybden kan skrives inn
      const m = this.fjellMarkorer[this.fjellMarkorer.length - 1];
      if (m) {
        m.openPopup();
        setTimeout(() => {
          const felt = document.querySelector(`.leaflet-popup-content input[data-felt="${k !== null ? 'kote' : 'dybde'}"]`);
          if (felt) { felt.focus(); felt.select(); }
        }, 60);
      }
    }
  },

  visInfo(e) {
    const app = this.app;
    const utm = Geo.tilUtm(e.latlng.lat, e.latlng.lng, app.sone);
    let tekst = `N ${utm.y.toFixed(1)}  Ø ${utm.x.toFixed(1)}  (UTM${app.sone})`;
    if (app.terreng) {
      const z = app.terreng.z(utm.x, utm.y);
      if (isFinite(z)) tekst += `   ·   Terreng ${z.toFixed(2)} moh`;
    }
    if (app.linje && app.linje.lengde > 0) {
      const pr = app.linje.projiser(utm.x, utm.y);
      if (pr.avstand < 60) tekst += `   ·   Profil ${pr.s.toFixed(1)}  avvik ${pr.avvik.toFixed(1)} m`;
    }
    document.getElementById('kartinfo').textContent = tekst;
  },

  /**
   * Punktene i anlegget man står i, med koordinatene slik de står i fila.
   *
   * Bygges fra prosjektet når man spør, ikke fra markørene i kartet: et
   * innmålt rør tegnes som en strek uten punkt utenfor rettingen, og det er
   * nettopp punktene på streken man vil ha tallene til. `e`/`n` mangler for
   * det som er tegnet i kartet (knekkpunkt, tomtehjørner, traser) – de regnes
   * fra grader i prosjektets sone.
   */
  punkterHer() {
    // stikkpunktene først: de står i hvert anlegg, og det er dem man har satt selv
    // en høyde man har skrevet inn selv, står foran terrenget – se stikkKoordinater
    const stikk = this.stikkpunkter().map(p => {
      const o = { navn: p.navn, lat: p.lat, lon: p.lon, stikk: p };
      if (Number.isFinite(p.z)) Object.assign(o, { z: p.z, zNavn: 'Høyde (skrevet inn)' });
      // skrevet inn: tallene som ble skrevet, med millimeter – som et punkt fra en fil
      if (p.utm && p.utm.sone === this.app.sone) Object.assign(o, { n: p.utm.n, e: p.utm.e, sone: p.utm.sone });
      return o;
    });
    return stikk.concat(this.anleggspunkter());
  },

  anleggspunkter() {
    const app = this.app, P = app.P;
    if (app.erTin()) {
      const t = P.tin;
      if (!t) return [];
      return t.punkter.map(p => ({ navn: p.navn + (p.kode ? ' · ' + p.kode : ''), e: p.e, n: p.n, z: p.z, sone: t.sone || app.sone }));
    }
    if (app.erRor()) {
      const r = P.ror;
      if (!r) return [];
      const ut = [];
      if (r.plan) {
        const bygg = app.byggRor();
        for (const l of bygg.linjer) {
          for (const p of l.punkter) {
            if (!p.mellom) ut.push({ navn: l.kode, e: p.o, n: p.n, z: p.z, sone: r.sone, regnet: true });
          }
        }
        for (const k of bygg.kummer || []) {
          ut.push({ navn: 'Kum ' + k.id, e: k.o, n: k.n, z: k.bunnlop, zNavn: 'Bunnløp', sone: r.sone, regnet: true });
        }
      } else {
        for (const p of r.punkter) ut.push({ navn: `${p.kode} · punkt ${p.nr}`, e: p.o, n: p.n, z: p.z, sone: r.sone });
      }
      return ut;
    }
    if (app.erTomt()) return ((P.tomt && P.tomt.punkter) || []).map((p, i) => ({ navn: 'Hjørne ' + (i + 1), lat: p.lat, lon: p.lon }));
    return (P.ip || []).map((p, i) => ({ navn: 'Knekkpunkt ' + (i + 1), lat: p.lat, lon: p.lon }));
  },

  /**
   * Nord, øst og høyde for punktet nærmest der man høyreklikket, med en knapp
   * som kopierer dem. Tallene er fra fila – ikke en omregning fra kartet –
   * med tre desimaler, slik stikningslistene har dem. Ligger ikke noe punkt
   * innen et par fingerbredder, gjelder det stedet man klikket.
   */
  visKoordinater(latlng) {
    const app = this.app, kart = this.kart;
    const her = kart.latLngToContainerPoint(latlng);
    let beste = null, bestAvst = 16;
    for (const p of this.punkterHer()) {
      const sone = p.sone || app.sone;
      if (!Number.isFinite(p.e)) {
        const u = Geo.tilUtm(p.lat, p.lon, sone);
        Object.assign(p, { e: u.x, n: u.y, sone, regnet: true });
      }
      const g = Number.isFinite(p.lat) ? p : Geo.fraUtm(p.e, p.n, sone);
      const d = kart.latLngToContainerPoint([g.lat, g.lon]).distanceTo(her);
      if (d < bestAvst) { bestAvst = d; beste = Object.assign(p, { lat: g.lat, lon: g.lon, sone }); }
    }
    if (!beste) {
      const u = Geo.tilUtm(latlng.lat, latlng.lng, app.sone);
      beste = { navn: 'Her', e: u.x, n: u.y, sone: app.sone, regnet: true, lat: latlng.lat, lon: latlng.lng };
    }
    if (!Number.isFinite(beste.z) && app.terreng) {
      const z = app.terreng.z(beste.e, beste.n);
      if (Number.isFinite(z)) Object.assign(beste, { z, zNavn: 'Terreng' });
    }
    // et stikkpunkt kan ha høyden sin fra punktenes eget terreng – se hentStikkHoyder
    if (!Number.isFinite(beste.z) && beste.stikk) {
      const z = this.stikkKoordinater(beste.stikk).z;
      if (Number.isFinite(z)) Object.assign(beste, { z, zNavn: 'Terreng' });
    }
    // fra fila: millimeter; tegnet eller klikket i kartet: centimeter er mer enn nok
    const des = beste.regnet ? 2 : 3;
    const vis = v => Rapport.tall(v, des);
    const kopi = v => (Number.isFinite(v) ? v.toFixed(des).replace('.', ',') : '');
    const d = document.createElement('div');
    d.className = 'koordinatboks';
    d.innerHTML = `<b>${escapeHtml(beste.navn)}</b><br>`
      + `N ${vis(beste.n)}<br>Ø ${vis(beste.e)}<br>`
      + (Number.isFinite(beste.z) ? `${beste.zNavn || 'Høyde'} ${Rapport.tall(beste.z, des)} moh<br>` : '')
      + `<span class="sone">EUREF89 UTM${beste.sone}</span><br>`;
    const knapp = (tekst, tittel, gjor) => {
      const b = document.createElement('button');
      b.className = 'knapp';
      b.textContent = tekst;
      b.title = tittel;
      /* Klikket stopper her. «✎ Endre» bytter ut innholdet i boksen, og en
         knapp som ikke lenger står i boksen, tok Leaflet for et klikk på
         kartet: boksen lukket seg – og i «Sett punkt» ble det et nytt punkt. */
      b.onclick = e => { L.DomEvent.stopPropagation(e); gjor(b); };
      d.appendChild(b);
      d.appendChild(document.createTextNode(' '));
    };
    knapp('Kopier', 'Navn, nord, øst og høyde med tabulator mellom – limes inn som fire kolonner i et regneark',
      b => this._kopier([beste.navn, kopi(beste.n), kopi(beste.e), kopi(beste.z)].join('\t'), b, 'Kopierte koordinatene til ' + beste.navn));
    if (beste.stikk) {
      // først: det er det man oftest vil med et punkt man har satt selv
      knapp('✎ Endre', 'Skriv inn navn, nord, øst og høyde for punktet her', () => this.skrivInnStikkpunkt(beste.stikk, d));
      const alle = this.stikkpunkter().length;
      if (alle > 1) {
        knapp(`Kopier alle ${alle}`, 'Alle punktene du har satt, én linje per punkt – limes inn i et regneark',
          b => this._kopier(this.stikkTabell(), b, `Kopierte ${alle} punkt`));
      }
      if (alle >= 3) knapp('⬠ Flate', 'Koble punktene til en lukket figur – en flate Makin-maskinen kan grave etter', () => { kart.closePopup(); this.lagStikkflate(); });
      knapp('iCON', 'Last ned punktene du har satt som LandXML – det Leica iCON leser og skriver selv', () => this.lastNedStikkIcon());
      knapp('Makin', 'Last ned punktene du har satt til Makin-maskinen – last fila opp i prosjektets Filer i Makin', () => this.lastNedStikkMakin());
      knapp('KOF', 'Last ned punktene du har satt som KOF – til GPS-en eller totalstasjonen', () => this.lastNedStikkKof());
      knapp('Slett', 'Ta bort punktet', () => { kart.closePopup(); this.slettStikkpunkt(beste.stikk); });
    }
    // luft øverst: søkefeltet ligger over kartet og skjulte toppen av boksen
    L.popup({ autoPanPadding: [20, 20], autoPanPaddingTopLeft: [20, 70] }).setLatLng([beste.lat, beste.lon]).setContent(d).openOn(kart);
  },

  _kopier(tekst, knapp, melding) {
    const app = this.app;
    const ok = () => { knapp.textContent = 'Kopiert ✓'; app.status(melding); };
    const feil = () => app.status('Fikk ikke kopiert – merk tallene i boksen og kopier dem selv');
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(tekst).then(ok, feil);
    else feil();
  },

  /* ---------------- stikkpunkt ---------------- */

  /**
   * Punkt man setter selv i kartet for å stikke ut: S1, S2, …
   *
   * Der målestrekene er en blyantstrek, er disse en del av prosjektet – de
   * lagres og kan angres. De står i hvert anlegg, for et punkt man skal sette
   * ut hører til stedet, ikke til vegen eller tomta. Bare gradene lagres;
   * nord og øst regnes i prosjektets sone når man ber om dem, og høyden er
   * terrenget der punktet står – den finnes bare der terrenget er hentet.
   */
  stikkpunkter() { return (this.app.P && this.app.P.stikkpunkter) || []; },

  stikkKoordinater(p) {
    const app = this.app;
    /* Skrev man inn nord og øst, er det de tallene som gjelder – i den sonen
       de ble skrevet i. Gjennom gradene og tilbake ble 6483538,40 til
       6483538,400002: ingenting å stikke etter, men et punkt man har skrevet
       inn, skal komme ut slik det ble skrevet. */
    const u = p.utm && p.utm.sone === app.sone && Number.isFinite(p.utm.n) && Number.isFinite(p.utm.e)
      ? { x: p.utm.e, y: p.utm.n } : Geo.tilUtm(p.lat, p.lon, app.sone);
    /* EN HØYDE MAN HAR SKREVET INN, ER DEN SOM GJELDER. Den kommer fra en
       tegning eller en plassering – ofte et nivå som ikke er terrenget i dag –
       og skal aldri byttes ut med terrenget i stillhet. */
    if (Number.isFinite(p.z)) return { navn: p.navn, n: u.y, e: u.x, z: p.z, skrevet: true };
    let z = app.terreng ? app.terreng.z(u.x, u.y) : NaN;
    const egen = this._stikkTerreng;
    if (!Number.isFinite(z) && egen && egen.sone === app.sone) z = egen.z(u.x, u.y);
    return { navn: p.navn, n: u.y, e: u.x, z: Number.isFinite(z) ? z : NaN };
  },

  /**
   * Henter terreng der et stikkpunkt står uten høyde.
   *
   * Anleggene henter bare et belte langs vegen eller rundt tomta. Setter man
   * punkt uten et anlegg – eller utenfor det – fantes det ingen høyde der, og
   * punktet falt ut av KOF-fila. Punktene får derfor sitt eget terreng, flis
   * for flis rundt hvert punkt (en flis er 256 m), og det rører ikke
   * anleggets: vegen bytter ut sitt når oppløsningen skifter.
   * Gir true når noe nytt ble hentet.
   */
  async hentStikkHoyder() {
    const app = this.app;
    const uten = this.stikkpunkter().map(p => this.stikkKoordinater(p)).filter(k => !Number.isFinite(k.z));
    if (!uten.length || typeof Terreng === 'undefined') return false;
    if (!this._stikkTerreng || this._stikkTerreng.sone !== app.sone) this._stikkTerreng = new Terreng(app.sone, 1);
    const t = this._stikkTerreng;
    for (const k of uten) {
      // lastOmraade vil ha et omriss: en liten firkant rundt punktet
      const r = 3, firkant = [{ x: k.e - r, y: k.n - r }, { x: k.e + r, y: k.n - r }, { x: k.e + r, y: k.n + r }, { x: k.e - r, y: k.n + r }];
      try { await t.lastOmraade(firkant, 0); } catch (e) { /* uten nett: punktet står uten høyde, og svaret sier det */ }
    }
    return true;
  },

  settStikkpunkt(latlng) {
    const app = this.app, P = app.P;
    app.merk('nytt stikkpunkt');
    if (!Array.isArray(P.stikkpunkter)) P.stikkpunkter = [];
    const p = { navn: this.nesteStikknavn(), lat: latlng.lat, lon: latlng.lng };
    P.stikkpunkter.push(p);
    this.tegnStikkpunkter();
    app.planleggAutolagring();
    const meld = () => {
      const k = this.stikkKoordinater(p);
      app.status(`${p.navn}: N ${Rapport.tall(k.n, 2)}  Ø ${Rapport.tall(k.e, 2)}`
        + (Number.isFinite(k.z) ? `  ·  terreng ${Rapport.tall(k.z, 2)} moh` : '  ·  henter høyden …')
        + '  –  klikk på punktet for å kopiere, dra det for å flytte');
    };
    meld();
    if (!Number.isFinite(this.stikkKoordinater(p).z)) {
      this.hentStikkHoyder().then(() => {
        // et nyere punkt har kanskje skrevet sin egen linje i mellomtiden
        const siste = P.stikkpunkter[P.stikkpunkter.length - 1];
        if (siste === p) {
          if (Number.isFinite(this.stikkKoordinater(p).z)) meld();
          else app.status(`${p.navn}: fikk ikke høyde fra Kartverket her – punktet har bare nord og øst`);
        }
      });
    }
  },

  /* Neste nummer etter det høyeste. Er S3 slettet, skal ikke et nytt punkt
     hete S3 – det gamle kan alt stå ute med det navnet på en plugg. Et navn
     man har skrevet selv («Hjørne A»), teller ikke. */
  nesteStikknavn(ekstra = []) {
    const nr = this.stikkpunkter().map(p => p.navn).concat(ekstra)
      .reduce((m, n) => Math.max(m, /^S\d+$/.test(String(n)) ? parseInt(String(n).slice(1), 10) : 0), 0) + 1;
    return 'S' + nr;
  },

  /** Et lite skjema i programmets egen dialog. `avbrutt` kalles ved Esc og Lukk. */
  _dialog(tittel, html, avbrutt) {
    const boks = document.getElementById('dialog');
    const innhold = document.getElementById('dialoginnhold');
    const lukkeknapp = document.getElementById('dialogLukk');
    document.getElementById('dialogtittel').textContent = tittel;
    innhold.innerHTML = html;
    let lukket = false;
    const gammelLukk = lukkeknapp.onclick;
    const lukk = () => {
      if (lukket) return false;
      lukket = true;
      boks.classList.add('skjult');
      lukkeknapp.onclick = gammelLukk;
      document.removeEventListener('keydown', taste);
      return true;
    };
    const taste = e => { if (e.key === 'Escape' && lukk() && avbrutt) avbrutt(); };
    lukkeknapp.onclick = () => { if (lukk() && avbrutt) avbrutt(); };
    document.addEventListener('keydown', taste);
    boks.classList.remove('skjult');
    return { innhold, lukk };
  },

  /**
   * Skriv inn et stikkpunkt med koordinater – eller rett på et som står.
   *
   * Nord og øst i EUREF89 UTM, høyden valgfri: tom høyde er terrenget der
   * punktet står, en skrevet høyde er punktets egen og byttes aldri ut med
   * terrenget. Ved et nytt punkt kan man også lime inn mange linjer på en gang
   * – fra et regneark, en tegning eller «Kopier alle» (se Eksport.lesPunktlinje).
   *
   * @param {object} [gammelt]  punktet som rettes; uten er det et nytt
   * @param {HTMLElement} [beholder]  boksen på kartet punktet ble trykket på –
   *   skjemaet skrives da der, ved punktet, i stedet for i en dialog
   */
  skrivInnStikkpunkt(gammelt, beholder) {
    const app = this.app, kart = this.kart;
    const k = gammelt ? this.stikkKoordinater(gammelt) : null;
    const t2 = v => (Number.isFinite(v) ? v.toFixed(3).replace('.', ',') : '');
    const soner = [32, 33, 35].map(s => `<option value="${s}"${s === app.sone ? ' selected' : ''}>EUREF89 UTM${s}</option>`).join('');
    const felt = (id, tekst, verdi, hint) => `<div class="makinfelt"><label for="${id}">${tekst}</label>`
      + `<input id="${id}" class="minivalg" autocomplete="off" spellcheck="false"${id === 'stikkNavn' ? '' : ' inputmode="decimal"'} value="${escapeHtml(verdi)}"`
      + (hint ? ` placeholder="${escapeHtml(hint)}"` : '') + '></div>';
    const terrenghint = k && !k.skrevet && Number.isFinite(k.z) ? 'tom = terrenget (' + t2(k.z) + ')' : 'tom = terrenget der punktet står';
    const tittel = gammelt ? 'Endre ' + gammelt.navn : 'Skriv inn punkt';
    const skjema = `
      <div class="punktskjema">
        ${felt('stikkNavn', 'Navn', gammelt ? gammelt.navn : '', gammelt ? '' : this.nesteStikknavn())}
        ${felt('stikkNord', 'Nord (m)', k ? t2(k.n) : '', 'f.eks. 6483538,40')}
        ${felt('stikkOst', 'Øst (m)', k ? t2(k.e) : '', 'f.eks. 395618,75')}
        ${felt('stikkHoyde', 'Høyde (moh, valgfri)', k && k.skrevet ? t2(k.z) : '', terrenghint)}
      </div>
      <div class="makinfelt"><label for="stikkSone">Koordinatsystem</label>
        <select id="stikkSone" class="minivalg">${soner}</select></div>
      ${gammelt ? '' : `<details class="punktliming"><summary>Lim inn flere punkt</summary>
        <p class="notis">Én linje per punkt: navn (valgfritt), nord, øst og høyde (valgfri) – fra et regneark,
          en tegning eller «Kopier alle». Komma eller punktum som desimaltegn.</p>
        <textarea id="stikkLinjer" class="minivalg" rows="6" spellcheck="false"></textarea></details>`}
      <p class="raud" id="stikkMelding" hidden></p>
      <div class="knapperad" style="justify-content:flex-end">
        <button class="knapp" id="stikkAvbryt">Avbryt</button>
        <button class="knapp primaer" id="stikkOk">${gammelt ? 'Lagre' : 'Legg til'}</button>
      </div>`;
    let d;
    if (beholder) {
      // i boksen ved punktet: Avbryt viser koordinatene igjen, Lagre lukker og viser de nye
      beholder.classList.add('punktboks-skjema');
      beholder.innerHTML = `<b>${escapeHtml(tittel)}</b>` + skjema;
      // boksen ble større – Leaflet må måle og plassere den på nytt
      if (kart._popup) kart._popup.update();
      d = { innhold: beholder, lukk: () => { kart.closePopup(); return true; } };
    } else d = this._dialog(tittel, skjema);
    const q = id => d.innhold.querySelector('#' + id);
    const melding = s => { q('stikkMelding').textContent = s; q('stikkMelding').hidden = false; };
    q('stikkAvbryt').onclick = () => { d.lukk(); if (beholder && gammelt) this.visKoordinater({ lat: gammelt.lat, lng: gammelt.lon }); };

    const ok = () => {
      const sone = parseInt(q('stikkSone').value, 10);
      const linjer = q('stikkLinjer') ? q('stikkLinjer').value : '';
      const enkelt = [q('stikkNord').value, q('stikkOst').value].some(v => v.trim());
      let lest = [];
      if (enkelt || gammelt) {
        const n = Eksport.lesTall(q('stikkNord').value), e = Eksport.lesTall(q('stikkOst').value);
        const hTekst = q('stikkHoyde').value.trim(), h = hTekst ? Eksport.lesTall(hTekst) : NaN;
        if (!Number.isFinite(n) || !Number.isFinite(e)) { melding('Skriv nord og øst som tall, f.eks. 6483538,40'); return; }
        if (hTekst && !Number.isFinite(h)) { melding('Høyden må være et tall – eller tom for terrenget'); return; }
        const r = Eksport.lesPunktlinje([n, e].concat(hTekst ? [h] : []).join(' '));
        if (!r || r.feil) { melding(r ? r.feil : 'Skriv nord og øst'); return; }
        lest.push(Object.assign(r, { navn: q('stikkNavn').value.trim() || null }));
      }
      const feil = [];
      for (const [i, l] of linjer.split(/\r?\n/).entries()) {
        const r = Eksport.lesPunktlinje(l);
        if (!r) continue;
        if (r.feil) feil.push(`linje ${i + 1}: ${r.feil}`); else lest.push(r);
      }
      if (feil.length) { melding(feil.slice(0, 4).join(' · ') + (feil.length > 4 ? ` (og ${feil.length - 4} til)` : '')); return; }
      if (!lest.length) { melding('Skriv nord og øst – eller lim inn linjer med punkt'); return; }

      // navnene: det man skrev, ellers neste S-nummer; aldri to like
      const andre = this.stikkpunkter().filter(p => p !== gammelt).map(p => p.navn);
      const brukt = new Set(andre), nye = [];
      for (const r of lest) {
        if (!r.navn) r.navn = this.nesteStikknavn(nye.concat(gammelt ? [gammelt.navn] : []));
        if (brukt.has(r.navn)) { melding(`Det finnes alt et punkt som heter ${r.navn}`); return; }
        brukt.add(r.navn); nye.push(r.navn);
      }

      if (!d.lukk()) return;
      app.merk(gammelt ? 'rettet stikkpunkt' : (lest.length > 1 ? 'skrev inn stikkpunkt' : 'nytt stikkpunkt'));
      if (!Array.isArray(app.P.stikkpunkter)) app.P.stikkpunkter = [];
      // står prosjektet ennå uten sone, er det koordinatene man skriver som avgjør den
      if (!app._soneSatt) { app.sone = sone; app._soneSatt = true; }
      const punkt = lest.map(r => {
        const g = Geo.fraUtm(r.e, r.n, sone);
        const p = gammelt || {};
        // nytt navn: flatene peker på punktet med navnet, så de må få det nye
        if (gammelt && gammelt.navn !== r.navn) {
          for (const f of this.stikkflater()) f.punkter = f.punkter.map(n => (n === gammelt.navn ? r.navn : n));
        }
        Object.assign(p, { navn: r.navn, lat: g.lat, lon: g.lon, utm: { sone, n: r.n, e: r.e } });
        if (Number.isFinite(r.z)) p.z = r.z; else delete p.z;
        if (!gammelt) app.P.stikkpunkter.push(p);
        return p;
      });
      this.tegnStikkpunkter();
      app.planleggAutolagring();
      if (app.P.ubestemt) app.visAnleggsvalg();
      if (punkt.length === 1) kart.setView([punkt[0].lat, punkt[0].lon], Math.max(kart.getZoom(), 17));
      else kart.fitBounds(L.latLngBounds(punkt.map(p => [p.lat, p.lon])), { padding: [40, 40], maxZoom: 18 });
      const byttet = lest.filter(r => r.byttet).map(r => r.navn);
      const annenSone = sone !== app.sone ? ` · skrevet i UTM${sone}, vises i prosjektets UTM${app.sone}` : '';
      const si = () => {
        const uten = punkt.filter(p => !Number.isFinite(this.stikkKoordinater(p).z)).map(p => p.navn);
        app.status((gammelt ? `Rettet ${punkt[0].navn}` : `La inn ${punkt.length === 1 ? punkt[0].navn : punkt.length + ' punkt'}`)
          + (byttet.length ? ` · nord og øst sto omvendt og er byttet: ${byttet.join(', ')}` : '')
          + (uten.length ? ` · uten høyde: ${uten.join(', ')}` : '') + annenSone);
      };
      si();
      if (punkt.some(p => !Number.isFinite(this.stikkKoordinater(p).z))) {
        app.status('Henter terrenghøyden …');
        this.hentStikkHoyder().then(si);
      }
      if (gammelt) this.visKoordinater({ lat: gammelt.lat, lng: gammelt.lon });
    };
    q('stikkOk').onclick = ok;
    // Enter i et felt legger til; i innlimingsboksen er Enter en ny linje
    for (const inp of d.innhold.querySelectorAll('input')) inp.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); ok(); } };
    // i boksen ved punktet: vent til den har fått plassen sin, ellers ruller kartet
    if (beholder) setTimeout(() => { const f = q('stikkNord'); if (f) f.focus({ preventScroll: true }); }, 0);
    else q('stikkNord').focus();
  },

  slettStikkpunkt(p) {
    const app = this.app, liste = app.P.stikkpunkter || [];
    const i = liste.indexOf(p);
    if (i < 0) return;
    app.merk('slett stikkpunkt');
    liste.splice(i, 1);
    // flatene mister hjørnet; en flate med under tre hjørner er ingen flate
    const borte = [];
    for (const f of this.stikkflater()) f.punkter = f.punkter.filter(n => n !== p.navn);
    if (app.P.stikkflater) {
      app.P.stikkflater = app.P.stikkflater.filter(f => (f.punkter.length >= 3 ? true : (borte.push(f.navn), false)));
    }
    this.tegnStikkpunkter();
    app.planleggAutolagring();
    // var det det siste punktet i et ubestemt prosjekt, kommer førstevalget tilbake
    if (app.P.ubestemt) app.visAnleggsvalg();
    app.status(`Tok bort ${p.navn}` + (borte.length ? ` – ${borte.join(', ')} hadde for få hjørner igjen og er borte` : ''));
  },

  /* ---------------- flater mellom stikkpunktene ---------------- */

  /**
   * En flate er stikkpunkt koblet i rekkefølge til en lukket figur – det
   * maskinen skal grave etter. Flaten går gjennom høyden i hvert hjørne (se
   * Eksport.trekanter); ingen skråninger utenfor, ingen masser. Lagret som
   * navnene på hjørnene, så den følger punktene når de flyttes eller rettes.
   */
  stikkflater() { return (this.app.P && this.app.P.stikkflater) || []; },

  /** Hjørnepunktene i en flate, i rekkefølge – de som finnes. */
  flatepunkter(f) {
    const etterNavn = new Map(this.stikkpunkter().map(p => [p.navn, p]));
    return f.punkter.map(n => etterNavn.get(n)).filter(Boolean);
  },

  /** Flatene slik Eksport.makin vil ha dem: hjørnene med nord, øst og høyde. */
  stikkflaterTilFil() {
    return this.stikkflater().map(f => ({ navn: f.navn, punkt: this.flatepunkter(f).map(p => this.stikkKoordinater(p)) }));
  },

  /** Areal, og laveste og høyeste hjørne – det boksen ved flaten sier. */
  flatetall(f) {
    const k = this.flatepunkter(f).map(p => this.stikkKoordinater(p));
    let a = 0;
    for (let i = 0; i < k.length; i++) { const p = k[i], q = k[(i + 1) % k.length]; a += p.e * q.n - q.e * p.n; }
    const z = k.map(q => q.z).filter(Number.isFinite);
    return { areal: Math.abs(a) / 2, min: z.length ? Math.min(...z) : NaN, maks: z.length ? Math.max(...z) : NaN, utenHoyde: k.length - z.length };
  },

  /**
   * Lag en flate av stikkpunktene. Man krysser av hvilke, og de kobles i
   * rekkefølgen de står. Krysser kantene hverandre – man satte punktene i en
   * annen rekkefølge enn man går rundt – prøves rekkefølgen rundt midten,
   * og svaret sier at den ble lagt om.
   */
  lagStikkflate() {
    const app = this.app;
    const alle = this.stikkpunkter();
    if (alle.length < 3) { app.status('En flate trenger minst tre punkt – sett eller skriv inn flere først'); return; }
    let nr = this.stikkflater().length + 1;
    while (this.stikkflater().some(f => f.navn === 'Flate ' + nr)) nr++;
    const brukt = new Set(this.stikkflater().flatMap(f => f.punkter));
    // står det alt flater, foreslås punktene som ikke er med i noen; ellers alle
    const foreslatt = alle.filter(p => !brukt.has(p.navn));
    const kryss = (foreslatt.length >= 3 ? foreslatt : alle).map(p => p.navn);
    const rader = alle.map(p => {
      const k = this.stikkKoordinater(p);
      return `<label class="avkryss"><input type="checkbox" data-flatepunkt="${escapeHtml(p.navn)}"${kryss.includes(p.navn) ? ' checked' : ''}>
        ${escapeHtml(p.navn)} <span class="sone">${Number.isFinite(k.z) ? Rapport.tall(k.z, 2) + ' moh' : 'uten høyde'}</span></label>`;
    }).join('<br>');
    const d = this._dialog('Flate av punktene', `
      <div class="makinfelt"><label for="flateNavn">Navn</label>
        <input id="flateNavn" class="minivalg" autocomplete="off" value="${escapeHtml('Flate ' + nr)}"></div>
      <p class="notis">Punktene kobles i rekkefølgen under til en lukket figur. Flaten går gjennom høyden i hvert
        punkt, og kommer i Makin-fila som en flate maskinen kan grave etter.</p>
      <fieldset class="rormaal makinliste">${rader}</fieldset>
      <p class="raud" id="flateMelding" hidden></p>
      <div class="knapperad" style="justify-content:flex-end">
        <button class="knapp" id="flateAvbryt">Avbryt</button>
        <button class="knapp primaer" id="flateOk">Lag flate</button>
      </div>`);
    const q = id => d.innhold.querySelector('#' + id);
    const melding = s => { q('flateMelding').textContent = s; q('flateMelding').hidden = false; };
    q('flateAvbryt').onclick = () => d.lukk();
    q('flateOk').onclick = () => {
      const navn = q('flateNavn').value.trim();
      if (!navn) { melding('Gi flaten et navn'); return; }
      if (this.stikkflater().some(f => f.navn === navn)) { melding(`Det finnes alt en flate som heter ${navn}`); return; }
      const valgt = [...d.innhold.querySelectorAll('[data-flatepunkt]')].filter(b => b.checked).map(b => b.dataset.flatepunkt);
      if (valgt.length < 3) { melding('Kryss av minst tre punkt'); return; }
      const xy = n => { const k = this.stikkKoordinater(alle.find(p => p.navn === n)); return { x: k.e, y: k.n }; };
      let rekke = valgt, lagtOm = false;
      let t = Eksport.trekanter(rekke.map(xy));
      if (t.feil && Eksport.krysserSeg(rekke.map(xy))) {
        // rundt midten: riktig for enhver figur der hvert hjørne ses fra midten
        const p = rekke.map(xy), mx = p.reduce((s, a) => s + a.x, 0) / p.length, my = p.reduce((s, a) => s + a.y, 0) / p.length;
        const rundt = rekke.map((n, i) => ({ n, v: Math.atan2(p[i].y - my, p[i].x - mx) })).sort((a, b) => a.v - b.v).map(o => o.n);
        const t2 = Eksport.trekanter(rundt.map(xy));
        if (!t2.feil) { rekke = rundt; t = t2; lagtOm = true; }
      }
      if (t.feil) { melding('Kan ikke lage flaten: ' + t.feil); return; }
      if (!d.lukk()) return;
      app.merk('ny flate');
      if (!Array.isArray(app.P.stikkflater)) app.P.stikkflater = [];
      const f = { navn, punkter: rekke };
      app.P.stikkflater.push(f);
      this.tegnStikkpunkter();
      app.planleggAutolagring();
      const tall = this.flatetall(f);
      app.status(`${navn}: ${rekke.length} hjørner, ${Rapport.tall(tall.areal, 0)} m²`
        + (Number.isFinite(tall.min) ? `, ${Rapport.tall(tall.min, 2)}–${Rapport.tall(tall.maks, 2)} moh` : '')
        + (lagtOm ? ` · rekkefølgen krysset seg selv og er lagt rundt midten: ${rekke.join(' → ')}` : '')
        + (tall.utenHoyde ? ` · ${tall.utenHoyde} hjørne${tall.utenHoyde > 1 ? 'r' : ''} uten høyde – flaten kommer ikke med i Makin-fila før de har det` : '')
        + ' – last ned til Makin fra boksen ved flaten eller i eksportfanen');
    };
  },

  slettStikkflate(f) {
    const app = this.app, liste = app.P.stikkflater || [];
    const i = liste.indexOf(f);
    if (i < 0) return;
    app.merk('slett flate');
    liste.splice(i, 1);
    this.tegnStikkpunkter();
    app.planleggAutolagring();
    app.status(`Tok bort ${f.navn} – punktene står`);
  },

  /** Boksen ved en flate: navn, areal, høyder, Makin og Slett. */
  visStikkflate(f, latlng) {
    const tall = this.flatetall(f);
    const d = document.createElement('div');
    d.className = 'koordinatboks';
    d.innerHTML = `<b>${escapeHtml(f.navn)}</b><br>${escapeHtml(f.punkter.join(' → '))}<br>`
      + `${Rapport.tall(tall.areal, 1)} m²<br>`
      + (Number.isFinite(tall.min) ? `Høyde ${Rapport.tall(tall.min, 2)}–${Rapport.tall(tall.maks, 2)} moh<br>` : '')
      + (tall.utenHoyde ? `<span class="raud">${tall.utenHoyde} hjørne${tall.utenHoyde > 1 ? 'r' : ''} uten høyde</span><br>` : '');
    const knapp = (tekst, tittel, gjor) => {
      const b = document.createElement('button');
      b.className = 'knapp'; b.textContent = tekst; b.title = tittel;
      b.onclick = e => { L.DomEvent.stopPropagation(e); gjor(); };
      d.appendChild(b); d.appendChild(document.createTextNode(' '));
    };
    knapp('Makin', 'Last ned punktene og flatene til Makin-maskinen', () => this.lastNedStikkMakin());
    knapp('Slett flate', 'Ta bort flaten – punktene blir stående', () => { this.kart.closePopup(); this.slettStikkflate(f); });
    L.popup({ autoPanPadding: [20, 20], autoPanPaddingTopLeft: [20, 70] }).setLatLng(latlng).setContent(d).openOn(this.kart);
  },

  tegnStikkpunkter() {
    if (!this.lag.stikk) return;
    this.lag.stikk.clearLayers();
    // flatene under punktene, så punktene kan trykkes og dras oppå dem
    for (const f of this.stikkflater()) {
      const hj = this.flatepunkter(f);
      if (hj.length < 3) continue;
      const poly = L.polygon(hj.map(p => [p.lat, p.lon]), { color: '#c0392b', weight: 2, fillOpacity: 0.12, className: 'stikkflate' })
        .bindTooltip(escapeHtml(f.navn), { sticky: true, className: 'stikketikett' })
        .addTo(this.lag.stikk);
      // i «Sett punkt» er klikket et nytt punkt også inne i en flate; ellers boksen ved flaten
      poly.on('click', e => {
        L.DomEvent.stop(e);
        if (this.modus === 'settPunkt') this.settStikkpunkt(e.latlng); else this.visStikkflate(f, e.latlng);
      });
    }
    for (const p of this.stikkpunkter()) {
      const m = L.marker([p.lat, p.lon], {
        draggable: true, keyboard: false,
        icon: L.divIcon({ className: '', html: '<div class="stikk-markor"></div>', iconSize: [14, 14], iconAnchor: [7, 7] })
      }).bindTooltip(escapeHtml(p.navn), { permanent: true, direction: 'right', offset: [8, 0], className: 'stikketikett' })
        .addTo(this.lag.stikk);
      // klikket er punktets – i «Sett punkt» skal det ikke bli et nytt punkt oppå
      m.on('click', e => { L.DomEvent.stop(e); this.visKoordinater(m.getLatLng()); });
      m.on('dragstart', () => this.app.merk('flyttet stikkpunkt'));
      m.on('dragend', () => {
        const ll = m.getLatLng();
        p.lat = ll.lat; p.lon = ll.lng;
        // dratt: punktet står der musa slapp det, ikke på tallene som ble skrevet
        delete p.utm;
        this.app.planleggAutolagring();
        // flaten følger hjørnet
        if (this.stikkflater().some(f => f.punkter.includes(p.navn))) this.tegnStikkpunkter();
        this.visKoordinater(ll);
        // dratt ut av terrenget som er hentet: hent det, og vis boksen med høyden
        if (!Number.isFinite(this.stikkKoordinater(p).z)) {
          this.hentStikkHoyder().then(() => { if (Number.isFinite(this.stikkKoordinater(p).z)) this.visKoordinater(m.getLatLng()); });
        }
      });
    }
  },

  /** Alle stikkpunktene som tabell: overskrift og én linje per punkt, tabulator mellom. */
  stikkTabell() {
    // millimeter: et punkt man har skrevet inn med tre desimaler, skal ikke kappes
    const t = v => (Number.isFinite(v) ? v.toFixed(3).replace('.', ',') : '');
    return ['Punkt\tNord\tØst\tHøyde'].concat(this.stikkpunkter().map(p => {
      const k = this.stikkKoordinater(p);
      return [k.navn, t(k.n), t(k.e), t(k.z)].join('\t');
    })).join('\n');
  },

  /**
   * Stikkpunktene som KOF, kode STIKK. KOF krever høyde i hvert punkt, så et
   * punkt utenfor det hentede terrenget kan ikke være med – det står i
   * svaret, ikke skrevet med en høyde som ikke finnes.
   */
  async lastNedStikkKof() {
    const app = this.app;
    await this.hentStikkHoyder();
    const alle = this.stikkpunkter().map(p => this.stikkKoordinater(p));
    const med = alle.filter(k => Number.isFinite(k.z)), uten = alle.filter(k => !Number.isFinite(k.z));
    if (!med.length) { app.status('Ingen av punktene har høyde ennå – terrenget er ikke hentet der de står'); return; }
    let rader;
    try {
      rader = Eksport.kofHode(app, uten.length ? [`Uten høyde, ikke med: ${uten.map(k => k.navn).join(', ')}`] : []);
    } catch (e) { app.status(e.message); return; }
    for (const k of med) rader.push(Eksport.kofPunkt(k.navn, 'STIKK', k.n, k.e, k.z));
    Rapport.lastNed(Rapport.filnavn('_stikkpunkt.kof'), rader.join('\r\n') + '\r\n', 'text/plain;charset=utf-8');
    app.status(`Lastet ned ${med.length} stikkpunkt som KOF`
      + (uten.length ? ` – ${uten.map(k => k.navn).join(', ')} mangler høyde og er ikke med` : ''));
  },

  /** Stikkpunktene som punkt til iCON-skriveren (Eksport.icon), kode STIKK som i KOF. */
  stikkIconPunkter() {
    return this.stikkpunkter().map(p => Object.assign(this.stikkKoordinater(p), { kode: 'STIKK' }));
  },

  async lastNedStikkIcon() {
    const app = this.app;
    if (!this.stikkpunkter().length) { app.status('Ingen punkt å laste ned – sett et punkt i kartet først'); return; }
    await this.hentStikkHoyder();
    let r;
    try { r = Eksport.icon(this.stikkIconPunkter()); } catch (e) { app.status(e.message); return; }
    Rapport.lastNed(Rapport.filnavn('_stikkpunkt.xml'), r.tekst, 'application/xml;charset=utf-8');
    app.status(`Lastet ned ${r.antall} stikkpunkt for iCON (LandXML, EUREF89 UTM${app.sone})`
      + (r.uten.length ? ` – ${r.uten.join(', ')} har ikke høyde og står som 2D-punkt` : ''));
  },

  /** Stikkpunktene til Makin-maskinen (Eksport.makin). Uten høyde er punktet ikke med. */
  async lastNedStikkMakin() {
    const app = this.app;
    if (!this.stikkpunkter().length) { app.status('Ingen punkt å laste ned – sett et punkt i kartet først'); return; }
    await this.hentStikkHoyder();
    const r = Eksport.makin(this.stikkIconPunkter(), app.sone, this.stikkflaterTilFil());
    if (!r.antall) { app.status('Ingen av punktene har høyde – terrenget kunne ikke hentes der de står'); return; }
    Rapport.lastNed(Rapport.filnavn('_stikkpunkt_Makin.xml'), r.tekst, 'application/xml;charset=utf-8');
    app.status(`Lastet ned ${r.antall} stikkpunkt`
      + (r.flater.length ? ` og ${r.flater.length === 1 ? 'flaten ' + r.flater[0] : r.flater.length + ' flater'}` : '')
      + ` til Makin (EUREF89 UTM${app.sone}) – last fila opp i prosjektets Filer i Makin`
      + (r.uten.length ? ` · ${r.uten.join(', ')} har ikke høyde og er ikke med` : '')
      + (r.flatefeil.length ? ` · ikke med: ${r.flatefeil.join('; ')}` : ''));
  },

  /** Tegner linjeføring, knekkpunkt og fotavtrykk pa nytt. */
  /**
   * Tegner tomta: omriss, hjørner som kan dras, og en stiplet strek fra siste
   * hjørne tilbake til det første mens man holder pa.
   *
   * Den stiplede streken er der fordi et polygon under tegning ellers ser ut
   * som en apen linje. Man ser ikke hva man holder pa a lage før man lukker
   * det, og da er det for sent a se at formen ble feil.
   */
  /**
   * Farger hele tomta etter hvor dypt det skal graves og hvor høyt det skal
   * fylles - skjæringen rød, fyllingen grønn, sterkere farge jo mer.
   *
   * Dette er det som svarer til fotavtrykket pa en veg: ett bilde som viser
   * hele anlegget pa én gang. Tallene sier at det er 3800 m³ skjæring, men ikke
   * om det er ett hjørne som star for alt eller om det ligger jevnt utover - og
   * det er den forskjellen som avgjør hvordan man legger opp arbeidet.
   *
   * Skraningscellene utenfor tomta er med. Uten dem stopper fargen brått i
   * tomtekanten, og da ser man ikke utslaget mot naboen - som ofte er det som
   * avgjør om løsningen gar.
   */
  tegnTomtefarger() {
    const app = this.app;
    if (this.lag.tomtefarger) { this.kart.removeLayer(this.lag.tomtefarger); this.lag.tomtefarger = null; }
    if (!app.erTomt() || !app.resultat || !app.resultat.rutenett || !app.resultat.rutenett.length) return;
    if (!document.getElementById('visTomtefarger')
      || !document.getElementById('visTomtefarger').checked) return;

    const celler = app.resultat.rutenett;
    const rute = Math.max(0.25, app.P.mal.rutestorrelse || 1);
    let minX = Infinity, maksX = -Infinity, minY = Infinity, maksY = -Infinity, maksAvvik = 0;
    for (const c of celler) {
      minX = Math.min(minX, c.x); maksX = Math.max(maksX, c.x);
      minY = Math.min(minY, c.y); maksY = Math.max(maksY, c.y);
      maksAvvik = Math.max(maksAvvik, Math.abs(c.d));
    }
    if (!(maksAvvik > 0.01)) return;
    const nb = Math.round((maksX - minX) / rute) + 1;
    const nh = Math.round((maksY - minY) / rute) + 1;
    if (nb < 2 || nh < 2 || nb * nh > 4e6) return;

    const lerret = document.createElement('canvas');
    lerret.width = nb; lerret.height = nh;
    const g = lerret.getContext('2d');
    const bilde = g.createImageData(nb, nh);
    const d = bilde.data;
    for (const c of celler) {
      const i = Math.round((c.x - minX) / rute);
      const j = nh - 1 - Math.round((c.y - minY) / rute);   // bildet har y nedover
      if (i < 0 || i >= nb || j < 0 || j >= nh) continue;
      const k = (j * nb + i) * 4;
      /* Kvadratrota gjør at de grunne partiene ogsa synes. Med lineær skala
         forsvinner alt under en meter nar ett hjørne er ti meter dypt, og da
         ser tomta ut som om den er urørt der den faktisk skal graves. */
      const styrke = Math.min(1, Math.sqrt(Math.abs(c.d) / maksAvvik));
      if (c.d > 0) { d[k] = 216; d[k + 1] = 30; d[k + 2] = 40; }     // skjæring
      else { d[k] = 52; d[k + 1] = 160; d[k + 2] = 90; }             // fylling
      d[k + 3] = Math.round(40 + 175 * styrke) * (c.inne ? 1 : 0.75);
    }
    g.putImageData(bilde, 0, 0);

    const sone = app.sone;
    const hj = (x, y) => { const g2 = Geo.fraUtm(x, y, sone); return [g2.lat, g2.lon]; };
    const grenser = L.latLngBounds(
      hj(minX - rute / 2, minY - rute / 2),
      hj(maksX + rute / 2, maksY + rute / 2));
    this.lag.tomtefarger = L.imageOverlay(lerret.toDataURL(), grenser, { opacity: 0.85 });
    this.lag.tomtefarger.addTo(this.kart);
    this.lag.tomtefarger.bringToFront();
    if (this.lag.tomt) this.lag.tomt.bringToFront();
  },

  /**
   * Målene rett i kartet: lengden på hver kant og arealet i midten.
   *
   * Det er her man leser dem. A matte se ned i et panel for a vite om den ene
   * siden ble 32 eller 34 meter er tungvint - malet hører hjemme pa streken det
   * gjelder, slik det star pa en situasjonsplan.
   *
   * Etiketten sier ogsa hva slags behandling kanten har fatt, sa man ser med én
   * gang hvilken side som er sprengt vegg og hvilken som er planert skraning.
   * Klikk pa den, sa legger snittet seg vinkelrett pa nettopp den kanten.
   */
  /**
   * Skråningslinja - der skråningen møter terrenget.
   *
   * Det samme som fotavtrykket pa en veg, og like viktig: tomta er kanskje
   * 50 x 70 m, men med fire meters skjæring i morene gar skraningen ti meter ut
   * hele veien rundt, og da er det 70 x 90 m som blir berørt. Star naboen elleve
   * meter unna, gar det - star han ni, gjør det ikke.
   *
   * Rød der det skjæres, grønn der det fylles, slik profilene er farget.
   *
   * Er den ferdige flaten regnet innover fra en yttergrense, tegnes ogsa den,
   * sa man ser hvor mye plass som faktisk blir igjen.
   */
  tegnSkraningslinje() {
    const app = this.app;
    if (!this.lag.skraningsfot) this.lag.skraningsfot = L.layerGroup().addTo(this.kart);
    this.lag.skraningsfot.clearLayers();
    if (!app.erTomt() || !app.terreng) return;
    const t = app.P.tomt;
    const p = app.tomtIUtm(t);
    if (p.length < 3 || t.nivaa.kote == null) return;

    /* Gikk innrykket ikke opp, finnes det ingen ferdig flate a marsjere fra.
       Her sto `app._innerflate || p`, og da ble skraningen tegnet fra det man
       hadde TEGNET - altsa fra yttergrensa og enda lenger ut. Streken gikk
       titalls meter forbi grensa man nettopp hadde sagt at ingenting skulle
       utenfor, og det sa ut som om programmet ikke brydde seg om valget. */
    if (t.omrissBetyr === 'yttergrense' && !app._innerflate) return;
    const indre = app._innerflate || p;
    const fot = Tomtmasser.skraningsfot({
      tomt: { punkter: indre, kanter: t.kanter, nivaa: app.tomtenivaaIUtm(t) },
      mal: app.P.mal, terreng: app.terreng, fjell: app.fjellmodellIUtm(),
      // streken stopper i grensa, akkurat som gravemaskinen ma
      grense: t.omrissBetyr === 'yttergrense' ? p : null
    });
    if (!fot.length) return;
    const hj = q => { const g = Geo.fraUtm(q.x, q.y, app.sone); return [g.lat, g.lon]; };

    /* Tegnes i biter etter type, sa fargen skifter der skjæring gar over i
       fylling. Én strek i én farge ville skjult nettopp det skiftet - og det er
       der man ma se etter, for det er der de to skraningene møtes. */
    /* Gar skraningen utenfor det tegnede omrisset, males den strekningen opp
       tykk og varslende. Ellers ser det ut som en feil at streken krysser
       grensa - og det er nettopp den strekningen som er svaret pa hvor muren ma
       sta. */
    /* MERKINGEN SKAL SI HVOR GALT DET ER, IKKE BARE AT GRENSA BLE RØRT.
       Her ble hver strekning som møtte grensa malt opp tykk og rød-stiplet, og
       det leses som en feil. Men skraningen blir brattet opp til den nar bakken
       - og blir den 1:1,8 der standarden er 1:2,0, er det ingenting a varsle
       om. Blir den 1:0,4, er det ikke lenger en skraning men en vegg, og DET
       ma man se.

       Derfor males den mot standarden for nettopp den kanten:
         innenfor standarden      vanlig strek
         brattere enn standarden  tynn stiplet - «se her»
         brattere enn 1:0,5       tykk stiplet - her ma det mur eller sprengt vegg */
    const mal = app.P.mal;
    const kantFor = i => (t.kanter && t.kanter[i]) || {};
    const alvor = f => {
      /* Punkt der det kreves brattere enn en sprengt bergvegg har ingen
         helning å måle – de har ingen løsning i det hele tatt. De skal merkes
         sterkest, ikke svakest, og uten dette tegnet de seg som helt vanlige
         streker fordi `tvunget` står på null der. */
      if (f.umulig) return 2;
      if (t.omrissBetyr !== 'yttergrense' || !(f.tvunget > 0)) return 0;
      const k = kantFor(f.kant);
      const standard = f.type === 'skjaering'
        ? (k.skjaeringLosmasse != null ? k.skjaeringLosmasse : mal.skjaeringLosmasse)
        : (k.fylling != null ? k.fylling : mal.fylling);
      if (f.tvunget < 0.5) return 2;                       // en vegg, ikke en skraning
      if (f.tvunget < (standard || 2) * 0.9) return 1;     // brattere enn N200 gir
      return 0;
    };

    let bit = [], forrige = null, forrigeUte = null;
    const tøm = () => {
      if (bit.length > 1) {
        const grunn = forrige === 'fylling' ? Farger.fylling : Farger.skjaering;
        L.polyline(bit, forrigeUte === 2
          ? { color: Farger.skjaering, weight: 3.5, opacity: 1, dashArray: '2 4' }
          : forrigeUte === 1
            ? { color: grunn, weight: 2.4, opacity: 1, dashArray: '6 3' }
            : {
              color: grunn, weight: 1.8, opacity: 0.95,
              dashArray: forrige === 'apen' ? '3 5' : null
            }).addTo(this.lag.skraningsfot);
      }
      bit = [];
    };
    for (const f of fot.concat([fot[0]])) {
      const ute = alvor(f);
      if (forrige !== null && (f.type !== forrige || ute !== forrigeUte)) { bit.push(hj(f)); tøm(); }
      forrige = f.type; forrigeUte = ute;
      bit.push(hj(f));
    }
    tøm();

    // den ferdige flaten, nar den er regnet innover fra yttergrensa
    if (app._innerflate) {
      L.polygon(app._innerflate.map(hj), {
        color: Farger.veg, weight: 2, fillColor: Farger.veg, fillOpacity: 0.10,
        dashArray: '6 4'
      }).addTo(this.lag.skraningsfot);
    }
  },

  tegnTomtemal() {
    const app = this.app;
    if (!this.lag.tomtemal) this.lag.tomtemal = L.layerGroup().addTo(this.kart);
    this.lag.tomtemal.clearLayers();
    if (!app.erTomt()) return;
    const t = app.P.tomt;
    if (!t || t.punkter.length < 3) return;
    const p = app.tomtIUtm(t);
    if (p.length < 3) return;
    const kanter = Tomt.kanter(p);
    const bf = app.bakkefaktor();
    const kort = Tomt.Kantkort;

    kanter.forEach(k => {
      const i = k.nr;                 // punktnummer, ikke plass i lista
      const kant = (t.kanter && t.kanter[i]) || {};
      const type = kant.type || 'skraning';
      const midt = Geo.fraUtm((k.a.x + k.b.x) / 2, (k.a.y + k.b.y) / 2, app.sone);
      const valgt = Tomteprofil.retning === 'kant' + i;
      const html = `<div class="kantmal type-${type}${valgt ? ' valgt' : ''}" data-kant="${i}">`
        + `<b>Side ${i + 1} · ${(k.lengde * bf).toFixed(1)} m</b>`
        + `<span>${kort[type] || type}</span></div>`;
      const m = L.marker([midt.lat, midt.lon], {
        interactive: true,
        icon: L.divIcon({ className: '', html, iconSize: [0, 0] })
      });
      /* Klikk pa etiketten apner en liten boks der behandlingen byttes.
         Her sto det at et klikk bare valgte snittet, og da matte man ned i
         tabellen for a bytte fra grøft til sprengt vegg - to steder for det som
         er én tanke. Na gjøres begge deler der man peker. */
      m.bindPopup(() => {
        const d = document.createElement('div');
        d.className = 'kantboks';
        d.innerHTML = `<b>Side ${i + 1}</b><div class="mal">${(k.lengde * bf).toFixed(1)} m</div>`;
        const velg = document.createElement('select');
        velg.innerHTML = Object.entries(Tomt.Kanttyper).map(([v, n]) =>
          `<option value="${v}"${v === type ? ' selected' : ''}>${n}</option>`).join('');
        velg.onchange = () => {
          app.merk('kantbehandling');
          if (!Array.isArray(t.kanter)) t.kanter = [];
          t.kanter[i] = Object.assign({}, t.kanter[i], { type: velg.value });
          this.kart.closePopup();
          app.visKanttabell();
          app.visSnittvelger();
          app.beregnTomt();
        };
        d.appendChild(velg);
        const kn = document.createElement('button');
        kn.className = 'knapp';
        kn.textContent = 'Vis snitt her';
        kn.onclick = () => {
          Tomteprofil.retning = 'kant' + i;
          const v2 = document.getElementById('tp_retning');
          if (v2) v2.value = 'kant' + i;
          Tomteprofil.tegn();
          this.kart.closePopup();
          this.tegnTomtemal();
          app.status(`Snitt vinkelrett på side ${i + 1} – ${kort[type] || type}`);
        };
        d.appendChild(kn);
        return d;
      });
      m.addTo(this.lag.tomtemal);
    });

    const tp = Tomtmasser.tyngdepunktAv(p);
    const senter = Geo.fraUtm(tp.x, tp.y, app.sone);
    const areal = Tomt.areal(p) * bf * bf;
    /* Tallene skal bare vises nar de FINNES. Her sto det `r && r.sum`, og et
       tomt sum-objekt er sant - sa Math.round(undefined) ga «NaN m³ skjæring»
       midt i kartet nar beregningen ikke gikk opp. Det ser ut som om programmet
       er i stykker, mens det egentlig var noe brukeren kunne rettet. */
    const r = app.resultat;
    const harTall = r && r.sum && Number.isFinite(r.sum.skjaering) && Number.isFinite(r.sum.fylling);
    let under;
    if (harTall) {
      under = `<span>${Math.round(r.sum.skjaering).toLocaleString('nb-NO')} m³ skjæring · `
        + `${Math.round(r.sum.fylling).toLocaleString('nb-NO')} m³ fylling</span>`;
    } else if (r && r.merknader && r.merknader.length) {
      under = `<span class="feil">${escapeHtml(r.merknader[0].tekst.slice(0, 70))}</span>`;
    } else {
      under = '<span>sett et ferdig nivå under «Høyde»</span>';
    }
    /* Er tomta tegnet som yttergrense, er det tallet man leser her den FERDIGE
       flaten, ikke det man tegnet. Ellers ser man 1128 m² og tror det er
       plassen man far - mens skraningene har spist det meste. */
    const yttergrense = t.omrissBetyr === 'yttergrense';
    const ferdigAreal = yttergrense && app._innerflate
      ? Tomt.areal(app._innerflate) * bf * bf : null;
    L.marker([senter.lat, senter.lon], {
      interactive: false,
      icon: L.divIcon({
        className: '',
        html: '<div class="tomtemal-areal">'
          + `<b>${Math.round(ferdigAreal != null ? ferdigAreal : areal).toLocaleString('nb-NO')} m²</b>`
          + (ferdigAreal != null
            ? `<span>ferdig flate · tegnet ${Math.round(areal).toLocaleString('nb-NO')} m²</span>` : '')
          + under + '</div>',
        iconSize: [0, 0]
      })
    }).addTo(this.lag.tomtemal);
  },

  tegnTomt() {
    const app = this.app;
    this.lag.tomtHjorner.clearLayers();
    const t = app.erTomt() ? app.P.tomt : null;
    if (!t || !t.punkter.length) {
      this.lag.tomt.setLatLngs([]);
      this.lag.tomtHjelp.setLatLngs([]);
      return;
    }
    const pkt = t.punkter.map(p => [p.lat, p.lon]);

    if (pkt.length >= 3 && this.modus !== 'tegnTomt') {
      this.lag.tomt.setLatLngs(pkt);
      this.lag.tomtHjelp.setLatLngs([]);
    } else {
      // under tegning: hard strek langs det som er tegnet, stiplet tilbake til start
      this.lag.tomt.setLatLngs([]);
      this.lag.tomtHjelp.setLatLngs(pkt.length >= 3 ? pkt.concat([pkt[0]]) : pkt);
    }

    this.tegnTomtemal();
    t.punkter.forEach((pt, i) => {
      const m = L.marker([pt.lat, pt.lon], {
        draggable: true,
        icon: L.divIcon({ className: '', html: '<div class="ip-markor"></div>', iconSize: [13, 13], iconAnchor: [6.5, 6.5] })
      });
      m.on('dragstart', () => app.merk('flytt tomtehjørne ' + (i + 1)));
      m.on('drag', ev => {
        pt.lat = ev.latlng.lat; pt.lon = ev.latlng.lng;
        const na = t.punkter.map(q => [q.lat, q.lon]);
        if (this.lag.tomt.getLatLngs()[0] && this.lag.tomt.getLatLngs()[0].length) this.lag.tomt.setLatLngs(na);
        else this.lag.tomtHjelp.setLatLngs(na.concat([na[0]]));
      });
      m.on('dragend', () => app.tomtEndret());
      m.bindPopup(() => {
        const d = document.createElement('div');
        d.innerHTML = `<b>Hjørne ${i + 1}</b> av ${t.punkter.length}<br>`;
        const knapp = document.createElement('button');
        knapp.className = 'knapp';
        knapp.textContent = 'Slett hjørnet';
        knapp.onclick = () => {
          if (t.punkter.length <= 3) { app.status('En tomt kan ikke ha færre enn tre hjørner'); return; }
          app.merk('slett tomtehjørne');
          t.punkter.splice(i, 1);
          /* Kantbehandlingen ligger indeksert pa punktnummer. Sletter man et
             hjørne uten a flytte lista med, blir alt etter det forskjøvet én
             plass: sprengt vegg pa side 4 blir plutselig staende pa side 3.
             Det synes ikke i tallene før noen ser pa kartet. */
          if (Array.isArray(t.kanter) && t.kanter.length) t.kanter.splice(i, 1);
          this.kart.closePopup();
          app.tomtEndret();
        };
        d.appendChild(knapp);
        return d;
      });
      m.addTo(this.lag.tomtHjorner);
    });
  },

  /**
   * De ANDRE anleggene, tegnet som en dempet bakgrunn.
   *
   * Dette er hele grunnen til at flere anlegg i samme prosjekt er verdt noe.
   * Ligger tomta og vegen i hver sin fil, ser man aldri om snuplassen treffer
   * vegen, om to tomter overlapper, eller om fyllingsfoten fra den ene havner
   * inni den andre. Med dem på samme kart ser man det uten å regne.
   *
   * DEMPET, OG UTEN HÅNDTAK. De er noe å se, ikke noe å dra i: ett sett
   * håndtak på skjermen om gangen, ellers vet man ikke hvilket anlegg man
   * flytter. Et KLIKK på et av dem bytter dit – det er den raske veien mellom
   * anleggene når de ligger ved siden av hverandre.
   */
  /**
   * Senterlinja til et anlegg som ikke er det aktive, med kurvene.
   *
   * `App.byggLinje()` bygger fra `P.ip`, altså aksessoren som peker på det
   * AKTIVE anlegget – den kan ikke brukes her uten å bytte anlegg først, og et
   * bytte for å tegne en bakgrunn ville regnet om hele prosjektet. Linjeføringen
   * tar imot punktene direkte, så det er nok å mate den.
   */
  anleggslinje(a) {
    const app = this.app;
    if (!a.ip || a.ip.length < 2) return [];
    const sone = app.sone || Geo.sone(a.ip[0].lon);
    const ip = a.ip.map(p => {
      const u = Geo.tilUtm(p.lat, p.lon, sone);
      return { x: u.x, y: u.y, r: p.r || 0 };
    });
    let linje;
    try { linje = new Linjeforing(ip); } catch (e) { linje = null; }
    if (!linje || !(linje.lengde > 0)) return a.ip.map(q => [q.lat, q.lon]);
    const ut = [];
    // samme steg som den aktive linja bruker: tett nok til at kurvene er kurver
    const steg = Math.max(2, linje.lengde / 400);
    for (let s = 0; s <= linje.lengde; s += steg) {
      const p = linje.punktVed(s);
      if (!p || !Number.isFinite(p.x)) continue;
      const ll = Geo.fraUtm(p.x, p.y, sone);
      ut.push([ll.lat, ll.lon]);
    }
    const sl = linje.punktVed(linje.lengde);
    if (sl && Number.isFinite(sl.x)) {
      const ll = Geo.fraUtm(sl.x, sl.y, sone);
      ut.push([ll.lat, ll.lon]);
    }
    return ut.length > 1 ? ut : a.ip.map(q => [q.lat, q.lon]);
  },

  tegnAndreAnlegg() {
    const app = this.app;
    /* EGEN RUTE, UNDER ALT DET AKTIVE.
       Her lå bakgrunnen i vanlig overlayPane. Den opprettes ved første tegn(),
       altså ETTER alle de aktive lagene, og `clearLayers()` + ny `addTo` legger
       banene sist i SVG-gruppa på nytt hver eneste gang. Da lå en dempet
       bakgrunnstomt ØVERST: et klikk rett på den aktive senterlinja traff
       tomteflaten i stedet, og «sett inn knekkpunkt» var dødt overalt der en
       bakgrunnstomt dekket. Et eget lag med lavere z-indeks kan ikke havne
       oppå, uansett hvilken rekkefølge det tegnes i. */
    if (!this.kart.getPane('andreAnlegg')) {
      const rute = this.kart.createPane('andreAnlegg');
      rute.style.zIndex = 390;                 // overlayPane er 400
    }
    if (!this.lag.andre) this.lag.andre = L.layerGroup().addTo(this.kart);
    this.lag.andre.clearLayers();
    if (!app.P || !Array.isArray(app.P.anlegg) || app.P.anlegg.length < 2) return;
    for (const a of app.P.anlegg) {
      if (a.id === app.P.aktivt) continue;
      /* KLIKKET BYTTER BARE I REDIGER, OG DET STOPPER HER.
         Uten vakten kunne man ikke sette et fjellpunkt, tegne en veg eller måle
         noe sted der et bakgrunnsanlegg dekket: klikket byttet anlegg og kastet
         deg ut i Rediger i stedet. Samme oppskrift som klikket på den aktive
         senterlinja bruker – den sto ferdig åtte hundre linjer lenger opp. */
      const bytt = e => {
        if (this.modus !== 'rediger') return;
        L.DomEvent.stop(e);
        app.byttAnlegg(a.id);
      };
      const stil = { pane: 'andreAnlegg', color: Farger.blekkSvak, weight: 2, opacity: 0.55, dashArray: '7 5' };
      let midt = null;
      if (a.type === 'tomt' && a.tomt && a.tomt.punkter && a.tomt.punkter.length > 2) {
        const p = a.tomt.punkter.map(q => [q.lat, q.lon]);
        const f = L.polygon(p, Object.assign({ fillColor: Farger.blekkSvak, fillOpacity: 0.06 }, stil))
          .addTo(this.lag.andre);
        f.on('click', bytt);
        midt = f.getBounds().getCenter();
      } else if (a.type === 'tin' && a.tin && a.tin.punkter && a.tin.punkter.length > 2) {
        // ytterkanten av det innmålte terrenget
        const fl = app.tinFlate(a), sone = a.tin.sone || app.sone;
        if (fl && fl.kant.length > 2) {
          const ring = r => r.map(i => { const g = Geo.fraUtm(fl.punkter[i].e, fl.punkter[i].n, sone); return [g.lat, g.lon]; });
          const p = [ring(fl.kant)].concat((fl.ringer || []).filter(r => r !== fl.kant).map(ring));
          const f = L.polygon(p, Object.assign({ fillColor: Farger.blekkSvak, fillOpacity: a.tin.bruk ? 0.12 : 0.03 }, stil))
            .addTo(this.lag.andre);
          f.on('click', bytt);
          midt = f.getBounds().getCenter();
        }
      } else if (a.type === 'veg' && a.ip && a.ip.length > 1) {
        /* SENTERLINJA, IKKE KNEKKPUNKTLINJA.
           Her sto de rå ip-punktene bundet sammen med rette streker. Den aktive
           vegen tegnes derimot fra Linjeføringen, med kurvene. Med
           standardradius 30 m ligger knekkpunktlinja opptil tolv meter fra der
           vegen faktisk går i hver sving – og «treffer snuplassen vegen?» er
           nøyaktig det spørsmålet bakgrunnen finnes for å svare på. */
        const p = this.anleggslinje(a);
        const f = L.polyline(p, stil).addTo(this.lag.andre);
        f.on('click', bytt);
        midt = f.getBounds().getCenter();
      } else if (a.type === 'ror' && a.ror
        && ((a.ror.punkter && a.ror.punkter.length) || (a.ror.plan && a.ror.plan.traseer.length))) {
        /* Rørene under vegen er nettopp det man vil se når vegen tegnes – og
           det andre røranlegget er det man vil se når man står i det ene. */
        const ramme = this.tegnAnnetRor(a, bytt);
        if (ramme.isValid()) midt = ramme.getCenter();
      }
      /* Et anlegg uten geometri har ingenting å tegne, og skal heller ikke få
         et navnemerke svevende midt i kartet. */
      if (midt) {
        L.marker(midt, { icon: L.divIcon({ className: 'maaltomt', html: '' }), interactive: false })
          .bindTooltip(this.app.anleggsmerke(a) + ' ' + (a.navn || a.type),
            { permanent: true, direction: 'center', className: 'anleggsmerkekart' })
          .addTo(this.lag.andre);
      }
    }
  },

  /** Strektykkelsen til et rør i kartet – følger dimensjonen, likt for alle anleggene. */
  rorVekt(k) {
    return Math.max(2, Math.min(6, 1.5 + ((k && k.dim) || 50) / 50));
  },

  /**
   * Et røranlegg som ikke er oppe, tegnet FULLT: fargene etter koden,
   * tykkelsen etter dimensjonen, punktobjektene og kummene. Står man i det
   * ene røranlegget, er det det andre man vil se – var det en grå strek, sto
   * man og byttet fram og tilbake for å se hvilket rør som var hvilket.
   *
   * BARE TIL Å SE PÅ. Ingen punkt å dra, ingen traser å sette inn knekker i,
   * ingen kontrollvarsler – det er det aktive anlegget sitt. Et klikk på et
   * rør i Rediger bytter dit, som før. Alt ligger i ruta `andreAnlegg`, under
   * det aktive, så et klikk på det aktive røret aldri treffer naboen.
   *
   * Ingenting regnes og ingenting endres: linjene bygges av punktene som de
   * står, slik kryssingskontrollen gjør (App._andreRor). Høydene til et tegnet
   * anlegg kommer av terrenget som alt er hentet; er det ikke hentet, tegnes
   * rørene stiplet, som i det aktive.
   *
   * @returns {L.LatLngBounds} rammen rundt det som ble tegnet
   */
  tegnAnnetRor(a, bytt) {
    const app = this.app, r = a.ror, lag = this.lag.andre, pane = 'andreAnlegg';
    const ramme = L.latLngBounds([]);
    const ll = p => Ror.tilLatLon(p, r.sone);
    const kode = k => (r.koder && r.koder[k]) || Ror.tolkKode(k);
    const t = (v, d) => Rapport.tall(v, d);
    const bf = typeof app.bakkefaktor === 'function' ? app.bakkefaktor() : 1;
    const navn = escapeHtml(a.navn || 'Rør');
    /* Et Makin-anlegg med en kopi telles ikke (App.telles). Det tegnes
       likevel – det kan hentes på nytt – men svakt, så kopien oppå er den man
       ser. */
    const telles = !app.telles || app.telles(a);
    const dekk = telles ? 0.85 : 0.25;
    const strek = (punkter, k, tips, ekstra) => {
      const p = punkter.map(ll);
      if (p.length < 2) return;
      const vekt = this.rorVekt(k);
      if (telles) {
        L.polyline(p, { pane, color: '#0b0b0c', weight: vekt + 2.5, opacity: 0.35, interactive: false }).addTo(lag);
      }
      L.polyline(p, Object.assign({ pane, color: Farger.ror(k.farge), weight: vekt, opacity: dekk, className: 'annetror' }, ekstra))
        .bindTooltip(tips, { sticky: true }).on('click', bytt).addTo(lag);
      ramme.extend(p);
    };
    let bygg = null;
    try {
      bygg = r.plan ? app.byggPlan(a) : Ror.byggLinjer(r, a.mal || Ror.StandardRormal, Ror.lagTilXY(r.sone, r.sone));
    } catch (e) {
      bygg = null;                 // et halvferdig anlegg skal ikke ta kartet med seg
    }
    if (!bygg) {
      // kunne det ikke bygges, står i det minste traseene der
      for (const tr of (r.plan && r.plan.traseer) || []) {
        const p = tr.punkter.map(q => [q.lat, q.lon]);
        L.polyline(p, { pane, color: Farger.blekkSvak, weight: 2, opacity: 0.55, dashArray: '7 5' }).on('click', bytt).addTo(lag);
        ramme.extend(p);
      }
      return ramme;
    }
    for (const l of bygg.linjer) {
      const k = kode(l.kode);
      strek(l.punkter, k, `${navn} · ${escapeHtml(l.kode)}${k.dim ? ' · ⌀' + k.dim : ''} · ${t(l.lengde * bf, 1)} m`);
    }
    // et tegnet anlegg før terrenget er hentet – og en skisse, som aldri får høyder
    for (const u of bygg.utenHoyde || []) {
      const k = kode(u.kode), skisse = u.grunn === 'skisse';
      strek(u.punkter, k, `${navn} · ${escapeHtml(u.kode)}${k.dim ? ' · ⌀' + k.dim : ''}`
        + (skisse ? ` · ${t((u.lengde || 0) * bf, 1)} m · skisse` : ' · uten høyder'), skisse ? null : { dashArray: '6 5' });
    }
    if (!telles) return ramme;
    // punktobjektene i et innmålt anlegg – kummer, muffer, sluk
    for (const p of bygg.objekter || []) {
      // klikket går videre til kartet – se punktobjektene i tegnRor
      L.marker(ll(p), {
        pane, keyboard: false, bubblingMouseEvents: true,
        icon: L.divIcon({ className: '', html: '<div class="ror-objekt"></div>', iconSize: [9, 9], iconAnchor: [4.5, 4.5] })
      }).bindTooltip(`${navn} · ${escapeHtml(p.kode)} · ${t(p.z, 2)} moh`, { direction: 'top' }).on('click', bytt).addTo(lag);
    }
    // kummene i et tegnet anlegg, i riktig størrelse
    for (const k of bygg.kummer || []) {
      L.circle(ll(k), { pane, radius: (k.diameter / 1000 + 0.2) / 2, color: Farger.blekk, weight: 1.5,
        fillColor: Farger.flate, fillOpacity: 0.9, className: 'plankum' })
        .bindTooltip(`${navn} · kum ${escapeHtml(k.id)} · Ø${k.diameter}`
          + (Number.isFinite(k.bunnlop) ? ` · bunnløp ${t(k.bunnlop, 2)}` : ''))
        .on('click', bytt).addTo(lag);
    }
    return ramme;
  },

  tegn() {
    const app = this.app, P = app.P;

    this.tegnStikkpunkter();
    this.tegnAndreAnlegg();
    this.tegnTomt();
    this.tegnRor();
    this.tegnTin();
    if (app.erTomt() || app.erRor() || app.erTin()) {
      // vegens lag skal ikke henge igjen fra forrige anlegg
      this.ipMarkorer.forEach(m => this.kart.removeLayer(m));
      this.ipMarkorer = [];
      for (const n of ['linje', 'linjeSkygge', 'hjelpelinje', 'venstreFot', 'hoyreFot']) this.lag[n].setLatLngs([]);
      this.lag.vegkant.clearLayers();
      this.lag.stasjoner.clearLayers();
      this.lag.stikkrenner.clearLayers();
      if (app.erRor() || app.erTin()) {
        /* Tomtas lag og vegens markører hører ikke til rørbildet – og heller
           ikke til et innmålt terreng. Se kommentaren under om lag som henger
           igjen fra forrige anlegg. */
        if (this.lag.tomtemal) this.lag.tomtemal.clearLayers();
        if (this.lag.skraningsfot) this.lag.skraningsfot.clearLayers();
        if (this.lag.tomtefarger) { this.kart.removeLayer(this.lag.tomtefarger); this.lag.tomtefarger = null; }
        this.fjellMarkorer.forEach(m => this.kart.removeLayer(m));
        this.fjellMarkorer = [];
        this.plassMarkorer.forEach(m => this.kart.removeLayer(m));
        this.plassMarkorer = [];
      }
      // fjellet under tomta skal kunne ses og rettes, som langs vegen
      if (app.erTomt()) this.tegnFjellpunkter();
      return;
    }

    /* ... OG TOMTAS LAG SKAL IKKE HENGE IGJEN PÅ VEGEN.
       Vegens lag ble ryddet over, men ikke tomtas. `tegnTomt()` tømmer bare
       selve polygonet; kantetikettene, arealetiketten, skråningslinja,
       fargeoverlegget og den stiplede snittlinja tegnes fra `visTomtemasser()`,
       som selv starter med `if (!this.erTomt()) return`. Ingen av dem kunne
       altså ryddes i vegmodus. Etter tomtearbeid og et trykk på «▬ Veg» ble de
       liggende oppå veganlegget – og siden polygonet forsvant, så det ut som
       etikettene hørte til vegen. */
    if (this.lag.tomtemal) this.lag.tomtemal.clearLayers();
    if (this.lag.skraningsfot) this.lag.skraningsfot.clearLayers();
    if (this.lag.tomtefarger) { this.kart.removeLayer(this.lag.tomtefarger); this.lag.tomtefarger = null; }

    this.ipMarkorer.forEach(m => this.kart.removeLayer(m));
    this.ipMarkorer = [];
    P.ip.forEach((pt, i) => {
      const m = L.marker([pt.lat, pt.lon], {
        draggable: true,
        icon: L.divIcon({ className: '', html: '<div class="ip-markor"></div>', iconSize: [13, 13], iconAnchor: [6.5, 6.5] })
      }).addTo(this.kart);
      // merket tas før flyttingen starter, sa Angre gar tilbake dit punktet la
      m.on('dragstart', () => app.merk('flytt knekkpunkt ' + (i + 1)));
      m.on('drag', ev => { pt.lat = ev.latlng.lat; pt.lon = ev.latlng.lng; this.tegnLinjeRask(); });
      m.on('dragend', () => app.linjeEndret());
      m.bindPopup(() => {
        const d = document.createElement('div');
        d.innerHTML = `<b>Knekkpunkt ${i + 1}</b><br>Radius <input type="number" step="5" min="0" value="${pt.r || 0}"> m<br>`;
        const inp = d.querySelector('input');
        inp.onchange = () => {
          app.merk('radius i knekkpunkt ' + (i + 1));
          pt.r = parseFloat(inp.value) || 0; app.linjeEndret();
        };
        const b = document.createElement('button');
        b.className = 'knapp'; b.textContent = 'Slett punkt';
        b.onclick = () => {
          app.merk('slett knekkpunkt ' + (i + 1));
          P.ip.splice(i, 1); this.kart.closePopup(); app.linjeEndret();
        };
        d.appendChild(b);
        return d;
      });
      this.ipMarkorer.push(m);
    });

    this.tegnLinjeRask();

    this.tegnFjellpunkter();

    /* SNUPLASSENE SKAL SES DER DE ER.
       Vegen blir bredere av seg selv – omrisset tegnes fra `halvbreddeVenstre`
       og `halvbreddeHoyre` – men uten et merke er det umulig å se OM en bule er
       en snuplass man har satt, eller bare en kurveutvidelse. Merket står på
       stasjonen man klikket, og bærer navnet og målene. */
    this.plassMarkorer.forEach(m => this.kart.removeLayer(m));
    this.plassMarkorer = [];
    if (app.linje && app.linje.lengde > 0) {
      (P.plasser || []).forEach((pl, i) => {
        if (!pl || !isFinite(pl.s)) return;
        const s = Math.min(Math.max(pl.s, 0), app.linje.lengde);
        const pt = app.linje.punktVed(s);
        const ll = Geo.fraUtm(pt.x, pt.y, app.sone);
        const m = L.marker([ll.lat, ll.lon], {
          icon: L.divIcon({ className: '', iconSize: [15, 15], iconAnchor: [7.5, 7.5],
            html: '<div class="plass-markor" title="Snuplass"></div>' })
        }).addTo(this.kart);
        m.bindPopup(() => {
          const d = document.createElement('div');
          const side = pl.side === 'venstre' ? 'ut til venstre'
            : pl.side === 'hoyre' ? 'ut til høyre' : 'midt på vegen';
          const form = pl.form === 'rektangel' ? 'rett' : 'oval';
          d.innerHTML = `<b>${escapeHtml(pl.navn || 'Snuplass')}</b><br>`
            + `Profil ${Rapport.tall(pl.s, 0)} · ${form}, ${side}<br>`
            + `${Rapport.tall(pl.lengde, 0)} m lang, `
            + `${Rapport.tall(pl.bredde, 1)} m bredere `
            + `(${Rapport.tall((P.mal.vegbredde || 0) + pl.bredde, 1)} m veg)<br>`
            + '<small>Endres i listen under Mal</small><br>';
          const b = document.createElement('button');
          b.className = 'knapp'; b.textContent = 'Slett';
          b.onclick = () => {
            app.merk('slettet snuplass');
            P.plasser.splice(i, 1);
            this.kart.closePopup();
            app.plasserTilSkjema();
            app.planlegg(30);
          };
          d.appendChild(b);
          return d;
        });
        this.plassMarkorer.push(m);
      });
    }
    // stikkrennene står der de er satt, også før vegen er regnet – se tegnStikkrenner
    this.tegnStikkrenner(app.resultat);
  },

  /**
   * Fjellobservasjonene som merker i kartet, med boks for dybde eller kote.
   * Tegnes både for veg og tomt – før ble de bare tegnet langs vegen, og på en
   * tomt var punktene usynlige: de virket i beregningen, men kunne verken ses
   * eller rettes i kartet.
   */
  tegnFjellpunkter() {
    const app = this.app, P = app.P;
    this.fjellMarkorer.forEach(m => this.kart.removeLayer(m));
    this.fjellMarkorer = [];
    (P.fjell.punkter || []).forEach((pt, i) => {
      const m = L.marker([pt.lat, pt.lon], {
        icon: L.divIcon({ className: '', html: '<div class="fjell-markor"></div>', iconSize: [11, 11], iconAnchor: [5.5, 5.5] })
      }).addTo(this.kart);
      m.bindPopup(() => {
        const d = document.createElement('div');
        /* DYBDE ELLER KOTE. Begge kan skrives inn; den man skrev sist gjelder.
           En kote lagres som kote, og dybden ved siden av er det den gir her
           mot DTM1 – så lista, rapporten og eldre kode som leser dybden ser
           det samme som beregningen. */
        const zDtm = app.dtmHoyde && app.dtmHoyde();
        const u = Geo.tilUtm(pt.lat, pt.lon, app.sone);
        const terr = zDtm ? zDtm(u.x, u.y) : NaN;
        const kote = Number.isFinite(pt.kote) ? pt.kote : '';
        d.innerHTML = `<b>Fjellobservasjon</b><br>`
          + `<label>Dybde <input type="number" step="0.1" data-felt="dybde" value="${Number.isFinite(pt.dybde) ? pt.dybde : ''}"></label> m<br>`
          + `<label>eller kote <input type="number" step="0.01" data-felt="kote" value="${kote}" placeholder="moh"></label><br>`
          + (Number.isFinite(terr) ? `<small>Terreng (DTM1) ${terr.toFixed(2)} moh</small><br>` : '');
        const [fD, fK] = d.querySelectorAll('input');
        /* Endring og sletting kan angres, og et tomt felt beholder dybden – her
           ble det `|| 0`, fjell i dagen der observasjonen sto. Punktet slås opp
           i prosjektet som står nå: etter et angre er dette et annet. */
        fD.onchange = ev => {
          const v = parseFloat(ev.target.value);
          if (!Number.isFinite(v) || v < 0 || app.P.fjell.punkter.indexOf(pt) < 0) { ev.target.value = pt.dybde; return; }
          app.merk('endret en fjellobservasjon');
          pt.dybde = v;
          delete pt.kote;
          fK.value = '';
          app.grunnEndret();
        };
        /* Et tomt kotefelt gjør punktet til en dybde igjen, med dybden det har nå. */
        fK.onchange = ev => {
          if (app.P.fjell.punkter.indexOf(pt) < 0) return;
          const tekst = String(ev.target.value).trim();
          if (tekst === '') {
            if (!Number.isFinite(pt.kote)) return;
            app.merk('endret en fjellobservasjon');
            delete pt.kote;
            app.grunnEndret();
            return;
          }
          const v = parseFloat(tekst);
          if (!Number.isFinite(v)) { ev.target.value = kote; return; }
          app.merk('endret en fjellobservasjon');
          pt.kote = v;
          const dyp = app.dybdeForKote(pt.lat, pt.lon, v);
          if (dyp !== null) { pt.dybde = dyp; fD.value = dyp; }
          app.grunnEndret();
        };
        const b = document.createElement('button');
        b.className = 'knapp'; b.textContent = 'Slett';
        b.onclick = () => {
          const j = app.P.fjell.punkter.indexOf(pt);
          this.kart.closePopup();
          if (j < 0) return;
          app.merk('slettet en fjellobservasjon');
          app.P.fjell.punkter.splice(j, 1);
          app.grunnEndret();
        };
        d.appendChild(b);
        return d;
      });
      this.fjellMarkorer.push(m);
    });
  },

  tegnLinjeRask() {
    const app = this.app, P = app.P;
    this.lag.hjelpelinje.setLatLngs(P.ip.map(p => [p.lat, p.lon]));
    const linje = app.byggLinje();
    if (!linje || linje.lengde <= 0) { this.lag.linje.setLatLngs([]); this.lag.linjeSkygge.setLatLngs([]); return; }
    const punkter = [];
    const steg = Math.max(0.5, linje.lengde / 600);
    for (let s = 0; s <= linje.lengde; s += steg) {
      const p = linje.punktVed(s);
      const ll = Geo.fraUtm(p.x, p.y, app.sone);
      punkter.push([ll.lat, ll.lon]);
    }
    const sl = linje.punktVed(linje.lengde);
    punkter.push([Geo.fraUtm(sl.x, sl.y, app.sone).lat, Geo.fraUtm(sl.x, sl.y, app.sone).lon]);
    this.lag.linje.setLatLngs(punkter);
    this.lag.linjeSkygge.setLatLngs(punkter);
  },

  /**
   * Stikkrennene i vegen som står oppe: et merke i krysset med navnet, målene,
   * høydene, «Vis snittet» og «Slett» – og når vegen er regnet, en strek fra
   * ende til ende i fargen for overvann, med en ring i innløpet.
   *
   * MERKENE KOMMER FRA LISTA, STREKENE FRA RESULTATET – og bare et resultat for
   * vegen som står oppe. Her tegnet resultatet alt: rennene fra en annen veg
   * ble stående etter et bytte, og «Slett» der slettet etter id i vegen som
   * sto oppe – id-ene begynner på sr1 i hver veg.
   */
  tegnStikkrenner(res) {
    const app = this.app, lag = this.lag.stikkrenner;
    lag.clearLayers();
    if (app.erTomt() || app.erRor() || !app.linje || !(app.linje.lengde > 0)) return;
    const ll = (x, y) => { const g = Geo.fraUtm(x, y, app.sone); return [g.lat, g.lon]; };
    const farge = Farger.ror('overvann'), t = (v, d) => Rapport.tall(v, d);
    const regnet = res && res._anlegg === app.P.aktivt && Array.isArray(res.stikkrenner) ? res.stikkrenner : [];
    for (const r of app.P.stikkrenner || []) {
      if (!Number.isFinite(r.s)) continue;
      const sv = regnet.find(x => x.id === r.id) || { id: r.id, navn: r.navn || 'Stikkrenne', s: r.s, feil: 'regnes når vegen er regnet' };
      const p = app.linje.punktVed(Math.min(Math.max(r.s, 0), app.linje.lengde));
      if (!sv.feil) {
        const V = sv.ender.venstre, H = sv.ender.hoyre, strek = [ll(V.x, V.y), ll(H.x, H.y)];
        // lys kant under, så streken synes over flyfotoet og fotavtrykket
        L.polyline(strek, { color: Farger.flate, weight: 7, opacity: 0.9, interactive: false }).addTo(lag);
        L.polyline(strek, { color: farge, weight: 4, opacity: 1, interactive: false }).addTo(lag);
        const inn = sv.innlop === 'venstre' ? V : H;
        L.circleMarker(ll(inn.x, inn.y), { radius: 4, color: farge, weight: 2, fillColor: Farger.flate, fillOpacity: 1,
          interactive: false }).addTo(lag);
      }
      const m = L.marker(ll(p.x, p.y), { icon: L.divIcon({ className: '', iconSize: [13, 13], iconAnchor: [6.5, 6.5],
        html: '<div class="sr-markor" title="Stikkrenne"></div>' }) }).addTo(lag);
      m.bindPopup(() => {
        const d = document.createElement('div');
        // SR-nummeret er navnet punktene har i KOF-en – det som står på stikkingslista
        d.innerHTML = `<b>${escapeHtml(sv.navn)}</b>${sv.nr ? ` · SR${sv.nr}` : ''}<br>Profil ${t(sv.s, 0)}`
          + (sv.feil ? `<br>⚠ ${escapeHtml(sv.feil)}`
            : ` · Ø${sv.dim} mm · ${t(sv.lengde, 1)} m${sv.vinkel ? ` · ${t(sv.vinkel, 0)}°` : ''}<br>`
              + `Bunn innløp ${t(sv.bunnInn, 2)}${sv.laastInn ? ' (låst)' : ''}, utløp ${t(sv.bunnUt, 2)}${sv.laastUt ? ' (låst)' : ''}<br>`
              + `Fall ${t(sv.fall, 1)} ‰ · overdekning ${t(sv.overdekning, 2)} m`
              + sv.merknader.map(x => `<br>⚠ ${escapeHtml(x.tekst)}`).join(''))
          + '<br><small>Endres i listen under Mal</small><br>';
        if (!sv.feil) {
          const vis = document.createElement('button');
          vis.className = 'knapp'; vis.textContent = 'Vis snittet';
          vis.onclick = () => { this.kart.closePopup(); app.settTverrStasjon(r.s); };
          d.appendChild(vis);
        }
        const b = document.createElement('button');
        b.className = 'knapp'; b.textContent = 'Slett';
        b.onclick = () => {
          const liste = app.P.stikkrenner, j = liste.indexOf(r);
          if (j < 0) return;
          app.merk('slettet stikkrenne');
          liste.splice(j, 1);
          this.kart.closePopup();
          app.stikkrennerTilSkjema();
          app.planlegg(30);
        };
        d.appendChild(b);
        return d;
      });
    }
  },

  /** Tegner fotavtrykket (skjæringstopp / fyllingsfot) etter en beregning. */
  tegnResultat(res) {
    const app = this.app;
    const v = [], h = [], vk1 = [], vk2 = [];
    for (const pr of res.profiler) {
      const pv = app.linje.punktMedAvvik(pr.s, pr.fotVenstre);
      const ph = app.linje.punktMedAvvik(pr.s, pr.fotHoyre);
      // hver kant sin egen halvbredde - vegen er breiere til én side ved snuplass
      const kv = app.linje.punktMedAvvik(pr.s, -(pr.halvbreddeVenstre != null ? pr.halvbreddeVenstre : pr.halvbredde));
      const kh = app.linje.punktMedAvvik(pr.s, (pr.halvbreddeHoyre != null ? pr.halvbreddeHoyre : pr.halvbredde));
      const c = q => { const ll = Geo.fraUtm(q.x, q.y, app.sone); return [ll.lat, ll.lon]; };
      v.push(c(pv)); h.push(c(ph)); vk1.push(c(kv)); vk2.push(c(kh));
    }
    this.lag.venstreFot.setLatLngs(v);
    this.lag.hoyreFot.setLatLngs(h);
    this.lag.vegkant.clearLayers();
    L.polyline(vk1, { color: Farger.veg, weight: 1.2, opacity: .7 }).addTo(this.lag.vegkant);
    L.polyline(vk2, { color: Farger.veg, weight: 1.2, opacity: .7 }).addTo(this.lag.vegkant);
    this.tegnStikkrenner(res);

    this.lag.stasjoner.clearLayers();
    const merkeavstand = res.lengdeKart > 1200 ? 100 : 50;
    for (let s = 0; s <= res.lengdeKart + 1e-6; s += merkeavstand) {
      const p = app.linje.punktVed(Math.min(s, res.lengdeKart));
      const ll = Geo.fraUtm(p.x, p.y, app.sone);
      L.marker([ll.lat, ll.lon], {
        icon: L.divIcon({ className: '', html: `<div class="stasjonstall">${Math.round(s)}</div>`, iconSize: [0, 0] }),
        interactive: false
      }).addTo(this.lag.stasjoner);
    }
  },

  /** Viser hvor det valgte tverrprofilet ligger. */
  visStasjon(s) {
    const app = this.app;
    this.lag.markorPos.clearLayers();
    if (!app.linje || app.linje.lengde <= 0) return;
    const p = app.linje.punktVed(Math.min(s, app.linje.lengde));
    const a = app.linje.punktMedAvvik(s, -30), b = app.linje.punktMedAvvik(s, 30);
    const c = q => { const ll = Geo.fraUtm(q.x, q.y, app.sone); return [ll.lat, ll.lon]; };
    L.polyline([c(a), c(b)], { color: '#fff', weight: 1.4, dashArray: '5 4', opacity: .85 }).addTo(this.lag.markorPos);
    L.marker(c(p), { icon: L.divIcon({ className: '', html: '<div class="stasjon-markor"></div>', iconSize: [11, 11], iconAnchor: [5.5, 5.5] }), interactive: false }).addTo(this.lag.markorPos);
  },

  /**
   * Rørene i det aktive røranlegget.
   *
   * Linjene bygges av punktene her og nå – ikke fra et lagret resultat – så
   * en retting synes i kartet med en gang, før terrenget er lastet og
   * profilene regnet. Resultatet brukes bare til tallene i verktøytipset.
   * (Her sto `res ? res.bygg : …`, og et brudd så ikke ut til å virke før
   * den nye beregningen var ferdig. Byggingen tar 2 ms på den ekte fila.)
   * Bygd i regnesonen, som beregningen, så lengdene er de samme som i
   * rapporten.
   */
  /**
   * Det innmålte terrenget: trekantene farget etter hvor langt de ligger over
   * eller under DTM1 (fyllingsgrønt, skjæringsrødt), og punktene. Et klikk på
   * et punkt tar det ut av flaten eller inn igjen – det er brukerens knapp,
   * aldri programmets. Mistenkelige punkter har en oransje ring.
   */
  tegnTin() {
    const app = this.app;
    if (!this.lag.tin) this.lag.tin = L.layerGroup().addTo(this.kart);
    this.lag.tin.clearLayers();
    if (!app.erTin() || !app.P.tin) return;
    const t = app.P.tin;
    const res = app.resultat && app.resultat.type === 'tin' ? app.resultat : null;
    const f = app.tinFlate(app.anlegg());
    const sone = t.sone || app.sone;
    const ll = p => { const g = Geo.fraUtm(p.e, p.n, sone); return [g.lat, g.lon]; };
    const farge = d => {
      if (!Number.isFinite(d)) return '#999999';
      const k = Math.max(-1, Math.min(1, d / (d > 0 ? 3 : 1)));
      const mot = k > 0 ? [46, 139, 62] : [192, 57, 43], lys = [236, 232, 222], a = Math.sqrt(Math.abs(k));
      return 'rgb(' + lys.map((v, i) => Math.round(v + (mot[i] - v) * a)).join(',') + ')';
    };
    const tall = v => Rapport.tall(v, 2);
    /* «For hånd»: hver trekant er en knapp. De som er med kan klikkes ut, og
       resten av Delaunay-flaten står stiplet og kan klikkes inn. */
    const forHaand = typeof TinUI !== 'undefined' && TinUI.forHaand;
    if (f) {
      const navn = tr => Triangulering.trekantnavn(tr.map(i => f.punkter[i].navn));
      if (forHaand) {
        const med = new Set(f.tri.map(navn));
        for (const tr of f.alle || []) {
          const k = navn(tr);
          if (med.has(k)) continue;
          const pol = L.polygon(tr.map(i => ll(f.punkter[i])), { color: '#1d1d1b', weight: 1, opacity: 0.7, dashArray: '4 4',
            fillColor: '#ffffff', fillOpacity: 0.08 }).addTo(this.lag.tin);
          pol.on('click', e => { L.DomEvent.stop(e); TinUI.veksleTrekant(k); });
          pol.on('mouseover', () => pol.setStyle({ fillOpacity: 0.35 }));
          pol.on('mouseout', () => pol.setStyle({ fillOpacity: 0.08 }));
        }
      }
      for (const tr of f.tri) {
        const q = tr.map(i => f.punkter[i]);
        let d = NaN;
        if (res) {
          const e = (q[0].e + q[1].e + q[2].e) / 3, n = (q[0].n + q[1].n + q[2].n) / 3;
          d = Triangulering.hoyde(f, e, n) - res.dtm(e, n);
        }
        const pol = L.polygon(q.map(ll), { color: '#1d1d1b', weight: 0.7, opacity: 0.6, fillColor: farge(d), fillOpacity: 0.6, interactive: !!forHaand })
          .addTo(this.lag.tin);
        if (forHaand) {
          const k = navn(tr);
          pol.on('click', e => { L.DomEvent.stop(e); TinUI.veksleTrekant(k); });
          pol.on('mouseover', () => pol.setStyle({ fillOpacity: 0.3 }));
          pol.on('mouseout', () => pol.setStyle({ fillOpacity: 0.6 }));
        }
      }
      for (const r of f.ringer || [f.kant]) {
        L.polygon(r.map(i => ll(f.punkter[i])), { color: '#1d1d1b', weight: 2, fill: false, interactive: false }).addTo(this.lag.tin);
      }
    }
    const ute = new Set(t.utelatt || []);
    const mist = new Map(((res && res.mistenkelige) || []).map(m => [m.navn, m.avvik]));
    for (const p of t.punkter) {
      const erUte = ute.has(p.navn), m = mist.get(p.navn);
      const dtm = res ? res.dtm(p.e, p.n) : NaN;
      const mk = L.circleMarker(ll(p), {
        radius: erUte ? 6 : 4.5, weight: m != null || erUte ? 2.5 : 1,
        color: erUte ? '#c0392b' : m != null ? '#e67e22' : '#1d1d1b',
        fillColor: erUte ? '#ffffff' : '#1d1d1b', fillOpacity: erUte ? 0.4 : 0.9
      }).addTo(this.lag.tin);
      mk.bindTooltip(`<b>${escapeHtml(p.navn)}</b>${p.kode ? ' · ' + escapeHtml(p.kode) : ''}<br>`
        + `Høyde ${tall(p.z)}` + (Number.isFinite(dtm) ? ` · DTM1 ${tall(dtm)} · ${p.z - dtm >= 0 ? '+' : ''}${tall(p.z - dtm)} m` : '')
        + (m != null ? `<br>⚠ ${tall(Math.abs(m))} m ${m < 0 ? 'under' : 'over'} naboene` : '')
        + `<br><i>${erUte ? 'Tatt ut – klikk for å ta med' : 'Klikk for å ta ut av flaten'}</i>`);
      mk.on('click', e => { L.DomEvent.stop(e); TinUI.veksle(p.navn); });
    }
  },

  tegnRor() {
    const app = this.app;
    if (!this.lag.ror) this.lag.ror = L.layerGroup().addTo(this.kart);
    this.lag.ror.clearLayers();
    // feltet til «Endre rør» står bare mens verktøyet er på – det slås på igjen under
    if (typeof RorUI !== 'undefined' && RorUI.visLeggTilFelt) RorUI.visLeggTilFelt(false);
    if (!app.erRor() || !app.P.ror) return;
    const r = app.P.ror;
    const res = app.resultat && app.resultat.type === 'ror' ? app.resultat : null;
    const bygg = app.byggRor();
    const ll = p => Ror.tilLatLon(p, r.sone);
    const kode = k => r.koder[k] || Ror.tolkKode(k);
    const t = (v, d) => Rapport.tall(v, d);
    const bf = (res && res.bakkefaktor) || 1;
    // punktene vises også når man velger strekning – det er dem man klikker på
    const rett = ['rorAv', 'rorBryt', 'rorNavn', 'rorObjekt','rorKoble', 'rorEndre', 'rorStikk', 'rorPunkt', 'rorRett', 'groftStrekning'].includes(this.modus);
    // med et verktøy på er et klikk på røret til verktøyet, ikke et valg av røret
    const verktoy = rett || this.modus === 'groftSammen';
    /* GRØFTEKANTEN – der gravingen møter terrenget. Regnes én gang per
       resultat, i sonen resultatet ble regnet i; den ligger under rørene. */
    if (res && res.groft) {
      if (!res.groft._kanter) {
        Object.defineProperty(res.groft, '_kanter', { value: Groft.kanter(res.groft.modell), enumerable: false });
      }
      const llU = q => { const g = Geo.fraUtm(q.x, q.y, res.sone); return [g.lat, g.lon]; };
      for (const kant of res.groft._kanter) {
        L.polyline(kant.map(llU), { color: Farger.groft('kant'), weight: 1.5, opacity: 0.9, dashArray: '4 3',
          interactive: false, className: 'groftkant' }).addTo(this.lag.ror);
      }
    }
    for (const l of bygg.linjer) {
      const k = kode(l.kode);
      const valgt = l.id === RorUI.valgt;
      const vekt = this.rorVekt(k) + (valgt ? 2 : 0);
      const punkter = l.punkter.map(ll);
      /* Mørk kant under, som senterlinja har: en blå strek forsvinner i et
         vann på kartet, en gul i et jorde. */
      L.polyline(punkter, { color: '#0b0b0c', weight: vekt + 2.5, opacity: 0.45, interactive: false })
        .addTo(this.lag.ror);
      const strek = L.polyline(punkter, { color: Farger.ror(k.farge), weight: vekt, opacity: 0.95, rorId: l.id })
        .addTo(this.lag.ror);
      // et tegnet rør: dobbeltklikk i Rediger setter inn et punkt i traseen under det
      if (r.plan && l.plan) {
        strek.on('dblclick', e => {
          if (this.modus !== 'rediger') return;
          L.DomEvent.stop(e);
          const t = r.plan.traseer.find(x => x.id === l.plan.trase), n = t ? t.punkter.length : 0;
          RorPlanUI.settInnPaaTrase(l.plan.trase, e.latlng);
          if (t && t.punkter.length > n) app.status('Satte inn et punkt i traseen – dra det dit du vil ha knekken');
        });
      }
      const pr = res && res.profiler.get(l.id);
      strek.bindTooltip(escapeHtml(l.kode) + (k.dim ? ' · ⌀' + k.dim : '') + ' · ' + t(l.lengde * bf, 1) + ' m'
        + (pr && Number.isFinite(pr.minOverdekning)
          ? ` · overdekning ${Ror.spenn(pr.minOverdekning, pr.maksOverdekning, v => t(v, 2))} m` : ''), { sticky: true });
      strek.on('click', () => { if (!verktoy && RorUI.velgLinje) RorUI.velgLinje(l.id); });
    }
    /* PUNKTOBJEKTENE SLUKTE KLIKKET. En markør sender ikke klikket videre til
       kartet (Leaflet: bubblingMouseEvents er av for markører), og muffene,
       bendene og kummene står nettopp i knekkene der man klikker med «Rett
       ut», «Koble» og «Bryt». Klikket nådde aldri verktøyet, og ingenting
       skjedde. Nå går det videre; verktøytipset virker som før. */
    for (const p of bygg.objekter) {
      L.marker(ll(p), {
        keyboard: false, bubblingMouseEvents: true,
        icon: L.divIcon({ className: '', html: '<div class="ror-objekt"></div>', iconSize: [9, 9], iconAnchor: [4.5, 4.5] })
      }).bindTooltip(`${escapeHtml(p.kode)} · ${t(p.z, 2)} moh`, { direction: 'top' }).addTo(this.lag.ror);
    }
    for (const p of bygg.enslige) {
      L.circleMarker(ll(p), { radius: 4, color: Farger.ror(kode(p.kode).farge), weight: 2, fillOpacity: 0 })
        .bindTooltip(`${escapeHtml(p.kode)} · enslig punkt – ingen nabo innen ${app.P.mal.maksAvstand} m`)
        .addTo(this.lag.ror);
    }
    /* Grøftejusteringene: strekningene som et bredt bånd over røret, og de
       sammenslåtte rørene med en stiplet strek mellom punktene som ble klikket. */
    // med grøfta slått av tegnes ikke justeringene heller – de venter til den slås på
    const just = (!r.utenGroft && r.groft) || Groft.nyGroft();
    for (const st of just.strekninger) {
      for (const l of bygg.linjer) {
        const ia = l.punkter.findIndex(p => p.id === st.fra), ib = l.punkter.findIndex(p => p.id === st.til);
        if (ia < 0 || ib < 0) continue;
        L.polyline(l.punkter.slice(Math.min(ia, ib), Math.max(ia, ib) + 1).map(ll),
          { color: Farger.groft('strekning'), weight: 12, opacity: 0.35 })
          .bindTooltip(`Grøft på strekning: ${escapeHtml(GroftUI.strekningTekst(st))}`, { sticky: true }).addTo(this.lag.ror);
        break;
      }
    }
    // i et tegnet anlegg står punktene bare i linjene
    const iLinjene = r.plan ? new Map(bygg.linjer.flatMap(l => l.punkter.map(p => [p.id, p]))) : null;
    const finn = id => (iLinjene ? iLinjene.get(id) : r.punkter.find(p => p.id === id));
    for (const par of just.sammen) {
      const a = finn(par[0]), c = finn(par[1]);
      if (!a || !c) continue;
      L.polyline([ll(a), ll(c)], { color: Farger.groft('strekning'), weight: 2, dashArray: '6 4' })
        .bindTooltip('Felles grøft', { sticky: true }).addTo(this.lag.ror);
    }
    if (this.modus === 'groftStrekning' && GroftUI._strekFra) {
      L.circleMarker(ll(GroftUI._strekFra.p), { radius: 8, color: '#ffffff', weight: 2.5, fill: false, interactive: false })
        .addTo(this.lag.ror);
    }
    if (this.modus === 'groftSammen' && GroftUI._sammenFra) {
      L.polyline(GroftUI._sammenFra.l.punkter.map(ll), { color: '#ffffff', weight: 3, opacity: 0.9, interactive: false })
        .addTo(this.lag.ror);
    }
    /* I RETTINGEN SKAL HVERT MÅLTE PUNKT SES – også de som er slått av, ellers
       kan de aldri slås på igjen. */
    if (rett) {
      const av = new Set(r.retting.av);
      /* Med «Grøft på strekning» kan bare punktene på rørene velges – de som
         er slått av, og punktobjektene, vises ikke da. */
      const paaRor = this.modus === 'groftStrekning'
        ? new Set(bygg.linjer.flatMap(l => l.punkter.filter(p => !p.mellom).map(p => p.id))) : null;
      /* Et tegnet anlegg har ingen målte punkt – der er det knekkpunktene på
         linjene som kan velges. Mellompunktene flytter seg med terrenget. */
      const kilde = r.plan ? bygg.linjer.flatMap(l => l.punkter.filter(p => !p.mellom)) : r.punkter;
      /* «ENDRE RØR»: punktene kan dras. Bare o og n flyttes – se RorUI.flyttPunkt.
         Et klikk på punktet åpner det; markøren tar klikket, så det setter ikke
         inn et nytt punkt i kartet under. */
      const endre = (this.modus === 'rorEndre' || this.modus === 'rorPunkt') && !r.plan;
      for (const p of kilde) {
        if (paaRor && !paaRor.has(p.id)) continue;
        const er = av.has(p.id);
        if (endre) {
          const farge = Farger.ror(kode(p.kode).farge);
          const klasse = 'ror-endre' + (p.lagtTil ? ' ny' : '') + (p.innmaalt ? ' flyttet' : '') + (er ? ' av' : '');
          const m = L.marker(ll(p), {
            draggable: true, keyboard: false,
            icon: L.divIcon({ className: '', html: `<div class="${klasse}" style="background:${farge};border-color:${p.lagtTil ? farge : '#0b0b0c'}"></div>`,
              iconSize: [12, 12], iconAnchor: [6, 6] })
          }).bindTooltip(`${escapeHtml(p.kode)} · ${p.lagtTil ? 'nytt punkt' : 'punkt ' + escapeHtml(String(p.nr))} · ${t(p.z, 2)} moh`
            + (p.innmaalt ? ' · flyttet' : '') + (er ? ' · slettet' : ''), { direction: 'top' }).addTo(this.lag.ror);
          m.on('dragstart', () => app.merk(p.lagtTil ? 'flyttet nytt punkt' : 'flyttet målt punkt'));
          m.on('dragend', ev => RorUI.flyttPunkt(p.id, ev.target.getLatLng()));
          m.on('click', () => RorUI.punktDialog(p.id));
          continue;
        }
        L.circleMarker(ll(p), {
          radius: er ? 4 : 3, color: er ? '#9a9aa3' : '#0b0b0c', weight: er ? 1.5 : 1,
          fillColor: er ? '#ffffff' : Farger.ror(kode(p.kode).farge), fillOpacity: er ? 0.25 : 1,
          interactive: false
        }).addTo(this.lag.ror);
      }
      // biten som får nytt navn: en hvit kant langs den, og ringer rundt punktene
      const navnValgt = this.modus === 'rorNavn' ? RorUI._navnValgt : null;
      if (navnValgt) {
        const pts = navnValgt.ider.map(id => r.punkter.find(q => q.id === id)).filter(Boolean);
        if (pts.length > 1) {
          L.polyline(pts.map(ll), { color: '#ffffff', weight: 9, opacity: 0.55, interactive: false, className: 'rornavnvalgt' })
            .addTo(this.lag.ror);
        }
        for (const q of pts) {
          L.circleMarker(ll(q), { radius: 7, color: '#ffffff', weight: 2.5, fill: false, interactive: false }).addTo(this.lag.ror);
        }
      }
      /* Stikket som klikkes ut: en ring der det går ut, og en om det siste
         punktet – det er derfra neste klikk trekker streken. */
      const stikk = this.modus === 'rorStikk' ? RorUI._stikkRinger() : [];
      for (const valgt of [RorUI._kobleFra, this.modus === 'rorRett' ? RorUI._rettFra : null].concat(stikk)) {
        if (!valgt) continue;
        L.circleMarker(ll(valgt.p), { radius: 8, color: '#ffffff', weight: 2.5, fill: false, interactive: false })
          .addTo(this.lag.ror);
      }
      /* «ENDRE RØR»: røret punktene legges til, med en hvit glorie bak og en
         ring om hver ende – det er derfra et klikk utenfor røret forlenger det.
         Feltet nederst sier hvilket rør det er. */
      if (this.modus === 'rorEndre' && !r.plan) {
        const lt = RorUI._leggTilLinje(bygg);
        if (lt) {
          if (lt.punkter.length > 1) {
            L.polyline(lt.punkter.map(ll), { color: '#ffffff', weight: this.rorVekt(kode(lt.kode)) + 12, opacity: 0.6,
              interactive: false, className: 'rorleggtil' }).addTo(this.lag.ror).bringToBack();
          }
          const ender = lt.punkter.length > 1 ? [lt.punkter[0], lt.punkter[lt.punkter.length - 1]] : lt.punkter;
          for (const q of ender) {
            L.circleMarker(ll(q), { radius: 10, color: '#ffffff', weight: 3, fill: false, interactive: false,
              className: 'rorleggtilende' }).addTo(this.lag.ror);
          }
        }
        RorUI.visLeggTilFelt(true, lt);
      }
    }
    if (r.plan) this.tegnPlan(r, bygg, res, ll);
  },

  /**
   * Viser røret `id` i kartet – hele, med litt luft rundt. Når røret velges
   * i profilens velger, med ◀ ▶ eller i lista; ikke når det klikkes på i
   * kartet, der man alt ser det.
   */
  visRor(id) {
    const app = this.app, r = app && app.P && app.P.ror;
    if (!r || !app.erRor()) return;
    const res = app.resultat && app.resultat.type === 'ror' ? app.resultat : null;
    const l = (res && res.linjer.find(x => x.id === id)) || app.byggRor().linjer.find(x => x.id === id);
    if (!l || !l.punkter.length) return;
    this.kart.fitBounds(L.latLngBounds(l.punkter.map(p => Ror.tilLatLon(p, r.sone))), { padding: [40, 40], maxZoom: 20 });
  },

  /**
   * Stedet pekeren står på i rørprofilen, som en ring i kartet – eller
   * ingenting (`null`). Man ser noe i profilen og finner det her. Laget
   * beholdes, så det bare flyttes mens pekeren går.
   */
  visProfilSted(ll) {
    if (!ll) { if (this.lag.profilSted) this.kart.removeLayer(this.lag.profilSted); return; }
    if (!this.lag.profilSted) {
      this.lag.profilSted = L.circleMarker(ll, { radius: 8, color: '#ffffff', weight: 3, fillColor: '#d81e28',
        fillOpacity: 1, interactive: false, className: 'profilsted' });
    }
    this.lag.profilSted.setLatLng(ll);
    if (!this.kart.hasLayer(this.lag.profilSted)) this.lag.profilSted.addTo(this.kart);
    this.lag.profilSted.bringToFront();
  },

  /**
   * Et tegnet anlegg oppå rørene: traseene med punktene man drar i, kummene
   * i riktig størrelse, de låste høydene, varslene fra kontrollene, rørene
   * som ikke har høyder ennå – og traseen som tegnes nå.
   */
  tegnPlan(r, bygg, res, ll) {
    const lag = this.lag.ror;
    // før terrenget er hentet har ingen rør høyder – de tegnes stiplet
    for (const u of bygg.utenHoyde || []) {
      const k = r.koder[u.kode] || Ror.tolkKode(u.kode);
      /* EN SKISSE ER FERDIG SOM STREK. Stiplet betyr «høydene kommer» – det
         gjør de aldri her, og skal ikke se ut som om de mangler. Tykkelsen
         følger dimensjonen, som for de innmålte. */
      if (u.grunn === 'skisse') {
        const bf = (res && res.bakkefaktor) || 1;
        L.polyline(u.punkter.map(q => ll(q)), { color: Farger.ror(k.farge), weight: Math.max(3, Math.min(7, 2 + (k.dim || 60) / 50)),
          opacity: 0.9, className: 'rorskisse' })
          .bindTooltip(`${escapeHtml(u.kode)}${k.dim ? ' · ⌀' + k.dim : ''} · ${Rapport.tall((u.lengde || 0) * bf, 1)} m · skisse`, { sticky: true })
          .addTo(lag);
        continue;
      }
      L.polyline(u.punkter.map(q => ll(q)), { color: Farger.ror(k.farge), weight: 3, opacity: 0.8, dashArray: '6 5' })
        .bindTooltip(`${escapeHtml(u.kode)} · ${u.grunn === 'dimensjon' ? 'mangler dimensjon – ingen høyder'
          : 'høydene kommer når terrenget er hentet'}`, { sticky: true })
        .addTo(lag);
    }
    const app = this.app, plan = r.plan, rediger = this.modus === 'rediger';
    /* Traseene ligger i en egen rute UNDER rørene. Lå de øverst, traff et
       klikk midt på et rør med sideavstand 0 traseen og satte inn et punkt i
       stedet for å velge røret. Der traseen er dekket, setter et dobbeltklikk
       på røret inn punktet (se tegnRor). */
    if (!this.kart.getPane('plantraser')) this.kart.createPane('plantraser').style.zIndex = 395;
    // traseene: tynn midtlinje – i Rediger setter et klikk på den inn et punkt
    for (const t of plan.traseer) {
      const linje = L.polyline(t.punkter.map(p => [p.lat, p.lon]), { color: Farger.blekkSvak, weight: 1.5, opacity: 0.9,
        dashArray: '2 4', className: 'plantrase', pane: 'plantraser' }).addTo(lag);
      linje.on('click', e => {
        if (!rediger) return;
        L.DomEvent.stop(e);
        const n = t.punkter.length;
        RorPlanUI.settInnPaaTrase(t.id, e.latlng);
        if (t.punkter.length > n) app.status('Satte inn et punkt – dra det dit du vil ha knekken');
      });
      for (const p of t.punkter) {
        const v = RorPlanUI.valgtHer(), valgt = !!v && v.trase === t.id && v.punkt === p.id;
        const m = L.marker([p.lat, p.lon], {
          draggable: rediger, keyboard: false,
          icon: L.divIcon({ className: '', html: `<div class="plan-punkt${valgt ? ' valgt' : ''}"></div>`, iconSize: [11, 11], iconAnchor: [5.5, 5.5] })
        }).addTo(lag);
        if (!rediger) continue;
        m.on('dragstart', () => app.merk('flyttet tracepunkt'));
        m.on('drag', ev => { RorPlanUI.flyttPunkt(t.id, p.id, ev.latlng); linje.setLatLngs(t.punkter.map(q => [q.lat, q.lon])); });
        m.on('dragend', () => { app.tegnAlt(); app.planlegg(30); });
        m.on('click', () => RorPlanUI.velgPunkt(t.id, p.id));
      }
    }
    // kummene i riktig størrelse
    for (const k of bygg.kummer || []) {
      L.circle(Ror.tilLatLon(k, r.sone), { radius: (k.diameter / 1000 + 0.2) / 2, color: Farger.blekk, weight: 1.5,
        fillColor: Farger.flate, fillOpacity: 0.9, className: 'plankum' })
        .bindTooltip(`Kum ${escapeHtml(k.id)} · Ø${k.diameter} · bunnløp ${Rapport.tall(k.bunnlop, 2)} · `
          + `dybde ${Rapport.tall(k.terreng - k.bunnlop, 2)} m`).addTo(lag);
    }
    // låste høyder og påkoblinger – hvite er hentet fra et annet rør
    for (const c of bygg.kontroll || []) {
      if (!c.laast && !c.fra) continue;
      const g = Geo.fraUtm(c.x, c.y, app.sone);
      L.circleMarker([g.lat, g.lon], { radius: 4, color: '#0b0b0c', weight: 1.5, fillColor: c.kilde || c.fra ? '#ffffff' : Farger.blekk,
        fillOpacity: 1, interactive: false }).addTo(lag);
    }
    // varslene fra kontrollene – fargen står aldri alene: teksten følger med
    if (res && res.plan) {
      for (const v of res.merknader) {
        if (!Number.isFinite(v.x) || !Number.isFinite(v.y)) continue;
        const g = Geo.fraUtm(v.x, v.y, res.sone);
        L.circleMarker([g.lat, g.lon], { radius: 8, color: Farger.skjaering, weight: 2.5, fill: false, className: 'planvarsel' })
          .bindTooltip(escapeHtml(v.tekst), { sticky: true }).addTo(lag);
      }
    }
    /* AVVIKET MOT INNMÅLT: hvert innmålte punkt som er knyttet til et planlagt
       rør – lite og grønt innenfor toleransen, større og rødt utenfor. Verktøy-
       tipset sier «innenfor» eller «utenfor»; fargen står aldri alene. */
    if (res && res.avvik) {
      for (const p of res.avvik.punkter) {
        const g = Geo.fraUtm(p.x, p.y, res.sone);
        L.circleMarker([g.lat, g.lon], { radius: p.ok ? 4 : 6, color: p.ok ? Farger.avvikInnenfor : Farger.avvikUtenfor,
          weight: p.ok ? 2 : 3, fillColor: Farger.flate, fillOpacity: p.ok ? 0.6 : 0.3,
          className: p.ok ? 'avvikpunkt' : 'avvikpunkt utenfor' })
          .bindTooltip(`${escapeHtml(p.navn)} · punkt ${escapeHtml(p.punkt)}<br>`
            + escapeHtml(RorAvvik.punkttekst(p, res.avvik.toleranse)), { sticky: true })
          .addTo(lag);
      }
    }
    const ny = RorPlanUI._ny;
    if (this.modus === 'tegnTrase' && ny && ny.length) {
      L.polyline(ny.map(p => [p.lat, p.lon]), { color: Farger.blekk, weight: 2, dashArray: '5 4', interactive: false,
        className: 'planskisse' }).addTo(lag);
      for (const p of ny) {
        L.circleMarker([p.lat, p.lon], { radius: p.fest ? 6 : 4, color: p.fest ? Farger.groft('strekning') : Farger.blekk,
          weight: 2, fillOpacity: 0.6, interactive: false }).addTo(lag);
      }
    }
  },

  /** Kartet rammer inn rørene – etter import og når et rørprosjekt åpnes. */
  zoomTilRor() {
    const app = this.app;
    if (!app.erRor() || !app.P.ror) return;
    const r = app.P.ror;
    // et tegnet anlegg har ingen målte punkt – rammen er tracepunktene
    const pkt = r.plan ? r.plan.traseer.flatMap(t => t.punkter.map(p => [p.lat, p.lon]))
      : r.punkter.map(p => Ror.tilLatLon(p, r.sone));
    if (!pkt.length) return;
    this.kart.fitBounds(L.latLngBounds(pkt), { padding: [40, 40], maxZoom: 19 });
  },

  zoomTilLinje() {
    if (this.lag.linje.getLatLngs().length > 1) this.kart.fitBounds(this.lag.linje.getBounds(), { padding: [40, 40] });
  }
};

/* ArcGIS ImageServer som flislag - brukes til skyggerelieff av laserdataene. */
L.TileLayer.ArcgisBilde = L.TileLayer.extend({
  initialize(tjeneste, opsjoner) {
    this._tjeneste = tjeneste;
    L.TileLayer.prototype.initialize.call(this, '', Object.assign({
      maxZoom: KARTLAG.maksZoom, attribution: '© Kartverket høydedata', crossOrigin: 'anonymous'
    }, opsjoner));
  },
  getTileUrl(kord) {
    // Flisrutenettet i web-mercator: hele verden er 2 * 20037508,34 m bredt
    const halv = 20037508.342789244;
    const flis = (halv * 2) / Math.pow(2, kord.z);
    const minx = -halv + kord.x * flis;
    const maxy = halv - kord.y * flis;
    const bbox = [minx, maxy - flis, minx + flis, maxy].join(',');
    return `https://hoydedata.no/arcgis/rest/services/${this._tjeneste}/ImageServer/exportImage`
      + `?bbox=${bbox}&bboxSR=3857&imageSR=3857&size=256,256&format=png&transparent=true&f=image`;
  }
});
L.tileLayer.arcgisBilde = (t, o) => new L.TileLayer.ArcgisBilde(t, o);
