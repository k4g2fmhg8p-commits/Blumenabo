'use strict';
/* =====================================================================
   Blumenabo – Geschenk-Guthaben
   Zwei Arten:
   - feste Einheiten (z. B. 3 × 15 €): wie eine Stempelkarte abstreichen
   - Betrag (z. B. 50 €): bei jedem Besuch den tatsächlichen Betrag abziehen
   Guthaben sind bereits bezahlt und zählen nicht zur Monatsrechnung.
   ===================================================================== */

const ghVon = kid => D.guthaben.filter(g => g.kundeId === kid).sort((a, b) => (a.ausgestellt || '').localeCompare(b.ausgestellt || '') || (a.createdAt || '').localeCompare(b.createdAt || ''));
const ghSortE = g => [...g.einloesungen].sort((a, b) => a.datum.localeCompare(b.datum) || (a.at || '').localeCompare(b.at || ''));
function ghStand(g){
  const eingeloest = g.einloesungen.reduce((s, e) => s + e.wert, 0);
  if(g.art === 'einheiten'){
    const n = g.einloesungen.length, offen = Math.max(0, g.anzahl - n);
    return { gesamt:g.anzahl * g.wert, eingeloest, rest:offen * g.wert, offen, fertig:offen === 0, ueber:0 };
  }
  const rest = g.betrag - eingeloest, ueber = g.einloesungen.reduce((s, e) => s + (e.ueber || 0), 0);
  return { gesamt:g.betrag, eingeloest, rest:Math.max(0, rest), fertig:rest <= 0, ueber };
}
const ghAktiv = kid => ghVon(kid).filter(g => !ghStand(g).fertig);
/* Aufgebrauchte Guthaben bleiben am Tag der letzten Einlösung sichtbar */
const ghHeuteBeendet = g => ghStand(g).fertig && g.einloesungen.some(e => e.datum === heute());
const ghSichtbar = kid => ghVon(kid).filter(g => !ghStand(g).fertig || ghHeuteBeendet(g));
function ghStatusText(g){
  const s = ghStand(g);
  if(g.art === 'einheiten') return s.fertig ? 'aufgebraucht' : `noch ${s.offen} von ${g.anzahl}`;
  if(s.ueber) return `überschritten um ${eur(s.ueber)}`;
  return s.fertig ? 'aufgebraucht' : `Rest ${eur(s.rest)}`;
}
const ghTitel = g => g.art === 'einheiten' ? `${g.anzahl} × ${eur(g.wert)}` : eur(g.betrag);
/* Kurzinfo für die Kundenliste */
function guthabenKurz(kid){
  const a = ghAktiv(kid); if(!a.length) return '';
  return `<span class="tag gh">🎁 ${a.map(ghStatusText).join(' · ')}</span>`;
}

/* ---------- Karte ---------- */
function ghKarte(g){
  const s = ghStand(g), e = ghSortE(g);
  const kopf = `<div class="row jb" style="align-items:flex-start;gap:10px"><div><div class="small mut">🎁 Geschenk-Guthaben${g.schenker ? ' von ' + esc(g.schenker) : ''}</div>
      <b style="font:700 22px/1.2 var(--head);color:var(--grn)">${ghTitel(g)}</b>${g.notiz ? `<div class="small mut">${esc(g.notiz)}</div>` : ''}</div>
      <div class="r"><span class="tag ${s.ueber ? 'warn' : s.fertig ? 'fertig' : 'offen'}">${ghStatusText(g)}</span><div><button class="ghost small" data-a="ghBearbeiten" data-id="${g.id}">Bearbeiten</button></div></div></div>`;
  if(g.art === 'einheiten'){
    const felder = [];
    for(let i = 0; i < g.anzahl; i++){
      const x = e[i];
      felder.push(x ? `<button class="stempel weg" data-a="ghEinloesungZeigen" data-id="${g.id}" data-e="${x.id}" aria-label="Eingelöst am ${fmtD(x.datum)}"><s>${eur(g.wert)}</s><small>${fmtD(x.datum).slice(0, 6)}</small></button>`
        : `<button class="stempel${i === e.length ? ' naechster' : ''}" data-a="ghStempel" data-id="${g.id}" ${i === e.length ? '' : 'disabled'}><span>${eur(g.wert)}</span><small>${i === e.length ? 'abstreichen' : '&nbsp;'}</small></button>`);
    }
    return `<div class="card ghkarte">${kopf}<div class="stempelfeld">${felder.join('')}</div>${s.fertig ? '<div class="note info small" style="margin-top:10px">Alle Einheiten eingelöst – das Guthaben ist aufgebraucht.</div>' : ''}</div>`;
  }
  const anteil = s.gesamt ? Math.min(100, Math.round(s.eingeloest / s.gesamt * 100)) : 100;
  return `<div class="card ghkarte">${kopf}
    <div class="ghbalken"><i style="width:${anteil}%"></i></div>
    <div class="row jb small"><span>eingelöst ${eur(s.eingeloest)}</span><span>von ${eur(s.gesamt)}</span></div>
    ${e.length ? `<div class="list" style="margin-top:10px;box-shadow:none;border:1px solid var(--line)">${e.map(x => `<div class="li" data-a="ghEinloesungZeigen" data-id="${g.id}" data-e="${x.id}"><div class="m"><div class="t">${esc(x.artikel || 'Einlösung')}</div><div class="s">${fmtD(x.datum)} · ${x.ust} %${x.notiz ? ' · ' + esc(x.notiz) : ''}</div></div><div class="r"><div class="num"><b>${eur(x.wert)}</b></div>${x.ueber ? `<div class="small" style="color:var(--red)">+${eur(x.ueber)} darüber</div>` : ''}</div></div>`).join('')}</div>` : ''}
    ${s.ueber ? `<div class="note warn small" style="margin-top:10px">Das Guthaben ist aufgebraucht und wurde um <b>${eur(s.ueber)}</b> überschritten. Dieser Betrag ist nicht im Guthaben enthalten und muss separat kassiert werden.</div>`
      : s.fertig ? '<div class="note info small" style="margin-top:10px">Das Guthaben ist genau aufgebraucht.</div>' : ''}
    ${s.fertig ? '' : `<button class="btn pri" data-a="ghBetragEinloesen" data-id="${g.id}" style="margin-top:12px;width:100%">Betrag einlösen</button>`}</div>`;
}

/* ---------- Einbindung in Erfassen und Kundenseite ---------- */
function vGuthabenErfassen(kid){
  if(E.editId) return '';
  const a = ghSichtbar(kid);
  return `${a.length ? `<div class="sec">Geschenk-Guthaben</div><div class="stack">${a.map(ghKarte).join('')}</div>` : ''}
    <div style="margin-top:8px"><button class="ghost small" data-a="ghNeu" data-kid="${kid}">+ Geschenk-Guthaben anlegen</button></div>`;
}
function vGuthabenKunde(kid){
  const alle = ghVon(kid); if(!alle.length) return '';
  const aktiv = alle.filter(g => !ghStand(g).fertig || ghHeuteBeendet(g)), fertig = alle.filter(g => !aktiv.includes(g));
  return `<div class="sec">Geschenk-Guthaben</div>${aktiv.length ? `<div class="stack">${aktiv.map(ghKarte).join('')}</div>` : ''}
    ${fertig.length ? `<details style="margin-top:10px"><summary class="ghost" style="cursor:pointer">Aufgebrauchte Guthaben (${fertig.length})</summary><div class="stack" style="margin-top:8px">${fertig.map(ghKarte).join('')}</div></details>` : ''}`;
}

/* ---------- Dialoge ---------- */
let GHM = null;
A.ghNeu = el => ghDialog(null, el.dataset.kid);
A.ghBearbeiten = el => { const g = D.guthaben.find(x => x.id === el.dataset.id); if(g) ghDialog(g, g.kundeId); };
function ghDialog(g, kid){
  GHM = { gId:g ? g.id : null, kid, art:g ? g.art : 'einheiten', anzahl:g && g.art === 'einheiten' ? g.anzahl : 3 };
  const kn = kunde(kid);
  const eingeloest = g ? g.einloesungen.length : 0;
  openModal({ title:g ? 'Guthaben bearbeiten' : 'Geschenk-Guthaben für ' + (kn ? kn.name : ''),
    body:`<div class="stack">
      <div><span class="lbl">Art</span><div class="seg"><button class="${GHM.art === 'einheiten' ? 'on' : ''}" data-a="ghArt" data-v="einheiten" ${eingeloest ? 'disabled' : ''}>Feste Einheiten</button><button class="${GHM.art === 'betrag' ? 'on' : ''}" data-a="ghArt" data-v="betrag" ${eingeloest ? 'disabled' : ''}>Betrag</button></div>
        <div class="hint" id="ghArtHint">${GHM.art === 'einheiten' ? 'Wie eine Stempelkarte: jeder Besuch streicht eine Einheit.' : 'Bei jedem Besuch wird der tatsächliche Betrag abgezogen.'}</div></div>
      <div id="ghEinh" class="row wrap" style="gap:10px;${GHM.art === 'einheiten' ? '' : 'display:none'}">
        <div><span class="lbl">Anzahl</span><div class="step"><button data-a="ghAnz" data-d="-1" aria-label="weniger">−</button><span id="ghAnz">${GHM.anzahl}</span><button data-a="ghAnz" data-d="1" aria-label="mehr">+</button></div></div>
        <div style="flex:1;min-width:130px"><label class="lbl" for="ghWert">Wert je Einheit</label><input id="ghWert" inputmode="decimal" placeholder="15,00 €" value="${g && g.art === 'einheiten' ? eurIn(g.wert) : ''}"></div></div>
      <div id="ghBetr" style="${GHM.art === 'betrag' ? '' : 'display:none'}"><label class="lbl" for="ghBetrag">Betrag</label><input id="ghBetrag" inputmode="decimal" placeholder="50,00 €" value="${g && g.art === 'betrag' ? eurIn(g.betrag) : ''}"></div>
      <div><label class="lbl" for="ghSchenker">Geschenkt von <span class="mut" style="font-weight:400">(optional)</span></label><input id="ghSchenker" value="${esc(g ? g.schenker || '' : '')}" placeholder="z. B. Familie Müller"></div>
      <div class="row wrap" style="gap:10px"><div><label class="lbl" for="ghDatum">Ausgestellt am</label><input id="ghDatum" type="date" value="${g ? g.ausgestellt : heute()}" style="width:170px"></div>
        <div style="flex:1;min-width:160px"><label class="lbl" for="ghNotiz">Notiz <span class="mut" style="font-weight:400">(optional)</span></label><input id="ghNotiz" value="${esc(g ? g.notiz || '' : '')}" placeholder="z. B. Geburtstag"></div></div>
      ${eingeloest ? `<div class="small mut">${eingeloest} Einlösung(en) vorhanden – die Art lässt sich nicht mehr ändern.</div>` : ''}
      ${g && !eingeloest ? '<button class="btn warn sm" data-a="ghLoeschen">Guthaben löschen</button>' : ''}</div>`,
    foot:`<button class="btn" data-a="closeModal">Abbrechen</button><button class="btn pri" data-a="ghSpeichern">Speichern</button>` });
}
A.ghArt = el => {
  GHM.art = el.dataset.v;
  document.querySelectorAll('[data-a=ghArt]').forEach(b => b.classList.toggle('on', b.dataset.v === GHM.art));
  $('#ghEinh').style.display = GHM.art === 'einheiten' ? '' : 'none'; $('#ghBetr').style.display = GHM.art === 'betrag' ? '' : 'none';
  $('#ghArtHint').textContent = GHM.art === 'einheiten' ? 'Wie eine Stempelkarte: jeder Besuch streicht eine Einheit.' : 'Bei jedem Besuch wird der tatsächliche Betrag abgezogen.';
};
A.ghAnz = el => {
  const g = GHM.gId && D.guthaben.find(x => x.id === GHM.gId), min = Math.max(1, g ? g.einloesungen.length : 1);
  GHM.anzahl = Math.min(50, Math.max(min, GHM.anzahl + +el.dataset.d)); $('#ghAnz').textContent = GHM.anzahl;
};
A.ghSpeichern = async () => {
  const alt = GHM.gId ? D.guthaben.find(x => x.id === GHM.gId) : null;
  const g = alt ? { ...alt } : { id:uid(), kundeId:GHM.kid, einloesungen:[] };
  g.art = GHM.art; g.schenker = $('#ghSchenker').value.trim(); g.notiz = $('#ghNotiz').value.trim(); g.ausgestellt = $('#ghDatum').value || heute();
  if(g.art === 'einheiten'){
    const w = parseEur($('#ghWert').value); if(!w) return alert('Bitte den Wert je Einheit eintragen.');
    g.anzahl = GHM.anzahl; g.wert = w; delete g.betrag;
  } else {
    const b = parseEur($('#ghBetrag').value); if(!b) return alert('Bitte den Betrag eintragen.');
    g.betrag = b; delete g.anzahl; delete g.wert;
  }
  await save('guthaben', g); closeModal(); toast(alt ? 'Gespeichert' : 'Guthaben angelegt'); rerender();
};
A.ghLoeschen = async () => { if(!confirm('Dieses Guthaben löschen?')) return; await remove('guthaben', GHM.gId); closeModal(); toast('Gelöscht'); rerender(); };

/* Einlösen: Stempel (feste Einheit) oder Betrag */
A.ghStempel = el => einloesDialog(el.dataset.id, null);
A.ghBetragEinloesen = el => einloesDialog(el.dataset.id, null);
A.ghEinloesungZeigen = el => einloesDialog(el.dataset.id, el.dataset.e);
function einloesDialog(gId, eId){
  const g = D.guthaben.find(x => x.id === gId); if(!g) return;
  const x = eId ? g.einloesungen.find(e => e.id === eId) : null;
  const letzte = ghSortE(g).pop();
  const artikel = x ? x.artikel : (letzte ? letzte.artikel : '');
  GHM = { gId, eId, ust: x ? x.ust : letzte ? letzte.ust : standardUst(artikel || 'Blumenstrauß'), artikel };
  const arts = [...D.artikel].sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0) || byName(a, b));
  const fest = g.art === 'einheiten';
  openModal({ title: x ? 'Einlösung' : fest ? 'Einheit abstreichen' : 'Betrag einlösen',
    body:`<div class="stack">
      <div class="note info small">${esc(kunde(g.kundeId)?.name || '')} · Guthaben ${ghTitel(g)} · ${ghStatusText(g)}</div>
      ${fest ? `<div class="row jb"><span>Wert</span><b style="font:700 22px var(--head);color:var(--grn)">${eur(g.wert)}</b></div>`
        : `<div><label class="lbl" for="ghEBetrag">Betrag</label><input id="ghEBetrag" inputmode="decimal" data-i="ghEBetrag" placeholder="0,00 €" value="${x ? eurIn(x.wert + (x.ueber || 0)) : ''}"><div id="ghVorschau" class="hint"></div></div>`}
      <div><span class="lbl">Was wurde mitgenommen?</span><div class="chips">${arts.map(a => `<button class="chip${norm(a.name) === norm(GHM.artikel) ? ' sel' : ''}" data-a="ghEArtikel" data-name="${esc(a.name)}">${esc(a.name)}</button>`).join('')}</div>
        <input id="ghEArtikel" style="margin-top:8px" value="${esc(GHM.artikel)}" placeholder="oder frei eingeben"></div>
      <div class="row wrap jb" style="gap:10px"><div><span class="lbl">USt</span><div class="seg" id="ghEUst"><button class="${GHM.ust === 7 ? 'on' : ''}" data-a="ghEUst" data-v="7">7 %</button><button class="${GHM.ust === 19 ? 'on' : ''}" data-a="ghEUst" data-v="19">19 %</button></div></div>
        <div><label class="lbl" for="ghEDatum">Datum</label><input id="ghEDatum" type="date" value="${x ? x.datum : heute()}" style="width:170px"></div></div>
      <div><label class="lbl" for="ghENotiz">Notiz <span class="mut" style="font-weight:400">(optional)</span></label><input id="ghENotiz" value="${esc(x ? x.notiz || '' : '')}"></div>
      ${x ? '<button class="btn warn sm" data-a="ghELoeschen">Einlösung rückgängig machen</button>' : ''}</div>`,
    foot:`<button class="btn" data-a="closeModal">Abbrechen</button><button class="btn pri" data-a="ghESpeichern">${x ? 'Speichern' : fest ? 'Abstreichen' : 'Einlösen'}</button>` });
  if(!fest){ ghVorschau(); if(!x) setTimeout(() => $('#ghEBetrag')?.focus(), 60); }
}
function ghVorschau(){
  const g = D.guthaben.find(x => x.id === GHM.gId), el = $('#ghVorschau'); if(!g || !el) return;
  const andere = g.einloesungen.filter(e => e.id !== GHM.eId).reduce((s, e) => s + e.wert, 0);
  const b = parseEur($('#ghEBetrag').value) || 0, rest = g.betrag - andere - b;
  el.className = 'hint' + (rest < 0 ? ' warnhint' : rest === 0 ? ' ok' : '');
  el.textContent = !b ? `Verfügbar: ${eur(Math.max(0, g.betrag - andere))}` : rest > 0 ? `Danach Rest: ${eur(rest)}` : rest === 0 ? 'Damit ist das Guthaben genau aufgebraucht.' : `Achtung: übersteigt das Guthaben um ${eur(-rest)} – Differenz separat kassieren.`;
}
I.ghEBetrag = () => ghVorschau();
A.ghEArtikel = el => {
  GHM.artikel = el.dataset.name; $('#ghEArtikel').value = el.dataset.name;
  document.querySelectorAll('[data-a=ghEArtikel]').forEach(b => b.classList.toggle('sel', b === el));
  GHM.ust = standardUst(el.dataset.name); document.querySelectorAll('[data-a=ghEUst]').forEach(b => b.classList.toggle('on', +b.dataset.v === GHM.ust));
};
A.ghEUst = el => { GHM.ust = +el.dataset.v; document.querySelectorAll('[data-a=ghEUst]').forEach(b => b.classList.toggle('on', b === el)); };
A.ghESpeichern = async () => {
  const g = { ...D.guthaben.find(x => x.id === GHM.gId) }; g.einloesungen = [...g.einloesungen];
  const vorher = ghStand(g);
  const wert = g.art === 'einheiten' ? (GHM.eId ? g.einloesungen.find(e => e.id === GHM.eId).wert : g.wert) : parseEur($('#ghEBetrag').value);
  if(!wert) return alert('Bitte den Betrag eintragen.');
  const e = { id:GHM.eId || uid(), datum:$('#ghEDatum').value || heute(), wert, artikel:$('#ghEArtikel').value.trim(), ust:GHM.ust, notiz:$('#ghENotiz').value.trim(), at:nowIso() };
  if(g.art === 'betrag'){
    const verfuegbar = Math.max(0, g.betrag - g.einloesungen.filter(x => x.id !== GHM.eId).reduce((s, x) => s + x.wert, 0));
    if(wert > verfuegbar){ if(!verfuegbar) return alert('Das Guthaben ist bereits aufgebraucht.'); e.wert = verfuegbar; e.ueber = wert - verfuegbar; }
  }
  if(GHM.eId){ const i = g.einloesungen.findIndex(x => x.id === GHM.eId); e.at = g.einloesungen[i].at; g.einloesungen[i] = e; }
  else {
    if(g.art === 'einheiten' && vorher.fertig) return alert('Alle Einheiten sind bereits eingelöst.');
    g.einloesungen.push(e);
  }
  await save('guthaben', g); closeModal();
  const s = ghStand(g);
  toast(s.ueber ? `Guthaben überschritten um ${eur(s.ueber)}` : s.fertig ? 'Guthaben aufgebraucht' : g.art === 'einheiten' ? `Abgestrichen – noch ${s.offen} von ${g.anzahl}` : `Eingelöst – Rest ${eur(s.rest)}`);
  rerender();
};
A.ghELoeschen = async () => {
  if(!confirm('Diese Einlösung rückgängig machen?')) return;
  const g = { ...D.guthaben.find(x => x.id === GHM.gId) }; g.einloesungen = g.einloesungen.filter(e => e.id !== GHM.eId);
  await save('guthaben', g); closeModal(); toast('Rückgängig gemacht'); rerender();
};

/* ---------- Monat und Export ---------- */
/* Einlösungen als „Einkäufe“ aufbereitet, damit Tabellen und USt-Summen dieselben Funktionen nutzen */
function ghEinkaeufe(m, kid){
  const out = [];
  for(const g of D.guthaben) if(!kid || g.kundeId === kid) for(const e of g.einloesungen) if(e.datum.startsWith(m))
    out.push({ kundeId:g.kundeId, datum:e.datum, notiz:[e.notiz, 'Guthaben ' + ghTitel(g), e.ueber ? '+' + eur(e.ueber) + ' über Guthaben, separat kassiert' : ''].filter(Boolean).join(' · '), createdAt:e.at, ueberschuss:e.ueber || 0, pos:[{ artikel:e.artikel || 'Einlösung', menge:1, preis:e.wert, ust:e.ust }] });
  return out.sort((a, b) => a.datum.localeCompare(b.datum) || (a.createdAt || '').localeCompare(b.createdAt || ''));
}
const ghAnzahlMonat = m => ghEinkaeufe(m).length;
function vGuthabenMonat(m){
  const es = ghEinkaeufe(m); if(!es.length) return '';
  const s = steuer(es);
  return `<div class="sec">Eingelöste Geschenk-Guthaben</div>
    <div class="card"><div class="note info small" style="margin-bottom:10px">Bereits bezahlt – <b>nicht</b> in Rechnung stellen. Die Umsatzsteuer entsteht bei der Einlösung.</div>
    <div style="overflow-x:auto"><table><thead><tr><th>Datum</th><th>Kunde · Was</th><th class="r">USt</th><th class="r">Wert</th></tr></thead><tbody>
    ${es.map(e => `<tr><td class="num">${fmtD(e.datum).slice(0, 6)}</td><td><b>${esc(kunde(e.kundeId)?.name || '?')}</b><div class="small mut">${esc(e.pos[0].artikel)}</div></td><td class="r num">${e.pos[0].ust}&nbsp;%</td><td class="r num">${eur(e.pos[0].preis)}${e.ueberschuss ? `<div class="small" style="color:var(--red)">+${eur(e.ueberschuss)} separat</div>` : ''}</td></tr>`).join('')}</tbody></table></div>
    <div class="row jb small" style="margin-top:10px"><span>7 %: ${eur(s.g[7].brutto)} (USt ${eur(s.g[7].ust)}) · 19 %: ${eur(s.g[19].brutto)} (USt ${eur(s.g[19].ust)})</span><b class="num">${eur(s.gesamt)}</b></div></div>`;
}
function guthabenPdf(P, m, kid){
  const es = ghEinkaeufe(m, kid); if(!es.length) return;
  if(P.platz(120)) {} else P.y -= 14;
  P.text('Eingelöstes Geschenk-Guthaben', P.L, 13, true, P.beere); P.y -= 14;
  P.text('Bereits bezahlt – nicht in Rechnung stellen. USt entsteht bei der Einlösung.', P.L, 8.5, false, P.rgb(.4, .4, .4)); P.y -= 18;
  pdfTabelle(P, zeilen(es), !kid); pdfSteuer(P, steuer(es), 'Summe eingelöst');
  if(kid) return;
  const offen = D.guthaben.filter(g => !ghStand(g).fertig);
  if(!offen.length) return;
  P.platz(60); P.text('Offene Geschenk-Guthaben (Stand ' + fmtD(heute()) + ')', P.L, 11, true); P.y -= 18;
  for(const g of offen.sort((a, b) => byName(kunde(a.kundeId) || { name:'' }, kunde(b.kundeId) || { name:'' }))){
    P.platz(16); P.text(kunde(g.kundeId)?.name || '?', P.L, 9.5, false, null, 170); P.text(ghTitel(g) + (g.schenker ? ', von ' + g.schenker : ''), P.L + 180, 9, false, null, 200); P.rtext(ghStatusText(g), P.R, 9.5, true);
    P.y -= 5; P.linie(.4, .88); P.y -= 12;
  }
}
function guthabenBlaetter(m, kid){
  const es = ghEinkaeufe(m, kid), out = [];
  if(es.length) out.push(blattEinkaeufe('Guthaben eingelöst', es, !kid, 'Eingelöstes Geschenk-Guthaben ' + monatName(m) + ' – bereits bezahlt, nicht berechnen'));
  const liste = D.guthaben.filter(g => !kid || g.kundeId === kid);
  if(!kid && liste.length){
    const rows = [[{ v:'Geschenk-Guthaben (Stand ' + fmtD(heute()) + ')', s:S.titel }], [SET.ladenname || ''], [], kopfZeile(['Kunde', 'Art', 'Geschenkt von', 'Ausgestellt', 'Gesamtwert', 'Eingelöst', 'Rest', 'Darüber (separat kassiert)', 'Status'])];
    for(const g of liste){ const s = ghStand(g); rows.push([kunde(g.kundeId)?.name || '?', ghTitel(g), g.schenker || '', { v:xDatum(g.ausgestellt), s:S.dat }, { v:e2(s.gesamt), s:S.eur }, { v:e2(s.eingeloest), s:S.eur }, { v:e2(s.rest), s:S.eur }, { v:e2(s.ueber), s:S.eur }, ghStatusText(g)]); }
    out.push({ name:'Guthaben Übersicht', rows, cols:[24, 14, 20, 12, 12, 12, 12, 16, 24], freeze:4 });
  }
  return out;
}
