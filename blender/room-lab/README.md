# LIEUVA Room Lab · Desktop

Aus deinem Raumplan entstehen ein editierbares Blender-Modell und zwei Ansichten. Der Plan enthält Maße, Farben und die Positionen von Fenstern, Türen und farbigen Bildflächen. Bei Plänen der Version 2 kommen einfache Möbelmodelle, Oberflächen und auf Wunsch Deckenstuck hinzu. Die Desktop-Werkzeuge lesen keine Fotos oder Freitexte.

## Vom iPhone zum Desktop

1. Entpacke die Dateien in einen eigenen Ordner auf dem Computer. Verwende Python 3.9 oder neuer und eine normale Blender-Installation mit Cycles und glTF, zum Beispiel Blender 4.5 LTS.
2. Erstelle einen separaten privaten Eingangsordner. Wenn iPhone und Computer denselben iCloud-Drive-Ordner verwenden, synchronisiert iCloud auch die Ergebnisse. Für einen rein lokalen Test kannst du die Datei stattdessen manuell übertragen.
3. Starte auf dem Mac `RoomLab.command` und wähle den Eingangsordner. Falls kein Dialog erscheint, gib den vollständigen Ordnerpfad im Terminal ein. Alternativ öffne ein Terminal im entpackten Ordner und starte `python3 -B watch.py`, unter Windows `py -3 -B watch.py`.
4. Speichere den aus der Web-App exportierten Plan als `Room-MeinZimmer.json` direkt im Eingangsordner. Zum Testen kannst du eine Kopie von `sample.json` unter diesem Namen ablegen.
5. Lass das Terminal und den Computer während der Berechnung aktiv. In `RoomLab-…/assets` findest du `room.blend`, `room.glb`, `front.jpg`, `reverse.jpg` und `report.json`. Öffne die BLEND-Datei in Blender zum Weiterarbeiten. Die beiden Bilder kannst du bei aktivierter Synchronisierung auch auf dem iPhone öffnen.
6. Mit **Strg+C** beendest du die Überwachung. Es gibt keinen Autostart und keinen eigenen Server.

Der Ordner wird beim Start und anschließend etwa alle drei Sekunden nach `Room-*.json` durchsucht. Gleichlautende Pläne werden pro Modus nur einmal gerendert, auch nach einem Neustart. Neue Maße oder Farben erzeugen ein neues Ergebnis. Nach einem Abbruch oder Fehler beende die Überwachung, verschiebe den unvollständigen Ergebnisordner an einen anderen Ort und starte erneut. Deine Eingabedatei bleibt erhalten. Das Werkzeug selbst stellt keine Netzwerkverbindung her.

## Einmaliger Test

Im entpackten Ordner kannst du einen einzelnen Plan direkt mit Blender verarbeiten. Ersetze den Programmpfad gegebenenfalls durch den vollständigen Pfad deiner lokalen Installation. Verwende für jeden Aufruf ein neues oder leeres Zielverzeichnis.

```sh
/Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup --disable-autoexec --python-exit-code 1 --python lab.py -- sample.json mein-test --require-blender
```

Für einen möblierten Beispielraum mit Stuck wähle `sample-v2.json`. Blender rendert zwei Ansichten mit 1920 × 1080 Pixeln und bis zu 64 Samples. Für 4K kannst du beim Einzelaufruf `--width 3840 --samples 128` anhängen. Das benötigt je nach Rechner deutlich mehr Zeit. Die maximalen Werte sind 3840 Pixel Breite und 256 Samples.

Lass den Ordner `materials` neben `lab.py` liegen. Blender bettet die verwendeten Studio-Oberflächen in die BLEND-Datei ein. Stoff und Parkett erzeugt das Skript rechnerisch. Das kompakte GLB enthält nur Geometrie, Farben und Materialwerte. Ohne Materialordner bleiben die Farben erhalten. Im Bericht steht unter `studioMaterials`, wie viele Studio-Texturen das Skript verwendet hat.

Ohne Blender liefert dieser Test in wenigen Sekunden ein GLB und zwei einfach schattierte PNG-Vorschauen. Diese Variante erzeugt keine BLEND-Datei. Der Bericht weist sie als `CPU_PREVIEW` aus.

```sh
python3 -B lab.py sample.json meine-vorschau --preview
```

Einen ganzen Eingangsordner kannst du mit `python3 -B watch.py "/Pfad/zum/Ordner" --once` einmalig verarbeiten. Mit zusätzlichem `--preview` verwendest du die einfache Vorschau. Ohne dieses Flag erwartet die Ordnerüberwachung Blender in Programme auf dem Mac, unter Program Files/Blender Foundation auf Windows oder in /usr/bin, /usr/local/bin bzw. /snap/bin unter Linux. Die Überwachung begrenzt einen Durchlauf auf eine Stunde je Plan.

## Raumformat v1 und gemeinsame Felder

`sample.json` zeigt alle Felder der Version 1. Zulässig sind reguläre UTF-8-Dateien bis 64 KiB, ohne symbolische Links oder weitere Hardlinks. Die Überwachung berücksichtigt nur direkte Dateien im ausgewählten Ordner. Der Teil zwischen `Room-` und `.json` beginnt mit einem Buchstaben oder einer Ziffer und darf bis zu 113 ASCII-Zeichen enthalten, einschließlich Leerzeichen, Punkten, Klammern, Binde- und Unterstrichen.

- Breite und Tiefe liegen zwischen 1,5 und 30 m, die Höhe zwischen 2 und 6 m. Die Farben sind sRGB-Werte im Format `#RRGGBB`.
- Die vier Wände laufen im Uhrzeigersinn von vorn nach links. Im Y-up-Modell sind das 0 (−Z), 1 (+X), 2 (+Z) und 3 (−X). Blender verwendet Z als senkrechte Achse. Eine Einheit entspricht einem Meter.
- Bei Blick vom Innenraum auf die Wand beschreiben `x` ab der linken Wandkante und `y` ab dem Boden die Mitte des jeweiligen Elements.
- Maximal zwölf Öffnungen und 16 Bildflächen sind möglich. Die Elemente müssen vollständig auf der Wand liegen, mindestens 2 cm breit und hoch sein und dürfen sich nicht überschneiden.
- Fenster haben selbstleuchtende Scheiben, Türen sind geschlossen und die Bildflächen einfarbig. Das GLB ist ein eigenständiges Modell, keine veröffentlichte Studio-Vorlage.

## Erweiterung für Raumformat v2

Bei `version` 2 kommen genau vier Felder hinzu. Die Farben des Plans bleiben erhalten. Die Oberflächen bestimmen die Rauheit der Materialien in Blender und im GLB. Die einfache PNG-Vorschau zeigt Farben und Geometrie. Bildtexturen sind für die Verarbeitung nicht erforderlich.

- `furnishings` enthält bis zu zwölf Möbel. Ein leerer Raum hat hier eine leere Liste `[]`.
- `stucco` schaltet mit `true` ein abgestuftes Deckengesims und eine mittige Deckenverzierung ein. Mit `false` bleibt die Decke glatt.
- `floorFinish` erlaubt `oak`, `walnut`, `parquet`, `concrete`, `marble` oder `terrazzo`.
- `wallFinish` erlaubt `chalk`, `limestone`, `warm`, `travertine` oder `charcoal`.

Jedes Möbel enthält `kind` (wahlweise `sofa`, `cabinet`, `table` oder `bed`), `wall`, `x`, `width`, `height`, `depth` und `color`. Es steht auf dem Boden. Die Tiefe zählt von der Wand zur Raummitte. Alle drei Abmessungen betragen mindestens 10 cm. Die Möbel müssen in den Raum passen und dürfen sich im Grundriss nicht überlappen. Türen, Fenster und Bildflächen müssen frei bleiben. Unterhalb eines Fensters oder Bildes ist Platz für entsprechend niedrige Möbel.
