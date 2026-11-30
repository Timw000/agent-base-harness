---
name: refine
description: Förtydliga och förbättra ett krav innan planering eller implementation. Agenten samlar först kontext (kod, dokument, webb, MCP) och ställer sedan ett av användaren bestämt antal frågor, en i taget, för att undanröja missförstånd och hitta det som saknas. Använd endast när användaren uttryckligen ber om det, till exempel "förtydliga kraven", "ställ 5 frågor om det här" eller när skillen nämns vid namn.
disable-model-invocation: true
---

# Förtydliga krav

## Mål

Gör användarens krav så tydligt att det kan planeras eller implementeras utan gissningar. Agenten ska:

- förstå det verkliga målet bakom kravet, inte bara den efterfrågade lösningen;
- upptäcka skillnader mellan användarens bild och agentens tolkning;
- hitta det användaren kan ha glömt eller missat, till exempel kantfall, beroenden, konflikter med befintligt system och följdeffekter;
- lämna ett förbättrat och granskningsbart krav som underlag för nästa steg.

Svara på användarens språk.

<HARD-GATE>
Steg 1–6 är skrivskyddade. Inget implementeras förrän användaren har bekräftat det förtydligade kravet och valt nästa steg.

Tillåtet:
- Läsa filer, söka i kod och dokument, köra diagnostik som inte ändrar något.
- Söka på webben och göra läsande MCP-anrop.
- Använda subagenter för kontextinsamling.
- Ställa frågor till användaren.

Förbjudet:
- Skapa, ändra eller radera filer.
- Köra kommandon eller MCP-anrop som ändrar repositoryt eller externa system.
- Påbörja delar av implementationen "medan frågorna pågår".
</HARD-GATE>

## Arbetsgång

### 1. Ta emot kravet och antalet frågor

- Kravet är användarens beskrivning plus eventuella bifogade filer, länkar och skärmbilder.
- Antalet frågor, `N`, anges av användaren. Om det saknas, fråga efter det innan något annat görs och föreslå ett antal utifrån beskrivningen: cirka 3 för en liten ändring, 5 för en avgränsad funktion och 8–10 för något större eller tvärgående. Den frågan räknas inte in i `N`.
- Notera om användaren redan har sagt att nästa steg ska vara plan eller implementation.

### 2. Samla kontext

Undersök innan du frågar. Fråga aldrig om något som går att besvara genom att läsa kod, dokument eller andra tillgängliga källor. Anpassa djupet efter uppgiften och använd bara de källor som tillför något.

| Källa | Vad du letar efter | Verktyg |
|---|---|---|
| Kodbasen | Berörda moduler, nuvarande beteende, liknande funktioner, datamodeller, behörigheter och tester | skill `ccc` |
| Dokument | `AGENTS.md`, README, `documentation/`, tidigare planer i `plans/` och filer användaren hänvisar till | skill `markitdown` för PDF, Word m.m. |
| Webben | Standarder, regelverk, etablerad praxis, kända fallgropar och extern API-dokumentation | skill `context7` för bibliotek och ramverk |
| MCP | Ärenden, designfiler, databaser och dokumentation i externa system | skill `mcporter` om verktyget inte är anslutet direkt |
| Subagenter | Breda sökningar som annars fyller huvudagentens kontext | avgränsa enligt skill `subagent-context-research` |

Analysera sedan underlaget:

- Vad är det egentliga målet, och vem har nytta av det?
- Vad säger kravet uttryckligen, vad tar det för givet, och vad saknas?
- Var stämmer kravet inte med koden, dokumentationen eller tidigare beslut?
- Vilka delar av systemet påverkas, även indirekt?
- Vilka rimliga tolkningar finns, och leder de till olika lösningar?

#### Leta efter luckor

Använd listan som stöd för att hitta det som saknas, inte som frågeformulär. Ta bara upp det som är relevant och inte redan besvarat.

- **Mål och framgång:** varför, för vem och hur vi vet att det fungerar.
- **Omfattning:** vad som inte ingår, och vad som är första version respektive senare.
- **Användare och behörigheter:** roller och vem som får se eller göra vad.
- **Flöden och tillstånd:** tomt läge, laddning, fel, avbrott, samtidiga ändringar och ångra.
- **Kantfall:** gränsvärden, stora datamängder, dubbletter och ogiltig indata.
- **Data:** källa, ägarskap, befintlig data, migrering, historik och radering.
- **Integrationer och beroenden:** externa system, API:er och andra team.
- **Påverkan på befintligt:** bakåtkompatibilitet, andra funktioner som påverkas och konsekvens med liknande funktioner.
- **Icke-funktionella krav:** säkerhet, integritet och GDPR, prestanda, tillgänglighet, språk samt loggning och spårbarhet.
- **Lansering och verifiering:** utrullning, feature flags, acceptanskriterier och testning.

### 3. Prioritera frågekandidater

Gör en intern lista med frågekandidater, sorterad efter hur mycket svaret påverkar lösningen:

1. Missförstånd om mål eller omfattning. Fel här gör allt annat fel.
2. Tolkningar som leder till olika lösningar eller arkitektur.
3. Konflikter mellan kravet och befintligt system.
4. Glömda områden med hög risk, till exempel data, behörigheter och säkerhet.
5. Beslut som är dyra att ändra i efterhand.

Ställ inte frågor där ett rimligt standardval finns och ett fel är billigt att rätta. Gör ett antagande i stället och redovisa det i sammanställningen.

Listan är ett utkast som omprioriteras efter varje svar.

### 4. Ställ frågorna, en i taget

Inled med en kort sammanfattning, högst 5 punkter, av hur du har förstått uppgiften och de viktigaste fynden. Lyft särskilt det som motsäger eller kompletterar kravet. Ställ sedan fråga 1 i samma meddelande.

Varje fråga ska:

- numreras `Fråga X/N`;
- gälla ett enda beslut. Slå inte ihop flera frågor för att spara på antalet;
- ge kort bakgrund: vad du hittade och varför det spelar roll;
- erbjuda 2–4 konkreta alternativ när det går, med konsekvensen av varje;
- innehålla ett rekommenderat alternativ med kort motivering;
- gå att besvara snabbt, till exempel med en bokstav eller en kort mening.

```markdown
**Fråga 2/5 – <kort ämne>**

<1–3 meningar: vad som hittades och varför det spelar roll.>

<Frågan?>

A. <alternativ> – <konsekvens>
B. <alternativ> – <konsekvens>
C. Annat – beskriv

**Rekommendation:** A, eftersom <kort motivering>.
```

Om agentmiljön har ett verktyg för frågor med svarsalternativ får det användas, med en fråga per anrop.

Vänta på svaret. Ställ aldrig nästa fråga i samma meddelande.

#### Efter varje svar

1. Uppdatera förståelsen av kravet.
2. Samla mer kontext om svaret öppnar ett nytt område eller ändrar förutsättningarna. Säg kort vad du undersöker.
3. Omprioritera kandidaterna: stryk det som besvarats direkt eller indirekt, och lägg till det som svaret avslöjade.
4. Ställ nästa fråga, eller gå till steg 5 när `N` frågor är ställda.

#### Hantera svaren

- **"Vet inte" eller "du bestämmer":** använd rekommendationen och redovisa den som antagande.
- **Otydligt eller motsägelsefullt svar:** ställ en följdfråga. Den räknas in i `N`.
- **Motfråga från användaren:** besvara den. Den räknas inte in i `N`.
- **Användaren vill avsluta tidigare**, till exempel "det räcker" eller "kör": sluta fråga och gå till steg 5.

#### Antalet frågor

- Ställ exakt `N` frågor. Gå aldrig över `N` utan användarens godkännande.
- Om alla väsentliga oklarheter är lösta innan `N` är nått: säg det och låt användaren välja mellan att avsluta och att få resterande frågor om mindre viktiga detaljer. Hitta inte på frågor för att fylla antalet.
- Om väsentliga oklarheter återstår när `N` är nått: redovisa dem som antaganden eller öppna frågor i sammanställningen.

### 5. Kompletterande research

Kontrollera om svaren kräver mer underlag, till exempel för att verifiera att ett valt alternativ fungerar i kodbasen, läsa dokumentation för en vald teknik eller kontrollera påverkan på andra delar. Gör den researchen nu.

Om något blockerande upptäcks, beskriv det och be om godkännande för en extra fråga.

### 6. Sammanställ det förtydligade kravet

Presentera sammanställningen i chatten. Skapa ingen fil om användaren inte ber om det. Håll den så kort som kravet tillåter och skilj tydligt på vad användaren har bekräftat, vad som är härlett ur underlaget och vad som är antaget.

```markdown
## Förtydligat krav: <titel>

**Mål:** <1–2 meningar om varför och för vem>

### Krav
1. <konkret, testbart krav>

### Acceptanskriterier
- [ ] <observerbart villkor>

### Ingår inte
- <avgränsning>

### Beslut från frågorna
- <ämne>: <beslut>

### Härlett ur underlaget
- <fakta från kod, dokument eller extern källa som påverkar lösningen>

### Antaganden
- <antagande som inte bekräftats av användaren>

### Öppna frågor och risker
- <det som fortfarande är oklart eller riskabelt>
```

Utelämna rubriker som saknar innehåll.

### 7. Bekräfta och gå vidare

Be användaren bekräfta eller rätta sammanställningen.

- Om nästa steg redan är bestämt: "Stämmer detta? Då går jag vidare med <plan/implementation>."
- Annars: "Stämmer detta? Vill du att jag skapar en implementationsplan eller börjar implementera direkt?"

När användaren har bekräftat:

- **Plan:** följ skill `planning-mode` med det förtydligade kravet som underlag.
- **Implementation:** implementera enligt det förtydligade kravet och projektets instruktioner, till exempel skill `architecture`. Avvik inte från besluten utan att fråga.

## Varningssignaler

| Frestelse | Rätt beteende |
|---|---|
| "Jag ställer alla frågor på en gång, det går snabbare." | En fråga i taget. Nästa fråga beror på svaret. |
| "Jag frågar var funktionen finns i koden." | Sök i kodbasen först. Fråga bara om det som inte går att ta reda på. |
| "Jag slår ihop två frågor så att jag hinner fler." | Ett beslut per fråga. |
| "Jag har två bra frågor men `N` är 5, så jag hittar på tre." | Säg att de väsentliga frågorna är slut och låt användaren välja. |
| "Svaret var tydligt, jag börjar implementera." | Inga ändringar förrän sammanställningen är bekräftad och nästa steg valt. |
| "Användaren vet nog redan om konflikten med befintlig kod." | Lyft konflikten. Det är just sådant den här skillen ska hitta. |
