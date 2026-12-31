# ![HyperZap](docs/banner.png)

[English](README.md) · **Deutsch**

Wie früher beim Durchzappen im Fernsehen – nur bestimmst du selbst, was läuft. Stell dir aus **zwei bis fünf Filmen oder Folgen** deine eigenen Kanäle zusammen. Beim Umschalten pausiert der bisherige Titel. Wenn du zurückkommst, geht es genau dort weiter.

## Deine Rotation zusammenstellen

Unter **HyperZap → Hinzufügen** findest du Vorschläge aus **Weiterschauen**, **Als Nächstes** und **Zuletzt hinzugefügt**. Oder suche direkt nach Filmen, Serien und Folgen. **Optionen → Plus auf Medienkarten anzeigen** aktiviert das Plus oben rechts auf Film- und Folgenbildern, auch in Staffellisten und auf der [MediaSphere](https://github.com/Geisinius/MediaSphere/blob/main/README.de.md)-Wand. Es ist anfangs ausgeschaltet.

| Jellyfin-Standardansicht (0.7.0) | Mit Custom CSS (0.7.0) |
|:---:|:---:|
| [![HyperZap · Jellyfin-Standardansicht](docs/preview-de.png)](docs/preview-de.png) | [![HyperZap · Mit Custom CSS](docs/preview-de-custom.png)](docs/preview-de-custom.png) |

Unter **Rotation** verschiebst du Titel mit **↑** nach oben. Wähle oben rechts **▶ Start** in Mintgrün oder klicke direkt auf den Titel, mit dem du anfangen möchtest. Zum Zappen nutze das Mausrad, wische nach oben oder unten oder drücke **↑ / ↓**.

**Aussetzen:** Mit dem Pausensymbol überspringst du einen Titel, bis du ihn mit ▶ wieder aufnimmst. Er belegt weiterhin einen Platz. Beim erneuten Öffnen übernimmt HyperZap den aktuellen Jellyfin-Fortschritt. Das Menü öffnet sich direkt über deiner Bibliothek.

## Direkt im Player

<p align="center"><img src="docs/player.png" width="560" alt="Ausschnitt der Playerleiste mit HyperZap-Menü, Timer und Ein-/Ausschalter neben den Untertiteln"></p>

Neben den Untertiteln findest du das **Videosymbol**. Damit übernimmst du das laufende Video in die Rotation und ergänzt weitere Titel, während es weiterspielt. Die weiteren Schaltflächen erscheinen automatisch:

- **Timer:** Während der Rotation schaltet die Uhr Autoscroll ein oder aus. Mit dem Mausrad über der Uhr änderst du die Dauer in Sekundenschritten. Pause, Laden und Bearbeiten unterbrechen den Countdown.
- **Ein-/Ausschalter:** Startet eine verfügbare Rotation oder beendet sie. Wie beim dunklen **⏻ Aus** im Menü läuft das aktuelle Video weiter. Die Liste bleibt erhalten.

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
