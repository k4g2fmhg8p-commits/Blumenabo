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
- **Export** pro Kunde und als Gesamtliste, jeweils als **PDF** und **Excel (.xlsx)**
- **Logo:** nachgezeichnetes Floralia-Logo; das Original kann in den Einstellungen hochgeladen werden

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
- `index.html` – die komplette App
- `lib/` – pdf-lib und JSZip (MIT-Lizenz)
- `sw.js` – Offline-Start
- `manifest.webmanifest`, `icons/` – Web-App-Einstellungen
