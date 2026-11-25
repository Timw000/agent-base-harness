---
name: system-map
description: Bygg en fristående, interaktiv HTML-karta som visar hur ett system hänger ihop – moduler, körmiljöer, säkerhetszoner, dataflöden och ett stegvis simulerat exempelflöde – för projektledare och produktägare som ska validera arkitekturen. Använd när användaren vill visualisera, förklara eller granska ett systems uppbyggnad, dataflöden eller säkerhetsgränser i en klickbar karta.
disable-model-invocation: true
---

# Interaktiv systemkarta

Bygg en lokal, fristående webbsida som visar **hur systemet hänger ihop**, inte hur det är kodat. Målgruppen är projektledare och produktägare som vill kunna svara på frågor som:

- Vilka delar finns, och var körs de?
- Var går säkerhetsgränserna, och vad kan respektive del *inte* komma åt?
- Var kommer data ifrån, vart tar den vägen och var sparas den?
- Vad händer steg för steg när en typisk uppgift körs?

Kartan ska gå att förstå utan att läsa kod. Den ska vara korrekt mot den faktiska implementationen och inte mot önskad arkitektur.

## Avgränsning

**Ta med:**

- Moduler och tjänster med deras ansvar i en mening.
- Körmiljöer, alltså containrar, processer och funktioner.
- Nätverk och säkerhetszoner, externa system, lagring och köer.
- Vilken sorts data som flyttas, till exempel "jobb", "kodkopia", "fråga till användaren" eller "hemlighet".
- Vem som initierar ett flöde, och var behörigheter och kontroller sker.

**Ta inte med:**

- Källfiler, klasser, metoder, funktionsnamn, kodutdrag eller radnummer.
- Ett fält eller en endpoint per pil. Beskriv i stället vad som flyttas och varför.
- Alla tänkbara flöden samtidigt. "Massa pilar överallt" är det vanligaste misslyckandet.
- Ändringar i systemets egen kod, och dokumentationsfiler som inte efterfrågats.

**Tekniska namn** (till exempel databastabeller eller tjänstenamn) får bara synas längst in i zoomningen, och alltid tillsammans med en vardaglig förklaring.

## Arbetsgång

### 1. Undersök systemet

Läs det som avgör strukturen. Lägg tiden på driftsättning och gränser, inte på affärslogik:

- deploy- och infrastrukturfiler, som compose, Kubernetes, Terraform och Dockerfiles;
- entrypoints och rollval;
- nätverks- och behörighetspolicyer, och databasroller och migrationer;
- README, arkitektur- och produktdokument, om de finns;
- var hemligheter, tokens och credentials hanteras;
- hur filer, repon och artefakter hämtas, lagras och skrivs tillbaka;
- hur externa händelser kommer in och hur resultat går ut.

Anteckna även det systemet uttryckligen *förhindrar*. Negativa garantier är ofta det viktigaste att visa.

Använd subagenter för breda sökningar om projektet tillåter det.

### 2. Ställ frågor, en i taget

Ställ 3–5 frågor och vänta på svar mellan varje. Föreslå alltid ett rekommenderat alternativ. Typiska frågor:

1. **Fokus:** vad är viktigast att förstå? Säkerhetsgränser, dataflöden, driftsättning eller allt i balans.
2. **Djup:** hur långt ska man kunna zooma? Till exempel containrar → ansvar → detaljer.
3. **Flöden:** statiska pilar med markering vid hover, eller också animerade?
4. **Exempelflöde:** vilket konkret scenario ska kunna spelas upp steg för steg?
5. **Placering:** var ska filen ligga? Standard är `tools/system-map/index.html`.

Hoppa över frågor som användaren redan har besvarat.

### 3. Modellera innan du ritar

Skriv datamodellen överst i filen som rena datastrukturer, och håll den skild från renderingen:

- **Zoner:** säkerhetszoner och nätverk, till exempel ingress, betrodda tjänster, isolerad körmiljö, lagring och externt. Varje zon har en färg och en mening om varför den finns.
- **Noder:** hierarkiska med `id`, `parent`, `level`, `label`, `desc` och `x/y/w/h`.
  - Containrar och processer har dessutom `facts`, korta par som "Internet: nej" eller "Hemligheter: nej", där negationer markeras visuellt.
  - De har också `security`: vad delen får och inte får göra.
- **Flöden:** `[från, till, etikett, typ, transport, notering?]`.
  - Typerna ska vara få och begripliga, till exempel *användarsession*, *signerad webhook*, *jobb*, *filer*, *hemlighet*, *databas*, *internt anrop* och *blockerad*.
  - Varje typ har en egen färg eller ett eget linjemönster och en förklaring i legenden.
- **Perspektiv (lenses):** kurerade urval av flöden. Varje perspektiv har en titel, en ingress och 5–12 numrerade steg.
- **Scenario:** steg för simuleringen (se nedan).

Validera modellen med ett litet Node-skript innan du renderar:

- unika id:n;
- föräldrar som finns;
- barn som ligger inom förälderns ram;
- flöden som pekar på existerande noder.

### 4. Bygg sidan

En enda HTML-fil med inbäddad CSS och JS. Inget byggsteg, inga CDN-beroenden, och den ska fungera via `file://`.

## Krav på sidan

### Läsbarhet

- **Containrar först.** Utgångsläget visar zoner och körmiljöer med korta ansvarsbeskrivningar, inte interna komponenter.
- **Få pilar per vy.** Visa sällan mer än cirka 15–20 pilar samtidigt.
  - Aggregera flöden till närmaste synliga förälder.
  - Slå ihop dubbletter till en pil med antal.
- **Pilar runt lådor.** Pilar får inte korsa andra containrar.
  - Dra dem i korridorer mellan lådorna med en tabell av waypoints per containerpar och rundade hörn.
  - Kontrollera geometriskt att antalet korsningar är 0 på översta nivån.
- **Text som går att läsa.** Fontstorleken skalas med zoom men har tak och golv. Etiketter visas bara när de får plats eller när en pil är markerad.
- **Ett tydligt visuellt språk:**
  - zoner som tonade ytor med namn;
  - containrar som lådor med en tagg för sin typ (container, databas, extern);
  - blockerade vägar som streckade linjer med en stoppmarkör.

### Semantisk zoom

- Ha 3 nivåer, till exempel **containrar → ansvar → detaljer**. Barn visas när föräldern är tillräckligt stor på skärmen.
- Zooma med hjul och nyp, och panorera genom att dra.
- Dubbelklick och "zooma till" fokuserar en nod. Det ska också finnas knappar för varje nivå och för "visa allt".
- En nivåindikator visar var man befinner sig.

### Perspektiv

Ha flikar för olika frågor. Anpassa dem efter systemet, men utgå från:

1. **Översikt:** huvudflödet från start till mål.
2. **Testa ett flöde:** simulering (se nedan).
3. **Isolering och säkerhet:**
   - visa vad de minst betrodda delarna *inte* når, med blockerade pilar;
   - lista garantierna, alltså "kan inte X eftersom Y".
4. **Data och filer:** hur filer och data hämtas, versioneras, används och skrivs tillbaka.
5. **Körmiljöer:** vilka tjänster som körs i vilka containrar, med nätverk, resursgränser och behörigheter i en tabell.
6. **Alla flöden:** referensvy med filter för etiketter och kategorier.

Varje perspektiv tonar ned det som inte är relevant i stället för att dölja det, så att man behåller orienteringen.

### Interaktion och panel

- **Hover** på nod eller pil markerar den och alla dess flöden. Allt annat tonas ned.
- **Klick** på en nod öppnar en sidopanel med:
  - ansvar i klartext;
  - säkerhet, alltså vad delen får och inte får göra;
  - fakta;
  - in- och utgående flöden grupperade per motpart.
- **Klick** på en pil visar vad som flyttas, transport och kontroll.
- **Sök** på nodnamn. **Esc** avmarkerar.
- En kort hjälptext förklarar zoom, färger och linjetyper.

### Simulering: "Testa ett flöde"

Spela upp ett realistiskt scenario från en extern händelse till ett slutresultat. Välj gärna ett som täcker trigger, kö, bearbetning i isolerad miljö, väntan på användaren och skrivning till ett externt system.

- **Steg:** 8–15. Varje steg har:
  - **fas**, till exempel "Ta emot", "Planera", "Utföra" eller "Leverera";
  - **tillstånd** för körningen, enligt systemets riktiga tillståndsmaskin;
  - en **rubrik** och **1–3 meningar** i vardagligt språk om vad som händer och varför;
  - **flöden** i ordning, inklusive svar tillbaka;
  - **data** som tillkommer eller försvinner, till exempel "token skapas" eller "kopia v2 sparas".
- **Animation:** paket rör sig längs pilarna, ett hopp i taget. Aktiva noder lyser och tidigare steg ligger kvar svagt.
- **Kontroller:** spela/pausa, föregående, nästa och börja om, plus en klickbar tidslinje. Tangenter: ←/→/mellanslag.
- **Panel:** visar aktuellt steg, en kedja av statuschips och "data som finns nu" med markering av nytt och borttaget.
- **Korrekthet:** scenariot ska följa systemets faktiska väg genom koden. Förenkla, men hitta inte på.

### Utseende

- Följ projektets designsystem om det finns. Annars används ett lugnt mörkt eller ljust tema med god kontrast och en färg per zon.
- Färg får aldrig vara enda bäraren av betydelse. Använd också etiketter, linjemönster och ikoner.
- Ha en responsiv sidopanel och tangentbordsstöd för de viktigaste funktionerna.

## Verifiering

Verifiera inte i webbläsare om användaren inte ber om det. Kör i stället i Node:

1. Kontrollera syntaxen genom att extrahera scriptet och köra det genom `new Function(...)`.
2. Validera modellen (se steg 3).
3. Kör korsningskontrollen för pilar mot containrar i alla perspektiv och simuleringssteg.
4. Kör ett röktest med en minimal DOM-stub:
   - byt perspektiv;
   - stega simuleringen fram och tillbaka och spela den till slut;
   - kontrollera att panelens innehåll och antalet pilar är rimliga.

Ange i avslutningen att sidan inte är granskad visuellt, om den inte är det.

## Vanliga misstag

- Att rita systemet som koden är organiserad, med filer och moduler, i stället för som det körs och skyddas.
- Att visa alla flöden på en gång. Använd perspektiv och aggregering.
- Pilar med raka linjer genom andra lådor.
- Att bara visa vad som *är* tillåtet. Gränserna och det som är blockerat är ofta poängen.
- Tekniska etiketter utan förklaring.
- Ett simuleringsscenario som är idealiserat i stället för verkligt.
