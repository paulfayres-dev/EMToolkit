# EM Toolkit

One home for several emergency-management tools, organized by **Emergency Support Function** (ESF): you cannot plan for every hazard, but you can plan for the work (evacuation, sheltering, warning, logistics) and the tools that do it. Everything starts with an incident. The home page is **the Office**: routine prevention, protection and preparedness work on three tabs (Prevent, Protect, Prepare), with a **New incident** button and the open incidents on top. A new incident opens its **Incident page** (`incident.html`), the incident command (ICS) home, where the EOC (with the Policy Group), a Joint Information Center or a Multi-Agency Coordination Group is activated only when the incident needs it. The EOC view by position (Policy Group, Command Staff, and the Sections, with each ESF under the section that directs it) opens from the Incident page once the EOC is active.

It is built for the **EOC and its interface with incident command**, not to run field command: local dispatch keeps managing local resources, and the EOC is activated when outside resources come in (mutual aid, regional, state, federal, other states). Texas law and practice first.

| Page | What it is |
|---|---|
| `index.html` | Toolkit home, a **briefing**: a greeting with the typed name (typed, not verified) and a **View as** choice (Department member, Fire marshal or chief, Emergency manager, Administrator; saved on this device, not a permission). Open incidents first, then today's briefing line built from saved data only, four tiles (EOC, incidents, fire danger and plan category, hazards) with the age of each, and the hazards in the next 24 hours from the last Hazard Awareness check (older than 3 hours: says so, with **Update hazards**). **Recommended tasks** for the open incidents and the hazards (js/homelib.js rules, each with why and a link; mark done for today), including the burn ban watch's agenda deadlines; **Start here** (4 buttons per role); **Waiting on you** (tasks assigned to your typed name, unread messages and task updates, departments not checked in, risk reviews due); **Your tools** (pins) and **All tools** with search; a one-time welcome card. **New incident** (`?new=1`, `?new=1&exercise=1`) creates the incident with its first Operational Period and opens its Incident page. **EOC view** (`index.html?view=eoc&incident=<id>`, linked from the Incident page): pick a position (Policy Group; EOC Director, Public Information, Safety, Liaison; Operations, Planning, Logistics, Finance & Admin) or an ESF from the full-height list on the left. The first card is its **Job Aid** (`jobaid.html?esf=<n>`; position job aids are planned), then the Incidents card, then its tools |
| `tools.html` | **Tools index**: every tool in one list, by area (Today, Incidents, Prepare, Resources, Public and partners, Admin) or A to Z, with a search that matches titles, descriptions and keywords (`tools.html?q=burn`). Pin a tool to put it in Your tools on the home page. Planned tools show as Planned |
| `incident.html` | **Incident**: the ICS home for one incident (`?incident=<id>`, else the last one used). Name, type, start time and how long it has run, status, the current Operational Period and the Incident Commander (from the org chart, else a typed name). Tiles to its ICS tools (Incident Log, ICS forms and IAP, Planning P, Field Reports, Tasks, assignments, Resource Requests, Staging, Situation Report, Plays and Boards, Evacuation) and a Recovery group (damage assessment, public damage reports, structures, public works, costs, after-action). **Activate**: the EOC at Level III, II or I (with **Convene the Policy Group** inside its card), a **Joint Information Center**, or the **Multi-Agency Coordination Group**. Each activation records where, why, who authorized it and who did it (typed, not verified), goes on the incident log as a key decision, starts a clock, opens a short checklist (who and when kept for each item), and can send in-app messages to seats, groups or people. **No texts, emails or calls are sent**: a link opens a prefilled Readiness callout instead. The EOC level can change while active; deactivating logs how long it ran, and the EOC status returns to Level IV only when no other EOC activation is open. Exercise incidents set only the exercise status. Activation history with CSV; the `activations` collection is in the Backup |
| `plume.html` | **PlumeScope**, the hazmat release modeller described below (also critical facilities). **Evacuate this area** hands its threat zone to Evacuation & Shelter |
| `evacuation.html` | **Evacuation & Shelter** (ESF 1, 6, 13, 15) for any incident: protective action areas, order and lift, routes, traffic control points and shelters, public warning. Routes go around closed roads on the Road Closures board |
| `sa.html` | **Situational Awareness**: the EOC status and everything above normal for the jurisdiction this Operational Period, on one map: hazards cut to the period (NWS alerts in effect at some point in it, SPC outlooks for the days it covers, tropical cones, river gauges, earthquakes) and the toolkit's own records (open incidents, evacuations in effect, road closures, systems down, unsafe buildings, full debris sites, reports waiting for a response, urgent requests, internet outages). One view for the whole EOC and one per ESF (`sa.html?esf=2`), each showing only what bears on its work; a briefing; TV mode. The EOC Director sets the EOC status here (`sa.html#status`) |
| `hazards.html` | **Hazard Awareness**: every annex hazard for the watch area (a city, county or state, a place, this device's location, or several places at once, each with a buffer of 0 miles or more) on one board, each source checked on its own schedule (NWS alerts every minute, outlooks every 15), with an alarm for a new or upgraded watch or warning. Severe weather in SPC's own terms, as four hazards: **severe thunderstorms** (the SPC categorical risk, Marginal to High, with SPC's definitions; severe thunderstorm and tornado watches; mesoscale discussions), **tornadoes**, **damaging thunderstorm winds** and **large hail** (each its own SPC probability within 25 miles of a point and Conditional Intensity Group, ranked by SPC's probability-to-category table, with its own watches, warnings and storm reports), plus NEXRAD radar with a 50-minute loop; hurricane and tropical (NHC cones, tracks, coastal watches and warnings, outlook areas), flood (NWS alerts and river gauges with forecast flood category), winter, heat, high wind (non-thunderstorm) and dust, fire weather (Red Flag Warnings, Fire Weather Watches and the SPC Day 1 and 2 fire weather outlooks: Elevated, Critical, Extremely Critical, Isolated or Scattered Dry Thunderstorms), earthquakes (USGS), tsunamis and volcanoes (USGS). Every NWS alert type (all 111 at api.weather.gov/alerts/types, which include every EAS event code NWS relays) is mapped to a hazard: the weather hazards above, plus air quality, smoke and fog; marine, surf and beach; civil emergency messages (Evacuation Immediate, Shelter In Place Warning, Civil Danger Warning, Hazardous Materials, Nuclear Power Plant and Radiological Hazard Warnings, Law Enforcement Warning, Local Area Emergency, 911 Telephone Outage, AMBER and Blue Alerts); and NWS outlooks and statements, readable but never above normal. A type NWS adds later shows under Other NWS alerts, so nothing is dropped. Test and exercise messages (CAP status other than Actual) never count. Each hazard's badge uses its source's own words (an SPC category, an NWS product name, an NWS flood category, a USGS PAGER or volcano level), never a scale of the toolkit's own; it gets plain-language lines and suggested EOC actions; The board lists only hazards that are present, most pressing first; the quiet ones fold into one "Nothing reported" line that opens to each of them, with its full detail and map. When one product drives several SPC severe hazards they share a row; the outlook tabs in its detail still show tornado, wind and hail on their own. one briefing for the EOC, logged as a situation report. A notice when a new watch or warning covers the area while the page is open |
| `roads.html` | **Road Closures** (ESF 1): quick entry for radio reports (status, road, cross street, direction, reason, source and unit; time reported filled in automatically, with an override). Road names are suggested from OpenStreetMap as you type, and the road and cross street place the closure at their intersection. Evacuation routes are flagged automatically from the Evacuation & Shelter plans. Each closure gets an automatic detour for each closed direction and a list of sign locations (MUTCD R11-2, W20-3, M4-9, M4-8a) to confirm with TxDOT or the road owner. Field reports of blocked roads queued to add; road status in plain words for the EOC and ESF 15; CSV. Every change is on the incident log |
| `tasks.html` | **Tasks**: create, receive, delegate and follow up on tasks, with subtasks at any depth (Policy Group to EOC Director to section chiefs to their people; numbered T3, T3.1, T3.1.2). Notifications go only to the two people on each hand-off (the assignee when given, changed or reopened; the sender when accepted, needing help or done); everyone who touched a task sees its full history. Board and tree views, searchable. No sign-in or sync between computers yet: a notification reaches whoever opens the toolkit under that name or seat in this browser Start and stop work on a task records hours per person (typed name, not verified) and an optional PA category; Costs & Grants turns that time into labor lines. |
| `publicworks.html` | **Public Works** (ESF 3): damaged public roads, bridges, buildings, drainage and utilities by FEMA Public Assistance category with cost estimates, set against the county's per capita indicator (2020 census population from Census TIGERweb x FEMA's indicator for the incident's start date) and split into emergency and permanent work; ATC-20 building safety placards; debris sites with capacity, load tickets (void with a reason, never deleted) and volumes by type, with progress against the planning estimate; all on a map with layers, CSVs and a plain-words status An inventory of public roads, bridges, low-water crossings, culverts and buildings with size and unit cost, imported or exported as CSV, prefills damaged sites. Federal-aid highway sites are flagged FHWA ER and kept out of the FEMA PA total. |
| `firefighting.html` | **Firefighting** (ESF 4): every fire department and ESD (career, combination or volunteer) with its units (NIMS engine types, tenders, ladders, rescue) as Available, Committed, Mutual aid out or Out of service, with the reason and who set it; departments with nothing available flagged as coverage gaps; tender water available. Status set during an exercise shows only in that exercise and never changes real status. Mutual aid in and out (automatic aid, local mutual aid, TIFMAS, Texas A&M Forest Service) moved through requested, accepted, en route, on scene, released and home, each step timed for reimbursement; units sent out show as Mutual aid out until home. The burn ban order with its dates (Local Government Code §352.081, up to 90 days), the Forest Service fire danger rating and KBDI as read, and the live SPC fire weather outlook and NWS fire weather alerts for the watch area. Hydrants out of service, low pressure areas, fill and drafting sites and dry hydrants on the map. Status text for the briefing; CSV for units, mutual aid and water |
| `health.html` | **Public Health & Medical** (ESF 8): every hospital that serves the county (added once, or brought in from the facilities library) with status reports from the ESF 8 desk or the hospital's own liaison: open, open limited, on diversion, or closed; beds available by kind (ED, ICU, med-surg, pediatric, burn, psych); power and water; each report kept with who sent it, in which role, and when, and flagged stale after 4 hours. Casualty scenes with START triage counts (Immediate, Delayed, Minor, Expectant or dead), each transport by color and hospital, who is still at the scene and how many each hospital has received. EMS resources (ambulances, strike teams, AMBUS, air medical) from requested to released. Nursing homes, assisted living, dialysis centers and other medical facilities checked in: operating, sheltering in place, evacuating or evacuated, power, residents moved and where. People on power-dependent medical equipment as counts by ZIP code (HHS emPOWER, the utility's critical care list, STEAR). Public health actions (boil water notices, cooling and warming centers, smoke advisories, PODs, vaccination, monitoring, crisis counseling) and the fatality count with morgue space. No patient or resident names anywhere. Reports during an exercise never change real status. Status text for the briefing; CSV for hospital status, patient transports, facilities and actions |
| `sar.html` | **Search & Rescue** (ESF 9): rescue requests from calls or field reports (one click brings in reports of people trapped, water rescues and injuries, never twice), each with where, how many people and their situation, by priority: P1 life threat now, P2 urgent, P3 check; how long each has waited; a team assigned; and the outcome: rescued, assisted or safe in place, deceased, not found or duplicate, and where people were taken. Teams and task forces (US&R, swiftwater, local, ground, K9, drone, helicopter hoist, volunteer) from requested to released, with a personnel accountability report (PAR) clock while assigned that turns red at the top of the page when overdue (60 minutes, or the team's own interval). Search sectors drawn on the map with the coverage reached (not searched, hasty, primary, secondary) and the team. Structures searched with the FEMA search assessment marking (team, date and time out, hazards, live and dead victims). Exercise records stay in their exercise. Status text for the briefing; CSV for requests, teams and structures |
| `hazmat.html` | **Oil & Hazmat** (ESF 10), alongside the plume model: each spill or release with the product (from the chemical library, bringing in the UN number, ERG guide and AEGLs), quantity, source (fixed site, highway, rail, pipeline, waterway, orphan), responsible party, contractor, and where it stands: still releasing, stopped, contained, cleanup, complete. From what is known (reached water, above a reportable quantity, a transport incident meeting 49 CFR 171.15, oil and gas) it lists the notifications that apply (National Response Center, TCEQ, LEPC, Railroad Commission, PHMSA 5800.1, CHEMTREC) and records who called, when and the report number; the responsible party carries the legal duty to report. Air monitoring readings checked against 10% LEL, oxygen below 19.5% or above 23.5%, the 60-minute AEGLs for hydrogen sulfide, carbon monoxide and the released chemical, and an action level for VOCs; a reading above a limit outside the threat area is flagged for the incident commander and never changes the area by itself. Hazmat teams, decon lines and contractors with status; hot zone entries with PPE level and an air clock that turns amber at three quarters of rated air and red past it, and a flag when no backup team is ready; decon counts (ambulatory, non-ambulatory, responders). EPCRA Tier II facilities imported from the LEPC or TCEQ CSV and listed by distance from each release. Exercise records stay in their exercise. Status text for the briefing; CSV for releases, readings, teams and entries, and Tier II |
| `ag.html` | **Agriculture & Animals** (ESF 11): pet shelters, usually next to a people shelter as the PETS Act expects (one click brings in the shelters marked as taking pets in the facilities library), with each animal checked in by tag number, species and description and out as reclaimed, transferred or deceased; no owner names are kept here, they stay on the shelter's intake forms. Livestock holding sites with head by species and needs such as hay and water. A site at 90% of capacity or full shows at the top. Animal calls from pets left behind and strays to livestock stranded or loose on a road, hay and water needs, injured animals and carcass disposal, with who is on it and the outcome. Agricultural damage (crop, pasture, hay, grain, livestock, fence, barns, equipment) with amounts, percent loss and dollar estimates for the USDA FSA and AgriLife reports; crop losses add up by crop, weighted by acres, and a crop at 30% or more is called out as possibly supporting a USDA Secretarial disaster designation. D-SNAP and commodity food sites, animal or plant disease from suspected to confirmed or ruled out, quarantines, food or feed contamination, and natural, cultural and historic resources damaged. Exercise records stay in their exercise. Status text for the briefing; CSV for shelters and animals, calls, damage, and food and resources |
| `energy.html` | **Energy** (ESF 12): the utilities serving the county (the agency's list, kept between incidents, with customer counts, liaison and outage map; one click starts it with common North Texas utilities to confirm) and customers without power from each, reported over time with the estimated restoration; the page totals each utility's latest report, shows the percent of customers served, and charts the total with the peak and how much has been restored since. Critical facilities (hospitals, water and wastewater, 911, shelters, nursing homes, dialysis, public safety, cell sites, fuel sites) brought in from the facilities library and checked as on utility power, on generator with hours of fuel, or with no power; no power at a life-safety site or under 12 hours of fuel goes to the top. Restoration priorities numbered, written up by utility to copy to the utility, and recorded as sent. Generators from requested to returned with size, source, tank and burn rate; a running generator counts down its fuel and shows when to refuel. County fuel stocks against the diesel the generators burn a day, gas stations open, limited or out, and fuel orders. The ERCOT grid condition from normal through conservation appeals and Energy Emergency Alerts to rotating outages across the top of the page, and natural gas outages, leaks and pipeline incidents. Exercise records stay in their exercise. Status text for the briefing; CSV for outages, facilities, generators, fuel, and gas and grid |
| `safety.html` | **Public Safety** (ESF 13): traffic control points (linked to the road closure each one serves, and placed at it) and access control points (linked to the evacuation or closed area) with the agency staffing each, officers needed and assigned, units, and a relief clock for each shift that turns yellow within 30 minutes and red when past due; **Relieved** starts the next shift. Access control points keep the re-entry rules (who may pass and with what) and counts of residents, contractors, utility crews, insurance adjusters and media let in, and how many were turned away. Security posts at shelters, PODs, the EOC, damaged business districts and evacuated neighborhoods, and patrol zones, staffed and relieved the same way. The curfew with area, daily hours (overnight hours handled), order number, who issued it, exemptions and end; while it is in effect a bar runs across the top of the page and its area is drawn on the map. Security incidents (looting, theft, trespass, fraud, price gouging, disturbances, assault) as counts by kind with arrests and case numbers, for the last 24 hours and since the start; no names. Law enforcement agencies and units (sheriff, police, constables, DPS, mutual aid, state and federal) with officers and shift, and requests to the state with their request number; the page sets the officers the open points and posts need against those assigned and lists the gaps. Exercise records stay in their exercise. Status text for the briefing; CSV for points, posts, curfews, incidents and law enforcement Re-entry permits: numbered by incident, printed with a QR code, and checked at an access control point (valid, expired, revoked, wrong zone, not found, exercise). Holder names appear only on the permit itself. |
| `business.html` | **Business & Infrastructure** (ESF 14): businesses with essential services first (grocery, pharmacy, fuel, hardware and building supply, banks, child care), each open, limited, closed or not checked, with damage, the expected reopening and what it needs to reopen; a table of essential services open and closed by kind, and child care, fuel and industrial sites brought in from the facilities library. Infrastructure lifelines not covered elsewhere (drinking water, wastewater, landline and 911 trunks, cell, internet, broadcast, rail, pipelines, solid waste, postal) reported by provider over time with customers out and restoration; the latest report per provider counts and the history is kept. Power and gas stay on Energy, roads on Road Closures. Private sector liaison: the agency's business contacts kept between incidents, offers of help with a decision on each (money goes to a VOAD or fund), and supply chain shortages by commodity until resolved. Economic impact: businesses closed and damaged, employees affected, estimated and uninsured losses, and the SBA administrative declaration counts (25 homes and businesses with uninsured losses of 40% or more, with the homes from the damage assessment; 5 small businesses with substantial economic injury) with a bar to each threshold. Exercise records stay in their exercise. Status text for the briefing; CSV for businesses, lifelines, contacts, offers, supply and economic impact |
| `inventory.html` | **Resource Inventory** (shared, with sign-in): each agency keeps its apparatus (NWCG engine types 1 to 7, tenders, dozers, aircraft and more, wildland units flagged), equipment, capabilities and staffing, with in service, committed, reserve or out of service, and availability for mutual aid (available, limited, local only, unavailable) with an end time and response minutes. People with NWCG qualifications and red card expiry are seen only by their own agency; agencies with a signed sharing agreement see the counts by qualification. The board shows what is available now across linked agencies, whether a wildland engine strike team (5 engines and a STEN) can be filled, and red cards due. Fire department units can be copied from the Firefighting page. Changes from other agencies arrive live; the last view is cached for offline reading; CSV export |
| `readiness.html` | **Readiness & Callouts** (shared, with sign-in; your own agency only): qualification issue and expiry dates with a valid-for period and reminder window per qualification; the qualifications each group must hold; on-call shifts (one-off, daily or weekly) with minimum staffing team-wide, by group or by qualification, checked for gaps at every shift change for the next seven days; training, drills and exercises with invitations, attendance and hours (approval gives attendees the qualification the session carries, dated that day) and an hours table by person and kind; callouts to groups, qualifications, named people or who is on call, with each answer and time, answers given in the app by people whose roster email matches their sign-in, answers staff record, and a list of who to chase once the escalation time passes. **The page does not send texts or place calls by itself**: it gives text, email and call links that open your own phone or mail app; automatic SMS or voice needs a paid service such as Twilio. Opt-in live location while the page is open, removed when you stop, with no trail kept. Exercises tagged EX. CSV export Staff and volunteers on one roster with a filter; a check-in QR code for each training (a member signs in and checks themselves in from 2 hours before to 2 hours after) and a printable sign-in sheet; a callout form that opens prefilled from a started play. |
| `equipment.html` | **Equipment & Supplies** (shared, with sign-in; your own agency only): inspection checklists on a schedule (by item or by kind and category, with starter templates) with due, overdue and never-inspected items; inspections step by step with pass, fail or N/A, where a fail opens a repair; repairs with cause, assignee, due date and cost that hold an item out of service until done; overdue items taken out of service on confirmation where a checklist says so; kits and vehicles and what they hold; warranty dates; supplies by lot with quantity, minimum and expiry, every change a move with a reason and incident, and use by incident; scan codes looked up by typing, a handheld scanner, the phone camera (where the browser supports barcode detection) or an NFC tag (Chrome on Android); printable Code 128 labels. CSV export Each item can carry its funding source, use restrictions and disposition (transferred, sold, scrapped, lost or returned); a custody log checks items out and back in from the item or the Scan tab, with the current holder shown and a CSV. |
| `costs.html` | **Costs & Grants** (this browser): incident costs by FEMA Public Assistance category (A to G) and kind (force account labor with overtime, force account equipment, materials, contracts, mutual aid, other) by Operational Period, with the federal share set per incident and the local share; resource requests with a cost brought in once each; rates entered by the agency (none built in). Grant awards with program, period and local match, spending and match logged as they happen, reports due, and warnings for spending behind the calendar, match behind, late or near reports, and a period ending with money left. Exercise incidents kept apart. CSV export Donated resources (volunteer labor, donated equipment or materials) are kept out of the cost total and shown as a credit against the local share, never below zero; FEMA decides what counts. Stored labor rates by position and equipment rates by code, entered by the agency (no rates are shipped), fill cost lines and show which entry and date they used. |
| `daily.html` | **Daily Operations** (this browser): the EOC on a normal day: the last hazard levels with a link to Hazard Awareness, equipment checks due today (when signed in), the EOC sign-in sheet, the county event calendar and today's daily operations log, with "Make an incident" on a log entry or event that opens an incident and copies the related log entries into its Incident Log. |
| `aar.html` | **After-Action & Improvement** (shared, with sign-in; your own agency only): an after-action report for an incident or exercise, with a timeline snapshot built from this device's Incident Log, messages, Operational Periods and the incident's start and close (never field report, shelter or reunification records); the 32 core capabilities rated P, S, M or U with strengths and areas for improvement; corrective actions with owner, due date, capability and the plan each one changes; an improvement plan across every source with overdue flags; draft and final; CSV and a printable AAR/IP. It flags overdue actions but sends no reminders. |
| `plans.html` | **Plans & Reviews** (shared, with sign-in; your own agency only): the EOP and its annexes, continuity plans, building plans, SOPs and the hazard mitigation plan, each with an owner, where the document is kept (the page does not store documents), version history, approval and a review every six months unless changed, with overdue and due-soon flags and the open corrective actions for each plan; continuity details (essential functions with recovery time, dependencies, alternate sites, orders of succession, delegations of authority, vital records) with a readiness score and what is missing; committee and LEPC meetings with agenda, attendance, minutes and follow-up actions; CSV and print. |
| `risk.html` | **Risk Management** (this browser): the whole risk cycle for any agency (emergency management, fire department or fire marshal, law enforcement, a business, insurer or broker; the profile sets only the starting list and impact types). 1 Hazards: inventory with the FEMA profile items (location, extent, previous occurrences with source, probability), annual frequency from the Incident Log, findings, the FEMA National Risk Index (natural hazards only; a fetch behind one function with a paste-the-CSV-or-JSON fallback, no FEMA host allowed yet) or a typed value with its source; carry-over from the old Hazard Analysis page with a preview. 2 Analyze: likelihood 1 to 5 with stated frequency bands and a suggestion from the frequency, exposure and vulnerability, consequence 1 to 5 per impact type with written scales (overall = the worst enabled type, shown), expected annual loss and a return-period loss as labeled estimates, capability kept apart from the score. 3 Evaluate: tolerability regions set by the agency, ALARP (every candidate control adopted or rejected with a gross-disproportion justification; never for an intolerable residual; who and when typed, not verified), heat maps inherent and residual with the score and region in every cell, ranked register. 4 Treat: avoid, reduce, share or transfer, accept (never for intolerable), controls on the hierarchy of controls ladder with the 5 E's, prevention or mitigation side on a bow-tie, cost, status, benefit-cost ratio, residual risk. 5 Learn: findings from investigations (NFPA 921), inspections (NFPA 1730), after-action reports and incidents linked to risks, flags for review, overdue reviews, incidents by hazard and year. CSV for register, controls and findings; print. |
| `hira.html` | **Hazard Analysis (old page)** (this browser, kept until Risk Management is checked): hazards a Texas county mitigation plan lists, plus your own, scored for probability, impact on people, property and operations, and preparedness, internal response and outside support; relative risk by a stated Kaiser-style method (the county may use its own mitigation plan method); the county's own incident counts by hazard and year from the Incident Log (exercises left out unless asked); top hazards linked to template packs and exercise scenarios; CSV and print. |
| `volunteers.html` | **Volunteers & CERT** (shared, with sign-in; your own agency only): volunteers on the Readiness roster with status, groups, credentials and expiry, background check age, training from Readiness and deployment by callout; hours by day, incident and task, approved by editors, with totals and CSV; approved hours sent once each to Costs & Grants as donated resources at a rate you enter (none built in). |
| `partner.html` | **Partner View** (shared, with sign-in): people given the partner role see only what the EOC publishes to partners (summary, map points and links) and their own requests; editors publish from the local situation report, answer requests and copy them into Resource Requests. Partners are not notified when something is published or answered. |
| `facilities.html` | **Facilities** (this device, and shared within your agency with sign-in): the one facilities register the whole toolkit uses. Each facility can be marked critical infrastructure with its CISA sector and FEMA Community Lifeline. Add one from any map with + Facility; the Hazmat plume tool checks critical facilities against threat zones. STEAR registrants never leave the device. A device list belongs to one agency; switching agencies pauses sharing until you choose to switch the device. |
| `structures.html` | **Structure Inventory** (this device, and shared within your agency with sign-in): every structure from the appraisal district's GIS export (CSV or GeoJSON) with address, improvement value, year built and use from the Texas state code. Owner columns are dropped before anything is stored. Warns when the set is over a year old. Map, search and CSV export. |
| `intake.html` | **Public Damage Reports** (shared, with sign-in): admins open a public form, share its link, QR code and flyer, and close it again. Staff triage what comes in (reviewed, duplicate, rejected) and send a report to Field for a team to check. Callback numbers appear only in a report's detail, never in lists or the normal CSV. |
| `report.html` | **Public damage form** (no sign-in; `report.html?t=<token>`): residents report damage in English or Spanish with an optional photo and location. No names are asked. Limits per connection and per agency are enforced by the server. |
| `agencies.html` | **Agencies & Sharing**: sign in by emailed link (Supabase Auth); your name and title; agencies and roles (admin approves people and signs agreements, editor keeps the inventory, viewer reads); invitations by email address; resource sharing agreements either agency proposes and signs with the full text, a fingerprint of that text, name, title and time, and the other signs or declines; either can end sharing. Every change is in a server-kept audit trail. The platform admin creates agencies and invites each first admin but sees no inventory A fourth role, partner, sees only Partner View: what the EOC publishes to partners and their own requests. |
| `jic.html` | **Joint Information Center** (ESF 15): public messages (news release, social post, alert text, website, talking points, call center script) with a Spanish version, drafted by the PIO and approved or returned by a Policy Group member, then delivered by the Policy Group with the channels and time recorded. An approval is for the words approved: changing an approved message makes a new version and sends it back to draft, and every version and decision is kept. Messages awaiting approval also show in the Policy Room and on the ESF 15 dashboard. Exercise messages start and end with "EXERCISE EXERCISE EXERCISE" whenever they are copied or delivered. Character counts for social posts and wireless alerts. Media inquiries with outlet, question, deadline and who calls back; past-deadline ones turn red. Rumor control: what is said, where, how far it has spread, the verified facts, and a response drafted from those facts. Press conferences and briefings with speakers and talking points; release channels kept for the agency. The toolkit records the names people type and cannot verify who is at the keyboard. Status text for the briefing; CSV for messages, media and rumors |
| `affairs.html` | **External Affairs** (ESF 15, with the Joint Information Center): elected officials on a roster kept between incidents (one click adds the usual county, city, state and federal offices to fill in) with staff contacts; briefings with who was briefed and what they were told, inquiries and requests from their offices with a due time (past due goes to the dashboard), and visits; who has not been briefed yet. Community relations: canvassing, town halls, booths and group meetings with team, doors, people reached, attendance, flyers, languages, concerns heard (no names) and follow-ups owed and done, on a map. The public inquiry line: one tap per call by topic, no caller names, calls in the last hour and 24 hours, topics rising against the hour before, and questions the line cannot answer drafted and approved for the call takers. Social media monitoring: posts seen by platform, topic, tone and reach, the county's own posts with reach, and misinformation sent to rumor control on the JIC in one click. Exercise records stay in their exercise. Status text for the briefing; CSV for officials, contacts, outreach, calls, questions and posts |
| `sitrep.html` | **Situation Report** (ESF 5): significant events proposed with ★ Key on the Incident Log and approved or returned with a reason; the eight FEMA Community Lifelines set Stable, Stabilizing or Unstable by a person, with what the toolkit's boards show for each and a suggested status; the situation report for each Operational Period compiled from the summary, lifelines, approved events, resource requests and each ESF's latest status (ESFs that have not reported are listed, and can be written here), approved, issued with a number and put on the log; situation fields (area, people evacuated and sheltered, weather, outlook) entered once on the Operational Period fill this report, the Incident Log's plan and ICS 201, 202 and 209, and the Shelters board suggests the number in shelters; local, Governor's and federal declarations with the seven-day limit on a local declaration (Texas Government Code 418.108), renewals and an alert inside 24 hours; a Disaster Summary Outline worksheet from the records; and the TDEM-147 list of key local officials. The worksheets are not TDEM's forms: enter them in TDEM's systems. |
| `boards.html` | **Plays & Boards** (ESF 5): plays that open an incident already set up (tasks to the positions on the org chart with due times, status boards, objectives for the Operational Period, a message to the positions named, all logged), shown before they run and never opening a board twice; template packs for hurricanes, flash and river floods, winter storms, wildfire, hazmat, tornadoes, COOP, civil unrest, school emergencies and planned events, installed into this agency's library to change as needed; status boards with text, number, choice (with colors), date and yes-or-no columns, kept up together and changed in place; and snapshots that freeze a board or the whole incident (objectives, situation, lifelines, open tasks, every board) for the Operational Period. Packs are starting points: check them against the county's plan. |
| `control.html` | **Control Room**: every open incident side by side, the one needing the most attention first: Operational Period and time left, tasks overdue or needing help, significant events to approve, unstable lifelines, urgent requests and STARs not filled, declarations, protective actions and board rows in red, with the latest log entries across incidents. Exercises are listed apart. |
| `comms.html` | **Communications** (ESF 2): every system the EOC depends on (radio, 911, phones, cellular by carrier, internet, alerting, amateur radio, satellite) marked up, degraded or down, with the provider ticket and restoration time, logged on each change and flagged when not checked for an hour; a PACE plan (Primary, Alternate, Contingency, Emergency) for each link that shows which way to use when a system is down; radios and phones handed out and returned, with CSV; a plain-words status for the briefing; CISA priority services. **Internet (live)** reads IODA every 5 minutes for Texas and chosen providers and warns on a drop or outage; each system can carry its provider's outage page |
| `transport.html` | **Transportation** (ESF 1): vehicles and drivers (seats, wheelchair spaces, hours from check-in to release, CSV for Finance), pickup points, and ride requests tracked from waiting to delivered, with Refer to ESF 8 for medical transport. STEAR registrants inside ordered evacuation areas are counted, never named; ride names stay off the log |
| `ops.html` | **Incident log**: running log, check-in, plan and radio channels, with ICS forms built from them |
| `field.html` | **Field reports**: 911, responder radio, amateur radio and spotter reports on a map Photos on a report, shrunk to 1600 px and kept on this device (not in Backup); assessment areas drawn on the map with a team and color; a roll-up by FEMA PDA damage level per area with CSV and print (official numbers go through the state system); and an offline copy of the page after one visit online, which can be turned off. Damage reports can snap to a structure from the Structure Inventory, carry FEMA IA home details (owner or renter, primary residence, insurance, water depth) and go through complete, validated or returned. The IA tab totals validated homes with editable loss factors; areas show structures assessed and list the rest; KML, KMZ or GeoJSON footprints can be laid over the map. |
| `planning.html` | **Planning P**: each Operational Period's meetings scheduled automatically, with agendas, attendees from the org chart, notes, decisions and IAP approval |
| `policy.html` | **Policy room dashboard**: the incident at a glance for the policy room TV |
| `resources.html` | **Resource requests**: request, approve, order, track to arrival and release outside resources; each prints as an ICS 213RR. A request to the state is tracked as a STAR: its number, where it is (city, county, Disaster District, SOC, EMAC, federal), its status (Submitted for Approval, Routing, Working, Filled, Not Filled, Cancel), the actions the state tasks to agencies, and text ready to enter on the STAR board. This mirrors TDEM's system; it does not connect to it. |
| `wildfire.html` | **Wildland Fire**: fire weather and danger for a county or point (fine dead fuel moisture, Fosberg FFWI, probability of ignition, KBDI from Texas A&M Forest Service), NWS Red Flag Warnings and a local red flag check (RH 30% or less and 20-ft wind 20 mph or more), the Kaufman County Wildland Fire Response Plan category from the NFDRS level (a Red Flag Warning or accentuating circumstance raises the NFDRS level by one), active wildfires (WFIGS), the area scan of neighboring counties, and critical facilities and structures exposed in a fire or drawn area. Feed text is escaped. Brings in apparatus from the old page once, read only (`js/wfmsmigrate.js`) |
| `wfready.html` | **Wildland Readiness** (ESF 4): the county fire marshal's morning. Fire weather and the plan category (from the Wildland Fire page's rules and saved danger level), units in and out of service by department and in total, staffing by qualification, who has not checked in, the category checklist (typed names, not verified), pre-staging, CSV and print. Each department gets a private no-login check-in link (`checkin.html`, shown once, only its hash stored) and a per-department unsent morning request email. Start a Wildland fire incident from today's in-service units. Shared server when signed in (migration 0010), else this device. |
| `checkin.html` | **Daily department check-in**: the phone page a department opens from its private link: units in service, out of service or committed, staffing, available until, note; sent by link, not verified. |
| `declarations.html` | **Declarations**: disaster declarations under Texas Government Code 418.108 for every hazard, with clocks that start at signature (7 days unless the commissioners court or city council consents; fireworks restrictions beyond LGC 352.051 last 60 hours unless the governor extends them), continuation, termination, filing and publicity. Burn ban (LGC 352.081, 90 days) and fireworks orders follow the county flow: prepared, county attorney review, Commissioners Court agenda, adoption by court order, filed, published. Templates are drafts until the county attorney's review is recorded. PDF, print, CSV, calendar file, exercise watermark. Brings in declarations from the old Wildland Fire tool once, read only. **Burn ban watch**: the governing bodies and their meeting days (Commissioners Court, City Council or other; weekly or chosen weeks of the month; days the office is closed; agenda request lead in business days; clerk email), the KBDI readings with the day's signed change ("593 (+1)"), the trend and a straight-line projection to the next meeting, the rain chance from the NWS forecast, and a recommendation: adopt (KBDI at or above the threshold, default 575, the Texas A&M Forest Service guideline), get ahead (projected to reach it by the next meeting with no significant rain), renew (the order ends before the meeting after next), or the optional (c)(2) hazard finding. Agenda posting deadlines follow Government Code 551.043(a) as amended in 2025: three business days, counted conservatively. Agenda item wording, a supporting memo, Copy and an unsent .eml for the clerk. The burn ban order template covers the (c)(1) and (c)(2) bases, the 352.081(f) exceptions, penalty, early expiry, optional grace period, renewal and local exceptions, and a public notice |
| `briefings.html` | **Briefings**: templates by audience (burn ban update, red flag notice, burn ban lifted, response notices to dispatch), distribution lists, the daily Fire Weather Analysis (NWS weather filled in, fuel and NFDRS values typed with source links, cells colored by critical thresholds, response category from the plan, significant fires with photos, reference page), and a bilingual burn ban flyer with QR code. Sends as email files you open and send, formatted text, in-system messages, or shared bulletins (needs the server update). The Toolkit does not send email itself |
| `js/nfdrsfeeds.js` | Live fire danger (NFDRS) values: Texas A&M Forest Service station tables and map service in Texas, USDA Forest Service FEMS elsewhere, and the NWCG 7-day Significant Fire Potential everywhere, from the stations nearest the agency. Every value names its source, station and fuel model; sources are never mixed. Fills the Fire Weather Analysis and suggests the NFDRS level on Wildland Fire (a person confirms it). `supabase/functions/firedata/` is an allowlisted, read-only proxy for sources that block browser requests |
| `wildland.html` | **Wildland Fire (old page)**: the WFMS copy, kept until the new page is checked |
| `messages.html` | **Messages** to a person, a position, or a group (a section, command and general staff, a team such as Fire Suppression) in a chosen Operational Period; each message and reply is kept as an ICS 213 |
| `activity.html` | **My activity**: one person's activity, posts and messages for any dates, with their ICS 214 and 213s |
| `reunification.html` | **Family reunification** (planned): the workflow design for reunification centers, for review before it is built |
| `settings.html` | Profile and preferences (you), agency settings, data and backup, accounts (planned) |

Every page shares one header (`js/shell.js`): the EM Toolkit brand (back to home), a switcher between tools, the **EOC status** chip (everyone sees the activation level on every page; it opens Situational Awareness), **📋 Activity Log** (your calls, emails, meetings and posts, with your ICS 214), **＋ Quick Add** right beside it (log an activity from any page, with or without an incident), **✉ Messages** with an unread count, and the profile menu (Profile, Preferences, Agency settings, Data and backup, Accounts and sharing). A page's own tools (incident picker, map style, drawers) sit in a bar just below the header.

Deep links: `evacuation.html?incident=<id>&area=<id>`, `plume.html?incident=<id>`, `plume.html?open=facilities`, `plume.html?open=warning`, `field.html?incident=<id>`, `field.html?new=1`, `ops.html?incident=<id>`, `ops.html?new=1&exercise=1`, `ops.html#assign`, `ops.html?incident=<id>&assign=<reportId>`, `settings.html#agency`.

### Entering things

- **Type or pick.** Fields that can be typed or chosen offer a list as you type: Texas counties, states, NWS offices, agencies and places already used, resource types, people on the incident, ICS positions.
- **Phone numbers.** Pick the country code (US +1 first), then type the numbers only. No dashes or spaces needed: a leading 1 for US numbers or a trunk 0 (UK and others) is dropped, the number is saved in international form (+19725550100) and shown formatted (+1 (972) 555-0100). A wrong length is flagged. 911-style service codes are kept as typed.

- **Dates and times.** Every date or time field has a 📅 button that opens a small calendar with hour and minute pickers on a 24-hour clock, plus quick picks (00:00, 06:00, 07:00, 12:00, 18:00, 19:00) and Now. You can also type: `2026-12-03 14:37`, `12/3 1437`, or just `1437` for a time on the same day. The time zone is shown beside the field.
- **Time zones.** Everything is saved in UTC (ISO 8601 ending in Z). Everything is shown in this device's local time on a 24-hour clock with the zone named (CST, CDT). The zone chip in the top bar gives the UTC offset. Printed ICS forms carry the zone on every date and time. Public warning text keeps the 12-hour clock the public reads, with the zone. Hazmat Plume can show times in the site's zone or UTC; its fields follow that choice.
- **Rich text.** Log activity has a small editor: bold, italic, underline, bulleted and numbered lists, and links (Ctrl+B, Ctrl+I, Ctrl+U, Ctrl+K). Pasted formatting is cleaned to those basics. A plain text copy is kept beside the formatting for ICS forms, search and CSV.
- **Several names.** "With" on an activity takes as many people or organizations as you like: type a name and press Enter, or pick one from the list.

### Settings

- **You:** profile (name, usual ICS position, agency, call sign, phone, email) and preferences (units, whether the log starts with your name). Your name fills "You are" and the "Prepared by" lines. It is not a sign-in.
- **Agency-wide:** agency name and public-warning sender details, the home city, county, state and NWS office that new incidents start with, and the Operational Period length and shift change. Saved on this device until accounts exist, then shared across the agency and set by an administrator.

### Accounts and agencies

Sign-in is by invite only. The developer creates agencies in the Developer console (`admin.html`) and invites each agency's first admin; agency admins invite their own people. An invite is a single-use link that expires in 7 days, handed out as a copied link or an unsent email file (`.eml`) the inviter opens and sends from their own email program; the Toolkit sends no email. The invite page (`accept.html`) creates the account through the `accept-invite` edge function, so public sign-up stays off. Only a hash of each link is stored. People can belong to more than one agency. Suspending an agency locks its members out at the database. The developer can see and change every agency's data, only after a two-step (authenticator app) sign-in, and every developer change and every agency the developer opens is written to that agency's audit log. `EMT_REQUIRE_LOGIN` in `js/authgate.js` turns the sign-in requirement on for every page. Server changes: `supabase/migrations/0008_bulletins.sql`, `0009_accounts.sql`, and `supabase/functions/accept-invite/`. MFA lockout escape (SQL editor): `delete from auth.mfa_factors where user_id = '<id>';`

### Wildland Fire

`wildland/` is an unmodified copy of the WFMS app (anchor-point repo; the commit is in `wildland/VERSION`). It runs at the same address as the toolkit, so its saved data sits in the same browser storage and is included in the toolkit backup. Refresh the copy with `tools/sync-wfms.sh` (expects `../anchor-point`). Data saved at the old Vercel address does not move by itself: export a backup there and import it in Wildland Fire here.

### Data and accounts

There is no login yet. Everything is saved in the browser (localStorage) on one device, and nothing is uploaded. **Download backup** (Settings, Data and backup) saves every incident, report, log entry, check-in, assignment, facility, scenario and Wildland Fire record in one JSON file; **Restore backup** merges it back, keeping whichever copy of each record was edited last.

`js/store.js` is the shared data layer. Each record carries the fields a hosted, per-agency database will need, so the move to accounts (Supabase is the plan) does not mean re-entering anything:

| Field | Now | Later |
|---|---|---|
| `id` | UUID made on this device | kept as the primary key |
| `agencyId` | `null` | set to the owning agency on first upload |
| `createdAt`, `updatedAt` | ISO time | conflict resolution (newer wins) |
| `deletedAt` | soft delete (tombstone) | passes deletes on during sync |
| `exercise` | true for training incidents and their reports | kept; exercise data must never read as real |
| `sharing` | `{ mode: 'agency', agencies: [] }` | which other agencies may see the record |

"Entered by" is a typed name or call sign. It is not an identity, and nothing in the app pretends to be a login, role or audit log.

### Incident log and ICS forms (`ops.html`)

Nobody fills in an ICS form. People work in a running log and the forms are built from it.

- **Log.** A chat-style feed. `@name` sends a real message (see Messages); "Message (record)" files one sent on paper or by phone. Post an update, an action taken, a decision, a message (start with `@name` to address someone) or radio traffic (from/to call signs, channel). Star key events. Late entries take their own time. Entries are never erased: Strike crosses one out with a reason (the paper-log practice), and edits are shown as edited. Field reports appear in the feed as they arrive.
- **Layout.** Drag the line between the log and the panel to resize them. Drag it to either edge to collapse that side to a rail; click the rail's caret to open it again. Double-click the line to reset. Arrow keys move it when it has focus. The layout is remembered on this device.
- **Log views.** Filter the log to one Operational Period, the current one, or all. **By section** shows a column each for Command, Operations, Planning, Logistics, Finance/Admin, Intelligence/Investigations, field reports and unassigned entries. An entry goes to its author's section from their seat on that Operational Period's org chart (so someone who moves from Operations to Logistics is filed under each in turn); resource request steps go to Logistics, assignment steps to Operations, Planning P meeting entries to Planning. Hide or show sections with the chips (in either view) or a column's ✕.
- **Org.** The EOC organization for each Operational Period: policy group (in Texas the county judge or mayor is the emergency management director, Gov. Code §418.1015), EOC director, command staff, agency representatives and ESF desks, the Operations, Planning, Logistics and Finance/Administration sections, Intelligence/Investigations when activated, and the field incident commanders the EOC supports. Sections can hold groups and teams (Fire Suppression, Shelter Team) with a supervisor and members. **Plan OP n** sets up the next period ahead of time, copied from this one, so you can name who is coming on; starting the next period then brings the planned one forward. It carries forward to the next period for review and builds the ICS 207 chart and 203.
- **Messaging by seat.** In Messages, pick the incident and Operational Period, then address people by name, position or group. Positions and groups follow that period's org chart when the message is read: whoever holds the seat gets it, including someone assigned to a planned period who has not come on yet, and the message is waiting in their inbox. The names it reached at send time are kept with the message.

## Keeping hazard data current

The app has no server, so nothing is pushed to it: the Hazard Awareness and Situational Awareness pages ask each source on its own schedule while they are open.

| How often | Sources |
|---|---|
| Every minute | NWS alerts (warnings, watches, advisories), SPC watches |
| Every 2 to 5 minutes | SPC mesoscale discussions and radar (2), storm reports (3), earthquakes and internet outages (5) |
| Every 15 minutes | SPC convective and fire weather outlooks, river gauges, NHC tropical, FAA TFRs |
| Every 30 minutes | Volcano alerts |

A source that fails is tried again a minute later. Changing the area fetches everything at once. The schedule is in `js/alertwatch.js` (`TIERS`).

**New warning alarm.** When an NWS watch or warning for the area is new, or an existing one is upgraded (a higher level, or a damage threat added: considerable, destructive, catastrophic, a Tornado Emergency), the page sounds a tone, shows a banner across the top and marks the browser tab. A warning repeats its tone every 20 seconds until someone presses **Acknowledge**; a watch chimes once. Follow-up statements at the same level, advisories and the alerts already in effect when the page opens do not alarm, and reloading does not sound it again. **Sound on/off** is remembered on the device; **Desktop alerts** adds a system notification that shows over other windows. Browsers only allow sound after someone has clicked on the page, so the banner says so until then.

**On every page.** The alarm also runs on every other page of the toolkit (Resource Requests, Road Closures, the Incident Log and the rest), checking NWS alerts for the watch area once a minute, so someone working elsewhere still hears a new warning. Every open tab shows the banner; only one plays the sound (the first one someone has clicked in), and acknowledging in any tab clears it in all of them. If the watch area is "my location", only the two hazard pages alarm, so other pages never ask for the device's location. Sound on/off is on the Hazard Awareness and Situational Awareness pages.

**Last checked.** The line under the board says when NWS alerts were last checked. It turns red if the check failed or is more than 3 minutes old, and says not to read that as no warnings.

Limits: the page must be open. A background tab keeps checking, but browsers slow it to about once a minute, and a closed browser or a sleeping computer checks nothing. Use a dedicated EOC display, and keep NOAA Weather Radio, wireless emergency alerts and your warning point as the primary warning path. Instant push would need a small always-on service (for example the NOAA Weather Wire Service Open Interface feeding the app); that is not built.

## EOC status and situational awareness

**EOC status** uses the Texas State Operations Center readiness levels, so the county EOC and the SOC speak the same words: **Level IV, Normal Conditions**; **Level III, Increased Readiness**; **Level II, Escalated Response**; **Level I, Emergency Conditions** (names as TDEM situation reports use them). The SOC's own level, set at the Governor's direction, can be noted beside the local one, since the two can differ. What each level means is the agency's plan: Settings, Agency, EOC readiness levels holds the agency's wording. The starting wording for IV to II follows older Texas SOC briefing material; TDEM publishes no current definitions and Level I has none to quote, so confirm all four against the plan. Status records saved under the earlier three-level scale read as Level III (partial) and Level I (full). The EOC Director sets it on Situational Awareness (**Change status**): their name and position, or the Director it is set for, and a note. Each change is a key decision on every open incident's log and shows at once in the header of every page, on the Policy Room, the home page and the dashboards. An exercise can set its own status, shown as EXERCISE beside the real one, which it never changes. There is no sign-in, so the name is recorded, not checked.

**The watch area** is a jurisdiction, not a pin: a **city** (its city limits), a **county** or the **state**, from Census TIGERweb boundaries, or **my location** (this device, with a radius, and its county). The agency default is in Settings, Agency; each person can use it or pick their own (Settings, Preferences, or Change on the page). A polygon warning counts when it touches any part of the area; a zone or county-wide alert counts when it names a county the area sits in (the NWS SAME and county UGC codes). SPC outlooks, watches, mesoscale discussions, storm reports and tropical cones count when any part touches the area. Hazard Awareness and Situational Awareness both use it.

**Buffers and several places.** A city, county or place can carry a **buffer** of 0 miles or more: 0 watches the city limits, the county line or the point itself (a warning has to cover it); 10 adds everything within 10 miles. The buffer is a real outline (rounded at the corners, holes kept), drawn on the map and used for matching, so what you see is what is watched; with a buffer, county-wide alerts count for every county it reaches, across state lines. **Several places** watches a list of cities, counties and places, each with its own buffer, and nothing in between: a university with campuses in three cities, a hospital system, a school district, a utility with plants in two counties. A hazard counts when it reaches any of them, and each alert, and the alarm, says which place it reaches; earthquakes are measured to the nearest place and river gauges are gathered around each one. The agency default can be several places (Settings, Agency), and anyone can set their own.

**The Operational Period** for situational awareness is 24 hours from a daily start time (07:00 unless changed) at Level IV. At Level III it follows the active incident's current Operational Period if there is one, else the 24 hours. At Levels II and I it follows the active incident's Operational Period, or the agency's period length from the same start time. All are in Settings, Agency.

**Above normal** is decided by an attention rank (0 to 4) that sorts the list and colors the stripe; it has no words of its own, so nothing reads "High" or "Elevated" unless SPC or NWS said it. Badges carry the source's words: "Slight Risk (2 of 5)", "10% tornado, CIG 1", "Tornado Warning", "Critical", "Moderate flooding forecast", or a record's status ("Closed", "Down", "Ordered"). An SPC Slight Risk or higher today, any watch or warning, a mesoscale discussion, a gauge at minor flooding, or a road closure is above normal; a Marginal Risk, a Day 3 risk or an advisory sits under "Also watching". A view that watches severe weather watches all four SPC hazards. The dashboards list only hazards that are actually present; quiet ones are left off, and when one product drives several severe hazards (a Tornado Watch covering storms, wind and hail) they show as one item. An ESF view names hazards outside it only when they are above normal. Each ESF view starts from defaults (ESF 2 sees communications systems, internet outages, and tropical and winter storms, not severe storms or fire weather; ESF 5 and ESF 15 see everything) and can be changed on the page, saved on that device.

**Where it shows:** the first card on Prepare (wide, with the status and the current list), a dashboard card for every ESF and position in the EOC view, the Policy Room banner, and the header chip on every page. Activating the EOC on the Incident page sets it too. An exercise status shows beside the real one in the header chip ("EX I"), never in its place.

**Header menu:** the tool switcher has a search box (press `/` anywhere outside a field; Enter opens the first match) and groups for where you are: Office; then, when an incident is open, "Incident: NAME" with its ICS tools; EOC, Joint Information Center and MAC Group only while each is active for it (the Policy Room only with the Policy Group convened); then All tools. A chip beside the EOC status shows the current incident and what is active ("Flood · EOC II · JIC") and opens its Incident page.

## Policy room dashboard

`policy.html` is built for a TV in the policy room, so elected officials can see the situation while they decide. It refreshes itself as the EOC works. **TV mode** goes full screen with larger type.

- **EOC status** across the top with the Texas SOC level and the Director's note, and what is above normal this Operational Period (from the last situational awareness check). Larger in TV mode.
- **Header:** incident, type and county, day of the incident, the current Operational Period and time left, and the clock.
- **Key numbers:** resources on the incident (and the change since this Operational Period began), people working in the EOC, field reports (and how many are damage), open resource requests (urgent ones flagged), state and federal requests (arrived and pending), open assignments.
- **Map** of located field reports by type.
- **Resources by Operational Period:** a stacked bar per Operational Period by category (fire, EMS, search and rescue, law enforcement, aircraft, public works and equipment, other), with a plain sentence on the latest change, such as "Operational Period 3 against 2: up 1 overall. Fire −1, Law enforcement +1." A resource counts in every Operational Period it was on the incident. Table view for exact numbers.
- **Outside help:** every request that went to mutual aid, the region, the state (STAR), federal or EMAC, or is being escalated, with when it was asked for, approved by the EOC, sent to the source, en route and arrived, and the STAR or mission number.
- **Objectives** for the current Operational Period and the latest **key events and decisions**.

## Planning P

`planning.html` walks the EOC through the planning cycle for an incident, drawn as the P. Meetings during Operational Period N plan Operational Period N+1, and the cycle ends with the briefing at the start of N+1.

- **Schedule.** Each Operational Period gets its meetings automatically from its start and end: objectives meeting, command and general staff meeting, tactics meeting, planning meeting and the Operational Period briefing, with the work periods between them (preparing for tactics, preparing for planning, IAP preparation and approval). The first Operational Period also gets the initial response leg: notifications, initial assessment, policy group briefing, the ICS 201 incident briefing and the initial EOC command meeting. Times follow the Operational Period if it changes, until you set a meeting's time yourself.
- **Each meeting** has its chair, who attends (taken from the org chart, with unstaffed seats shown), a standard agenda with who presents each item, a place, notes and decisions. Decisions go to the incident log.
- **Notify attendees** sends the time, place and agenda through Messages, addressed by position, so whoever holds the seat gets it. The briefing goes to everyone coming on in the next Operational Period.
- **Step extras:** the objectives meeting edits the next Operational Period's objectives (it can set that period up); the tactics and preparation steps show open assignments and resource requests; IAP preparation shows each IAP form's status and records the EOC director's approval, which then appears on the ICS 202.
- **Print** an agenda with attendance and minutes, or every agenda in the cycle, and download the meetings as a calendar file (.ics) for Outlook, Google or Apple calendars.

The names follow the FEMA planning process, with the EOC director and policy group in the incident commander's and agency administrator's places.

## Incident types and the ESF workflow

An incident's **type** (Hazmat, Wildland fire, Tornado, Flood and so on) decides which ESFs lead and the first steps: what to learn first, and what it feeds. The steps show as a strip on the Incident Log and on Evacuation & Shelter; each links to its tool, done steps are ticked from the incident's own records, and the next one is lit. A new incident can open its first step straight away (**Create and open Hazmat Plume →**).

Hazmat, for example: size up the release (Hazmat Plume, ESF 10) → decide protective actions (ESF 13) → evacuation routes and shelters (ESF 6) → warn the public (ESF 15) → get the resources (Staging, ESF 7) → plan the next Operational Period (ESF 5). Wildland fire, flood and hurricane follow the same path from a different first step; tornado and earthquake start with damage and search and rescue. The playbooks are in `js/esf.js`.

## Evacuation & Shelter

Works from **protective action areas**, whatever made them, so the same steps serve a chemical release, a wildfire or a flood:

- **Areas** come from a research tool (Hazmat Plume: *Evacuate this area →* saves the chosen threat zone, e.g. AEGL-2, as an area on the incident), from a GeoJSON file (a fire perimeter or flood outline), or are drawn on the map. Each is Evacuate, Shelter in place, or Advisory (be ready).
- **Order and lift**: an area starts as proposed. Ordering and lifting are decisions on the incident log with your name and the time; a lift can carry a note.
- **Routes and shelters** downloads the roads around the area (OpenStreetMap), routes every road inside it to the nearest road outside, groups the ends into exits (traffic control points) with each one's share of the area, and fills the nearest shelters with room, from the Facilities library. STEAR registrants inside the area are counted and sent to accessible shelters first; their names are never shown. The plan is saved on the area.
- **Warn the public** drafts WEA 90 and 360, Spanish, a full EAS / press message and a social post from the area, its plan and the incident type, checked against warning research as you edit, with a CAP 1.2 file for your IPAWS software (status Exercise by default). **Mark as sent** with the channels used puts it on the log.

## Map layers and boundaries

Every working map (Hazard Awareness, Road Closures, Evacuation & Shelter, Field Reports, the Policy Room) has a **Layers** control that turns groups of layers on and off, so a busy map stays readable. Choices are remembered per page on this device. On Field Reports the switches sit in the existing layer box.

**Boundaries** for Texas come from the Census Bureau's TIGERweb service: the state line, all 254 county lines (labeled from zoom 6.5) and the limits of 1,230 incorporated cities (labeled from zoom 9; click one on Hazard Awareness for its name). Each is downloaded the first time it is turned on and kept for the session. On Hazard Awareness, picking a hazard switches to that hazard's layers and leaves your boundary choices alone. Census boundaries are for awareness, not legal descriptions: annexations can lag the Census update by a year or more.

**Transportation** covers more than roads. On Road Closures and Situational Awareness (on by default in the ESF 1 view) the Layers control adds:

- **FAA flight restrictions (TFRs)** from tfr.faa.gov, copied every 15 minutes by a GitHub Action (`.github/workflows/tfr.yml`) to the `tfr-data` branch because the FAA site does not let web pages on other sites read it directly. The panel shows the time of the copy and warns when it is more than an hour old. every current Temporary Flight Restriction (hazards, security, VIP, stadium and UAS events, space operations), drawn from the FAA's own shapes and labeled by NOTAM number, with the CFR section each type falls under. Click one for its text. A few TFRs have no published shape; the panel counts how many are in effect and how many are mapped. A new TFR over your area is an item on the ESF 1 and ESF 4 dashboards; a standing one (longer than 30 days, usually security airspace) is listed for awareness only. Always confirm with the FAA before relying on it for flight decisions: this is a display of the FAA's feed, not a NOTAM briefing.
- **Airports and heliports** (public and private use) from the FAA data in the BTS National Transportation Atlas (NTAD).
- **Railroads** (Class I and the national rail network, with owner and trackage rights) and **Amtrak routes**, from NTAD.
- **Walking and biking paths** (trails, sidewalks mapped as footways, bike lanes and paths) from OpenStreetMap, at street zoom.

Airports and railroads load for the map view and reload as you pan. Special use airspace (restricted, prohibited and military operations areas) and the Class B, C and D airspace are not on the map yet.

## Operational Period times

The OP chip in the Incident Log opens every Operational Period's start and end for editing. Periods stay back to back: moving an end moves the next start. **Shift change** ends the current Operational Period at a set time (Midnight, 07:00, 19:00 and others are one click) and runs every later period the same length. That length is kept on the incident for periods added later.

## Check-in and staging

Check-in follows deployment practice: it only puts a resource on the incident and says where it goes next. No assignment is given at check-in.

- **Check in** on the Incident Log (People, Unit / team): unit, kind and type, leader, people, agency, where it came from, and **Send to**: a staging area, lodging, the incident base, or straight to an assignment.
- **Typing check (optional).** Pick a checklist and confirm the unit meets the type it was ordered as. Enter the numbers (tank, pump, hose, personnel, hand tools) and mark each item ✓ or ✗. It says Meets, Below (with what is short) or not finished, and if the numbers meet a lower type, which one. A note records who accepted it as is. Built-in lists:
  - **NIMS / NWCG**: engines Type 1 to 7 and water tenders (support Types 1 to 3, tactical Types 1 and 2), from the NWCG typing NIMS uses for fire apparatus.
  - **TIFMAS**: structure engine (Type 1) and wildland engines (Types 3 and 6), with TIFMAS staffing rules and the engine stocking levels posted for deployments.
  - **Deployment readiness** (crew manifest, PPE, radios, vehicle, self-sufficiency) can be added to any list.
  - **Your agency's lists** (Settings, Typing checklists): turn built-in lists off and write your own, one item per line (`Tank >= 500` asks for a number).
  The built-in minimums were written from those sources, not copied from an official file. Confirm them against the current NWCG PMS 200 tables, FEMA RTLT and the TIFMAS Business and Mobilization Procedures.
- **Operations asks staging.** On Assign, "Ask staging for" (how many, kind and type) sends the assignment to staging instead of naming units.
- **The Staging board** (`staging.html`) shows every resource as Available, Assigned, Out of service, or at Lodging or base, by staging area, with the typing result on each card. The Staging Area Manager:
  - sends available units to what Operations asked for (matching units first);
  - asks the EOC for what staging cannot fill, which becomes a resource request delivered back to staging;
  - moves units between areas, lodging and base, puts them out of service and back, and releases them.
  Every step is written to the incident log. Units that arrive on a resource request land in staging as available.
- **Trends**: the board ends with resources by category for each Operational Period, the change from the one before, and how fast staging filled requests. The Policy Room has the charts.

## Resource requests

`resources.html` keeps the EOC's requests for outside resources, per incident, on a board: Requested, Approved, Ordered and en route, Arrived, and (under All) Released and cancelled. Urgent requests sort first and anything past its needed-by time is flagged.

- **Request**: quantity, what, type or size, priority (Urgent, Routine, Low, as on the 213RR), needed by, details, what it is for, where to deliver or report, substitutes, who asked and for which agency, a point of contact and phone, and a cost estimate.
- **Approve**: the section chief who needs it, or the EOC director.
- **Order**: Logistics picks the source. It suggests local first, then mutual aid, then the region, then the state. A state request is a STAR (State of Texas Assistance Request) to TDEM, normally through the TDEM district coordinator; federal and EMAC resources come through the state. The order number field becomes the STAR, EMAC or mission number to match. **Unable to fill** records the source that could not, and puts the request back to Logistics with the next one to try.
- **Arrived**: name each unit or person as they check in. They go on the incident roster at the delivery location as resources linked to the request, with the source as their origin, ready to assign from the Incident Log; the board shows what each is doing. Several arrivals can fill one request.
- **Release**: checks the units out and closes the request, with a warning if any is still on an open assignment.

Every step is written to the incident log and credited to "You are". Each request prints as an ICS 213RR, the board downloads as CSV, and requests are in the backup with everything else. The 213RR is also on the Incident Log's ICS forms tab.
- **People.** Check in people (name, ICS position, agency, call sign, contact) and units or teams (type, leader, number of people, assignment), with where they came from: local, mutual aid, regional, state, federal, another state (EMAC) or a volunteer organization. "You are" says who is typing; it is a name, not a login.
- **Assign.** Pick open needs from field reports, say what needs doing and where (division or group), and tick who goes: each unit shows whether it is available or already on an assignment. Move it along with one button: en route, on scene, complete. Each step is written to the log under your name, and completing it resolves the field-report need. The Field reports needs list shows the assignment status, or an Assign link.
- **Plan.** Plain-language boxes per Operational Period: objectives, command emphasis, situation, weather, safety message, medical procedures, status numbers. Starting the next period carries the plan forward for review.
- **Radio.** Channel list with national interoperability presets (verify against your state plan).
- **ICS forms.** Pick an Operational Period, the whole incident or a custom time range, and open any form ready to print or save as PDF. Each form shows whether the record already holds enough for it.

| Form | Built from |
|---|---|
| 201 Incident Briefing | report sketch, situation, objectives, actions and decisions, roster, units |
| 202 Incident Objectives | Plan tab |
| 203 Organization Assignment List | check-in positions |
| 204 Assignment List | Assign tab: one page per division or group with its supervisor, units, work, special instructions and channel |
| 207 Incident Organization Chart | Org tab |
| 205 / 205A | Radio tab; roster contacts and call signs |
| 206 Medical Plan | nearby hospitals from the facilities library, ambulance units, medical procedures |
| 208 Safety Message | Plan tab |
| 209 Incident Status Summary | field-report totals (people, damaged and destroyed structures), key events, status numbers |
| 211 Check-In List | check-ins |
| 213 General Message | each message in Messages and the next reply from someone else; recorded paper or phone messages |
| 213RR Resource Request | one page per request on Resource Requests: order, delivery, requester and approval, then the logistics block (source, STAR or order number, supplier) as it is ordered, and what arrived |
| 214 Activity Log | one per person: their posts and activities, messages sent, field reports entered, check-in and check-out. Day-to-day 214s come from My activity |
| 309 Communications Log | radio entries |

Layouts follow the FEMA ICS forms booklet. They are printable pages, not the FEMA fillable PDFs; signatures stay on paper.

### Field reports

- Quick entry: report type (NWS storm-report categories plus life-safety, utilities and access), location by address, coordinates (decimal or DMS), **USNG/MGRS**, map click, right-click or long-press, or device GPS. Magnitude for hail, gusts, flood depth and rain; FEMA PDA damage level for structures; injured, trapped and fatalities; source (911, fire/EMS, law enforcement, ARES/RACES, SKYWARN, damage team, public, social media) with unit or call sign; observed time with one-tap "minutes ago" buttons. Ctrl+Enter saves, and the source stays set for the next report (useful when logging a radio net).
- Possible duplicates (same kind of report within about 1,000 ft and 30 minutes) are flagged while typing; nothing is merged automatically.
- Map: icons by type, white ring when confirmed, red ring for life safety, older reports fade. Density heat map. **Damage areas** are outlines around clusters of three or more damage reports within about a mile. An **estimated track** is drawn through an elongated cluster (principal axis of the reports), with length, width and, when the report times show it, direction and forward speed. These are labelled as estimates: the NWS damage survey sets the official track.
- Time slider with play and a window (last 30 min to 6 h) to watch reports come in.
- Log with search and filters, a Needs list (open life-safety and hazard items, oldest first) and Trends (counts, people, structures by damage level, timeline chart by type, areas and tracks, counts by type and source).
- Exercise incidents carry a banner and stamp EXERCISE on every report and export.
- Exports: situation summary (print/PDF, with map), ICS-213 general message (editable before printing), LSR-style text for the NWS office, CSV (with USNG), GeoJSON (reports, areas, tracks), KML, PNG. Import: CAD or spreadsheet CSV (types guessed from call type, addresses looked up at one per second), GeoJSON points, or a toolkit backup.
- Critical facilities saved in PlumeScope show as a layer.

---

# PlumeScope

A browser-based hazardous-materials release modeller and response reference — built as a modern successor to the workflow of NOAA/EPA ALOHA, with live weather, terrain, buildings, and maritime/DOT references.

![threat zones](docs/screenshot.png)

## Run it

No build step. Any static web server works.

```bash
node server.js          # then open http://localhost:8080
```

or `python3 -m http.server 8080`. To host it, copy the folder (minus `node_modules/`) to GitHub Pages, Netlify, an S3 bucket, or an intranet server. Everything runs in the browser; there is no backend.

Run the physics test suite with `node test/model.test.mjs` and the field-report checks with `node test/field.test.mjs`.

## What it does

**Site & time** — search an address or place, paste coordinates (decimal or DMS), use your device location, or drop/drag a pin. Model “now”, or a specific date and time (in the site's own time zone — looked up automatically — your device's zone, or UTC) for incident reconstruction or planning. The sun's position, sunrise and sunset are shown for that time and drive the day/night stability class and the ERG day/night choice.

**Atmosphere** — hourly weather for the site and time loads automatically (Open-Meteo), with the nearest NWS station available instead:
- *Open-Meteo* best-match NWP forecast (live and next 48 h), the forecast archive (last ~3 months) or ERA5 reanalysis (older dates) — wind, temperature, humidity, cloud, boundary-layer height;
- *NWS* nearest ASOS/AWOS station observation (US; ~7 days of history).

Stability class is computed (Pasquill–Turner) from wind, solar altitude and cloud, with manual override. A **forecast timeline** re-runs the model hour by hour and can be animated, so you can see how the threat zone swings with the wind.

**Chemical** — a curated starter library (TIH gases, LPG/LNG, common solvents and fuels, AN), PubChem lookup for anything else, or a custom definition. Each card shows DOT and IMDG class, EmS, ERG guide, TIH flag, AEGLs, IDLH, RMP endpoint and conversion factors.

**Source** — pick a standard container: rail tank cars (DOT-105/111/112/113/117), highway cargo tanks (MC-331, MC-338, DOT-406/407/412, tube and vacuum trailers), IMDG portable tanks (T11/T50/T75), IBCs, drums, ton containers, industrial/medical/propane/acetylene cylinders, and fixed storage. Then choose the breach size and location (bottom liquid, mid-side or top vapour space). Exact dimensions remain editable. Also: direct release (continuous or instantaneous), evaporating puddle, or a mass explosion (TNT equivalence). Container dimensions are nominal; cylinder data follow the Nippon Sanso dimension charts.

**Hazards** — toxic cloud, flammable area (flash fire), vapour-cloud explosion, pool fire, jet fire, BLEVE fireball, mass explosion. Levels of concern: AEGL, RMP endpoint, IDLH or custom; % LEL; kW/m²; psi.

**Results**: the map legend describes every active layer (zones, uncertainty band, volume, ERG overlay). Map rotate/tilt buttons sit under the zoom control (or right-drag / Ctrl-drag). Glowing concentration field draped on the map; threat-zone contours with distance and area; wind-direction uncertainty envelope; 3-D terrain and terraced plume volume; source strength; burn-lethality probit distances; blast overpressure. **Threat at point** gives outdoor and indoor concentration-time curves, arrival time and dose at any location you click. A hover readout shows concentration or heat flux under the cursor.

**Reference library** — per-chemical deep links (CAMEO, NIOSH NPG, PubChem, AEGL, ERG via Transport Canada's web ERG, eCFR, ECHA), ERG guide index, hazard classes, IMDG segregation terms and EmS fire schedules, and links into 49 CFR 171–177, IMDG/EmS/MFAG, IBC/IGC/IMSBC, 46 CFR, RMP, PSM, HAZWOPER, NFPA 921 and CSB.

**ERG overlay** — built-in ERG 2024 Table 1 (all TIH and water-reactive entries), Table 2 (gases produced when water-reactive materials are spilled in water) and Table 3 (six common TIH gases by container and wind speed). The overlay looks up the selected chemical's UN number, picks small or large spill from the container size, day or night from the sun, and the Table 3 container and wind band from the scenario, then draws the initial-isolation circle and downwind protective-action square. The Reference library has a searchable Table 1. Data are taken from Transport Canada's web ERG by `tools/build_erg_tables.py`; re-run it when a new edition is published.

**Compare models**: in the Results panel, one click runs the Gaussian (passive) and Britter-McQuaid (dense gas) models for the same release even when the criteria would pick only one, plus weather what-ifs (stability one class more and less stable, bounded A to F; wind 30% stronger and lighter; wind direction +20° and -20°; and the next 6 forecast hours when the timeline is loaded). The ERG 2024 protective action area is added as a fixed reference when the chemical has one. Outside results can be imported as KML, KMZ (HYSPLIT from NOAA READY or NWS, ALOHA threat-zone KML) or GeoJSON, each with its own label, source, issue time typed by the user, colour and level; they are drawn as supplied and never treated as PlumeScope results. Shapefiles must be converted to GeoJSON first. Members can be switched on and off; the planning area is the union outline of the members that are on at the chosen level (rasterised onto a common grid and contoured), shaded by how many members cover each cell, with a table of downwind distance and area per member per level. The table goes into the printed report and exports as CSV; members and the planning area go into the GeoJSON and KML exports. A link to NOAA READY HYSPLIT is given with the coordinates and release time to copy (PlumeScope does not prefill or contact READY). The combined outline is a planning aid, not a prediction; models disagree most in light wind, stable night air and near buildings or terrain. KMZ files are unzipped with the vendored fflate library (MIT, `vendor/fflate.LICENSE`).

**Exports** — printable report (PDF via the browser) including the sun position and the ERG 2024 Table 1–3 distances, PNG map, GeoJSON, KML (Google Earth) and scenario JSON. Scenarios can be saved in the browser and reloaded.

**Critical facilities**: add schools, childcare, hospitals, nursing homes, fire/police/EMS stations, government and 911 centres, water and wastewater plants, power plants and substations, fuel sites, shelters and STEAR registrants. Click to add on the map, import CSV / GeoJSON / KML (e.g. HIFLD Open layers, county GIS, shelter lists, a STEAR export; type is guessed from the type or name columns), or pull them from OpenStreetMap within a chosen radius. Every run (and every ERG overlay) checks each facility against the modelled threat zones, the wind-shift band and the ERG isolation / protective-action areas, and lists the affected sites by severity with arrival time and peak outdoor and indoor concentration. Shelters inside a risk area are flagged “do not use”, and clear shelters crosswind or upwind are suggested. The list goes into the printed report and can be exported as CSV. Facilities are stored only in the browser; STEAR registrants' names are never shown on the map and are replaced by the address in reports and CSV exports.

**Evacuation routes** — from any affected facility (one click routes them all), a facility's popup, or any point on the map, to the nearest shelter that is clear of the hazard areas, the nearest safe area (a road at least 250 m clear of every hazard), or a destination you choose. Routing runs in the browser on OpenStreetMap roads (speed limits, one-way streets) downloaded around the release; each road's travel time is weighted by the hazard it passes through, so threat zones and ERG isolation areas are avoided whenever any alternative exists, the wind-shift band is strongly discouraged, and a start point inside a zone leaves by the least-exposed road. Each route lists distance, drive time, streets, where it ends relative to the wind, and any distance it spends in a hazard area, with a Google Maps link that follows it. Routes appear in the report and export as GeoJSON.

**Shelter-in-place or evacuate** — each facility route compares the plume's arrival time with the time needed to get out (a planning mobilisation time by facility type — e.g. schools 20 min, nursing homes 90 min, hospitals 120 min — plus the drive) and recommends sheltering in place or evacuating, flagging sites where indoor levels would still reach the highest threat level.

**Area evacuation & shelter plan**: routes every road inside the hazard areas to its nearest safe road at once, and shows the resulting evacuation corridors (line width = share of the area using them), the main exits as numbered traffic-control points, the longest drive to safety, and routes from the exits to each shelter. Shelters carry a capacity and accessible / functional-needs and pets flags; residents in the hazard area are estimated from building footprints (or entered), and the share seeking public shelter is assigned to shelters by route and capacity, STEAR registrants first to accessible shelters, with capacity-shortfall warnings.

**Public warning** — drafts a 90- and 360-character Wireless Emergency Alert (English and Spanish), a full EAS / radio / press / web message (English and Spanish) and a social-media post from the model run, following warning-message research (source, hazard and consequence, location, time, and specific guidance in plain language; START message order for WEA 360). A live checklist marks each element and the length limit as you edit. Exports a draft CAP 1.2 alert (IPAWS profile: SAME code, CMAM texts, expiry, alert polygon) for loading into your authorised alerting software.

## Where it goes beyond ALOHA

| | ALOHA 5.4 | PlumeScope |
|---|---|---|
| Ground roughness | one of three categories | spatial z₀ field from OSM buildings (plan-area fraction & height), land cover and water, averaged along the actual plume path |
| Terrain | flat | DEM-based terrain-following/horizontal plume blend; dense clouds blocked by rising ground |
| Plume path | straight line | optional terrain steering of dense and stable light-wind clouds (heuristic) |
| Weather | manual or a SAM station | NWP forecast, ERA5 reanalysis for past incidents, NWS stations, hourly timeline |
| Uncertainty | confidence lines | stability-dependent envelope + forecast-hour animation |
| Mapping | MARPLOT export | integrated 2-D/3-D map, satellite, GeoJSON/KML |
| Fire | thermal zones | adds Eisenberg burn-lethality distances |
| Maritime refs | — | IMDG class/EmS, segregation terms, IMO codes |

ALOHA's DEGADIS heavy-gas model is replaced by the Britter–McQuaid Workbook correlations — simpler, widely used for screening, and transparent. See **Methods** in the app for every equation, assumption and reference.

## Important caveats

- This is a screening tool. Its implementation has **not** been independently validated against field-trial datasets. For regulatory submissions or expert-witness work, corroborate with a validated model and document the comparison.
- The chemical library was compiled from standard references and is flagged where confidence is lower. **Verify every value used in a report against the primary source** (EPA AEGL tables, NIOSH NPG, 49 CFR 172.101, the IMDG Dangerous Goods List). NIOSH deep links are best-effort.
- Terrain steering is a heuristic, not a wind-field model.

## Data sources & terms of use

| Service | Use here | Terms to note |
|---|---|---|
| [Open-Meteo](https://open-meteo.com) | weather, ERA5 | Free API is for **non-commercial** use. For use within a commercial consultancy, buy an API plan and add the key to `js/weather.js`. |
| [api.weather.gov](https://www.weather.gov/documentation/services-web-api) | NWS observations | Public; no key. |
| [Nominatim](https://nominatim.org) | geocoding | Usage policy: ≤ 1 request/s, no bulk use. For heavy use, self-host or use a commercial geocoder. |
| [OpenFreeMap](https://openfreemap.org) | basemap, buildings, land cover | Free; attribution to OpenMapTiles & OpenStreetMap (ODbL). |
| [AWS Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) | DEM | Open data; attribution per the dataset. |
| Esri World Imagery | satellite basemap | Esri terms; attribution shown. |
| [PubChem](https://pubchem.ncbi.nlm.nih.gov) | chemical lookup | Public; ≤ 5 requests/s. |
| [IODA](https://ioda.inetintel.cc.gatech.edu) (Georgia Tech) | internet outage signals for Texas and providers | Public API, no key; research data, copyright Georgia Tech Research Corporation. Light use only. |
| [Census TIGERweb](https://tigerweb.geo.census.gov) | State, county and city boundaries: the map boundaries and the watch area | Public domain; no key. |
| [FAA TFR](https://tfr.faa.gov) | Temporary Flight Restrictions: list and shapes | Public; no key. Display only: pilots must get an official briefing. |
| [BTS NTAD](https://www.bts.gov/ntad) | Railroads, Amtrak routes, airports and heliports | Public domain; no key. |
| [Overpass API](https://wiki.openstreetmap.org/wiki/Overpass_API) | facilities and road network from OpenStreetMap | Public; light, on-demand use only. Data © OpenStreetMap contributors (ODbL). |

## Project layout

```
index.html            toolkit home: the briefing, recommended tasks, New incident, and the EOC view (?view=eoc)
tools.html            Tools index (js/tools.js, css/tools.css)
incident.html         Incident page: ICS tools and activations (js/incident.js, css/incident.css)
js/activation.js      EOC, Policy Group, JIC and MAC activations: activate, level, checklist, notify, deactivate, CSV; new incidents from the Office
js/nav.js             header menu groups by context, and page search
settings.html         profile, preferences, agency settings, data and backup
wildland.html         Wildland Fire inside the toolkit header
wildland/             vendored WFMS copy (tools/sync-wfms.sh refreshes it)
js/shell.js, css/shell.css  shared header: brand, tool switcher, Log activity, Messages, profile menu
js/messaging.js       messages, unread counts, who you are on this device; addressing by position and group per period
js/jobaids.js         ESF job aid content: a short top layer, "More detail" per section, and sources (ESF 1 done from FEMA, TxDOT and county plans)
js/jobaid.js          ESF job aid page (jobaid.html), with the agency's own leads and contacts
js/esf.js             ESFs, tools by ESF, incident-type playbooks and the workflow strip
js/areas.js           Protective action areas: save, order / lift, geometry, hazard field for routing
js/areawarn.js        Public warning drafts for an area, any hazard
js/evacuation.js      Evacuation & Shelter page (evacuation.html)
js/hazfeeds.js        Hazard feeds: NWS alerts and points, SPC convective and fire weather outlooks (with SPC's probability-to-category table), watches, MDs, storm reports, radar, NHC, USGS quakes and volcanoes, river gauges, and what each means for one point
js/hazards.js         Hazard Awareness page (hazards.html)
js/maplayers.js       Layers control for any map, and Texas state, county and city boundaries from Census TIGERweb
js/translayers.js     Transportation map layers: FAA TFRs, airports, railroads, Amtrak, walking and biking paths
js/alertwatch.js      Update schedule for the hazard feeds, the new or upgraded warning alarm, the NWS last-checked stamp
js/closures.js        Road closures: records, logging, road status text, CSV, automatic evacuation-route flag, blocking closed roads in routing
js/roadnet.js         Road network for closures: name suggestions, placing by intersection, the road under a click, automatic detour and sign locations
js/roads.js           Road Closures page (roads.html)
js/eocstatus.js       EOC status (Texas SOC readiness levels IV to I, agency wording, logged) and the situational awareness Operational Period
js/watcharea.js       The watch area: city, county, state, place, device location or several places, each with a buffer, from Census TIGERweb; which alerts reach it and which place
js/buffer.js          Buffer zones: the outline within N miles of a shape (distance field and marching squares); distance to a shape
js/areapick.js        Watch area picker (Settings, Hazard Awareness, Situational Awareness)
js/hazwatch.js        The hazards watched, EOC actions by level, the fetch for an area and the cut to one Operational Period
js/salib.js           Situational awareness rules: ESF views, toolkit items above normal, briefing text
js/sa.js              Situational Awareness page (sa.html)
js/pwlib.js           Public Works rules: PA categories and FEMA indicators, placards, debris totals, status text
js/publicworks.js     Public Works page (publicworks.html)
js/firelib.js         Firefighting rules: unit types and status by incident (exercise never real), tallies and coverage gaps, mutual aid steps and hours, burn ban, KBDI, water, status text
js/firefighting.js    Firefighting page (firefighting.html)
js/healthlib.js       Public Health and Medical rules: hospital status by incident, beds, stale reports, casualty counts and transports, facilities, power-dependent counts, actions, status text
js/health.js          Public Health & Medical page (health.html)
js/sarlib.js          Search and Rescue rules: priorities, waiting times, outcomes, PAR clocks, coverage, the FEMA search marking, totals, status text
js/sar.js             Search & Rescue page (sar.html)
js/hazmatlib.js       Oil and Hazmat rules: notifications that apply, reading limits, the outside-the-area flag, entry air clocks, decon totals, Tier II import and distance, status text
js/hazmat.js          Oil & Hazmat page (hazmat.html)
js/aglib.js           Agriculture rules: pets in care by tag, livestock head, site fill, tags, calls, damage totals and the 30% crop loss line, disease status, status text
js/ag.js              Agriculture & Animals page (ag.html)
js/energylib.js       Energy rules: outages by utility and over time, facility power and fuel levels, restoration order, generator fuel clock, fuel on hand, ERCOT grid, status text
js/energy.js          Energy page (energy.html)
js/pslib.js           Public safety rules: relief clocks, point levels, staffing against need, re-entry counts, curfew hours, incident counts, officers by shift, status text
js/safety.js          Public Safety page (safety.html)
js/bizlib.js          Business and infrastructure rules: business levels, essential services, latest lifeline per provider, offers and supply, economic impact and SBA counts, status text
js/business.js        Business & Infrastructure page (business.html)
js/eaflib.js          External affairs rules: officials briefed, overdue inquiries, outreach totals, calls by topic and rising, social totals, rumor hand-off, status text
js/affairs.js         External Affairs page (affairs.html)
js/sitreplib.js       Situation report rules: significant events, Community Lifelines, declarations and the seven-day limit, DSO worksheet, compiled report
js/sitrep.js          Situation Report page (sitrep.html)
js/packs.js           Template packs: plays and status board templates for Texas hazards
js/boardlib.js        Status boards, plays and the Control Room: rules (column editor, summaries, play plans, incident picture)
js/boards.js          Plays & Boards page (boards.html)
js/control.js         Control Room page (control.html)
js/cloud.js           Shared server client (Supabase): sign-in, agencies, select/insert/update, offline cache
js/invlib.js          Inventory rules: NWCG apparatus types and qualifications, availability, strike team fill, staffing, red cards
js/inventory.js       Resource Inventory page (inventory.html)
js/readinesslib.js    Readiness rules: qualification dates, required qualifications, shifts and minimum staffing gaps, hours, callouts and escalation, locations
js/readiness.js       Readiness & Callouts page (readiness.html)
js/equiplib.js        Equipment rules: checklist coverage and due dates, repairs and out of service, kits, warranty, supplies, scan codes, Code 128 labels
js/equipment.js       Equipment & Supplies page (equipment.html)
js/costlib.js         Cost recovery and grants rules: line amounts, Public Assistance totals and shares, requests brought in, grant status and warnings
js/costs.js           Costs & Grants page (costs.html)
js/dailylib.js        Daily operations rules: sign-in sheet, events, today's log, making an incident from a daily item
js/daily.js           Daily Operations page (daily.html)
js/aarlib.js          After-action rules: core capabilities and ratings, timeline from local records, corrective action due states, AAR/IP rows
js/aar.js             After-Action & Improvement page (aar.html)
js/planlib.js         Plan rules: review cycles and due states, versions, continuity readiness score and gaps
js/plans.js           Plans & Reviews page (plans.html)
js/hiralib.js         Hazard analysis rules: hazard list, scoring, relative risk, incident counts by hazard and year
js/hira.js            Hazard Analysis page, old (hira.html)
risk.html             Risk Management page (js/risk.js, css/risk.css)
js/risklib.js         Risk management rules: profiles, likelihood bands, impact scales, L x C regions, ALARP, treatment, hierarchy of controls, benefit-cost, findings, hira migration, NRI parsing, CSV
js/risk.js            Risk Management page (risk.html)
js/vollib.js          Volunteer rules: roster states, background check age, hours totals, donated value lines
js/volunteers.js      Volunteers & CERT page (volunteers.html)
js/partnerlib.js      Partner view rules: what a post may carry, request states, copying a request
js/partner.js         Partner View page (partner.html)
vendor/qrcode.js      QR code generator (qrcode-generator 1.4.4, MIT) for training check-in codes
js/agencies.js        Agencies & Sharing page (agencies.html)
js/jiclib.js          Joint Information Center rules: message kinds and limits, approvals tied to versions, exercise wrapping, media deadlines, rumors, briefings, status text
js/jic.js             Joint Information Center page (jic.html)
js/debrisest.js       Debris progress against the planning estimate
js/commslib.js        Communications rules: systems, status tally, PACE fallback, status text
js/comms.js           Communications page (comms.html)
js/netfeeds.js        Internet outage readings from IODA (Texas and providers) and the outage pages list
js/transport.js       Transportation page (transport.html): vehicles, pickup points, ride requests
js/tasks.js           Tasks: records, subtasks at any depth, hand-off notifications, search
js/taskboard.js       Task board page (tasks.html)
js/typing.js          Typing checklists: NWCG and TIFMAS minimums, agency lists, meets / below
js/checkin.js         The typing check on the check-in form
js/staginglib.js      Staging rules: status, moves, out of service, deploy, ask the EOC, outside resources en route and arrival, PAR checks
js/wfreadylib.js      Wildland readiness rules: plan category, checklist, county totals, request email, CSV, incident from today
js/wfcloud.js         Wildland readiness data: shared server (0010) or this device
js/wfready.js         Wildland Readiness page
js/checkinlib.js      Daily department check-in form rules (shared with the board)
js/wfcheckin.js       No-login daily department check-in page
js/staging.js         Staging board page (staging.html)
js/requests.js        resource requests: status flow, source ladder, arrival check-in, release, CSV, STAR tracking
js/resources.js       the Resource Requests page
js/planningp.js       Planning P steps, agendas, schedule, calendar file
js/planning.js        the Planning P page
js/analytics.js       resource categories per Operational Period, trends, outside help (used by the policy room)
js/policy.js          the policy room dashboard
js/when.js            Time display: local 24-hour time with the zone; UTC for storage
js/dtpick.js          Date and time fields: calendar button, 24-hour pickers, typed entry
js/richtext.js        Rich text editor and sanitizer (text kept beside html)
js/chips.js           Fields that hold several names as chips
js/periods.js         Operational Periods: plan the next, retime, line up on a shift change
messages.html, js/messages.js  Messages
activity.html, js/activity.js  My activity
js/eoc.js             EOC organization, ESFs, resource origins
js/phone.js           phone entry: country code, digits only, E.164
js/lists.js           type-or-pick lists (Texas counties, NWS offices, resource types)
js/settings.js, js/agency.js  settings pages; agency defaults and Operational Period rhythm
plume.html            PlumeScope UI shell
field.html            Field reports UI shell
css/app.css           shared styles (PlumeScope)
css/hub.css, field.css  home and Field reports styles
js/store.js           shared local data store (records shaped for agency accounts later)
js/hub.js             toolkit home: briefing, recommended tasks, waiting on you, pins, All tools panel, EOC view
js/homelib.js         home rules (roles, hazard state, briefing line, recommended tasks, pins); tested in test/home.test.mjs
js/toolindex.js       the one list of tools with areas, short lines and keywords; search and A to Z
js/toolsui.js         tool rows and pins shared by the home's All tools panel and tools.html
js/tools.js           Tools index page
js/burnbanlib.js      burn ban watch rules: meetings, posting deadlines (551.043), KBDI file, trend, projection, recommendation, agenda wording; tested in test/burnban.test.mjs
js/burnban.js         burn ban watch on this device: settings, KBDI and rain history, Declarations panel, home and Wildland Readiness lines
css/tools.css         Tools index and All tools panel styles
js/field.js           Field reports controller
js/fieldlib.js        report types, duplicates, damage areas, tracks, LSR/CSV/GeoJSON/KML
js/photos.js          Report photos: shrink, keep and read back in IndexedDB on this device
js/offline.js         Field Reports offline copy: registers sw.js, shows online or offline, turns it off
sw.js                 Service worker for Field Reports only: network first, the saved copy when offline
js/usng.js            US National Grid / MGRS conversion
ops.html, js/ops.js   Incident log
js/icsforms.js        ICS form layouts built from the log
js/main.js            app controller
js/mapview.js         basemap styles, terrain, result layers
js/weather.js         Open-Meteo, NWS, geocoding
js/terrain.js         DEM sampler (Terrarium tiles)
js/roughness.js       z₀ field from vector tiles
js/model/             source, dispersion, fire, explosion, contour, engine
js/chem/              chemical library, PubChem
js/refs.js            ERG / IMDG / CFR reference data
js/methods.js         methods & references text
js/export.js          report, PNG, GeoJSON, KML
js/facilities.js      critical facilities: categories, import, OSM, impact assessment
js/evac.js            evacuation routing, area plan, shelter allocation
js/warning.js         public warning messages, best-practice checks, CAP 1.2
vendor/               MapLibre GL JS 5, vector-tile, pbf (bundled, no CDN needed)
vendor/supabase.js    Supabase client (UMD build, bundled)
supabase/             Database migrations (tables, row level security, functions, agreement text) and the RLS test
test/model.test.mjs   physics checks
test/field.test.mjs   field-report analysis and USNG checks
test/ics.test.mjs     ICS form generation checks
test/phone.test.mjs   phone entry checks
test/risk.test.mjs    risk management rules: likelihood bands, worst impact, regions, ALARP, strategy, money, hira migration, NRI parsing, CSV
```

## Roadmap ideas

- Full 49 CFR 172.101 Hazardous Materials Table; ERG Table 2 (water-reactive gas produced)
- IMDG segregation-table checker for two UN numbers; stowage category lookup
- Shipboard scenarios: release into a hold or tank with ventilation, release from a vessel at a berth, evaporation and spreading on water
- Time-varying source (multi-step rates) and gas-pipeline rupture source
- Baker–Strehlow–Tang / TNO Multi-Energy blast with congestion classes
- Diagnostic wind field (e.g. WindNinja-style mass-consistent adjustment) for complex terrain and multiple met stations
- Ensemble runs over forecast members for probabilistic footprints. Partly done: **Compare models** runs deterministic what-ifs and the next 6 forecast hours from the single forecast loaded, and counts how many members cover each cell. That count is agreement, not probability; true ensemble members (for example GEFS) with weights are not used yet.
- Offline mode (cached tiles and data) for field use
