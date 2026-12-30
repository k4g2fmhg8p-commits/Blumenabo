# Blumenabo – Floralia

Web-App für die Abo-Kunden von **Floralia – Blumen bewegen** (Hettstadt):
Einkäufe je Kunde erfassen, Monatsübersicht, Export als PDF und Excel.
Die Rechnung selbst wird weiterhin im Buchhaltungsprogramm geschrieben.

## Funktionen
- **Kunden** anlegen und beim Erfassen per Button auswählen (zuletzt aktive Kunden zuerst)
- **Einkauf erfassen:** Datum, Artikel-Buttons (Blumenstrauß, Gesteck, Topfpflanze, Dekoartikel – in den Einstellungen erweiterbar), Menge, USt 7 % / 19 %, Betrag, Notiz, optional Foto
- **Betragsvorschlag:** Hat ein Kunde für einen Artikel bisher immer denselben Preis bezahlt, wird er vorausgefüllt; bei wechselnden Beträgen wird getippt
- **„Wie letztes Mal“:** übernimmt den letzten Einkauf des Kunden mit einem Tipp
- **Monatsübersicht** je Kunde mit Summen nach Steuersatz und Haken „Rechnung geschrieben“
- **Zahlungen:** Mit einem Knopf („Als bezahlt markieren“ beim Kunden oder „Bezahlt ✓“ in der Monatsübersicht) werden alle offenen Einkäufe der gewählten Monate mit Datum und Zahlart als bezahlt markiert; die Kundenliste zeigt den offenen Betrag, die Kundenseite offen, bezahlt und insgesamt bestellt
- **Export** pro Kunde und als Gesamtliste, jeweils als **PDF** und **Excel (.xlsx)**
- **Logo:** Floralia-Logo in App, PDFs und App-Symbol; in den Einstellungen austauschbar

## Geschenk-Guthaben
- Pro Kunde ein oder mehrere Guthaben: **feste Einheiten** (z. B. 3 × 15 €, wie eine Stempelkarte) oder **Betrag** (z. B. 50 €)
- Beim Besuch eine Einheit abstreichen bzw. den Betrag abziehen, mit Artikel, USt-Satz und Datum; rückgängig machen möglich
- Hinweis, wenn ein Guthaben aufgebraucht oder überschritten ist; der Betrag darüber wird getrennt ausgewiesen
- Guthaben sind bereits bezahlt: Sie erscheinen in Monatsübersicht und Exporten in einem eigenen Abschnitt, nicht in der Monatsrechnung

## Aufträge aus WhatsApp (Google)
- WhatsApp-Sprachnachricht oder Foto eines Zettels per Teilen in den Drive-Ordner **„Floralia Eingang“** legen
- Die App holt neue Dateien ab, **Gemini** schreibt sie ab und liest Ort, Datum, Zweck, Kunde und weitere Punkte heraus
- Nach dem Prüfen landet der Auftrag im Google Kalender **„Floralia Aufträge“** – die einzige Quelle für Termine.
  Änderungen im iPhone-Kalender erscheinen auch in der App.
- In der App: Aufnahme per Mikrofon, Foto/Datei, Text (auch diktiert), Kalenderansicht, Status, Verknüpfung mit Abo-Kunden
- Anhänge werden nach einer einstellbaren Frist (Standard 3 Monate nach dem Termin) gelöscht
- Optional: automatische Sicherung der Abo-Daten in Google Drive mit Konflikterkennung zwischen iPad und iPhone
- Einrichtung: Google Workspace (mit Auftragsverarbeitungsvertrag), Google-Cloud-Projekt mit Client-ID und Gemini-Schlüssel.
  Der Gemini-Schlüssel wird nur im Gerät gespeichert, nie im Repo.

## Wo liegen die Daten?
**Nur auf dem Gerät**, in der Datenbank des Browsers (IndexedDB).
Dieses Repository enthält ausschließlich das Programm – keine Kundendaten.
Gesichert wird wie bei der Vereinskasse über die Datei `Blumenabo_Daten.zip` in **iCloud Drive › Blumenabo**:
Beim Öffnen fragt die App, ob der letzte Datenstand geladen werden soll; vor dem Schließen wird gesichert
(Hinweisleiste und Zähler bei „Sichern“ zeigen ungesicherte Änderungen). So wechselt man zwischen iPad und iPhone.

## Nutzung auf iPad und iPhone
1. Die Seite in **Safari** öffnen.
2. Teilen › **Zum Home-Bildschirm**.
3. Die App startet dann im Vollbild und funktioniert auch offline.

## Aufbau
- `index.html` – Abo-Erfassung, Kunden, Monatsübersicht, Export
- `guthaben.js` – Geschenk-Guthaben (Stempelkarte und Betrag)
- `auftraege.js` – Google-Anmeldung, Aufträge, Drive-Sicherung
- `lib/` – pdf-lib und JSZip (MIT-Lizenz)
- `sw.js` – Offline-Start
- `manifest.webmanifest`, `icons/` – Web-App-Einstellungen
