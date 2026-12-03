export const METHODS_HTML = `
<p>PlumeScope estimates the consequences of hazardous-material releases using established screening-level correlations of the same families used by ALOHA, EPA RMP*Comp and CCPS guidance. It is designed to be transparent: every result lists the assumptions applied, and this page sets out the methods and their limits.</p>

<h3>1 · Source strength</h3>
<ul>
<li><b>Direct release</b> — the user states a continuous rate and duration, or an instantaneous mass. Model horizon is 60 min.</li>
<li><b>Puddle (non-boiling)</b> — evaporation by the Mackay &amp; Matsugu (1973) mass-transfer correlation, <code>k = 0.0048·U<sup>7/9</sup>·D<sup>−1/9</sup>·Sc<sup>−2/3</sup></code>, with vapour pressure from Antoine constants (library liquids) or Clausius–Clapeyron anchored at the normal boiling point. Pool temperature is held at the liquid temperature (no evaporative-cooling energy balance), which is conservative for volatile liquids.</li>
<li><b>Puddle (boiling / cryogenic)</b> — transient conduction from a semi-infinite ground, <code>q = k·ΔT/√(π·α·t)</code>, averaged over the first 60 s; or a fixed 100 kW/m² over water.</li>
<li><b>Tank — gas</b> — isentropic choked/sub-sonic orifice flow (C<sub>d</sub> 0.61) with isothermal blow-down; dispersion uses the mean rate over the first 60 s.</li>
<li><b>Tank — liquid</b> — Bernoulli discharge with liquid head, feeding a pool that spreads to 0.5 cm depth unless a dike area is given.</li>
<li><b>Tank — liquefied gas</b> — Fauske &amp; Epstein (1988) equilibrium rate model for flashing two-phase flow, <code>G = h<sub>fg</sub>/v<sub>fg</sub>·√(1/(c<sub>p</sub>T))</code>, plus liquid head. Flash fraction <code>F = c<sub>p</sub>(T − T<sub>b</sub>)/h<sub>fg</sub></code>; airborne fraction 2F (flash + entrained aerosol, capped at 100 %); rain-out forms a boiling pool.</li>
</ul>

<h3>2 · Atmosphere</h3>
<ul>
<li>Weather: Open-Meteo (best-match NWP forecast, the recent forecast archive, or ERA5 reanalysis for dates older than ~3 months) or the nearest NWS ASOS/AWOS observation (US). All wind speeds are referenced to 10 m.</li>
<li>Stability: Pasquill–Gifford class from wind speed, computed solar altitude and cloud cover (Turner 1964). Where the classic table gives a mixed class (e.g. A–B), the more stable letter is used, which is conservative for ground-level releases.</li>
<li>Mixing height: model boundary-layer height where available, otherwise class defaults. Applied as a reflecting lid in the Gaussian model.</li>
<li>Wind profile: power law with EPA rural/urban exponents.</li>
</ul>

<h3>3 · Dispersion</h3>
<ul>
<li><b>Passive gas</b> — Gaussian plume with ground (and mixing-lid) reflection; Briggs (1973) open-country and urban σ<sub>y</sub>, σ<sub>z</sub>. Initial source size is represented by a virtual lateral source. <b>Finite-duration releases</b> use the Palazzi et al. (1982) along-wind correction; the peak concentration at distance x is <code>C<sub>ss</sub>·erf(u·T<sub>d</sub>/(2√2·σ<sub>x</sub>))</code> with σ<sub>x</sub> = σ<sub>y</sub>. Instantaneous releases use a Gaussian puff.</li>
<li><b>Dense gas</b> — selected automatically when the Richardson criterion exceeds 0.15 (continuous) or 0.2 (instantaneous), from the release density at its temperature (cold vapour from boiling pools is dense even for light molecules). Centreline concentrations follow the Britter &amp; McQuaid (1988) Workbook correlations, choosing continuous or instantaneous by <code>u·T<sub>d</sub>/x</code> (≥ 2.5 continuous, ≤ 0.6 instantaneous, otherwise the lower of the two). Plume half-width follows <code>L<sub>h</sub> = D/2 + 2L<sub>b</sub> + 2.5·L<sub>b</sub><sup>1/3</sup>x<sup>2/3</sup></code>. Beyond the last correlation curve the model hands over to a Gaussian plume from a matched virtual source.</li>
<li>Concentrations reported are <b>peak</b> (maximum over time) ground-level values at the receptor height, compared directly with the levels of concern, as in ALOHA.</li>
</ul>

<h3>4 · Terrain, buildings and land cover (beyond ALOHA)</h3>
<ul>
<li><b>Terrain</b> — elevations from the AWS Terrain Tiles DEM (≈ 10–40 m resolution depending on domain). For passive plumes the vertical profile blends a terrain-following plume with a horizontal plume (weight 1.0 for classes A–C, 0.75 for D, 0.5 for E–F, after the AERMOD concept), so ridges standing above a stable plume see lower ground-level concentrations. Dense clouds are attenuated on ground rising above the local path elevation.</li>
<li><b>Terrain steering (heuristic)</b> — the centreline is advected by the wind plus a downslope term: for dense gas proportional to the square of the densimetric velocity ratio <code>(√(g′h)/u)²</code>; for light-wind stable flow a weaker drainage term. This reproduces the qualitative tendency of heavy clouds and night-time plumes to follow valleys and channels. It is not a wind-field model and should be treated as indicative.</li>
<li><b>Surface roughness</b> — a spatial z₀ field is built from OpenStreetMap-derived vector tiles: building plan-area fraction λ<sub>p</sub> and mean height H (z₀ ≈ H·min(0.12, 0.6λ<sub>p</sub>), Grimmond &amp; Oke 1999 rule of thumb), land cover (forest 1.0 m, grass 0.03 m, …, Wieringa 1993) and water (0.0002 m). Dispersion coefficients are blended geometrically between the Briggs open-country and urban curves using the roughness averaged along the actual plume path, so a plume that crosses from open country into a town disperses accordingly.</li>
<li>Explicit building wakes and street-canyon channelling are not modelled; near-field (&lt; 100 m) results in built-up areas are indicative only.</li>
</ul>

<h3>5 · Indoor exposure</h3>
<p>Single-zone infiltration model, <code>dC<sub>in</sub>/dt = ACH·(C<sub>out</sub> − C<sub>in</sub>)</code>, driven by the outdoor time history at the selected point (Palazzi finite-duration form). Typical air-change rates: tight modern building 0.2–0.5 /h; average house 0.5–1 /h; leaky or open building &gt; 2 /h.</p>

<h3>6 · Fires</h3>
<ul>
<li><b>Pool fire</b> — burning rate from Babrauskas (1983) where tabulated, otherwise Burgess <code>m″ = 10⁻³·ΔH<sub>c</sub>/ΔH<sub>v</sub>*</code> with the diameter correction <code>1 − e<sup>−kβD</sup></code>; flame height from Thomas (1963); surface emissive power from Mudan &amp; Croce (1988) smoky-flame correlation (fixed 220 kW/m² for LNG); vertical-cylinder view factor (Mudan 1984); atmospheric transmissivity from Pietersen &amp; Huerta (1985) using humidity.</li>
<li><b>Jet fire</b> — point source at mid-flame; API 521 flame length <code>L = 0.00326·Q<sup>0.478</sup></code>; radiant fraction from Chamberlain (1987) using the sonic exit velocity.</li>
<li><b>BLEVE fireball</b> — CCPS (2010): <code>D = 5.8·M<sup>1/3</sup></code>, duration <code>0.45·M<sup>1/3</sup></code> (M &lt; 30 t) or <code>2.6·M<sup>1/6</sup></code>, centre height 0.75·D, radiant fraction 0.27·P<sup>0.32</sup> (Roberts). Fragment hazards are not modelled.</li>
<li>Threat levels default to ALOHA's 10 / 5 / 2 kW/m² (60 s exposure). Burn-lethality distances use the Eisenberg et al. (1975) probit, <code>Y = −14.9 + 2.56·ln(t·q<sup>4/3</sup>/10⁴)</code>.</li>
</ul>

<h3>7 · Explosions</h3>
<ul>
<li><b>Flammable cloud</b> — the mass between LEL and UEL is integrated over the modelled concentration field, using the analytic vertical Gaussian profile in each cell. For puffs the swept footprint is rescaled to a single cloud.</li>
<li><b>Vapour cloud explosion</b> — TNT equivalence (default 3 % yield; RMP worst-case uses 10 %) with the Kinney &amp; Graham (1985) side-on overpressure correlation for a hemispherical surface burst (2× charge), centred on the flammable cloud centroid. TNT equivalence ignores congestion and confinement; for detailed work use Baker–Strehlow–Tang or TNO Multi-Energy.</li>
<li><b>Mass explosion</b> — user mass × TNT-equivalence factor (e.g. ammonium nitrate 0.15–0.42).</li>
<li>Defaults: 8 psi (destruction of buildings), 3.5 psi (serious injury likely), 1 psi (shatters glass) — as ALOHA.</li>
</ul>

<h3>8 · Uncertainty</h3>
<ul>
<li>The dashed envelope shows a wind-direction uncertainty band of ± 2σ<sub>θ</sub>. σ<sub>θ</sub> combines, in quadrature, the typical horizontal wind-direction fluctuation for the stability class (A 22.5°, B 17.5°, C 12.5°, D 7.5°, E 3.8°, F 2.1°; EPA <i>Meteorological Monitoring Guidance</i>, EPA-454/R-99-005, Table 6-8) with the hour-to-hour variability of the wind direction in the Open-Meteo series (circular standard deviation over the model hour and the hours either side). It is multiplied by 1.5 below 2 m/s, clamped to 5–45°, and can be overridden under Model options. With manual or NWS weather only the stability term is used.</li>
<li>Use the forecast timeline to see how zones change hour by hour — often the largest source of uncertainty in a real incident is the wind, not the model.</li>
</ul>

<h3>Critical facilities</h3>
<ul>
<li>A facility is “in” a threat zone when its point lies inside the drawn contour of that level (the highest level wins). Facilities outside every contour but inside the dashed ± 2σ<sub>θ</sub> sector, within the reach of the outermost zone, are reported as in the <b>wind-shift band</b> — they would be affected if the wind turned within its expected variability.</li>
<li>For each affected site the threat-at-point calculation gives the arrival time (5 % of peak) and the peak outdoor and indoor concentrations, using the indoor air-change rate under Model options. For fires and explosions the check is by radius from the fire or blast centre.</li>
<li>ERG checks use the overlay as drawn: inside the initial-isolation circle, or inside the downwind protective-action square.</li>
<li>Each facility is a single point (an imported polygon is reduced to its centroid), so large campuses can be partly inside a zone while their point is not. Facility data are only as complete as their source; OpenStreetMap coverage varies.</li>
</ul>

<h3>Evacuation routes</h3>
<ul>
<li>Drivable OpenStreetMap roads (motorway to residential, excluding private and no-access ways) are downloaded around the release and built into a directed graph, honouring one-way streets; travel time uses the posted speed limit, or a default for the road class. Only the largest connected part of the network is used.</li>
<li>Each road segment's travel time is multiplied by 1 + <i>p</i>, where <i>p</i> depends on the most severe hazard at its ends or midpoint: highest threat zone 400, next 150, lowest 60 (the same for VCE overpressure zones and fire or blast radii), ERG initial isolation 200, ERG protective-action area 10, wind-shift band 6 (optional). Dijkstra's algorithm then finds the least-cost path. Routes therefore go around hazard areas whenever any road alternative exists, and a start inside a zone leaves it by the least-exposed way.</li>
<li>“Nearest clear shelter” stops at the first shelter outside all hazard areas; “nearest safe area” stops at the first road node at least 250 m clear of every hazard area.</li>
<li>Not modelled: traffic, road closures, contraflow, bridges or level crossings blocked by the incident, or a wind shift during the evacuation. Re-run the routes when the model is re-run.</li>
</ul>

<h3>Area plan, shelters and warnings</h3>
<ul>
<li><b>Area plan.</b> Every road node inside the hazard areas is routed to the nearest road node at least 250 m clear of them, in one multi-source search on the reversed road graph. Counting how many origins pass along each road gives the corridors; the safe end points, clustered within 400 m, are the exits / traffic-control points. Origins are road points, not people, so shares describe the road network inside the area.</li>
<li><b>Residents.</b> Building footprints of dwelling size (40–450 m², ≤ 15 m tall; larger residential blocks at one dwelling per 120 m²) inside the threat zones and ERG areas, times persons per household (default 2.6). Footprints are read within 6 km of the release. Replace the estimate with census figures when you have them.</li>
<li><b>Shelter demand.</b> Residents × the share expected to use public shelter (default 20 %; observed shares are commonly 5–20 %), split across exits by their share, plus STEER registrants. Demand is assigned greedily: STEER first to accessible shelters, then each exit to the shelters it reaches fastest, up to capacity.</li>
<li><b>Shelter in place or evacuate.</b> Recommended evacuation when mobilisation plus drive time is under 75 % of the plume arrival time at the facility; otherwise shelter in place, with a warning when the modelled indoor concentration still reaches the highest level.</li>
<li><b>Warnings.</b> Content follows Mileti &amp; Sorensen (1990), the DHS S&amp;T / START testing of imminent-threat mobile messages (Mileti et al., 2014) and NIST TN 1982 (Kuligowski &amp; Doermann, 2018): name the source, the hazard and its consequence, the location, the time, and specific guidance, in plain language, consistently across channels. The default protective-action boundary is the middle threat level (e.g. AEGL-2).</li>
</ul>

<h3>9 · Limitations</h3>
<ul>
<li>Single-point, steady meteorology over the whole domain; no spatially varying wind field, sea breeze, or valley-flow modelling beyond the steering heuristic.</li>
<li>Not valid for very low wind (&lt; 1 m/s) or very stable calm conditions, where clouds pool and meander.</li>
<li>No chemical reactions (e.g. HF oligomerisation, NH₃ aerosol thermodynamics, hydrolysis of water-reactive materials), no particulates, no fire-plume lofting of combustion products.</li>
<li>No jet momentum entrainment; releases from pressurised jets are treated as ground-level dense or passive sources.</li>
<li>Results beyond ~10 km and within ~100 m are particularly uncertain.</li>
<li>The chemical library is a convenience compilation — confirm every value used in a report against the primary source.</li>
<li>The models in this tool have not been through independent validation against field-trial data sets in their implemented form. For regulatory submissions or litigation, corroborate with a validated model (e.g. ALOHA 5.4.7 archives, PHAST, SLAB, DEGADIS, AERMOD) and document the comparison.</li>
</ul>

<h3>References</h3>
<p class="cite">Babrauskas V. (1983) Estimating large pool fire burning rates. <i>Fire Technology</i> 19:251–261.<br>
Briggs G.A. (1973) Diffusion estimation for small emissions. ATDL-106, NOAA.<br>
Britter R.E., McQuaid J. (1988) <i>Workbook on the Dispersion of Dense Gases</i>. HSE Contract Research Report 17/1988.<br>
CCPS (2010) <i>Guidelines for Vapor Cloud Explosion, Pressure Vessel Burst, BLEVE and Flash Fire Hazards</i>, 2nd ed. AIChE.<br>
CCPS (1999) <i>Guidelines for Chemical Process Quantitative Risk Analysis</i>, 2nd ed. AIChE.<br>
Chamberlain G.A. (1987) Developments in design methods for predicting thermal radiation from flares. <i>Chem. Eng. Res. Des.</i> 65:299–309.<br>
Crowl D.A., Louvar J.F. (2011) <i>Chemical Process Safety: Fundamentals with Applications</i>, 3rd ed. Prentice Hall.<br>
Eisenberg N.A., Lynch C.J., Breeding R.J. (1975) Vulnerability model. CG-D-136-75, US Coast Guard.<br>
EPA (2009) <i>Risk Management Program Guidance for Offsite Consequence Analysis</i>. EPA 550-B-99-009.<br>
Fauske H.K., Epstein M. (1988) Source term considerations in connection with chemical accidents and vapour cloud modelling. <i>J. Loss Prev. Process Ind.</i> 1:75–83.<br>
Grimmond C.S.B., Oke T.R. (1999) Aerodynamic properties of urban areas derived from analysis of surface form. <i>J. Appl. Meteorol.</i> 38:1262–1292.<br>
Jones R. et al. (2013) <i>ALOHA 5.4.4 Technical Documentation</i>. NOAA Technical Memorandum NOS OR&amp;R 43.<br>
Kinney G.F., Graham K.J. (1985) <i>Explosive Shocks in Air</i>, 2nd ed. Springer.<br>
Mackay D., Matsugu R.S. (1973) Evaporation rates of liquid hydrocarbon spills on land and water. <i>Can. J. Chem. Eng.</i> 51:434–439.<br>
Mudan K.S. (1984) Thermal radiation hazards from hydrocarbon pool fires. <i>Prog. Energy Combust. Sci.</i> 10:59–80.<br>
Mudan K.S., Croce P.A. (1988) Fire hazard calculations for large open hydrocarbon fires. <i>SFPE Handbook</i>, 1st ed.<br>
Palazzi E., De Faveri M., Fumarola G., Ferraiolo G. (1982) Diffusion from a steady source of short duration. <i>Atmos. Environ.</i> 16:2785–2790.<br>
Pasquill F. (1961) The estimation of the dispersion of windborne material. <i>Meteorol. Mag.</i> 90:33–49.<br>
Pietersen C.M., Huerta S.C. (1985) Analysis of the LPG incident in San Juan Ixhuatepec, Mexico City. TNO report 85-0222.<br>
Thomas P.H. (1963) The size of flames from natural fires. <i>9th Symp. (Int.) on Combustion</i>, 844–859.<br>
Turner D.B. (1964) A diffusion model for an urban area. <i>J. Appl. Meteorol.</i> 3:83–91.<br>
Wieringa J. (1993) Representative roughness parameters for homogeneous terrain. <i>Boundary-Layer Meteorol.</i> 63:323–363.</p>

<h3>Data sources</h3>
<p class="cite">Weather: Open-Meteo (CC BY 4.0), ECMWF ERA5 via Open-Meteo, NOAA/NWS api.weather.gov. Geocoding: OpenStreetMap Nominatim. Basemap &amp; buildings: OpenFreeMap / OpenMapTiles, © OpenStreetMap contributors (ODbL). Terrain: AWS Terrain Tiles (Mapzen terrarium; SRTM, NED, ETOPO1 and others). Imagery: Esri World Imagery. Facilities: OpenStreetMap via the Overpass API (ODbL) or user-supplied files. Chemical data: PubChem (NCBI), EPA AEGL program, NIOSH NPG, PHMSA ERG 2024.</p>
`;
