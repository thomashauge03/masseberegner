'use strict';
/**
 * Worker for automatisk plassering (modus C). Søket tar noen sekunder og skal ikke
 * fryse siden.
 *
 * Inn:  {punkter:[{x,y}], linjer:[[{e,n}…]], bbox:{minE,minN,maxE,maxN}, senter:{e,n},
 *        radius, theta0, fireVeier}
 * Ut:   {svar: {e, n, theta, beste, nestBeste, kvalitet}}  eller  {feil: 'tekst'}
 *
 * TegningMatch.kjor lager avstandskartene (finkart 0,5 m når bbox er høyst 1200 m på
 * lengste side, ellers 1 m, og et grovt på 4 m) og søker.
 */
importScripts('tegningmatch.js');

self.onmessage = function (m) {
  try {
    self.postMessage({ svar: TegningMatch.kjor(m.data || {}) });
  } catch (e) {
    self.postMessage({ feil: String((e && e.message) || e) });
  }
};
