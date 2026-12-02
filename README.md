# Wi-Fi QRNFC Generator

Parametrischer Generator für **WLAN-QR-Magnete mit optionalem NFC-Tag** zum 3D-Drucken.
Läuft komplett im Browser – kein Server, kein Upload. Dein WLAN-Passwort verlässt nie dein Gerät.

**[→ Generator öffnen](https://maschine-93.github.io/wifi-qrnfc-generator/)** *(sobald GitHub Pages aktiv ist, siehe unten)*

![Oberfläche des Generators](docs/img/01-oberflaeche.jpg)

## Was kann er?

- **Freie Form:** Rechteck (Radius global oder pro Ecke, 0 = eckig), Oval, Kreis, Superellipse (Squircle); quer oder hochkant
- **QR-Code:** wird automatisch maximal groß eingepasst, frei positionierbar, optional mit Rahmen
- **Automatische Anordnung:** QR-Code, NFC-Tag, Texte und Magnet werden überschneidungsfrei verteilt; die Platte wächst bei Bedarf automatisch (QR-Module ≥ 1 mm)
- **Texte:** Überschrift, Text unter dem QR-Code, Text unter dem NFC-Tag – 9 Schriften oder eigene Schrift; optional SSID/Passwort als Text auf dem Teil
- **NFC-Tag:** Mulde auf der Rückseite zum Aufkleben oder eingebetteter Hohlraum (mit Hinweis, bei welcher Höhe der Druck pausiert werden muss); „Kontaktlos“-Symbol auf der Oberfläche
- **Magnet:** 1, 2 oder 4 Magnettaschen auf der Rückseite, werden vom NFC-Tag ferngehalten
- **Vorschau** in echten Farben auf einer Bambu-Lab-Druckplatte
- **Export:** 3MF (mehrfarbig, getrennte Körper) oder STL (gesamt oder einzeln)

| Squircle mit NFC, Rahmen und Texten | Oval quer |
|---|---|
| ![Squircle](docs/img/02-squircle-nfc.jpg) | ![Oval](docs/img/03-oval-quer.jpg) |

| Kreis mit SSID als Text |
|---|
| ![Kreis](docs/img/04-kreis.jpg) |

## Benutzen

1. `docs/index.html` (oder `dist/index.html` nach dem Bauen) im Browser öffnen – Doppelklick genügt.
2. WLAN-Daten eintragen, Form und Optionen wählen.
3. Unten auf **3MF** oder **STL** klicken und die Datei im Slicer (Bambu Studio, OrcaSlicer, PrusaSlicer …) öffnen.

Tipp für mehrfarbigen Druck: Platte, QR-Code und Text/Rahmen sind getrennte Körper und lassen sich im Slicer verschiedenen Filamenten zuordnen.

## Selbst bauen

```bash
npm install
npm run build      # erzeugt dist/index.html (eine einzige Datei)
cp dist/index.html docs/index.html
```

## Auf GitHub Pages veröffentlichen

Repository auf **Public** stellen, dann unter *Settings → Pages* die Quelle **Branch `main`, Ordner `/docs`** wählen.

## Lizenz

MIT, siehe [LICENSE](LICENSE). Verwendete Bibliotheken und Schriften: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
