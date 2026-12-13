# Stadtflüsterer

Dein KI-Stadtführer fürs Handy. Solange die App offen ist, schaut sie, wo du bist und in welche Richtung du gehst, und erzählt dir:

- **Fun Facts** zu Gebäuden, Plätzen und Sehenswürdigkeiten in der Nähe, mit Richtung („Rechts von dir, ca. 60 m, siehst du …“)
- **Umweg-Tipps** („Wenn du hier links abbiegst, kommst du nach ca. 250 m zu …“)
- **Antworten auf Rückfragen** zum Ort, an dem du gerade bist, getippt oder gesprochen; alles wird vorgelesen

Es funktioniert in jeder Stadt ohne Vorbereitung. Die Ortsdaten kommen kostenlos von **Wikipedia** und **OpenStreetMap**.

## Gesprächsmodus (freihändig)

Beim Start eines Spaziergangs hört die App dauerhaft zu (abschaltbar über „Gespräch an/aus“ oder in den Einstellungen). Du redest einfach, sobald du eine Pause machst, geht die Frage automatisch raus, und die Antwort wird vorgelesen. Ideal mit AirPods und dem Handy in der Tasche.

- Rückfragen direkt nach einer Erzählung brauchen kein Weckwort („Wer hat das gebaut?“).
- Während der Guide spricht, reagiert er nur auf **„Stopp“** oder wenn du ihn mit **„Guide, …“** ansprichst (sonst würde er sich selbst hören).
- Sprachbefehle: „Stopp“, „Mehr dazu“, „Nochmal“, „Was ist das hier?“, „Pause“ / „Weiter“ (Fun Facts an/aus), „Spaziergang beenden“.
- Für laute Orte: Einstellung „Nur reagieren, wenn ich ‚Guide, …‘ sage“.

Grenzen der Web-Version in Safari: Der Bildschirm muss an bleiben (die App verhindert das automatische Sperren). Wird das iPhone gesperrt oder Safari in den Hintergrund geschickt, pausieren Zuhören, Vorlesen und Standort. Eine installierte App (Variante B) könnte mit gesperrtem Bildschirm weiterlaufen; dafür muss noch Hintergrund-Audio und -Standort eingebaut werden.

## KI: drei Stufen

| Stufe | Was du brauchst | Kosten | Qualität |
|---|---|---|---|
| **Claude** (empfohlen) | eigener Claude-API-Schlüssel | Haiku 5.5: unter 1 Cent pro Stunde Spaziergang | sehr gut, auch bei freien Rückfragen |
| **KI auf dem iPhone** | installierte App (nicht die Web-Version), iOS 26+, Apple Intelligence an (iPhone 15 Pro oder neuer) | gratis, offline | ordentlich zum Umformulieren der Wikipedia-Fakten, schwächer bei freien Fragen |
| **Ohne KI** | nichts | gratis | liest die Wikipedia-Einleitungen vor; Rückfragen nur zu konkreten Orten |

In den Einstellungen steht „KI: Automatisch“: Claude, wenn ein Schlüssel eingetragen ist, sonst die KI auf dem Gerät, sonst ohne KI. Die App zeigt oben an, was ein Spaziergang bisher gekostet hat.

### Claude-API-Schlüssel besorgen (ca. 5 Minuten)

1. Auf [platform.claude.com](https://platform.claude.com) ein Konto anlegen. Das ist ein eigenes Konto, getrennt von deinem claude.ai-Abo.
2. Unter **Billing** Guthaben aufladen. Das Minimum (5 US-Dollar) reicht mit Haiku 5.5 für sehr, sehr viele Spaziergänge.
3. Unter **Settings → Limits** ein monatliches Ausgabenlimit setzen, z. B. 5 Dollar. Dann kann nie mehr passieren.
4. Unter **Settings → API Keys** einen Schlüssel erstellen (`sk-ant-…`) und in der App unter ⚙︎ → „Claude API-Schlüssel“ einfügen.

Der Schlüssel wird nur auf deinem Handy gespeichert und geht direkt an Anthropic.

## Auf dem iPhone nutzen

### Variante A: Web-App (gratis, sofort)

1. Öffne **https://lanze94.github.io/Sightseeing-App/** in Safari.
2. Teilen-Symbol → **Zum Home-Bildschirm**. Jetzt sieht sie aus wie eine App.
3. Starte sie, tippe **Spaziergang starten** und erlaube Standort und (für die Richtung) Bewegung & Ausrichtung.

Hinweise: Lass das Display an, solange du sie nutzt (die App verhindert das automatische Sperren, wo es geht). Wird das iPhone gesperrt, pausiert Safari die App. Die KI auf dem Gerät gibt es in der Web-Version nicht, dafür Claude oder „ohne KI“.

### Variante B: Richtige App mit Apple-KI (braucht Apple-Entwicklerkonto, 99 €/Jahr)

Du brauchst keinen Mac, gebaut wird in der Expo-Cloud:

```bash
npm install
npx eas-cli@latest login            # kostenloses Expo-Konto
npx eas-cli@latest device:create     # iPhone registrieren (Link am iPhone öffnen)
npx eas-cli@latest build -p ios --profile preview
```

Den Link vom fertigen Build am iPhone öffnen und installieren. Auf dem iPhone muss der Entwicklermodus an sein (Einstellungen → Datenschutz & Sicherheit → Entwicklermodus). Für Android: `npx eas-cli@latest build -p android --profile preview` erzeugt eine APK.

## Entwicklung

```bash
npm install
npm run web          # im Browser testen
npm run typecheck
npm run build:web    # statische Web-App nach dist/
```

Aufbau:

- `src/places.ts`: Sehenswürdigkeiten aus Wikipedia (Geosuche) und OpenStreetMap (Overpass) laden und zusammenführen
- `src/geo.ts`: Entfernung, Richtung, „rechts/links/vor dir“
- `src/useWalk.ts`: Standort, Laufrichtung, wann was erzählt wird
- `src/narrator.ts`: Texte für Fun Facts, Umweg-Tipps und Antworten
- `src/ai.ts`: Claude, KI auf dem Gerät (`expo-ai`: Apple Foundation Models / Gemini Nano) oder keine
- `.github/workflows/pages.yml`: veröffentlicht die Web-App bei jedem Push auf `main`

Ortsdaten: © OpenStreetMap-Mitwirkende (ODbL), Wikipedia (CC BY-SA).
