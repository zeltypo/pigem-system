# PIGEM: Ang Buong Kwento ng Aming Sistema

*Web-Based Internet Service Application System with AI-Assisted Requirements Screening*

*Gabay sa Tagalog para sa defense. Basahin mula umpisa hanggang dulo, parang kwento.*

Paano basahin: ang mga salitang nasa **"quotation marks"** at kulay asul ang mga dapat mong tandaan. Iyan ang mga eksaktong salita na makikita sa system at dapat mong gamitin kapag sumasagot sa panel. Sa dulo ng bawat bahagi may "TANDAAN" na buod.

---

## Bahagi 1. Bakit namin ginawa ang system

Ang PIGEM Combined Facilities Support Services ay tumutulong sa mga tao na mag-apply ng internet sa **"Red Fiber"**, ang **"internet service provider"** o **"ISP"**. Dati, mano-mano ang lahat. Ang customer ay nagpapadala ng impormasyon at litrato ng ID sa chat o text, at ang tauhan ng PIGEM ang nag-e-encode nito sa portal ng provider na tinatawag na **"Radius Portal"**.

Maraming problema rito. Malabo ang litrato ng ID, mali ang pangalan o birth date, kulang ang address, at paulit-ulit ang tawag at text para lang ipaayos ang mali. Minsan, sa provider pa lang nalalaman na mali ang application, kaya nasasayang ang oras ng lahat.

Kaya ginawa namin ang system: isang website kung saan nag-a-apply ang customer online, sinusuri muna ng AI ang mga requirement bago pa hawakan ng tao, at may iisang lugar ang mga Agent, ang Manager, at ang Admin para hawakan ang lahat ng application. Ang tawag namin sa pagsusuri ay **"AI-assisted requirements screening"**. Mahalaga: ang AI ay **"tumutulong lang"**. Hindi ito nag-a-approve. Ang tao pa rin ang nagdedesisyon, at ang provider pa rin ang may huling salita.

**TANDAAN:** Ang system ay "tumutulong" sa PIGEM. Hindi nito pinapalitan ang Agent at hindi nito pinapalitan ang desisyon ng provider.

---

## Bahagi 2. Ang mga tauhan ng kwento

May apat na uri ng user. Bawat isa ay may sariling portal at sariling login, at ang bawat isa ay makakakita lang ng para sa kanya. Ito ang tinatawag na **"role-based access"**.

- **"Customer"**: ang nag-a-apply ng internet. Nag-a-apply muna, saka gumagawa ng account gamit ang parehong Gmail.
- **"Agent"**: ang humahawak ng application. Kinukuha ang application, sinusuri, ini-encode sa Radius Portal, at itinatala ang resulta ng provider.
- **"Manager"**: ang namamahala sa mga Agent, sa website (laman, plans, announcements, offers), at sa mga report ng operasyon.
- **"Admin"**: iisa lang. Siya ang bahala sa teknikal: accounts, maintenance, screening, mga outside service (APIs), logs, at technical reports.

May isa pang "tauhan" na nasa labas ng system: ang **"provider"** (Red Fiber). Siya ang nagva-validate, nag-a-approve o nagre-reject, nag-iiskedyul ng installation, at naniningil. Wala kaming koneksyon sa system niya. Ang Agent ang nagdadala ng impormasyon pabalik-balik.

**TANDAAN:** Apat na role: "Customer", "Agent", "Manager", "Admin". Ang provider ay nasa labas.

---

## Bahagi 3. Ang teknolohiya, sa simpleng salita

Isipin ang system na parang isang tindahan. May harapan na nakikita ng tao, may kusina sa likod na gumagawa ng trabaho, at may bodega kung saan nakatago ang lahat.

- Ang harapan ay ang mga web page: **"HTML, CSS, at JavaScript"**. Walang framework, kaya magaan at madaling basahin.
- Ang kusina ay ang backend: **"Python"** gamit ang **"FastAPI"**. Ito ang tumatanggap ng bawat request at **"sinusuri muna ang role"** bago gumawa ng anumang pagbabago.
- Ang bodega ay ang **"Supabase"**: dito ang database (**"PostgreSQL"**), ang login (**"Supabase Auth"**), at ang storage ng mga litrato ng ID (**"private storage"**).
- Ang lahat ay naka-host sa **"Vercel"**. Kapag may in-push kami sa **"main branch"** ng GitHub, awtomatikong nag-a-update ang **"production"** site: https://pigem-seven.vercel.app.

May mga tulong mula sa labas, tinatawag naming **"outside services"** o **"APIs"**:

- **"OpenAI"**: dalawang AI model. Ang **"GPT-6.2 Sol"** ang tumitingin sa buong application at sa mga litrato. Ang **"GPT-5.4"** ang sumusulat ng buod at rekomendasyon para sa Agent.
- **"Microsoft Azure AI Document Intelligence"**: ang **"OCR"**, ibig sabihin, ang "bumabasa" ng mga nakasulat sa ID.
- **"Dynamsoft"** at **"Pillow"**: ang nag-aayos ng litrato. Itinutuwid, kinukrop, iniikot, pinapaliwanag, at pinapatalas.
- **"Gmail SMTP"**: nagpapadala ng lahat ng email.
- **"Textbee"**: nagpapadala ng SMS gamit ang isang Android phone na may SIM. Limitado: **"50 SMS kada araw"** at **"300 kada buwan"**.
- **"Google reCAPTCHA"**: humaharang sa mga bot sa application form.
- **"LocationIQ"**: ang mapa at address lookup.

Sa loob ng database, may mga **"trigger"** at **"worker"**. Ang trigger ay parang doorbell: kapag may bagong application, "ginigising" nito ang screening worker sa Vercel. May **"cron job"** din na tumatakbo bawat minuto bilang **"safety net"**, kung sakaling hindi tumunog ang doorbell. Ganoon din ang mga notification: pumapasok muna sa **"notification outbox"**, at ang notification worker ang nagpapadala ng Gmail at SMS sa loob ng mga isang minuto.

**TANDAAN:** Frontend "HTML/CSS/JS", backend "FastAPI", database at login "Supabase", host "Vercel". Ang screening at notifications ay tumatakbo sa "background" gamit ang "worker".

---

## Bahagi 4. Si Ana ay nag-apply (Application Form)

Kilalanin si Ana. Gusto niyang magpakabit ng internet sa bahay. Binuksan niya ang website ng PIGEM. Sa Home page, nakita niya ang mga **"internet plan"**, ang mga announcement sa itaas, at ang button na **"Apply"**. Pinili niya ang plan na gusto niya, at bumukas ang Apply page na naka-select na ang plan na iyon.

Una, lumabas ang **"reCAPTCHA"**. Ito ang patunay na tao siya at hindi bot. Pagkatapos, sinagutan niya ang form nang paisa-isang hakbang:

- **"Personal information"**: first name, middle name kung meron, last name, at birth date. Dapat **"eksaktong kapareho ng nasa ID"**.
- **"Contact details"**: ang Gmail niya, ang mobile number, at ang secondary mobile kung meron. Pinindot niya ang **"Send code"**, at may dumating na **"6-digit code"** sa Gmail niya. Inilagay niya ito, at lumabas ang **"Email verified"**. Gmail lang ang tinatanggap.
- **"Installation location"**: inilagay niya ang **"pin sa mapa"** sa mismong bahay niya. Kusang napunan ang barangay, city, at province. Kinumpleto niya ang house number, street, subdivision, unit type, landmark, at iba pa. Kapag walang building name o subdivision, **"N/A"** ang ilalagay. Kapag labas sa service area ang address, hindi ito tinatanggap.
- **"Valid ID"**: pinili niya ang uri ng ID, inilagay ang ID number, at nag-upload ng malinaw na litrato ng harap, at ng likod kung may nakasulat doon. May **"24 na tinatanggap na ID"**, kasama ang Student ID at Company ID. **"Hindi tinatanggap"** ang bank card, ATM card, credit card, SPECIMEN o sample ID, photocopy, at screenshot.
- **"Declaration"**: binasa niya ang Subscriber Certification and Undertaking at nilagyan ng check ang **"iisang kahon"** ng pagsang-ayon. Wala nang credit history o TransUnion consent; tinanggal na namin iyon.

Pinindot ni Ana ang **"Submit"**. Lumabas ang kanyang **"reference number"**, at dumating sa Gmail niya ang **"confirmation email"**. Sinasabi ng email na kung wala pa siyang account, **"mag-register gamit ang parehong Gmail"** para masubaybayan ang application. Kahit dalawang beses niyang pinindot ang Submit, **"isa lang"** ang nagawang application.

May dalawang espesyal na paraan ng pag-apply. Una, ang **"Continue on another device"**: kung nasa laptop si Ana pero nasa phone ang camera, lalabas ang isang **"QR code"**. I-scan niya ito sa phone, at lalabas doon ang form na puno na. Kailangan niyang **"i-verify ulit ang Gmail sa phone"**, dahil ang login ay hindi lumilipat sa ibang device. Ang QR link ay **"isang beses lang"** magagamit at nag-e-expire. Pangalawa, ang **"referral link"** ng isang Agent: kapag dito dumaan ang customer, ang application ay **"direktang napupunta sa Agent na iyon"**.

Kung iiwan ni Ana ang form na kalahati pa lang, tatanungin siya: **"Save and leave"**, **"Leave without saving"**, o **"Keep editing"**. Ang naka-save ay parang draft na mababalikan niya.

**TANDAAN:** Mag-apply muna gamit ang "verified Gmail". Ang resulta: "reference number" at "confirmation email". "24" na ID ang tinatanggap; "bawal" ang bank card at screenshot.

---

## Bahagi 5. Ang Screening: Check, Decide, Read, Recommend

Sa sandaling ma-save ang application ni Ana, nagsisimula ang screening sa **"background"**. Walang kailangang pumindot. Tandaan ang apat na salita: **"Check"**, **"Decide"**, **"Read"**, **"Recommend"**.

### Hakbang 1: Check

Tinitingnan ng **"GPT-6.2 Sol"** ang **"buong application"**: ang mga detalye sa form at ang bawat litrato. Ano ang nasa litrato? ID ba ito o ibang bagay? Harap ba o likod? Nababasa ba? Pareho ba ang litrato ng harap at likod?

### Hakbang 2: Decide

Dito pumipili ang system ng isa sa apat na desisyon. Ito ang pinakabagong bahagi ng system, kaya kabisaduhin ito:

- **"Returned to the customer: a photo is not an ID"**. Kapag ang litrato ay **"malinaw na hindi ID"**, tulad ng mouse, bank o ATM card, SPECIMEN, screenshot, o blangko o sirang file, awtomatikong ibinabalik ang application sa customer bilang **"minor rejection"** na may magalang na dahilan. Ito lang ang **"automatic rejection"** ng system.
- **"Photos are clear: read as they are"**. Kapag malinaw ang litrato, babasahin ito nang **"walang ginagalaw"**.
- **"Photos enhanced before reading"**. Kapag patagilid, nakatabingi, madilim, mahina ang contrast, o **"bahagyang malabo"**, aayusin muna ito ng Dynamsoft at Pillow: itutuwid, kukropin, iikutin, papaliwanagin, at patatalasin. Ang orihinal ay **"laging naka-save"**.
- **"New photo needed"**. Kapag ID nga pero **"hindi talaga mabasa"** (sobrang labo, may silaw, putol), o maling side, o iisang litrato sa harap at likod, **"hindi na ito babasahin"**. Sasabihan ang Agent na humingi ng bagong litrato sa customer.

Bakit hindi awtomatikong nire-reject ang malabong ID? Kasi ID pa rin iyon. Baka mabasa pa ng Agent, o baka kailangan lang tawagan ang customer. Ang **"sigurado"** lang na ligtas i-automate ay ang litrato na hindi talaga ID.

### Hakbang 3: Read

Binabasa ng **"Azure"** ang nakasulat sa ID: pangalan, birth date, ID number, at expiry. Pagkatapos, inihahambing ng Python ang mga ito sa form. Ginagamit nito ang **"ID-type profile"**: ang listahan ng kung ano ang karaniwang nakalimbag sa bawat uri ng ID. Halimbawa, ang Student ID at Company ID ay kadalasang walang birth date, kaya ang lalabas ay **"Not on this ID type"** at hindi "mali". Sinusuri rin ang **"edad na 18 pataas"**, ang **"format ng ID number"**, at kung **"expired"** ang ID. Kapag walang expiry ang ID, nilalaktawan ang expiry check.

Ang resulta ng paghahambing ay isa sa mga ito: **"Match"** (tugma), **"Different"** (magkaiba), **"Partial"** (bahagyang tugma), **"Missing"** (wala), **"Low confidence"** (hindi sigurado ang pagbasa), o **"Not on this ID type"**.

### Hakbang 4: Recommend

Sumusulat ang **"GPT-5.4"** ng maikling buod at rekomendasyon para sa Agent: ano ang nakita, at ano ang dapat gawin. Hindi ito nag-iimbento ng nabasa; ang ginagamit nito ay ang tunay na resulta ng pagbasa at paghahambing.

### Ang Screening Card

Ang lahat ng ito ay lumalabas sa Agent bilang **"screening card"**. May kulay ang itaas nito: **"green"** ay **"No issues found"**, **"amber o yellow"** ay **"Needs review"**, at **"red"** ay **"Clear problem"**. Kasama rito ang **"What to do"**, ang **"Findings"**, ang **"Form compared with the ID"**, ang **"Checks"**, at ang linyang **"Photo decision and cleanup"** na nagsasabi ng desisyon.

### Kapag may problema ang AI

Kapag sira o walang credit ang OpenAI, Azure, o Dynamsoft, puwedeng **"patayin ng Admin ang screening"**. Ang mga bagong application ay diretso sa Agent na may mensaheng **"AI screening is unavailable. Please review the ID photos and details manually."** Walang application na nawawala. Ang Agent ang mano-manong susuri.

At kapag nag-correct ang customer, **"sinesuri ulit mula sa Hakbang 1"** ang application.

**TANDAAN:** "Check, Decide, Read, Recommend". Ang tanging automatic na pagbabalik ay kapag "not an ID". Ang malabong ID ay "New photo needed" at ang Agent ang bahala.

---

## Bahagi 6. Ang account ni Ana

Gusto ni Ana na masubaybayan ang application niya, kaya nag-register siya. Ito ang pinakamahalagang tuntunin ng account: **"apply first, then register with the same Gmail"**. Mag-apply muna, saka mag-register gamit ang parehong Gmail.

Sa Register page, inilagay niya ang Gmail, ang dumating na 6-digit code, ang username, at ang password. Pagkatapos, lumabas ang hakbang na **"Verify your mobile number"**. Inilagay niya ang mobile number, pinindot ang **"Send SMS code"**, at inilagay ang dumating na code, saka pinindot ang **"Verify mobile number"**. Ang numerong ito ang tatanggap ng SMS ng system at magagamit din sa pag-recover ng account. Kung sira ang SMS sa oras na iyon, may lalabas na hotline at support Gmail, at puwede niyang i-verify mamaya sa **"Settings"**.

Kapag may nag-register gamit ang Gmail na **"hindi pa nag-apply"**, ang lalabas ay: **"We found no application with this Gmail. Apply first, then register with the same Gmail."**

Sa loob ng account, nakita ni Ana ang **"lahat ng application na may kanyang Gmail"**. Puwedeng marami ito, halimbawa isa para sa bahay at isa para sa maliit na negosyo. Ang nakikita ng customer ay tatlong status lang: **"Processing"**, **"Approved"**, at **"Rejected"**. Sa details, makikita ang reference number, plan, address, at **"timeline"**. May **"notification bell"** para sa mga update, at puwede siyang mag-apply ulit mula sa dashboard nang hindi na tina-type ang lahat. Kapag naka-login siya at nag-apply, **"naka-lock"** ang Gmail sa Gmail ng kanyang account.

Sa **"Settings"**, makikita niya ang verified mobile at ang bahaging **"Notifications"**. Wala nang switch para patayin ang Gmail o SMS. Ang tanging pagpipilian ay ang **"Send me PIGEM offers and promos"**.

Kapag nakalimutan niya ang password, may **"Forgot password"**: isang reset link sa Gmail, o isang code sa verified mobile. Nakakapag-login siya gamit ang **"username o Gmail"**.

**TANDAAN:** "Apply first, then register with the same Gmail". Ang customer ay nakakakita lang ng "Processing", "Approved", "Rejected". Ang mobile ay "verified" sa registration.

---

## Bahagi 7. Si Carlo, ang Agent

Si Carlo ay Agent. Nakapasok siya sa system dahil pinadalhan siya ng Manager ng **"registration link"** sa Gmail niya. Ginamit niya ito para gumawa ng account, at hindi na ito magagamit ulit. Ang Agent ay nagla-login sa **"Staff login"**.

### Ang mga pila (queues)

- **"Public Queue"**: mga bagong application na wala pang may hawak. Kahit sinong Agent ay puwedeng mag-**"Claim"**.
- **"My Queue"**: mga application na dumating sa pamamagitan ng **"referral link"** ni Carlo o in-assign sa kanya.
- **"Claimed"**: mga application na kinuha na niya. Ang status ay **"Under Agent Review"**.
- **"ISP Encoding"**: mga naipasa na sa provider. Status **"Encoding"**.
- **"ISP Approved"**: mga in-approve ng provider.
- **"Rejected"**: mga na-reject ng screening, ng Agent, o ng provider. May filter ayon sa source at sa minor o major.

Kapag na-claim ni Carlo ang isang application, hindi na ito makukuha ng ibang Agent. Puwede rin niyang **"Release"** ito pabalik sa Public Queue o **"Hand over"** sa ibang Agent.

### Ang trabaho ni Carlo

Binuksan ni Carlo ang application ni Ana. Tiningnan niya ang detalye, ang mga litrato ng ID, at ang **"screening card"**. Malinis ang lahat, kaya inilipat niya ito sa **"Encoding"**. Binuksan niya ang **"Encoding Preparation"**: dito nakaayos ang lahat ng detalyeng kailangang i-type sa Radius Portal, at ang resulta ng screening sa salita. In-encode niya ito sa Radius Portal, saka itinala sa system ang **"provider reference number"** at isang screenshot bilang **"encoding proof"**.

Nang sumagot ang provider, itinala ni Carlo ang resulta. Kung **"Approved"**, tapos na sa amin; ang provider na ang bahala sa installation. Kung hindi, **"Record Provider Rejection"** ang gagamitin niya, at ang source ay magiging **"provider"**.

### Minor at Major: ang dalawang uri ng rejection

Bawat rejection ay may tatlong bagay: ang **"source"** (screening, agent, o provider), ang **"level"** (minor o major), at ang **"reason"**.

Ang **"minor"** ay ang problemang **"kayang ayusin ng customer"**. Makikita niya ang dahilan at ang button na **"Correct and resubmit"**. Ang listahan ng minor reasons: Unclear or unreadable ID photo; Wrong side, or the same photo for front and back; Photo is not an accepted ID; ID type does not match the selected ID type; Expired ID; Name, birth date or ID number does not match the ID; Incomplete address or wrong map pin; Wrong or unreachable mobile number; Email or mobile number already used with the provider; at **"Other"**.

Ang **"major"** ay **"final"** para sa application na iyon. Hindi na ito maaayos; puwedeng mag-apply ulit ang customer o kontakin ang PIGEM. Ang listahan ng major reasons: Applicant is under 18 years old; Outstanding balance with the provider; Unfinished lock-in contract with the provider; Applicant already has an active account with the provider; No provider facilities in the installation area; Suspected fake or altered ID; Duplicate application; Customer cancelled the application; at **"Other"**.

Kapag **"Other"** ang pinili, **"kailangang i-type ang dahilan"**. Kapag wala, lalabas ang **"Type the reason when you choose Other."** Ang Agent ay puwedeng mag-reject habang **"Under Agent Review"**; ang provider rejection ay itinatala lang habang **"Encoding"**.

### Ang pagbabalik ng correction

Kapag minor ang rejection, pipindutin ni Ana ang **"Correct and resubmit"**, babaguhin **"lang ang hiniling"**, at ipapasa ulit. Ang application ay **"bumabalik sa parehong Agent"** at **"sinesuri ulit ng screening"**. Makakatanggap si Carlo ng notice na may update ang customer.

### Ang iba pang nasa Agent portal

May **"Overview"** na may chart, **"Calendar"**, **"Reports"**, at **"Settings"**. Dito rin humihiling si Carlo ng **"referral link"**, na kailangang aprubahan ng Manager.

**TANDAAN:** Mga pila: "Public Queue", "My Queue", "Claimed", "ISP Encoding", "ISP Approved", "Rejected". Ang "minor" ay naaayos; ang "major" ay final. Laging may "reason" mula sa listahan o "Other".

---

## Bahagi 8. Si Liza, ang Manager

Si Liza ang Manager. Siya ang namamahala sa mga tao at sa website. Nagla-login din siya sa Staff login. Ito ang mga bahagi ng portal niya:

- **"Overview"**: trend ng mga application at recent activity.
- **"Applications"**: All Applications, Encoding, Approved, Rejected. Puwede siyang mag-reject (minor o major, parehong listahan ng reasons) at mag-**"reassign"**.
- **"Agents"**: **"Manage agents"** (listahan ng Agent at ang workload nila, at **"Add agent"**), **"Referral links"** (dito niya ina-**"Approve"** ang hiling ng Agent), at **"Registration links"** (pagpapadala ng one-time link sa bagong Agent).
- **"Content Management"**: Announcements and Maintenance, Home Page, About Us, Footer, Application form, Plan marketing, at Preview Website.
- **"Offers"**: Draft Offers at Published Offers.
- **"Reports"** at **"Calendar"**.

### Ang tuntunin ng website: walang biglaang pagbabago

Ang laman ng website ay **"naka-lock"** hangga't walang **"active announcement"**. Ibig sabihin, dapat munang malaman ng mga customer na may magbabago. Kapag walang active announcement, may lock icon at sinasabi kung bakit (halimbawa, "The last one ended ...").

Kapag may active announcement na, puwede nang mag-edit si Liza. Ang bawat edit ay **"draft"** muna. Makikita niya ito sa **"Preview"** habang ang public site ay luma pa rin. Kapag pinindot niya ang **"Publish changes"**, saka lang ito lalabas sa publiko. Puwede rin siyang magdagdag ng bagong ISP at plan, at baguhin ang application form (label o field); lalabas ito sa Apply page pagkatapos i-publish.

### Announcements

Gumagawa si Liza ng announcement: pipili ng uri, ilalagay ang title, message, simula, at katapusan, saka **"Publish"**. Ang estado nito ay **"Draft"**, **"Scheduled"**, **"Published"**, **"Ended"**, o **"Archived"**. Sa public website, ang paparating ay may tatak na **"Upcoming"** at ang kasalukuyan ay **"Happening now"**. **"Lahat ng user"** ay nakakatanggap ng notice at Gmail sa sandaling ma-schedule o ma-publish ito. Kapag lumipas ang end time, kusa itong nagiging Ended at nagla-lock ulit ang website.

### Offers

Gumagawa si Liza ng offer bilang draft, saka **"Publish"**. Tatanungin siya: ipadala sa **"N of M customers"**. Ang N ay ang mga customer na nag-on ng **"Send me PIGEM offers and promos"**. Sila lang ang makakatanggap ng Gmail at notice. **"Walang SMS"** para sa offers.

**TANDAAN:** Naka-"lock" ang website hanggang may "active announcement". Ang edit ay "draft" hanggang "Publish changes". Ang offers ay para lang sa nag-"opt in".

---

## Bahagi 9. Si Mark, ang Admin

Si Mark ang **"nag-iisang Admin"**. May sarili siyang **"Admin login"**. Siya ang bahala sa teknikal na bahagi, pero **"hindi siya nagdedesisyon"** sa correction ng customer o sa resulta ng provider. Ito ang portal niya:

- **"Overview"**: ang lagay ng system at ng mga service. Ang maintenance ay pula kapag ON at berde kapag OFF.
- **"Maintenance"**: pinapatigil ang bagong application. Puwede lang **"kapag may active maintenance announcement"**, at si Mark lang ang may kapangyarihan. Sa public site lalabas na naka-pause, at sa Apply: **"New applications are paused"**. Naaabisuhan ang Manager at mga Agent. Ang login at mga dating application ay gumagana pa rin.
- **"Screening"**: ang switch na ON o OFF ng screening, at ang mga listahang **"Queue"**, **"Completed"**, at **"Incomplete"**. Kapag binuksan ang isa, parehong screening card ang makikita.
- **"APIs"**: berde o pula ang bawat outside service, may dahilan, at may **"Test"** button. Kasama ang **"SMS panel"** (bilang ng SMS laban sa 50 kada araw at 300 kada buwan, at ang lagay ng gateway phone) at ang Gmail tester.
- **"Accounts"**: lahat ng account. Puwede siyang mag-**"Add Agent"** at **"Add Manager"**, **"Disable"** at enable, **"Reset password"**, at **"Delete"** (lilipat sa Deleted accounts). Hindi na mababago ang role pagkagawa. Hinahawakan din niya ang staff password reset requests.
- **"Logs"**: ang **"activity logs"**, halimbawa ang logins, assignments, at status changes.
- **"Reports"**, **"Applications"**, at **"Calendar"**.

Kapag umabot sa **"40"** ang SMS sa isang araw, nakakatanggap si Mark ng email na paalala.

**TANDAAN:** Isang Admin lang. Ang "maintenance" ay kailangan ng "active maintenance announcement". Ang Admin ay "teknikal" lang.

---

## Bahagi 10. Ang mga mensahe: Gmail at SMS

Ito ang tuntunin na dapat malinaw sa lahat: **"Gmail para sa lahat ng notice"**, at **"SMS para sa tatlong bagay lang"**.

Ang **"Gmail"** ay nagdadala ng bawat abiso: verification code, application received, correction received, correction request na may dahilan, approved, not approved na may dahilan, announcements, offers (para lang sa nag-opt in), at password reset. Hindi ito mapapatay ng customer.

Ang **"SMS"** ay para lang sa: (1) **"mobile verification code"**, (2) **"correction request"** o minor rejection, at (3) **"final result"**, ibig sabihin Approved o major Rejected. Laging sa **"verified mobile"** ito ipinapadala. Bakit tatlo lang? Dahil **"50 kada araw at 300 kada buwan"** lang ang kaya ng gateway, kaya inilalaan namin ito sa mga sandaling **"kailangang kumilos"** o **"kailangang malaman ang resulta"** ng customer.

Ganito ang mga SMS na lumalabas:

- Correction: **"PIGEM: Your application needs a correction. Sign in, open it and choose Correct and resubmit."**
- Approved: **"PIGEM: Your application was approved. Sign in for the next steps."**
- Not approved: **"PIGEM: Your application was not approved and cannot be corrected. Sign in to see the reason."**

Ang notice sa system ay laging may dahilan. Halimbawa: **"Correction needed: Unclear or unreadable ID photo. Open the application and choose Correct and resubmit."** o **"Not approved: Outstanding balance with the provider. This application cannot be corrected."**

Paano kung wala pang account ang nag-apply at ni-reject ng screening ang litrato niya? Makakatanggap pa rin siya ng Gmail: **"PIGEM - Your application needs a correction"**, kasama ang dahilan at ang paalala na mag-register o mag-sign in, saka pindutin ang Correct and resubmit.

Ang mga Agent at ang Manager ay nakakatanggap ng notice sa system tungkol sa bagong application, resubmission, referral, at registration links. At ang pinakamahalaga: **"ang pumalyang mensahe ay hindi kailanman nagkakansela o nagbabago ng application"**.

**TANDAAN:** "Gmail" = lahat. "SMS" = "code", "correction", "final result". Hindi "optional" ang SMS.

---

## Bahagi 11. Ang mga Report

Bawat report ay puwedeng i-filter ayon sa **"date range"** (bawal ang end date sa hinaharap), hanapin gamit ang **"Search"**, i-**"Print"**, i-download bilang **"PDF"**, at i-export bilang **"CSV"**. May chart at may table ang bawat isa.

### Mga report ng Agent

- **"My Handled Applications Report"**: ang mga application na hawak ni Carlo, ayon sa status.
- **"Applications Queue Report"**: ang mga application sa pila. Ang table ay may Applicant Name, Plan, City, Assigned Agent, Status, at Submitted At.
- **"Referral Links Report"**: ang bawat referral link, ilang application ang dumating mula rito, at alin ang may application at alin ang wala pa.

### Mga report ng Manager

- **"Applications Pipeline Report"**: ang bilang ng application ayon sa status (Applications by Status) at ang listahan ng application.
- **"Agent Workload Report"**: para sa bawat Agent, ilang application ang **"Assigned"**, **"Approved"**, **"Rejected (Minor)"**, at **"Rejected (Major)"**.

### Mga report ng Admin

- **"Applications Report"**: lahat ng application ayon sa status.
- **"Accounts Report"**: ang bilang ng account ayon sa role (Customers, Agents, Managers, Admin), ang active at disabled, at ang listahan.
- **"API Health Report"**: ang bawat outside service kung **"Online"** o **"Offline / Not checked"**, kailan sinuri, ang detalye, at kung naka-on ang screening.

**TANDAAN:** Ang bawat report: "filter", "search", "print", "PDF", "CSV". Agent: 3 report. Manager: 2. Admin: 3.

---

## Bahagi 12. Ang Status ng Application, mula umpisa hanggang dulo

Ito ang buong daan ng isang application. Kabisaduhin ang limang status:

- **"Pending Review"**: bagong pasok. Nasa Public Queue, o nasa My Queue kung dumaan sa referral link. Tumatakbo ang screening.
- **"Under Agent Review"**: na-claim na ng Agent. Dito siya nagre-review at puwedeng mag-reject (source: agent).
- **"Encoding"**: naipasa na sa provider. Dito itinatala ang provider reference number, encoding proof, at ang resulta (source: provider kung reject).
- **"Approved"**: in-approve ng provider.
- **"Rejected"**: may source (screening, agent, provider), level (minor, major), at reason.

Ang database mismo ang nagbabantay sa tuntunin. Halimbawa, ang screening ay puwedeng mag-reject lang mula Pending Review o Under Agent Review; ang Agent ay mula Under Agent Review; ang provider ay mula Encoding. Kapag walang level o reason, **"tatanggihan ng database"** ang rejection. Ang tawag namin dito ay **"business rules sa database"**.

**TANDAAN:** "Pending Review" -> "Under Agent Review" -> "Encoding" -> "Approved" o "Rejected". Sa customer: "Processing", "Approved", "Rejected".

---

## Bahagi 13. Seguridad

Paano namin pinoprotektahan ang impormasyon ng mga customer?

- **"Row Level Security"** (RLS) sa Supabase: ang bawat naka-login na role ay makakabasa lang ng para sa kanya. Ang customer ay sariling application lang; ang Agent ay ang public queue at ang sa kanya.
- Ang bawat pagbabago ay dumadaan sa **"FastAPI"**, na **"sinusuri muna ang role"**.
- Ang mga litrato ng ID ay nasa **"private storage"** at nabubuksan lang gamit ang **"short-lived link"**, isang link na nag-e-expire pagkalipas ng ilang sandali.
- Ang **"reCAPTCHA"** ay humaharang sa bot. Ang sobrang daming maling code o password ay **"binabagalan o hinaharangan"**.
- Ang mga **"secret key"** ay nasa Vercel lang. Sa page source, **"public keys lang"** ang makikita (Supabase anon, reCAPTCHA site key, LocationIQ). Walang key sa GitHub.
- Ang mahahalagang aksyon ay nakatala sa **"activity logs"**.
- Ang data privacy consent ay ayon sa **"Republic Act 10173"** (Data Privacy Act of 2012).

**TANDAAN:** "RLS", "role check sa FastAPI", "private storage", "short-lived link", "reCAPTCHA", "walang key sa GitHub".

---

## Bahagi 14. Ang hindi kayang gawin ng system (Limitations)

- **"Walang koneksyon sa Radius Portal"**. Teknikal na posible ito, pero kailangan ng **"formal legal and data-sharing agreement"** sa Red Fiber. Kaya mano-mano pa rin ang encoding, at nasa **"Recommendations"** ito.
- Hindi kayang patunayan ng screening na **"tunay ang ID"** o i-check sa records ng gobyerno. **"Preliminary"** lang ang bawat finding.
- Ang kalidad ng resulta ay nakadepende sa litrato. Ang enhancement ay **"hindi nakakapagbalik ng detalyeng wala"** sa litrato.
- Ang Student at Company ID ay kadalasang walang birth date, kaya ang edad ay sinusuri mula sa form.
- Kailangan ng **"Gmail"** ang bawat applicant. Ang email ay puwedeng maantala o mapunta sa spam.
- Ang SMS ay nakadepende sa iisang Android phone: signal, load, at kuryente, at limitado sa 50 kada araw at 300 kada buwan.
- Nakadepende ang system sa mga cloud service (Vercel, Supabase, OpenAI, Azure, Dynamsoft, reCAPTCHA, LocationIQ). Kapag may sira, naaantala ang screening o mensahe, pero **"walang application na nawawala"**.
- Kailangan ng internet at updated na browser. Walang offline mode at walang mobile app na ini-install.

### Mga Rekomendasyon

- Direktang koneksyon sa Radius Portal kapag may legal agreement na.
- **"Account-first flow"**: mag-register at mag-verify muna bago mag-apply, at isang active application lang bawat customer.
- Dedicated na phone o bayad na SMS provider para sa mas maaasahang SMS.
- Regular na pag-update ng ID-type profiles kapag may bagong disenyo ng ID, at pagsukat ng aktwal na oras at bilang ng correction sa unang mga buwan.

**TANDAAN:** Radius Portal: "posible" pero kailangan ng "legal agreement". Ang screening ay "preliminary" lang.

---

## Bahagi 15. Sa araw ng defense: kapag may nasira

Bago ang defense, gawin ang **"Defense-day screening check"** (TROUBLESHOOTING section 10): patakbuhin ang self-test, tiyaking berde ang APIs page, at mag-submit ng isang malinaw na ID at isang litrato ng mouse 30 minuto bago magsimula. Dapat matapos ang bawat isa sa mga 1 hanggang 2 minuto.

- **"Hindi tumatakbo ang screening"**: tingnan ang OpenAI, Azure, at Dynamsoft sa self-test. Kung kailangan, **"patayin ang screening"** sa Admin. Sabihin sa panel: "Ang screening ay tulong lang sa Agent. Kapag may sirang outside service, mano-manong sinusuri ng Agent ang parehong litrato, at walang application na nawawala."
- **"Hindi dumarating ang SMS"**: tingnan ang gateway phone (bukas ang Textbee app, may charge, signal, at load). Dumarating pa rin ang parehong notice sa Gmail at sa system.
- **"Hindi dumarating ang email"**: tingnan ang Spam folder, saka ang Gmail SMTP sa self-test.
- **"May nasirang update"**: sa Vercel, i-**"Promote to Production"** ang huling deployment na gumagana.
- **"Naka-pause ang Supabase"** (pagkalipas ng 7 araw na walang gamit): i-Restore project sa Supabase.

**TANDAAN:** Kapag may sira: "walang application na nawawala". Ang Agent ay laging puwedeng mag-"manual review".

---

## Bahagi 16. Mga tanong ng panel at ang sagot

**Tanong: Ano ang ginagawa ng AI sa system ninyo?**

Sagot: Tumutulong ito sa Agent. Sa apat na hakbang: Check, Decide, Read, Recommend. Tinitingnan ng GPT-6.2 Sol ang buong application, nagdedesisyon ang system kung ibabalik, aayusin, o babasahin ang litrato, binabasa ng Azure ang ID at inihahambing ng Python sa form, at sumusulat ang GPT-5.4 ng rekomendasyon. Ang Agent ang nagdedesisyon.

**Tanong: Kailan nagre-reject ang system nang mag-isa?**

Sagot: Isang sitwasyon lang: kapag ang litrato ay malinaw na hindi ID, tulad ng mouse, bank card, sample ID, screenshot, o blangkong file. Minor rejection ito, kaya puwedeng mag-upload ng tunay na ID ang customer. Ang malabong ID ay ID pa rin, kaya ang Agent ang bahala.

**Tanong: Bakit puwedeng marami ang application ng isang customer?**

Sagot: Dahil puwedeng mag-apply ang isang tao para sa iba't ibang address, halimbawa bahay at maliit na negosyo, o mag-apply ulit pagkatapos ng major rejection. Ang bawat application ay pag-aari ng account na may parehong verified Gmail. Ang account-first na may isang active application ay nasa aming Recommendations.

**Tanong: Paano nagkakaugnay ang account at ang application?**

Sagot: Sa verified Gmail. Mag-apply muna gamit ang verified Gmail. Kapag nag-register gamit ang parehong Gmail, lalabas ang lahat ng application na may Gmail na iyon. Pagka-login, ang bagong application ay awtomatikong gumagamit ng Gmail ng account.

**Tanong: Ano ang pagkakaiba ng minor at major?**

Sagot: Ang minor ay kayang ayusin ng customer gamit ang Correct and resubmit, at bumabalik ito sa parehong Agent at sinesuri ulit. Ang major ay final para sa application na iyon. Laging may reason mula sa listahan, o Other na may tina-type na dahilan.

**Tanong: Bakit hindi lahat ng litrato ay ina-enhance?**

Sagot: Dahil binabago ng enhancement ang litrato. Ang malinaw na litrato ay pinakamahusay basahin nang walang ginagalaw. Ang patagilid, madilim, o bahagyang malabo lang ang inaayos, at laging naka-save ang orihinal.

**Tanong: Bakit tatlo lang ang SMS?**

Sagot: Dahil 50 kada araw at 300 kada buwan lang ang kaya ng gateway. Inilalaan namin ito sa code, sa correction request, at sa final result. Ang Gmail ang nagdadala ng lahat ng iba.

**Tanong: Bakit walang koneksyon sa Radius Portal?**

Sagot: Teknikal na posible, pero kailangan ng pormal na legal at data-sharing agreement sa Red Fiber. Habang wala pa, mano-manong nag-e-encode ang Agent at itinatala ang provider reference number at ang resulta. Nasa Recommendations ito.

**Tanong: Paano ninyo nasigurong gumagana ang system?**

Sagot: Gumawa kami ng 111-item na final acceptance test sa production site. Iisang kwento ito mula sa pag-apply ng customer hanggang sa desisyon ng Agent, sa Manager, at sa Admin. Bago ang bawat release, sinusuri namin ang Python at JavaScript at nilo-load ang database sa isang test na PostgreSQL.

**Tanong: Ano ang mangyayari kung may sira sa OpenAI o Azure?**

Sagot: Papatayin ng Admin ang screening. Ang mga application ay diretso sa Agent para sa manual review, at walang nawawala.

**Tanong: Sino ang may access sa mga litrato ng ID?**

Sagot: Ang mga awtorisadong staff lang. Nasa private storage ang mga litrato at nabubuksan lang sa short-lived link. Ang customer ay makakakita lang ng sarili niyang application.

**Tanong: Ano ang ginagawa ng Manager at ng Admin, at ano ang pagkakaiba nila?**

Sagot: Ang Manager ay para sa operasyon: mga Agent, application, website, announcements, offers, at operational reports. Ang Admin ay para sa teknikal: accounts, maintenance, screening switch, APIs, logs, at technical reports. Hindi nagdedesisyon ang Admin sa mga application.

---

## Bahagi 17. Ang mga salitang dapat tandaan

- **"Apply first, then register with the same Gmail"**: ang tuntunin ng account.
- **"Check, Decide, Read, Recommend"**: ang apat na hakbang ng screening.
- **"Not an ID"**: ang tanging automatic na pagbabalik sa customer.
- **"New photo needed"**: malabong ID; ang Agent ang hihingi ng bagong litrato.
- **"Photos enhanced before reading"** at **"read as they are"**: ang inayos at ang hindi ginalaw.
- **"Pending Review, Under Agent Review, Encoding, Approved, Rejected"**: ang limang status.
- **"Processing, Approved, Rejected"**: ang nakikita ng customer.
- **"source, level, reason"**: ang tatlong laman ng bawat rejection.
- **"minor"** (naaayos) at **"major"** (final); **"Other"** (kailangang i-type).
- **"Correct and resubmit"**: ang button ng customer pagkatapos ng minor.
- **"Public Queue, My Queue, Claimed"**: ang mga pila ng Agent.
- **"Encoding Preparation"**, **"provider reference number"**, **"encoding proof"**: ang paghahanda at patunay ng encoding.
- **"Gmail para sa lahat"**, **"SMS para sa code, correction, at final result"**.
- **"50 kada araw, 300 kada buwan"**: ang limit ng SMS.
- **"active announcement"**, **"draft"**, **"Publish changes"**: ang tuntunin ng website.
- **"Send me PIGEM offers and promos"**: ang tanging pagpipilian ng customer sa mga mensahe.
- **"Row Level Security"**, **"private storage"**, **"short-lived link"**: ang seguridad.
- **"Radius Portal"** at **"legal agreement"**: ang limitasyon at rekomendasyon.
- **"walang application na nawawala"**: ang sagot sa anumang sira.

Kung naiintindihan mo ang kwento nina Ana (Customer), Carlo (Agent), Liza (Manager), at Mark (Admin), naiintindihan mo ang buong system. Good luck sa defense!
