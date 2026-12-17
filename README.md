# Blumenabo

Web-App für den Blumenladen: Abo-Kunden holen über den Monat Blumen und andere Artikel ab,
am Monatsende gibt es eine Sammelrechnung.

## Geplanter Umfang
- **Kunden** anlegen und per Button auswählen
- **Einkauf erfassen:** Datum, Kunde, Betrag, optional Artikel/Notiz und Foto
- **Betragsvorschlag:** Hat ein Kunde bisher immer denselben Betrag, wird er vorgeschlagen; sonst wird getippt
- **Monatsübersicht** je Kunde mit Summen
- **Export** als PDF und als Excel-Tabelle

## Wo liegen die Daten?
**Nur auf dem Gerät**, in der Datenbank des Browsers (IndexedDB).
Dieses Repository enthält ausschließlich das Programm – keine Kundendaten.
Gesichert wird wie bei der Vereinskasse über eine Datei (`Blumenabo_Daten.zip`) in **iCloud Drive**:
beim Öffnen fragt die App nach dem letzten Datenstand, vor dem Schließen wird gesichert.
