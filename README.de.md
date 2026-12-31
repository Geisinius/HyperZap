# ![HyperZap](docs/banner.png)

[English](README.md) · **Deutsch**

Wie früher beim Durchzappen im Fernsehen – nur bestimmst du selbst, was läuft. Stell dir aus **zwei bis fünf Filmen oder Folgen** deine eigenen Kanäle zusammen. Beim Umschalten pausiert der bisherige Titel. Wenn du zurückkommst, geht es genau dort weiter.

## Deine Rotation zusammenstellen

Auf der Startseite öffnest du **HyperZap → Hinzufügen**. Suche nach einem Film oder wähle aus einer Serie einzelne Folgen aus. Mit **+** auf einem Poster kannst du auch beim Stöbern Titel sammeln, etwa auf der Posterwand von [MediaSphere](https://github.com/Geisinius/MediaSphere/blob/main/README.de.md).

| Jellyfin-Standardansicht (0.5.0) | Mit Custom CSS (0.5.0) |
|:---:|:---:|
| [![HyperZap · Jellyfin-Standardansicht](docs/preview.png)](docs/preview.png) | [![HyperZap · Mit Custom CSS](docs/preview-custom.png)](docs/preview-custom.png) |

Unter **Rotation** verschiebst du Titel mit **↑** nach oben. Wähle **Rotation starten** oder klicke direkt auf den Titel, mit dem du anfangen möchtest. Zum Zappen nutze das Mausrad, wische nach oben oder unten oder drücke **↑ / ↓**.

**Aussetzen:** Mit dem Pausensymbol überspringst du einen Titel, bis du ihn mit ▶ wieder aufnimmst. Er belegt weiterhin einen Platz. Beim erneuten Öffnen übernimmt HyperZap den aktuellen Jellyfin-Fortschritt. Das Menü öffnet sich direkt über deiner Bibliothek.

## Direkt im Player

<p align="center"><img src="docs/player.png" width="560" alt="Ausschnitt der Playerleiste mit HyperZap-Menü, Timer und Ein-/Ausschalter neben den Untertiteln"></p>

Neben den Untertiteln findest du das **Videosymbol**. Damit übernimmst du das laufende Video in die Rotation und ergänzt weitere Titel, während es weiterspielt. Unter **Optionen** kannst du zwei weitere Schaltflächen einblenden, die im Bild blau hervorgehoben sind:

- **Timer:** Schaltet den automatischen Wechsel ein und aus. Die Dauer stellst du unter **Rotation → Autoscroll** ein. Beim Pausieren, Laden oder Bearbeiten hält der Countdown an.
- **Ein-/Ausschalter:** Beendet die Rotation und lässt den aktuellen Titel weiterlaufen. Deine Auswahl bleibt für später gespeichert.

Soll ein von Hand pausierter Titel beim Zurückzappen pausiert bleiben? Deaktiviere **Optionen → Beim Wechsel automatisch abspielen**.

Fehlt das laufende Video, findest du es unter **Hinzufügen** direkt über der Suche. Bei fünf belegten Plätzen bringt dich **Platz freigeben** zur Rotation.

Der aktuelle Titel bleibt in der Liste. Zum Aussetzen oder Entfernen zuerst wechseln. Bei fünf belegten Plätzen gibst du einen frei, damit das laufende Video nachrückt. **Andere entfernen** lässt es allein weiterlaufen. Der Timer erscheint nur während einer Rotation. Browser-Zurück beendet die Wiedergabe einschließlich Timer.

## Installation

Für Jellyfin Web im Browser. Getestet mit Server 12.4 und File Transformation 3.0.3.0. HyperZap ist im TV-Layout ausgeblendet.

1. Installiere [File Transformation](https://github.com/IAmParadox27/jellyfin-plugin-file-transformation) und starte den Server neu.
2. Füge den [Plugin-Katalog](https://github.com/Geisinius/jellyfin-plugins/blob/main/README.de.md) hinzu, falls er noch fehlt, und installiere **HyperZap**.
3. Starte den Server neu und lade die Weboberfläche mit **Strg+F5** neu.

Unabhängiges Plugin. Kein offizielles Angebot des Jellyfin-Projekts.

[GPL-3.0-only](LICENSE) · [Build](BUILD.md) · [Bildquellen](docs/credits.md)
