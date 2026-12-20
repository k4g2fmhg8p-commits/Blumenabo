'use strict';
/* =====================================================================
   Blumenabo – Aufträge (WhatsApp → Google Drive → Gemini → Google Kalender)
   und automatische Sicherung in Google Drive.

   Quelle der Wahrheit für Aufträge ist der Google Kalender „Floralia Aufträge“:
   Datum, Uhrzeit und Ort stehen im Termin, alle weiteren Fakten in dessen
   privaten Eigenschaften. Die App speichert Aufträge nicht selbst – so gibt es
   nur einen Datenstand, egal ob im iPhone-Kalender oder in der App geändert wird.
   ===================================================================== */

const G_SCOPES = 'https://www.googleapis.com/auth/calendar https://www.googleapis.com/auth/drive';
const G_KALENDER = 'Floralia Aufträge';
const G_ORDNER = { eingang:'Floralia Eingang', auftraege:'Floralia Aufträge', sicherung:'Floralia Sicherung' };
const G_MODELLE = [
  { id:'gemini-3.5-flash', name:'Gemini 3.5 Flash (genauer, ca. 3 Cent je 5 Min.)' },
  { id:'gemini-3.1-flash-lite', name:'Gemini 3.1 Flash-Lite (günstiger, unter 1 Cent je 5 Min.)' }
];
const LS_TOKEN = 'blumenabo.gtoken', LS_KEY = 'blumenabo.geminikey', SS_SILENT = 'blumenabo.silentTried';
const API = { drive:'https://www.googleapis.com/drive/v3', upload:'https://www.googleapis.com/upload/drive/v3', cal:'https://www.googleapis.com/calendar/v3', gemini:'https://generativelanguage.googleapis.com/v1beta' };
const WOCHENTAGE = ['Sonntag','Montag','Dienstag','Mittwoch','Donnerstag','Freitag','Samstag'];
const WT_KURZ = ['So','Mo','Di','Mi','Do','Fr','Sa'];

/* ---------- Einstellungen ---------- */
const gcfg = () => (SET.google = SET.google || { clientId:'', email:'', model:G_MODELLE[0].id, loeschMonate:3, driveSicherung:false });
const geminiKey = () => { try { return localStorage.getItem(LS_KEY) || ''; } catch(_){ return ''; } };
function tokenLesen(){ try { const t = JSON.parse(localStorage.getItem(LS_TOKEN) || 'null'); return t && t.exp > Date.now() + 60e3 ? t : null; } catch(_){ return null; } }
function tokenSpeichern(t){ try { localStorage.setItem(LS_TOKEN, JSON.stringify(t)); } catch(_){} }
function tokenLoeschen(){ try { localStorage.removeItem(LS_TOKEN); } catch(_){} }
const googleKonfiguriert = () => !!(SET && gcfg().clientId);
const googleVerbunden = () => googleKonfiguriert() && !!gcfg().calId && !!(gcfg().ordner && gcfg().ordner.eingang);
const redirectUri = () => location.origin + location.pathname.replace(/index\.html$/, '');

/* ---------- Anmeldung (OAuth per Weiterleitung – funktioniert auch in der Home-Bildschirm-App) ---------- */
function googleAnmelden(still){
  const c = gcfg(); if(!c.clientId) return alert('Bitte zuerst die Client-ID eintragen.');
  if(!navigator.onLine) return toast('Keine Internetverbindung');
  const state = encodeURIComponent(JSON.stringify({ r:location.hash.slice(1) || 'erfassen', s:!!still }));
  const p = new URLSearchParams({ client_id:c.clientId, redirect_uri:redirectUri(), response_type:'token', scope:G_SCOPES, include_granted_scopes:'true' });
  if(c.email) p.set('login_hint', c.email);
  if(still) p.set('prompt', 'none');
  location.href = 'https://accounts.google.com/o/oauth2/v2/auth?' + p.toString() + '&state=' + state;
}
/* Wird beim Start aufgerufen: nimmt das Token aus der Rückleitung entgegen
   und erneuert ein abgelaufenes Token einmal pro Sitzung still im Hintergrund. */
async function googleInit(){
  const h = location.hash.slice(1);
  if(/(^|&)(access_token|error)=/.test(h)){
    const p = new URLSearchParams(h);
    let st = {}; try { st = JSON.parse(decodeURIComponent(p.get('state') || '{}')); } catch(_){}
    history.replaceState(null, '', '#' + (st.r && !/access_token|error=/.test(st.r) ? st.r : 'erfassen'));
    if(p.get('access_token')){
      tokenSpeichern({ token:p.get('access_token'), exp:Date.now() + (+p.get('expires_in') || 3600) * 1000 });
      try { sessionStorage.removeItem(SS_SILENT); } catch(_){}
      if(!googleVerbunden()) { try { await googleEinrichten(); toast('Mit Google verbunden'); } catch(e){ console.error(e); setTimeout(() => alert('Einrichtung bei Google fehlgeschlagen: ' + e.message), 300); } }
    } else if(!st.s){
      setTimeout(() => alert('Anmeldung bei Google abgebrochen (' + p.get('error') + ').'), 300);
    }
    return 'zurueck';
  }
  if(googleVerbunden() && !tokenLesen() && navigator.onLine){
    let versucht = false; try { versucht = sessionStorage.getItem(SS_SILENT) === '1'; } catch(_){}
    if(!versucht){ try { sessionStorage.setItem(SS_SILENT, '1'); } catch(_){} googleAnmelden(true); return 'weiterleitung'; }
  }
  return 'ok';
}

class AnmeldungNoetig extends Error { constructor(){ super('Google-Anmeldung abgelaufen'); this.name = 'AnmeldungNoetig'; } }
async function gapi(url, opts = {}){
  const t = tokenLesen(); if(!t) throw new AnmeldungNoetig();
  const res = await fetch(url, { ...opts, headers:{ Authorization:'Bearer ' + t.token, ...(opts.body && typeof opts.body === 'string' ? { 'Content-Type':'application/json' } : {}), ...(opts.headers || {}) } });
  if(res.status === 401){ tokenLoeschen(); throw new AnmeldungNoetig(); }
  if(!res.ok){ let m = res.status + ''; try { const j = await res.json(); m = (j.error && (j.error.message || j.error)) || m; } catch(_){} throw new Error('Google: ' + m); }
  if(opts.roh) return res;
  if(res.status === 204) return null;
  return res.json();
}
const q = s => String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'");

/* Kalender und Ordner finden oder anlegen */
async function googleEinrichten(){
  const c = gcfg();
  const liste = await gapi(API.cal + '/users/me/calendarList?fields=items(id,summary)&maxResults=250');
  let kal = (liste.items || []).find(k => k.summary === G_KALENDER);
  if(!kal) kal = await gapi(API.cal + '/calendars', { method:'POST', body:JSON.stringify({ summary:G_KALENDER, timeZone:'Europe/Berlin', description:'Aufträge aus der Blumenabo-App' }) });
  c.calId = kal.id;
  c.ordner = c.ordner || {};
  for(const [k, name] of Object.entries(G_ORDNER)){
    const r = await gapi(API.drive + '/files?' + new URLSearchParams({ q:`name='${q(name)}' and mimeType='application/vnd.google-apps.folder' and 'root' in parents and trashed=false`, fields:'files(id,name)', spaces:'drive' }));
    c.ordner[k] = r.files && r.files[0] ? r.files[0].id : (await gapi(API.drive + '/files?fields=id', { method:'POST', body:JSON.stringify({ name, mimeType:'application/vnd.google-apps.folder' }) })).id;
  }
  await saveSettings();
}

/* ---------- Drive-Helfer ---------- */
async function driveListe(ordnerId, felder = 'files(id,name,mimeType,createdTime,size,appProperties,webViewLink)'){
  const out = []; let page = '';
  do {
    const r = await gapi(API.drive + '/files?' + new URLSearchParams({ q:`'${ordnerId}' in parents and trashed=false`, fields:'nextPageToken,' + felder, orderBy:'createdTime', pageSize:'200', ...(page ? { pageToken:page } : {}) }));
    out.push(...(r.files || [])); page = r.nextPageToken || '';
  } while(page);
  return out;
}
async function driveLaden(id){ const r = await gapi(API.drive + '/files/' + id + '?alt=media', { roh:true }); return await r.blob(); }
async function driveHochladen(blob, meta, fileId){
  const grenze = 'floralia' + uid();
  const body = new Blob([`--${grenze}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n`, JSON.stringify(meta), `\r\n--${grenze}\r\nContent-Type: ${blob.type || 'application/octet-stream'}\r\n\r\n`, blob, `\r\n--${grenze}--`]);
  return gapi(API.upload + '/files' + (fileId ? '/' + fileId : '') + '?uploadType=multipart&fields=id,name,mimeType,createdTime,size,appProperties,webViewLink,modifiedTime', { method: fileId ? 'PATCH' : 'POST', headers:{ 'Content-Type':'multipart/related; boundary=' + grenze }, body });
}
const driveLink = id => 'https://drive.google.com/file/d/' + id + '/view';

/* ---------- Gemini ---------- */
function mimeVon(name, typ){
  const e = (name.split('.').pop() || '').toLowerCase();
  const m = { opus:'audio/ogg', ogg:'audio/ogg', oga:'audio/ogg', m4a:'audio/mp4', mp4:'audio/mp4', aac:'audio/aac', mp3:'audio/mp3', wav:'audio/wav', flac:'audio/flac', jpg:'image/jpeg', jpeg:'image/jpeg', png:'image/png', heic:'image/heic', heif:'image/heif', webp:'image/webp', pdf:'application/pdf', txt:'text/plain' }[e];
  if(m) return m;
  if(typ && typ.startsWith('audio/')) return typ.includes('mp4') || typ.includes('m4a') ? 'audio/mp4' : typ.includes('ogg') || typ.includes('opus') ? 'audio/ogg' : typ;
  return typ || 'application/octet-stream';
}
const istAudio = (name, typ) => mimeVon(name, typ).startsWith('audio/');
const istBild = (name, typ) => mimeVon(name, typ).startsWith('image/');
function b64(blob){ return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(blob); }); }
function geminiPrompt(){
  const d = new Date();
  return `Du unterstützt den Blumenladen Floralia in Hettstadt bei Würzburg. Heute ist ${WOCHENTAGE[d.getDay()]}, der ${fmtD(isoDate(d))}.
Werte die angehängte Kundennachricht aus (WhatsApp-Sprachnachricht, Foto eines handgeschriebenen Zettels oder Text) und antworte nur mit JSON nach dem Schema:
- wortlaut: vollständige wörtliche Abschrift auf Deutsch (bei Fotos der gelesene Text). Füllwörter dürfen bleiben.
- ort: Liefer- oder Veranstaltungsort so genau wie genannt (Straße, Ort, Kirche, Friedhof …). Bei Abholung: „Abholung im Laden“. Unbekannt: leer.
- datum: Termin als JJJJ-MM-TT. Relative Angaben („nächsten Freitag“, „übermorgen“, „am 24.“) vom heutigen Datum aus auflösen. Unbekannt: leer.
- uhrzeit: HH:MM oder leer.
- zweck: kurz, z. B. „Brautstrauß“, „Trauerkranz“, „Geburtstagsstrauß“, „Tischdeko Kommunion“.
- kunde: Name der bestellenden Person, falls genannt. telefon: Telefonnummer, falls genannt.
- art: „lieferung“, „abholung“ oder „unklar“.
- punkte: weitere Fakten als kurze Stichpunkte (Blumen, Farben, Menge, Budget, Kartentext, Schleifentext, Besonderheiten).
- unklar: Punkte, die fehlen oder nachgefragt werden sollten.
Datensparsamkeit: Gesundheitsangaben (Krankheiten, Diagnosen, Operationen, Schwangerschaft) NICHT in ort, zweck oder punkte übernehmen – nur den Lieferort, z. B. „Klinikum Würzburg, Zimmer 214“. Nichts erfinden.`;
}
const GEMINI_SCHEMA = { type:'OBJECT', properties:{
  wortlaut:{ type:'STRING' }, ort:{ type:'STRING' }, datum:{ type:'STRING' }, uhrzeit:{ type:'STRING' }, zweck:{ type:'STRING' },
  kunde:{ type:'STRING' }, telefon:{ type:'STRING' }, art:{ type:'STRING', enum:['lieferung','abholung','unklar'] },
  punkte:{ type:'ARRAY', items:{ type:'STRING' } }, unklar:{ type:'ARRAY', items:{ type:'STRING' } } },
  required:['wortlaut','ort','datum','uhrzeit','zweck','kunde','telefon','art','punkte','unklar'] };
async function geminiAuswerten({ blob, name, text }){
  const key = geminiKey(); if(!key) throw new Error('Kein Gemini-Schlüssel eingetragen (Einstellungen › Google & KI).');
  const parts = [{ text:geminiPrompt() }];
  if(blob) parts.push({ inline_data:{ mime_type:mimeVon(name || '', blob.type), data:await b64(blob) } });
  if(text) parts.push({ text:'Nachricht:\n' + text });
  const res = await fetch(API.gemini + '/models/' + encodeURIComponent(gcfg().model || G_MODELLE[0].id) + ':generateContent?key=' + encodeURIComponent(key), {
    method:'POST', headers:{ 'Content-Type':'application/json' },
    body:JSON.stringify({ contents:[{ role:'user', parts }], generationConfig:{ responseMimeType:'application/json', responseSchema:GEMINI_SCHEMA, temperature:0.1 } })
  });
  const j = await res.json().catch(() => ({}));
  if(!res.ok) throw new Error('Gemini: ' + ((j.error && j.error.message) || res.status));
  const t = (((j.candidates || [])[0] || {}).content || {}).parts?.map(p => p.text || '').join('') || '';
  let o; try { o = JSON.parse(t); } catch(_){ throw new Error('Gemini hat keine lesbare Antwort geliefert.'); }
  o.datum = /^\d{4}-\d{2}-\d{2}$/.test(o.datum || '') ? o.datum : '';
  o.uhrzeit = /^\d{1,2}:\d{2}$/.test(o.uhrzeit || '') ? o.uhrzeit.padStart(5, '0') : '';
  o.punkte = (o.punkte || []).filter(Boolean); o.unklar = (o.unklar || []).filter(Boolean);
  return o;
}

/* =====================================================================
   AUFTRÄGE
   ===================================================================== */
const AU = { tab:'eingang', monat:dieserMonat(), eingang:[], events:null, eventsMonat:'', laden:false, fehler:'', anmelden:false, analysen:{}, laeuft:new Set(), form:null, medien:new Map() };
const eingangAnzahl = () => AU.eingang.length;

async function analysenLaden(){ const r = await store.get('settings', 'analysen'); AU.analysen = (r && r.map) || {}; }
async function analysenSpeichern(){ await store.put('settings', { id:'analysen', map:AU.analysen }); }

function fehlerBehandeln(e){
  if(e && e.name === 'AnmeldungNoetig'){ AU.anmelden = true; AU.fehler = ''; }
  else { console.error(e); AU.fehler = e.message || String(e); }
}
async function eingangAktualisieren(){
  if(!googleVerbunden()) return;
  AU.laden = true; AU.fehler = ''; neuZeichnen();
  try {
    AU.eingang = await driveListe(gcfg().ordner.eingang);
    AU.anmelden = false;
    for(const id of Object.keys(AU.analysen)) if(!AU.eingang.some(f => f.id === id)) delete AU.analysen[id];
    await analysenSpeichern();
  } catch(e){ fehlerBehandeln(e); }
  AU.laden = false; neuZeichnen();
  for(const f of AU.eingang) if(!AU.analysen[f.id]) auswerten(f);
}
async function auswerten(f, neu){
  if(AU.laeuft.has(f.id)) return;
  if(neu) delete AU.analysen[f.id];
  AU.laeuft.add(f.id); neuZeichnen();
  try {
    const blob = await medium(f.id);
    const data = await geminiAuswerten({ blob, name:f.name });
    AU.analysen[f.id] = { ok:true, data, at:nowIso() };
  } catch(e){
    if(e.name === 'AnmeldungNoetig'){ AU.anmelden = true; }
    else AU.analysen[f.id] = { ok:false, fehler:e.message, at:nowIso() };
  }
  AU.laeuft.delete(f.id); await analysenSpeichern(); neuZeichnen();
}
async function medium(fileId){
  if(AU.medien.has(fileId)) return AU.medien.get(fileId);
  const b = await driveLaden(fileId); AU.medien.set(fileId, b); return b;
}
async function termineLaden(force){
  if(!googleVerbunden()) return;
  if(!force && AU.events && AU.eventsMonat === AU.monat) return;
  AU.laden = true; AU.fehler = ''; neuZeichnen();
  try {
    const von = new Date(+AU.monat.slice(0, 4), +AU.monat.slice(5) - 1, 1), bis = new Date(von.getFullYear(), von.getMonth() + 1, 1);
    const r = await gapi(API.cal + '/calendars/' + encodeURIComponent(gcfg().calId) + '/events?' + new URLSearchParams({ timeMin:von.toISOString(), timeMax:bis.toISOString(), singleEvents:'true', orderBy:'startTime', maxResults:'250' }));
    AU.events = (r.items || []).map(auftragAusTermin); AU.eventsMonat = AU.monat; AU.anmelden = false;
  } catch(e){ fehlerBehandeln(e); }
  AU.laden = false; neuZeichnen();
}
function neuZeichnen(){ const v = route().v; renderNav(); if(v === 'auftraege' || v === 'auftrag') rerender(); }

/* Termin <-> Auftrag */
function auftragAusTermin(ev){
  const p = (ev.extendedProperties && ev.extendedProperties.private) || {};
  let wort = ''; for(let i = 0; p['w' + i] != null; i++) wort += p['w' + i];
  let punkte = []; try { punkte = JSON.parse(p.punkte || '[]'); } catch(_){}
  const ganz = !!(ev.start && ev.start.date);
  const s = ganz ? ev.start.date : (ev.start && ev.start.dateTime) || '';
  const e = ganz ? '' : (ev.end && ev.end.dateTime) || '';
  const zeit = iso => { if(!iso) return ''; const d = new Date(iso); return p2(d.getHours()) + ':' + p2(d.getMinutes()); };
  const datum = ganz ? s : (s ? isoDate(new Date(s)) : '');
  const titelGeaendert = p.sum != null && p.sum !== (ev.summary || '');
  return { eventId:ev.id, htmlLink:ev.htmlLink, datum, uhrzeit:ganz ? '' : zeit(s), bis:ganz ? '' : zeit(e),
    ort:ev.location || '', zweck: titelGeaendert || !p.zweck ? (ev.summary || '') : p.zweck, kunde:p.kunde || '', kundeId:p.kundeId || '',
    telefon:p.telefon || '', art:p.art || 'unklar', status:p.status || 'offen', punkte, wortlaut:wort, dateien:(p.dateien || '').split(',').filter(Boolean), eigen:p.floralia === '1' };
}
function terminAusAuftrag(a){
  const titel = (a.zweck || 'Auftrag') + (a.kunde ? ' – ' + a.kunde : '');
  const zeilen = [];
  if(a.ort) zeilen.push('Ort: ' + a.ort);
  zeilen.push('Datum: ' + datumLang(a.datum) + (a.uhrzeit ? ', ' + a.uhrzeit + ' Uhr' : ''));
  zeilen.push('Zweck: ' + (a.zweck || '–'));
  if(a.kunde || a.telefon) zeilen.push('Kunde: ' + [a.kunde, a.telefon].filter(Boolean).join(' · '));
  if(a.art !== 'unklar') zeilen.push(a.art === 'lieferung' ? 'Lieferung' : 'Abholung im Laden');
  zeilen.push('Status: ' + STATUS[a.status]);
  if(a.punkte.length) zeilen.push('', ...a.punkte.map(x => '• ' + x));
  if(a.wortlaut) zeilen.push('', 'Wortlaut:', '„' + a.wortlaut + '“');
  if(a.dateien.length) zeilen.push('', ...a.dateien.map(id => 'Datei: ' + driveLink(id)));
  zeilen.push('', 'In der App öffnen: ' + redirectUri() + '#auftrag/e:' + (a.eventId || ''));
  const priv = { floralia:'1', zweck:a.zweck || '', sum:titel, kunde:a.kunde || '', kundeId:a.kundeId || '', telefon:a.telefon || '', art:a.art, status:a.status, punkte:JSON.stringify(a.punkte).slice(0, 1000), dateien:a.dateien.join(',') };
  const w = a.wortlaut || ''; for(let i = 0; i * 900 < w.length && i < 20; i++) priv['w' + i] = w.slice(i * 900, (i + 1) * 900);
  const ev = { summary:titel, location:a.ort || '', description:zeilen.join('\n'), extendedProperties:{ private:priv }, colorId: a.status === 'erledigt' ? '8' : a.status === 'arbeit' ? '5' : undefined };
  if(a.uhrzeit){
    const bis = a.bis || plusStunde(a.uhrzeit);
    ev.start = { dateTime:a.datum + 'T' + a.uhrzeit + ':00', timeZone:'Europe/Berlin' };
    ev.end = { dateTime:(bis > a.uhrzeit ? a.datum : naechsterTag(a.datum)) + 'T' + bis + ':00', timeZone:'Europe/Berlin' };
  } else { ev.start = { date:a.datum }; ev.end = { date:naechsterTag(a.datum) }; }
  return ev;
}
const STATUS = { offen:'Offen', arbeit:'In Arbeit', erledigt:'Erledigt' };
const plusStunde = t => p2(Math.min(23, +t.slice(0, 2) + 1)) + ':' + t.slice(3);
const naechsterTag = d => { const x = new Date(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10) + 1); return isoDate(x); };
const datumLang = d => { if(!d) return '–'; const x = new Date(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)); return WT_KURZ[x.getDay()] + ', ' + fmtD(d); };
function kundeFinden(name){
  const n = norm(name); if(!n) return '';
  const k = D.kunden.find(k => norm(k.name) === n) || D.kunden.find(k => norm(k.name).includes(n) || n.includes(norm(k.name)));
  return k ? k.id : '';
}

/* ---------- Ansicht: Aufträge ---------- */
function vAuftraege(){
  if(!googleKonfiguriert() || !googleVerbunden()) return `<div class="top"><h1>Aufträge</h1></div>
    <div class="card stack"><p style="margin:0">Hier landen Bestellungen aus WhatsApp-Sprachnachrichten und Fotos von Zetteln – abgeschrieben, sortiert und mit Termin im Google Kalender.</p>
    <p class="small mut" style="margin:0">Dafür muss die App einmal mit Google verbunden werden.</p><div><a class="btn pri" href="#einst">Zu den Einstellungen</a></div></div>`;
  const ein = AU.eingang.length;
  return `<div class="top"><h1>Aufträge</h1><div class="row wrap">
      <button class="btn" data-a="auAufnehmen">🎙 Aufnehmen</button><button class="btn" data-a="auDatei">📷 Foto / Datei</button><button class="btn" data-a="auText">✎ Text</button></div></div>
    ${AU.anmelden ? `<div class="note warn row jb wrap" style="margin-bottom:12px"><span>Die Google-Anmeldung ist abgelaufen.</span><button class="btn sm pri" data-a="googleAnmelden">Neu anmelden</button></div>` : ''}
    ${AU.fehler ? `<div class="note warn small" style="margin-bottom:12px">${esc(AU.fehler)}</div>` : ''}
    <div class="seg" style="margin-bottom:14px"><button class="${AU.tab === 'eingang' ? 'on' : ''}" data-a="auTab" data-v="eingang">Eingang${ein ? ' (' + ein + ')' : ''}</button><button class="${AU.tab === 'kalender' ? 'on' : ''}" data-a="auTab" data-v="kalender">Kalender</button></div>
    ${AU.tab === 'eingang' ? vEingang() : vKalender()}`;
}
function vEingang(){
  const kopf = `<div class="row jb" style="margin-bottom:8px"><span class="small mut">Ordner „${G_ORDNER.eingang}“ in Google Drive</span><button class="ghost" data-a="auNeuLaden">${AU.laden ? 'Lädt …' : '↻ Aktualisieren'}</button></div>`;
  if(!AU.eingang.length) return kopf + `<div class="card empty">${AU.laden ? 'Eingang wird geladen …' : 'Keine neuen Nachrichten.<br><span class="small">WhatsApp: Sprachnachricht gedrückt halten › Weiterleiten › Teilen › Drive › „' + G_ORDNER.eingang + '“.</span>'}</div>`;
  return kopf + `<div class="stack">${AU.eingang.map(f => {
    const a = AU.analysen[f.id], laeuft = AU.laeuft.has(f.id), d = a && a.ok ? a.data : null;
    const typ = istAudio(f.name, f.mimeType) ? '🎙' : istBild(f.name, f.mimeType) ? '📷' : '📄';
    return `<div class="card"><div class="row jb" style="align-items:flex-start;gap:12px"><div style="flex:1">
        <div class="small mut">${typ} ${esc(f.name)} · ${zeit(f.createdTime)}</div>
        ${laeuft ? '<div style="margin-top:6px">Wird ausgewertet …</div>'
          : d ? `<div style="margin-top:6px"><b>${esc(d.zweck || 'Auftrag')}</b>${d.kunde ? ' – ' + esc(d.kunde) : ''}</div>
                 <div class="small">${esc(d.ort || 'Ort offen')} · ${d.datum ? datumLang(d.datum) : '<span style="color:var(--amber)">Datum offen</span>'}${d.uhrzeit ? ', ' + d.uhrzeit + ' Uhr' : ''}</div>`
          : a && !a.ok ? `<div class="small" style="color:var(--red);margin-top:6px">${esc(a.fehler)}</div>` : '<div class="small mut" style="margin-top:6px">Wartet auf Auswertung</div>'}
      </div>${d ? `<button class="btn sm pri" data-a="auPruefen" data-id="${f.id}">Prüfen</button>` : laeuft ? '' : `<button class="btn sm" data-a="auNochmal" data-id="${f.id}">Auswerten</button>`}</div></div>`;
  }).join('')}</div>`;
}
function vKalender(){
  const m = AU.monat, j = +m.slice(0, 4), mo = +m.slice(5) - 1;
  const erster = new Date(j, mo, 1), tage = new Date(j, mo + 1, 0).getDate(), versatz = (erster.getDay() + 6) % 7;
  const ev = AU.eventsMonat === m && AU.events ? AU.events : [];
  const proTag = {}; for(const a of ev) (proTag[a.datum] = proTag[a.datum] || []).push(a);
  let zellen = ''; for(let i = 0; i < versatz; i++) zellen += '<div></div>';
  for(let t = 1; t <= tage; t++){ const d = m + '-' + p2(t), n = (proTag[d] || []).length, heute_ = d === heute();
    zellen += `<a href="#ktag-${d}" class="ktag${heute_ ? ' heute' : ''}${n ? ' hat' : ''}" data-a="auTag" data-d="${d}"><span>${t}</span>${n ? `<i>${n}</i>` : ''}</a>`; }
  const tageMit = Object.keys(proTag).sort();
  return `<div class="row jb" style="margin-bottom:10px"><div class="mbar"><button class="btn sm" data-a="auMonat" data-d="-1" aria-label="Vormonat">‹</button><b>${monatName(m)}</b><button class="btn sm" data-a="auMonat" data-d="1" aria-label="Folgemonat">›</button></div><button class="ghost" data-a="auNeuLadenKal">${AU.laden ? 'Lädt …' : '↻'}</button></div>
    <div class="card"><div class="kgrid7">${WT_KURZ.slice(1).concat('So').map(w => `<div class="kw">${w}</div>`).join('')}${zellen}</div></div>
    <div style="margin-top:12px">${tageMit.length ? tageMit.map(d => `<div class="sec" id="ktag-${d}">${datumLang(d)}</div><div class="list">${proTag[d].map(a => `<div class="li" data-a="auOeffnen" data-id="${esc(a.eventId)}">
        <div class="num small" style="width:44px">${a.uhrzeit || 'ganzt.'}</div>
        <div class="m"><div class="t">${esc(a.zweck || '(ohne Titel)')}${a.kunde ? ' – ' + esc(a.kunde) : ''}</div><div class="s">${esc(a.ort || '')}${a.dateien.length ? ' · 🎙' : ''}</div></div>
        <span class="tag ${a.status === 'offen' ? 'offen' : ''}">${STATUS[a.status]}</span></div>`).join('')}</div>`).join('')
      : `<div class="card empty">${AU.laden ? 'Termine werden geladen …' : 'Keine Aufträge im ' + monatName(m) + '.'}</div>`}</div>`;
}

/* ---------- Ansicht: einzelner Auftrag (prüfen / bearbeiten) ---------- */
function vAuftrag(arg){
  const F = AU.form;
  if(!F || F.key !== arg) return `<div class="card empty">Auftrag wird geladen …</div>`;
  const a = F.a;
  const kunden = [...D.kunden].sort(byName);
  const quelle = F.fileId ? AU.eingang.find(f => f.id === F.fileId) : null;
  const dateien = F.fileId ? [F.fileId] : a.dateien;
  return `<div class="top"><div><a href="#auftraege" class="ghost" style="padding-left:0;text-decoration:none">‹ Aufträge</a><h1>${F.neu ? 'Auftrag prüfen' : 'Auftrag'}</h1></div>
      ${F.neu ? '' : `<span class="tag ${a.status === 'offen' ? 'offen' : ''}">${STATUS[a.status]}</span>`}</div>
    ${F.unklar && F.unklar.length ? `<div class="note warn small" style="margin-bottom:12px"><b>Nachfragen:</b> ${F.unklar.map(esc).join(' · ')}</div>` : ''}
    <div class="card stack">
      <div><label class="lbl" for="auOrt">Ort</label><input id="auOrt" data-i="auF" data-k="ort" value="${esc(a.ort)}" placeholder="Lieferadresse, Kirche … oder „Abholung im Laden“"></div>
      <div class="row wrap" style="gap:10px;align-items:flex-end">
        <div><label class="lbl" for="auDatum">Datum</label><input type="date" id="auDatum" data-i="auF" data-k="datum" value="${a.datum}" style="width:170px"></div>
        <div><label class="lbl" for="auZeit">Uhrzeit <span class="mut" style="font-weight:400">(optional)</span></label><input type="time" id="auZeit" data-i="auF" data-k="uhrzeit" value="${a.uhrzeit}" style="width:120px"></div>
        <div><label class="lbl" for="auBis">bis</label><input type="time" id="auBis" data-i="auF" data-k="bis" value="${a.bis}" style="width:120px"></div></div>
      <div><label class="lbl" for="auZweck">Zweck</label><input id="auZweck" data-i="auF" data-k="zweck" value="${esc(a.zweck)}" placeholder="z. B. Brautstrauß"></div>
    </div>
    <div class="card stack" style="margin-top:12px">
      <div class="row wrap" style="gap:10px"><div style="flex:1;min-width:180px"><label class="lbl" for="auKunde">Kunde</label><input id="auKunde" data-i="auF" data-k="kunde" value="${esc(a.kunde)}"></div>
        <div style="flex:1;min-width:150px"><label class="lbl" for="auTel">Telefon</label><input id="auTel" type="tel" data-i="auF" data-k="telefon" value="${esc(a.telefon)}"></div></div>
      <div><label class="lbl" for="auAbo">Abo-Kunde verknüpfen</label><select id="auAbo" data-i="auF" data-k="kundeId"><option value="">– kein Abo-Kunde –</option>${kunden.map(k => `<option value="${k.id}" ${k.id === a.kundeId ? 'selected' : ''}>${esc(k.name)}</option>`).join('')}</select></div>
      <div><span class="lbl">Übergabe</span><div class="seg">${['lieferung','abholung','unklar'].map(x => `<button class="${a.art === x ? 'on' : ''}" data-a="auArt" data-v="${x}">${{ lieferung:'Lieferung', abholung:'Abholung', unklar:'offen' }[x]}</button>`).join('')}</div></div>
      <div><label class="lbl" for="auPunkte">Weitere Punkte <span class="mut" style="font-weight:400">(eine Zeile je Punkt)</span></label><textarea id="auPunkte" data-i="auPunkte" rows="5">${esc(a.punkte.join('\n'))}</textarea></div>
      ${F.neu ? '' : `<div><span class="lbl">Status</span><div class="seg">${Object.entries(STATUS).map(([k, v]) => `<button class="${a.status === k ? 'on' : ''}" data-a="auStatus" data-v="${k}">${v}</button>`).join('')}</div></div>`}
    </div>
    ${dateien.length ? `<div class="sec">Nachricht</div><div class="card stack" id="auMedien">${dateien.map(id => `<div data-medium="${id}" class="small mut">Datei wird geladen …</div>`).join('')}</div>` : ''}
    <details class="card" style="margin-top:12px" ${a.wortlaut && !dateien.length ? 'open' : ''}><summary style="cursor:pointer;font-weight:600;color:var(--grn)">Wortlaut</summary><textarea data-i="auF" data-k="wortlaut" rows="8" style="margin-top:8px">${esc(a.wortlaut)}</textarea></details>
    <div class="stack" style="margin-top:18px">
      <button class="btn pri big" data-a="auSpeichern" ${F.speichert ? 'disabled' : ''}>${F.speichert ? 'Wird gespeichert …' : F.neu ? 'In Kalender übernehmen' : 'Änderungen speichern'}</button>
      ${F.neu && F.fileId ? '<button class="btn warn" data-a="auVerwerfen" style="width:100%">Kein Auftrag – Datei löschen</button>' : ''}
      ${!F.neu ? `<div class="row wrap">${a.htmlLink ? `<a class="btn" href="${esc(a.htmlLink)}" target="_blank" rel="noopener">Im Google Kalender öffnen</a>` : ''}<button class="btn warn" data-a="auLoeschen">Auftrag löschen</button></div>` : ''}
    </div>`;
  void quelle;
}
async function medienZeigen(){
  const box = $('#auMedien'); if(!box) return;
  for(const el of box.querySelectorAll('[data-medium]')){
    const id = el.dataset.medium;
    try {
      const blob = await medium(id);
      const url = URL.createObjectURL(blob);
      const meta = AU.eingang.find(f => f.id === id) || { name:'', mimeType:blob.type };
      el.className = '';
      el.innerHTML = istAudio(meta.name, meta.mimeType || blob.type) || blob.type.startsWith('audio') ? `<audio controls preload="metadata" src="${url}" style="width:100%"></audio>`
        : istBild(meta.name, blob.type) || blob.type.startsWith('image') ? `<img src="${url}" alt="Foto" class="foto" style="max-height:420px">`
        : `<a class="btn sm" href="${driveLink(id)}" target="_blank" rel="noopener">Datei in Drive öffnen</a>`;
    } catch(e){ el.textContent = e.name === 'AnmeldungNoetig' ? 'Zum Anzeigen bitte neu bei Google anmelden.' : 'Datei nicht mehr vorhanden (evtl. durch Löschfrist entfernt).'; }
  }
}
VIEWS.auftraege = vAuftraege;
VIEWS.auftrag = vAuftrag;
const _afterRender = afterRender;
afterRender = async function(){ await _afterRender(); if(route().v === 'auftrag') medienZeigen(); };

/* ---------- Aktionen ---------- */
A.auTab = el => { AU.tab = el.dataset.v; if(AU.tab === 'kalender') termineLaden(); rerender(); };
A.auNeuLaden = () => eingangAktualisieren();
A.auNeuLadenKal = () => termineLaden(true);
A.auNochmal = el => { const f = AU.eingang.find(x => x.id === el.dataset.id); if(f) auswerten(f, true); };
A.auMonat = el => { AU.monat = monatPlus(AU.monat, +el.dataset.d); AU.events = null; termineLaden(); rerender(); };
A.auTag = (el, ev) => { ev.preventDefault(); const z = document.getElementById('ktag-' + el.dataset.d); if(z) z.scrollIntoView({ behavior:'smooth', block:'start' }); };
A.googleAnmelden = () => googleAnmelden(false);
A.auPruefen = el => { location.hash = 'auftrag/f:' + el.dataset.id; };
A.auOeffnen = el => { location.hash = 'auftrag/e:' + el.dataset.id; };
A.auArt = el => { AU.form.a.art = el.dataset.v; formSichern(); rerender(); };
A.auStatus = el => { AU.form.a.status = el.dataset.v; formSichern(); rerender(); };
I.auF = el => {
  const k = el.dataset.k; AU.form.a[k] = el.value;
  if(k === 'kunde' && !AU.form.a.kundeIdManuell){ const id = kundeFinden(el.value); AU.form.a.kundeId = id; const s = $('#auAbo'); if(s) s.value = id; }
  if(k === 'kundeId') AU.form.a.kundeIdManuell = true;
  formSichern();
};
I.auPunkte = el => { AU.form.a.punkte = el.value.split('\n').map(s => s.trim()).filter(Boolean); formSichern(); };
function formSichern(){ /* Formularstand bleibt im Speicher, bis gespeichert wird */ }

async function formOeffnen(arg){
  if(AU.form && AU.form.key === arg) return;
  if(arg.startsWith('f:')){
    const id = arg.slice(2), an = AU.analysen[id];
    if(!an || !an.ok){ location.hash = 'auftraege'; return; }
    const d = an.data;
    AU.form = { key:arg, neu:true, fileId:id, unklar:d.unklar, a:{ datum:d.datum || '', uhrzeit:d.uhrzeit || '', bis:'', ort:d.ort || '', zweck:d.zweck || '', kunde:d.kunde || '', kundeId:kundeFinden(d.kunde), telefon:d.telefon || '', art:d.art || 'unklar', status:'offen', punkte:d.punkte || [], wortlaut:d.wortlaut || '', dateien:[] } };
  } else if(arg.startsWith('t:')){
    const d = AU.textEntwurf || {};
    AU.form = { key:arg, neu:true, fileId:null, unklar:d.unklar || [], a:{ datum:d.datum || '', uhrzeit:d.uhrzeit || '', bis:'', ort:d.ort || '', zweck:d.zweck || '', kunde:d.kunde || '', kundeId:kundeFinden(d.kunde), telefon:d.telefon || '', art:d.art || 'unklar', status:'offen', punkte:d.punkte || [], wortlaut:d.wortlaut || '', dateien:[] } };
  } else if(arg.startsWith('e:')){
    AU.form = { key:'laden' }; rerender();
    try {
      const ev = await gapi(API.cal + '/calendars/' + encodeURIComponent(gcfg().calId) + '/events/' + encodeURIComponent(arg.slice(2)));
      AU.form = { key:arg, neu:false, fileId:null, a:auftragAusTermin(ev) };
    } catch(e){ fehlerBehandeln(e); AU.form = null; location.hash = 'auftraege'; return; }
  }
  rerender();
}
A.auSpeichern = async () => {
  const F = AU.form, a = F.a;
  if(!a.datum) return alert('Bitte ein Datum eintragen.');
  if(!a.zweck.trim() && !a.kunde.trim()) return alert('Bitte mindestens Zweck oder Kunde eintragen.');
  if(a.bis && !a.uhrzeit) a.bis = '';
  F.speichert = true; rerender();
  try {
    const cal = API.cal + '/calendars/' + encodeURIComponent(gcfg().calId) + '/events';
    if(F.neu){
      if(F.fileId) a.dateien = [F.fileId];
      const ev = await gapi(cal, { method:'POST', body:JSON.stringify(terminAusAuftrag(a)) });
      a.eventId = ev.id;
      await gapi(cal + '/' + encodeURIComponent(ev.id), { method:'PATCH', body:JSON.stringify({ description:terminAusAuftrag(a).description }) });
      if(F.fileId){
        const f = AU.eingang.find(x => x.id === F.fileId);
        const endung = f && f.name.includes('.') ? '.' + f.name.split('.').pop() : '';
        const name = `${a.datum} ${(a.zweck || 'Auftrag')}${a.kunde ? ' ' + a.kunde : ''}`.replace(/[\\/:*?"<>|]/g, '').slice(0, 90) + endung;
        await gapi(API.drive + '/files/' + F.fileId + '?' + new URLSearchParams({ addParents:gcfg().ordner.auftraege, removeParents:gcfg().ordner.eingang, fields:'id' }), { method:'PATCH', body:JSON.stringify({ name, appProperties:{ termin:a.datum, eventId:ev.id } }) });
        AU.eingang = AU.eingang.filter(x => x.id !== F.fileId); delete AU.analysen[F.fileId]; await analysenSpeichern();
      }
      toast('Im Kalender eingetragen');
      AU.events = null; AU.monat = a.datum.slice(0, 7); AU.tab = AU.eingang.length ? 'eingang' : 'kalender';
    } else {
      await gapi(cal + '/' + encodeURIComponent(a.eventId), { method:'PATCH', body:JSON.stringify(terminAusAuftrag(a)) });
      for(const id of a.dateien) gapi(API.drive + '/files/' + id + '?fields=id', { method:'PATCH', body:JSON.stringify({ appProperties:{ termin:a.datum } }) }).catch(() => {});
      toast('Gespeichert'); AU.events = null;
    }
    AU.form = null; location.hash = 'auftraege'; termineLaden(true);
  } catch(e){ F.speichert = false; fehlerBehandeln(e); rerender(); if(e.name !== 'AnmeldungNoetig') alert('Speichern fehlgeschlagen: ' + e.message); else alert('Bitte neu bei Google anmelden – deine Eingaben bleiben erhalten, solange die App offen ist.'); }
};
A.auVerwerfen = async () => {
  const F = AU.form; if(!confirm('Diese Datei ist kein Auftrag und wird aus dem Eingang gelöscht (Papierkorb von Google Drive). Fortfahren?')) return;
  try { await gapi(API.drive + '/files/' + F.fileId + '?fields=id', { method:'PATCH', body:JSON.stringify({ trashed:true }) }); }
  catch(e){ fehlerBehandeln(e); return rerender(); }
  AU.eingang = AU.eingang.filter(x => x.id !== F.fileId); delete AU.analysen[F.fileId]; await analysenSpeichern();
  AU.form = null; toast('Gelöscht'); location.hash = 'auftraege';
};
A.auLoeschen = async () => {
  const a = AU.form.a; if(!confirm('Auftrag „' + (a.zweck || '') + '“ am ' + fmtD(a.datum) + ' aus dem Kalender löschen? Angehängte Dateien kommen in den Papierkorb.')) return;
  try {
    await gapi(API.cal + '/calendars/' + encodeURIComponent(gcfg().calId) + '/events/' + encodeURIComponent(a.eventId), { method:'DELETE' });
    for(const id of a.dateien) await gapi(API.drive + '/files/' + id + '?fields=id', { method:'PATCH', body:JSON.stringify({ trashed:true }) }).catch(() => {});
  } catch(e){ fehlerBehandeln(e); return rerender(); }
  AU.form = null; AU.events = null; toast('Gelöscht'); location.hash = 'auftraege'; termineLaden(true);
};

/* Neue Eingänge direkt in der App: Aufnahme, Foto/Datei, Text */
async function inEingangHochladen(blob, name){
  toast('Wird hochgeladen …');
  const f = await driveHochladen(blob, { name, parents:[gcfg().ordner.eingang] });
  AU.eingang.push(f); AU.tab = 'eingang'; neuZeichnen(); auswerten(f);
}
A.auDatei = async () => {
  const files = await pickFiles('image/*,audio/*,application/pdf,.opus,.ogg,.m4a'); if(!files.length) return;
  try { for(const f of files){ const blob = istBild(f.name, f.type) && f.size > 2.5e6 ? await verkleinern(f) : f; await inEingangHochladen(blob, blob === f ? f.name : f.name.replace(/\.[^.]+$/, '') + '.jpg'); } }
  catch(e){ fehlerBehandeln(e); rerender(); }
};
let REC = null;
A.auAufnehmen = async () => {
  if(!navigator.mediaDevices || !window.MediaRecorder) return alert('Dieses Gerät kann im Browser nicht aufnehmen. Alternative: Text-Eingabe mit dem Mikrofon der Tastatur.');
  let stream; try { stream = await navigator.mediaDevices.getUserMedia({ audio:true }); } catch(e){ return alert('Kein Zugriff auf das Mikrofon. Bitte in den Einstellungen erlauben.'); }
  const typ = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'].find(t => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t)) || '';
  const mr = new MediaRecorder(stream, typ ? { mimeType:typ } : undefined); const teile = [];
  REC = { mr, stream, start:Date.now(), teile };
  mr.ondataavailable = e => e.data.size && teile.push(e.data);
  mr.start(1000);
  const tick = () => { if(!REC) return; const s = Math.round((Date.now() - REC.start) / 1000); const el = $('#recZeit'); if(el) el.textContent = Math.floor(s / 60) + ':' + p2(s % 60); setTimeout(tick, 500); };
  openModal({ title:'Auftrag aufnehmen', body:`<div class="stack" style="text-align:center"><div style="font-size:42px">🎙</div><div id="recZeit" style="font:700 30px var(--head);color:var(--rose)">0:00</div><p class="small mut" style="margin:0">Sprich Ort, Datum, Zweck und alle Details – so wie eine Kundin es tun würde.</p></div>`,
    foot:`<button class="btn" data-a="auRecAbbruch">Abbrechen</button><button class="btn pri" data-a="auRecStopp">Fertig</button>` });
  tick();
};
function recEnde(){ if(!REC) return null; const r = REC; REC = null; r.stream.getTracks().forEach(t => t.stop()); return r; }
A.auRecAbbruch = () => { const r = recEnde(); if(r) r.mr.stop(); closeModal(); };
A.auRecStopp = async () => {
  const r = recEnde(); if(!r) return;
  await new Promise(res => { r.mr.onstop = res; r.mr.stop(); });
  closeModal();
  const typ = r.mr.mimeType || 'audio/mp4', end = typ.includes('webm') ? 'webm' : 'm4a';
  const blob = new Blob(r.teile, { type:typ.split(';')[0] });
  const d = new Date(); const name = `Aufnahme ${isoDate(d)} ${p2(d.getHours())}-${p2(d.getMinutes())}.${end}`;
  try { await inEingangHochladen(blob, name); } catch(e){ fehlerBehandeln(e); rerender(); }
};
A.auText = () => {
  openModal({ title:'Auftrag als Text', body:`<div class="stack"><p class="small mut" style="margin:0">Tippen oder mit dem Mikrofon der Tastatur diktieren. Gemini sortiert danach Ort, Datum, Zweck und Rest.</p><textarea id="auTextFeld" rows="8" placeholder="z. B. Frau Weber möchte am Samstag um 10 Uhr einen Brautstrauß in Weiß und Rosa, Abholung im Laden …"></textarea></div>`,
    foot:`<button class="btn" data-a="closeModal">Abbrechen</button><button class="btn" data-a="auTextLeer">Ohne KI erfassen</button><button class="btn pri" data-a="auTextAuswerten">Fakten erkennen</button>` });
  setTimeout(() => $('#auTextFeld')?.focus(), 50);
};
A.auTextAuswerten = async el => {
  const t = $('#auTextFeld').value.trim(); if(!t) return;
  el.disabled = true; el.textContent = 'Wird ausgewertet …';
  try { AU.textEntwurf = await geminiAuswerten({ text:t }); AU.textEntwurf.wortlaut = t; }
  catch(e){ el.disabled = false; el.textContent = 'Fakten erkennen'; return alert(e.message); }
  closeModal(); AU.form = null; location.hash = 'auftrag/t:' + uid();
};
A.auTextLeer = () => { const t = $('#auTextFeld').value.trim(); AU.textEntwurf = { wortlaut:t, punkte:[], unklar:[] }; closeModal(); AU.form = null; location.hash = 'auftrag/t:' + uid(); };

/* Löschfrist: Anhänge nach X Monaten in den Papierkorb (einmal täglich) */
async function loeschfristPruefen(){
  const c = gcfg(); const mon = +c.loeschMonate || 0; if(!mon || !googleVerbunden()) return;
  if(c.loeschGeprueft === heute()) return;
  const grenze = isoDate(new Date(new Date().getFullYear(), new Date().getMonth() - mon, new Date().getDate()));
  try {
    const files = await driveListe(c.ordner.auftraege, 'files(id,appProperties)');
    let n = 0; for(const f of files){ const t = f.appProperties && f.appProperties.termin; if(t && t < grenze){ await gapi(API.drive + '/files/' + f.id + '?fields=id', { method:'PATCH', body:JSON.stringify({ trashed:true }) }); n++; } }
    c.loeschGeprueft = heute(); await store.put('settings', SET);
    if(n) toast(n + (n === 1 ? ' alter Anhang' : ' alte Anhänge') + ' gelöscht (Löschfrist)');
  } catch(e){ if(e.name !== 'AnmeldungNoetig') console.warn(e); }
}

/* Routen-Wechsel */
window.addEventListener('hashchange', () => {
  const { v, arg } = route();
  if(v === 'auftrag') formOeffnen(arg);
  if(v === 'auftraege'){ if(AU.tab === 'kalender') termineLaden(); }
});
async function auftraegeStart(){
  await analysenLaden();
  if(!googleVerbunden()) return;
  const { v, arg } = route();
  if(v === 'auftrag') formOeffnen(arg);
  if(tokenLesen()){ eingangAktualisieren(); loeschfristPruefen(); if(v === 'auftraege' && AU.tab === 'kalender') termineLaden(); }
  else AU.anmelden = true;
}

/* =====================================================================
   EINSTELLUNGEN: Google & KI
   ===================================================================== */
function vGoogleKarte(){
  const c = gcfg(), ok = googleVerbunden(), t = tokenLesen();
  return `<div class="card stack"><h2>Google & KI</h2>
    <p class="small mut" style="margin:0">Für Aufträge aus WhatsApp: Google Kalender, Google Drive und Gemini. Anleitung: „Floralia Aufträge – Einrichtung Schritt für Schritt“.</p>
    <div><label class="lbl" for="gClient">Client-ID</label><input id="gClient" data-i="gSet" data-k="clientId" value="${esc(c.clientId)}" placeholder="…apps.googleusercontent.com" autocomplete="off" autocapitalize="off" spellcheck="false"></div>
    <div><label class="lbl" for="gMail">Google-Konto</label><input id="gMail" type="email" data-i="gSet" data-k="email" value="${esc(c.email)}" placeholder="christina@floralia-blumen.de" autocapitalize="off"></div>
    <div><label class="lbl" for="gKey">Gemini-Schlüssel <span class="mut" style="font-weight:400">(bleibt nur auf diesem Gerät)</span></label><input id="gKey" type="password" data-i="gKey" value="${esc(geminiKey())}" placeholder="AIza…" autocomplete="off" autocapitalize="off" spellcheck="false"></div>
    <div><label class="lbl" for="gModel">KI-Modell</label><select id="gModel" data-i="gSet" data-k="model">${G_MODELLE.map(m => `<option value="${m.id}" ${c.model === m.id ? 'selected' : ''}>${m.name}</option>`).join('')}</select></div>
    <div><label class="lbl" for="gLoesch">Anhänge (Sprachnachrichten, Fotos) löschen nach</label><select id="gLoesch" data-i="gSet" data-k="loeschMonate">${[1, 3, 6, 12, 0].map(n => `<option value="${n}" ${+c.loeschMonate === n ? 'selected' : ''}>${n ? n + (n === 1 ? ' Monat' : ' Monaten') + ' nach dem Termin' : 'nie'}</option>`).join('')}</select></div>
    <div class="row wrap jb"><div class="small">${ok ? (t ? '<span class="tag">Verbunden</span>' : '<span class="tag offen">Anmeldung abgelaufen</span>') : '<span class="tag offen">Nicht verbunden</span>'}${c.email && ok ? ' <span class="mut">' + esc(c.email) + '</span>' : ''}</div>
      <div class="row wrap"><button class="btn ${ok && t ? '' : 'pri'}" data-a="googleVerbinden">${ok ? 'Neu anmelden' : 'Mit Google verbinden'}</button>${ok ? '<button class="btn sm warn" data-a="googleTrennen">Trennen</button>' : ''}</div></div>
  </div>`;
}
I.gSet = el => { const c = gcfg(); c[el.dataset.k] = el.dataset.k === 'loeschMonate' ? +el.value : el.value.trim(); clearTimeout(setT); setT = setTimeout(saveSettings, 400); };
I.gKey = el => { try { localStorage.setItem(LS_KEY, el.value.trim()); } catch(_){} };
A.googleVerbinden = async () => {
  const c = gcfg(); if(!c.clientId) return alert('Bitte zuerst die Client-ID eintragen.');
  if(!/\.apps\.googleusercontent\.com$/.test(c.clientId)) if(!confirm('Die Client-ID endet normalerweise auf „.apps.googleusercontent.com“. Trotzdem fortfahren?')) return;
  await saveSettings();
  if(tokenLesen() && !googleVerbunden()){ try { await googleEinrichten(); toast('Mit Google verbunden'); rerender(); return; } catch(e){ if(e.name !== 'AnmeldungNoetig') return alert(e.message); } }
  googleAnmelden(false);
};
A.googleTrennen = async () => {
  if(!confirm('Verbindung zu Google auf diesem Gerät trennen? Kalender und Dateien bei Google bleiben erhalten.')) return;
  tokenLoeschen(); const c = gcfg(); c.driveSicherung = false; await saveSettings(); AU.eingang = []; rerender();
};

/* =====================================================================
   AUTOMATISCHE SICHERUNG IN GOOGLE DRIVE
   ===================================================================== */
const DS = { laeuft:false, fehler:'', timer:null, geprueft:0 };
const driveSicherungAktiv = () => !!(SET && SET.google && SET.google.driveSicherung && googleVerbunden());
const driveFehler = () => DS.fehler;
async function driveDateiFinden(){
  const r = await gapi(API.drive + '/files?' + new URLSearchParams({ q:`name='${SYNC_DATEI}' and '${gcfg().ordner.sicherung}' in parents and trashed=false`, fields:'files(id,modifiedTime,appProperties)' }));
  return (r.files || [])[0] || null;
}
const hatDaten = () => D.kunden.length > 0 || D.einkaeufe.length > 0;
const fernStand = f => (f && f.appProperties && f.appProperties.stand) || '';
/* Sichern nur, wenn in Drive seit dem letzten Abgleich niemand anders gesichert hat */
async function driveSichern(trotzdem){
  if(!driveSicherungAktiv() || DS.laeuft) return;
  DS.laeuft = true; DS.fehler = '';
  const stand = SYNC.stand, zaehler = SYNC.aenderungen;
  try {
    const vorh = await driveDateiFinden();
    if(vorh && !trotzdem && fernStand(vorh) && fernStand(vorh) !== (SYNC.driveStand || '')){
      DS.laeuft = false; return konfliktZeigen(vorh);
    }
    const blob = await buildDataZip();
    const meta = { name:SYNC_DATEI, mimeType:'application/zip', appProperties:{ stand, geraet:geraetName() } };
    if(!vorh) meta.parents = [gcfg().ordner.sicherung];
    const f = await driveHochladen(new Blob([blob], { type:'application/zip' }), meta, vorh && vorh.id);
    SYNC.driveId = f.id; SYNC.gesichert = nowIso(); SYNC.driveStand = stand;
    SYNC.aenderungen = Math.max(0, (SYNC.aenderungen || 0) - zaehler);
    await store.put('settings', SYNC);
  } catch(e){ DS.fehler = e.name === 'AnmeldungNoetig' ? 'anmelden' : (e.message || 'Fehler'); }
  DS.laeuft = false; renderNav(); bannerAktualisieren();
  if(!DS.fehler && SYNC.aenderungen > 0) driveNachAenderung();
}
function konfliktZeigen(f){
  openModal({ title:'Zwei Datenstände', body:`<div class="stack"><p style="margin:0">In Google Drive liegt ein Stand vom ${zeit(fernStand(f))}${f.appProperties && f.appProperties.geraet ? ' (' + esc(f.appProperties.geraet) + ')' : ''}, der auf diesem Gerät noch nicht geladen ist. Hier gibt es aber ${SYNC.aenderungen || 'eigene'} Änderung(en), die dort fehlen.</p><p class="small mut" style="margin:0">Welcher Stand soll gelten? Der andere wird überschrieben.</p></div>`,
    foot:`<button class="btn" data-a="driveBehalten">Stand dieses Geräts</button><button class="btn pri" data-a="driveUebernehmen">Stand aus Drive</button>` });
}
function driveNachAenderung(){ if(!driveSicherungAktiv()) return; clearTimeout(DS.timer); DS.timer = setTimeout(driveSichern, 3000); bannerAktualisieren(); }
function bannerAktualisieren(){ const b = $('#driveBanner'); if(b) b.outerHTML = driveBanner(); else if(DS.fehler) rerender(); }
function driveBanner(){
  if(DS.fehler === 'anmelden') return `<div id="driveBanner" class="note warn row jb wrap" style="margin-bottom:14px"><span><b>Nicht gesichert:</b> Google-Anmeldung abgelaufen.</span><button class="btn sm pri" data-a="googleAnmelden">Neu anmelden</button></div>`;
  if(DS.fehler) return `<div id="driveBanner" class="note warn row jb wrap" style="margin-bottom:14px"><span><b>Sicherung in Google Drive fehlgeschlagen.</b> ${esc(DS.fehler)}</span><button class="btn sm pri" data-a="driveJetzt">Erneut versuchen</button></div>`;
  return `<span id="driveBanner"></span>`;
}
function geraetName(){ return /iPad/.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.userAgent)) ? 'iPad' : /iPhone/.test(navigator.userAgent) ? 'iPhone' : 'Browser'; }
/* Beim Start und beim Zurückkehren: neueren Stand aus Drive laden */
async function driveStart(){
  if(!driveSicherungAktiv() || Date.now() - DS.geprueft < 20e3) return;
  DS.geprueft = Date.now();
  if(!tokenLesen()){ DS.fehler = 'anmelden'; rerender(); return; }
  try {
    const f = await driveDateiFinden();
    if(!f){ if(hatDaten()) driveSichern(true); return; }
    SYNC.driveId = f.id;
    const fernNeu = fernStand(f) && fernStand(f) !== (SYNC.driveStand || '');
    if(fernNeu){
      if(SYNC.aenderungen > 0 && hatDaten()) return konfliktZeigen(f);
      await driveUebernehmen(f);
    } else if(SYNC.aenderungen > 0) driveSichern();
  } catch(e){ DS.fehler = e.name === 'AnmeldungNoetig' ? 'anmelden' : e.message; rerender(); }
}
async function driveUebernehmen(f){
  clearTimeout(DS.timer);
  f = f || await driveDateiFinden(); if(!f) return;
  const blob = await driveLaden(f.id);
  const r = await readDataZip(blob);
  const gesichertVorher = SYNC.gesichert;
  await importData(r.zip, r.data, SYNC_DATEI);
  SYNC.driveId = f.id; SYNC.gesichert = gesichertVorher || nowIso(); SYNC.driveStand = SYNC.stand; await store.put('settings', SYNC);
  resetE(); closeModal(); toast('Neuester Stand aus Google Drive geladen'); render();
}
A.driveUebernehmen = () => driveUebernehmen().catch(e => alert(e.message));
A.driveBehalten = () => { closeModal(); driveSichern(true); };
A.driveJetzt = () => driveSichern();
A.driveSicherungEin = async () => {
  if(!googleVerbunden()) return alert('Bitte zuerst mit Google verbinden.');
  if(!tokenLesen()) return googleAnmelden(false);
  let f = null; try { f = await driveDateiFinden(); } catch(e){ return alert(e.message); }
  gcfg().driveSicherung = true; await saveSettings();
  if(f){
    if(!hatDaten()) return driveUebernehmen(f);
    return konfliktZeigen(f);
  }
  await driveSichern(true); toast('Automatische Sicherung eingeschaltet'); rerender();
};
A.driveSicherungAus = async () => { if(!confirm('Automatische Sicherung in Google Drive ausschalten? Dann wird wieder von Hand über iCloud gesichert.')) return; gcfg().driveSicherung = false; await saveSettings(); rerender(); };
function vDriveSicherungKarte(){
  return `<div class="card stack" style="margin-top:12px"><h2>Datensicherung (Google Drive)</h2>
    <div class="small"><div class="row jb"><span class="mut">Stand auf diesem Gerät</span><b>${zeit(SYNC.stand)}</b></div><div class="row jb"><span class="mut">Zuletzt in Drive gesichert</span><b>${zeit(SYNC.gesichert)}</b></div></div>
    <div class="note info small">Jede Änderung wird nach wenigen Sekunden automatisch in Google Drive (Ordner „${G_ORDNER.sicherung}“) gesichert. Beim Öffnen lädt die App den neuesten Stand – so sind iPad und iPhone immer gleich.</div>
    <div class="row wrap"><button class="btn" data-a="driveJetzt">${DS.laeuft ? 'Sichert …' : 'Jetzt sichern'}</button><button class="btn sm warn" data-a="driveSicherungAus">Ausschalten</button></div></div>`;
}
