# Status · syc.llc

Öffentliche Statusseite und Ausfall-Überwachung für die persönliche Website **syc.llc**.

- **Prüfung alle 15 Minuten** (GitHub Actions, `.github/workflows/monitor.yml`): Startseite und Impressum erreichbar, Antwortzeit, Restlaufzeit des SSL-Zertifikats. Bei einem Fehler wird nach 30 Sekunden noch einmal geprüft, um Fehlalarme zu vermeiden.
- **E-Mail bei Ausfall:** Es wird ein Issue mit dem Label `ausfall` angelegt – GitHub schickt dazu eine Mail. Ist die Seite wieder erreichbar, wird das Issue mit der Ausfalldauer geschlossen (zweite Mail = Entwarnung).
- **SSL-Warnung:** Läuft das Zertifikat in weniger als 14 Tagen ab, gibt es ein Issue mit dem Label `ssl`.
- **Statusseite:** `index.html` auf GitHub Pages, liest `data/status.json` (letzte 24 Stunden) und `data/daily.json` (letzte 90 Tage).

Die Statusseite enthält keine persönlichen Daten – nur Erreichbarkeit, Antwortzeiten und Zertifikat.

## Einrichtung

1. Repository-Variable `SITE_URL` setzen (Settings → Secrets and variables → Actions → Variables), z. B. `https://syc.llc`.
   Ohne `SITE_URL` zeigt die Statusseite „Noch nicht live“ und es werden keine Warnungen verschickt.
2. GitHub Pages aktivieren: Settings → Pages → Deploy from a branch → `main` / root.
3. Benachrichtigungen: Wer das Repo beobachtet („Watch“), bekommt die Mails. Als Besitzer ist das automatisch der Fall.

## Lokal testen

```bash
SITE_URL=https://syc.llc node scripts/check.mjs
```
