/**
 * Verified ResearchSource metadata extracted directly from the 38 peer-reviewed
 * study Markdown/PDF files (SafeBite Phase 0 — Pillar 5).
 *
 * Keeps externalSourceId (1..38) intact while backfilling:
 * - Accurate sampleSize, methodology, location, and concise factual summaries
 * - Verified DOIs, journals, and corrected publicationYears where Excel used fallback values
 */

export interface ResearchSourceEnrichment {
  externalSourceId: number;
  publicationYear?: number;
  journal?: string;
  location: string;
  sampleSize: number;
  methodology: string;
  doi?: string;
  summary: string;
}

export const RESEARCH_SOURCE_ENRICHMENT: ResearchSourceEnrichment[] = [
  {
    externalSourceId: 1,
    location: "Abbottabad, Haripur & Mansehra (North Pakistan)",
    sampleSize: 345,
    methodology: "Wet acid digestion (HNO3:HClO4 2:1); Flame AAS (Perkin Elmer)",
    summary:
      "Analyzed 345 processed fruit-product samples across eight categories (juices, jams, canned fruits, sauces, ketchup, pickles, marmalades, tomato paste) from Abbottabad, Haripur, and Mansehra using HNO3:HClO4 wet digestion and flame AAS. Measured Cd, Cr, Co, Cu, Fe, Pb, and Zn, finding Cd, Cr, and Pb exceeded permissible limits in several sauces, jams, pickles, and canned fruits, with HRI > 1 for Cd, Cr, and Pb in multiple groups.",
  },
  {
    externalSourceId: 2,
    location: "Pakistan (local markets)",
    sampleSize: 10,
    methodology: "Acid leaching (Puchyr & Shapiro); Flame AAS (Hitachi 170-10)",
    summary:
      "Quantified Cu, Zn, Mn, Cd, and Pb in 10 commercial bread brands using acid leaching and flame AAS (Hitachi 170-10) in triplicate. Detected ranges of Cd (0.018-0.108 ppm), Pb (0.11-0.45 ppm), and Cu (0.88-1.20 ppm), all reported below maximum permissible limits.",
  },
  {
    externalSourceId: 3,
    publicationYear: 2017,
    journal: "The Professional Medical Journal, 24(9): 1431-1436",
    location: "Peshawar, Khyber Pakhtunkhwa, Pakistan",
    sampleSize: 96,
    methodology: "Wet acid digestion (HClO4:HNO3 1:3); Atomic Absorption Spectrometry",
    doi: "10.17957/TPMJ/17.4088",
    summary:
      "Cross-sectional analysis of 96 branded and local potato- and corn-based snack samples from four towns in Peshawar (Dec 2016-Apr 2017) digested with HClO4:HNO3 (1:3) and analyzed by AAS. Measured Pb, Cd, Cr, and Cu, reporting elevated Pb and high Cr across nearly all branded and unbranded snack samples.",
  },
  {
    externalSourceId: 4,
    location: "Mardan & Islamabad, Pakistan",
    sampleSize: 120,
    methodology: "Dry ashing (550°C with HNO3); Flame AAS (PerkinElmer PinAAcle 900T)",
    summary:
      "Assessed Cr, Cd, Zn, Mn, Fe, Co, Pb, and Ni across six instant noodle brands (20 samples each = 120 total; domestic brands from Mardan, imported from Islamabad) by dry ashing and flame AAS. Cr (3.3-9.7 mg/kg) and Cd (0.066-0.59 mg/kg) exceeded cited WHO/FAO limits while Pb and Ni were below detection limits; THQ > 1 occurred for Cr in all brands and Cd in Maggi.",
  },
  {
    externalSourceId: 5,
    publicationYear: 2021,
    journal: "Turkish Journal of Agriculture - Food Science and Technology, 9(6): 1144-1153",
    location: "Lahore, Punjab, Pakistan",
    sampleSize: 30,
    methodology: "Aqua regia (HCl:HNO3 3:1) digestion; Flame AAS (PerkinElmer AAnalyst 800)",
    doi: "10.24925/turjaf.v9i6.1144-1153.4262",
    summary:
      "Quantified Pb, Ni, Cr, and Cd in 30 chocolate samples from Lahore markets via aqua regia digestion and flame AAS at PCSIR Lahore. Pb ranged 0.375-3.4 mg/kg with 90% of samples exceeding Punjab Food Rules (0.5 mg/kg), alongside elevated Ni (80%) and Cr (53%).",
  },
  {
    externalSourceId: 6,
    publicationYear: 2022,
    journal: "Pak-Euro Journal of Medical and Life Sciences, 5(2): 383-390",
    location: "Rawalpindi & Islamabad, Pakistan",
    sampleSize: 31,
    methodology: "Wet digestion (65% HNO3 + 30% H2O2); AAS (Vario 6, SS-EN 028150)",
    doi: "10.31580/pjmls.v5i2.2580",
    summary:
      "Comparative assessment of Pb, Cr, Mn, Zn, and Cu in raw milk (31 samples reported in methods/conclusion; 21 Islamabad + 13 Rawalpindi entries tabulated) and 8 packed milk brands via HNO3/H2O2 wet digestion and AAS (Vario 6). Found Cu and Zn exceeding cited WHO limits in both fresh and packed milk.",
  },
  {
    externalSourceId: 7,
    publicationYear: 2015,
    location: "Khyber Pakhtunkhwa (KPK), Pakistan",
    sampleSize: 9,
    methodology: "Acid digestion (HNO3 + H2O2); Atomic Absorption Spectrophotometry",
    summary:
      "Analyzed 9 packaged milk samples from retail outlets across KPK using HNO3/H2O2 digestion and AAS to quantify Ni, Fe, Cu, Cr, and Cd. Detected elevated Cr, Ni, and Cu across commercial milk packs and recommended regular heavy-metal surveillance.",
  },
  {
    externalSourceId: 8,
    publicationYear: 2012,
    journal: "Electronic Journal of Environmental, Agricultural and Food Chemistry (EJEAFChe), Issue 5",
    location: "Lahore, Punjab, Pakistan",
    sampleSize: 30,
    methodology: "Microwave digestion on silicon carbide slabs (HNO3 + H2O2); ICP-OES",
    summary:
      "Determined toxic (Cd, Pb, Cr) and nutritive (Na, K, Ca, Fe, Zn, Mn, Ni, Co) elements in 30 commercial branded and open tea samples collected in Lahore using microwave-assisted digestion (2.45 GHz) and ICP-OES. Reported low overall means (Cd 0.014, Cr 0.0025, Pb 0.018 mg/kg) generally within safe limits, though some open-market samples were higher.",
  },
  {
    externalSourceId: 9,
    publicationYear: 2012,
    journal: "African Journal of Pharmacy and Pharmacology, 6(15): 1194-1196",
    location: "Pakistan (local markets)",
    sampleSize: 12,
    methodology: "Flame Atomic Absorption Spectrometry (FAAS)",
    doi: "10.5897/AJPP11.890",
    summary:
      "Evaluated 12 branded and open black tea samples from Pakistani markets using flame AAS for Zn, Fe, Mn, Cu, Ni, Pb, and Cd. Found Pb, Ni, Cd, and Cu below referenced WHO drinking-water/TDI limits, while unbranded open samples carried comparatively higher metal loads than major brands.",
  },
  {
    externalSourceId: 10,
    location: "Karachi, Sindh, Pakistan",
    sampleSize: 16,
    methodology: "Wet acid digestion; Flame AAS (FAAS)",
    summary:
      "Measured Cu, Fe, Ni, Pb, Co, Cd, Mn, and As in 16 branded and unbranded powdered spices and recipe mixes purchased in Karachi using wet digestion and flame AAS. Metal levels followed Mn > Fe > Pb > Ni > Co > Cu > Cd > As, with most samples within FAO/WHO permissible limits except localized Pb/Cd elevations.",
  },
  {
    externalSourceId: 11,
    location: "Khyber Pakhtunkhwa (KPK), Pakistan",
    sampleSize: 14,
    methodology: "Wet digestion (HClO4 + HNO3); Zeeman AAS (Hitachi Z-8000)",
    summary:
      "Evaluated heavy metals (Mn, Cd, Co, Hg, Cu, Pb, Ni) and aflatoxins (B1, B2, G1, G2) in 14 branded and unbranded honey samples from KPK beekeepers and markets via HClO4/HNO3 digestion and Hitachi Z-8000 AAS at PCSIR Peshawar. Reported low ug/kg metal levels below cited EC/WHO limits.",
  },
  {
    externalSourceId: 12,
    location: "Hyderabad & rural Sindh, Pakistan",
    sampleSize: 15,
    methodology: "Acid digestion (HNO3 + H2O2); Flame AAS (FAAS)",
    summary:
      "Analyzed 15 honey samples (8 rural local honeys across Sindh and 7 branded varieties from Hyderabad markets) digested with HNO3/H2O2 and measured via flame AAS for 13 minerals and toxic elements including Cd, Cr, Co, Cu, Pb, Fe, Mn, Ni, and Zn. Darker local honeys were richer in minerals, while Cd (0.01-0.38 mg/kg), Pb (0.01-0.14 mg/kg), Cr (0.012-0.10 mg/kg), and Co (0.01-0.23 mg/kg) varied by floral/environmental origin.",
  },
  {
    externalSourceId: 13,
    location: "Lahore, Punjab, Pakistan",
    sampleSize: 27,
    methodology: "Acid digestion (HNO3:H2O2 1:2); Flame AAS (PerkinElmer Double Beam 2380)",
    summary:
      "Estimated trace and toxic metals (Fe, Cu, Zn, Co, Ni, Cd, Pb, Na, K, Mg) alongside protein and probiotic load in 27 milk-based, cereal-based, and mixed baby foods from Lahore via HNO3/H2O2 digestion and flame AAS. Reported elemental intakes within recommended tolerable levels.",
  },
  {
    externalSourceId: 14,
    location: "Lahore, Punjab, Pakistan",
    sampleSize: 100,
    methodology: "Wet acid digestion (65% HNO3 + 30% H2O2); FAAS & ICP-OES (NIST SRM 2384 QC)",
    summary:
      "Quantified 13 metals including Co, Cu, Cr, Cd, Pb, Ni, Fe, Mn, and Zn across 100 traditional wheat-based sweet samples (10 sweet varieties across 10 Lahore bakery brands) using FAAS and ICP-OES with NIST SRM 2384 validation and PCA/HCA statistics. Ranges included Cr (0.17-5.74 mg/kg), Co (0.32-8.94 mg/kg), Cu (2.12-8.61 mg/kg), Cd (0.16-0.56 mg/kg), and Pb (0.14-0.92 mg/kg).",
  },
  {
    externalSourceId: 15,
    location: "Bahawalpur, Punjab, Pakistan",
    sampleSize: 36,
    methodology: "Di-acid digestion (HNO3:HClO4 3:1); Zeeman AAS (Hitachi Z-8200)",
    summary:
      "Investigated Cu, Zn, Fe, Ni, Cd, and Pb in 36 rusk samples representing 12 branded, generic, and local bakery brands (3 samples per brand) from Bahawalpur using di-acid digestion and Hitachi Z-8200 AAS. Branded and generic rusks showed higher concentrations for several metals, and Daily Dietary Intake values indicated potential risk.",
  },
  {
    externalSourceId: 16,
    location: "Lahore, Faisalabad & Peshawar, Pakistan",
    sampleSize: 10,
    methodology: "Dry ashing (800-850°C) + HCl dissolution; Flame AAS (Varian AA 240)",
    summary:
      "Assessed caffeine (UV-Vis at 274 nm) and heavy metals (Cu, Cd, Mn, Co, Ni, Zn, Pb) via dry ashing and Varian AA 240 flame AAS in 10 tea samples (4 branded, 6 unbranded) from Lahore, Faisalabad, and Peshawar. Branded teas met international standards, whereas two unbranded Peshawar teas showed high Pb (13.69 and 15.78 mg/kg).",
  },
  {
    externalSourceId: 17,
    location: "Lahore, Faisalabad & Gujranwala, Pakistan",
    sampleSize: 200,
    methodology: "Acid dissolution/digestion; Atomic Absorption Spectrophotometry (AAS)",
    summary:
      "Compared Pb, Cu, Cd, and Fe in 200 table salt samples (100 refined and 100 bakery-refined) from Lahore, Faisalabad, and Gujranwala using AAS. Bakery salt means exceeded household refined salt (Pb 1.61 vs 0.85, Cu 2.07 vs 1.37, Cd 0.71 vs 0.41 ug/g), though all samples remained below the referenced Codex limits.",
  },
  {
    externalSourceId: 18,
    location: "Hyderabad, Sindh, Pakistan",
    sampleSize: 40,
    methodology: "Microwave-assisted vs hot-plate HNO3/H2O2 digestion; Graphite Furnace ETAAS (Hitachi 180-50)",
    summary:
      "Measured Cd, Ni, and Pb in 40 chocolate and candy brands collected in Hyderabad using microwave-assisted acid digestion and electrothermal graphite-furnace AAS (Hitachi 180-50). Concentrations spanned Cd 0.099-0.353, Ni 1.45-4.33, and Pb 1.11-2.48 ug/g, with cocoa-based chocolates higher than milk-based chocolates and candies.",
  },
  {
    externalSourceId: 19,
    location: "District Swabi, Khyber Pakhtunkhwa, Pakistan",
    sampleSize: 76,
    methodology: "Wet mineralization (HNO3/HClO4); Flame AAS (FAAS)",
    summary:
      "Collected 76 whole wheat grain samples across District Swabi markets and analyzed Ni, Cd, Pb, Cu, Co, Fe, Zn, and Cr by triplicate wet digestion and flame AAS. Found HRI and THQ < 1 for Co, Cd, Cu, Zn, and Cr, whereas non-carcinogenic risk could not be ruled out for Pb, Ni, and Fe.",
  },
  {
    externalSourceId: 20,
    location: "Lahore, Punjab, Pakistan",
    sampleSize: 14,
    methodology: "Wet acid digestion (HNO3 + HClO4); Atomic Absorption Spectroscopy (AAS)",
    doi: "10.53389/RJAHS.2024030207",
    summary:
      "Examined microbiological load, antioxidant assays, and Pb/Cr contamination across 14 spice samples (7 varieties each from brands N and S) purchased in Iqbal Town, Lahore. Wet digestion and AAS detected elevated Pb (2.40 ppm) and Cr (0.78 ppm) in turmeric sample NT alongside metal-resistant Bacillus isolates.",
  },
  {
    externalSourceId: 21,
    location: "Khairpur & Sukkur, Sindh, Pakistan",
    sampleSize: 34,
    methodology: "Tri-acid (raw) / HNO3:H2O2 (canned) digestion; Flame AAS (PerkinElmer)",
    summary:
      "Quantified Cr, Co, Zn, Mn, Na, K, and Ca in 34 food items (17 canned and 17 matching raw produce/foods) from Sukkur and Khairpur markets using flame AAS in triplicate. Many raw and canned items exceeded cited WHO/FAO limits for Cr, Co, and Na while Zn and Ca stayed within limits.",
  },
  {
    externalSourceId: 22,
    location: "Lahore, Punjab, Pakistan",
    sampleSize: 85,
    methodology: "Wet digestion (HNO3:HClO4 2:1); Flame AAS (Hitachi Z-5000)",
    summary:
      "Analyzed Fe, Cu, Cr, Co, Cd, and Pb in 17 staple pulses, rice, wheat flour, and semolina items bought across 5 Lahore market areas (17 x 5 = 85 lots; 51 triplicate samples cited in collection) using Hitachi Z-5000 flame AAS. Reported Cr(III) (115.0-368.0 mg/kg) and Pb(II) (1.1-1.5 mg/kg) daily intakes exceeding ATSDR minimal risk levels, whereas Cu and Co remained below MRLs.",
  },
  {
    externalSourceId: 23,
    location: "Lahore, Punjab, Pakistan",
    sampleSize: 30,
    methodology: "Wet digestion (HNO3 + HClO4); Flame AAS (PerkinElmer AAnalyst 800)",
    summary:
      "Evaluated Cd, Cr, Pb, and Cu across 7 edible tissues (brain, heart, lungs, liver, gizzard/stomach, kidney, flesh) from 30 fresh chicken, goat, and cow samples (5 Lahore markets; Table 1 notes n=210 per species) via PerkinElmer AAnalyst 800 AAS. Cr and Cd frequently exceeded FAO/WHO and ANZFA limits, Pb exceeded ANZFA in goat brain/liver and beef flesh, while Cu stayed safe.",
  },
  {
    externalSourceId: 24,
    publicationYear: 2016,
    journal: "Meat Sciences and Veterinary Public Health, 1(1): 4-10",
    location: "Peshawar, Dir Lower & Malakand (KPK), Pakistan",
    sampleSize: 150,
    methodology: "Wet digestion (HNO3 + HClO4); AAS (PerkinElmer AAnalyst 300)",
    summary:
      "Measured Pb, Cd, Cr, Fe, Mn, and Zn in 150 poultry meat and egg samples (90 meat: liver, breast, thigh; 60 egg albumen and yolk) across Peshawar, Dir Lower, and Malakand via PerkinElmer AAnalyst 300 AAS. Liver accumulated higher metals than muscle and egg albumen held more Pb, Cd, and Cr than yolk, with egg Cd and Cr daily intakes exceeding WHO values.",
  },
  {
    externalSourceId: 25,
    location: "Multan & Rawalpindi, Punjab, Pakistan",
    sampleSize: 51,
    methodology: "Acid digestion; Atomic Absorption Spectrophotometry (AAS)",
    summary:
      "Determined Cd, Cr, Pb, Ni, Fe, Mn, and Zn in 51 vegetable samples spanning 12 species from 6 peri-urban markets in Multan and Rawalpindi via AAS. Mean Cd and Pb exceeded FAO/WHO maximum limits in all sampled vegetables from both cities, though estimated HRI remained < 1 under assumed intake.",
  },
  {
    externalSourceId: 26,
    location: "Rawalpindi, Punjab, Pakistan",
    sampleSize: 20,
    methodology: "Wet digestion (HNO3 + HClO4); AAS (GBC 932 PLUS)",
    summary:
      "Compared Cd, Cr, Cu, Fe, Mn, Ni, Pb, and Zn across 5 vegetables (bitter melon, eggplant, tomato, cucumber, bell pepper) from 4 Rawalpindi production sources (20 source-vegetable sets: sewage-irrigated farms, local markets, progressive farms, hydroponics) using GBC 932 PLUS AAS. Sewage-irrigated and market produce showed severe MRL exceedances while hydroponic vegetables were compliant.",
  },
  {
    externalSourceId: 27,
    location: "Lahore, Punjab, Pakistan",
    sampleSize: 17,
    methodology: "Wet digestion (68% HNO3 + H2O2); Flame AAS (PerkinElmer AAnalyst 400)",
    summary:
      "Tested Pb, Cr, Co, Cd, Zn, and Ni in 17 commercial beverages (fruit juices, soft drinks, energy drink) bought in Lahore using HNO3/H2O2 digestion and PerkinElmer AAnalyst 400 flame AAS. Cd was undetected in all drinks, whereas Pb slightly exceeded the 0.05 mg/L PSQCA limit in 2 samples and Co touched/exceeded 0.05 mg/L in 3 samples.",
  },
  {
    externalSourceId: 28,
    location: "Pakistan (local retail markets)",
    sampleSize: 36,
    methodology: "In vitro gastrointestinal bioaccessibility digestion; Aqua regia; ICP-OES",
    summary:
      "Analyzed 36 Tetra Pak mango juice containers across 12 Pakistani brands (n=3 per brand) for total and bioaccessible heavy metals via aqua regia digestion, in vitro simulated digestion, and ICP-OES. Several samples exceeded WHO limits for Al, As, Cd, and Pb, whereas Cr, Cu, Ni, and Zn remained within limits.",
  },
  {
    externalSourceId: 29,
    location: "Lahore, Punjab, Pakistan",
    sampleSize: 40,
    methodology: "Di-acid digestion; Atomic Absorption Spectrophotometry (AAS)",
    summary:
      "Evaluated Pb, Cu, Zn, Cr, Mn, Ni, Se, Mg, and Fe in 40 local and imported packed/canned fruit juice brands (4 groups x 10 brands) sold in Lahore via di-acid digestion and AAS. Mean Pb, Cr, Fe, Ni, Mn, Se, and Mg exceeded reference standards across all four groups, while Cu and Zn exceeded only in canned juices.",
  },
  {
    externalSourceId: 30,
    location: "Peshawar, Khyber Pakhtunkhwa, Pakistan",
    sampleSize: 15,
    methodology: "Acid digestion (HNO3/HCl/H2O2); Spectrophotometry",
    summary:
      "Assessed physicochemical quality and trace/toxic metals (Zn, Cu, Fe, Mn, Cd, Pb) in 15 street-vended and dairy-shop raw milk samples across Peshawar via spectrophotometry. Cu (0.2588 mg/L) and Zn stayed within WHO limits, whereas Cd (mean 0.1865 mg/L), Pb (1.1162 mg/L), Fe, and Mn exceeded WHO thresholds alongside ~31.1% water adulteration.",
  },
  {
    externalSourceId: 31,
    journal: "Journal of the Chemical Society of Pakistan (Uncorrected Proof hosted on jcsp.org.pk)",
    location: "Saudi Arabia (hypermarkets)",
    sampleSize: 161,
    methodology: "Microwave acid digestion (HNO3 + H2O2); GF-AAS (Shimadzu AA-6200, NIST 1577b QC)",
    summary:
      "Quantified Cu, Zn, Fe, Mn, Cd, Pb, and As across 161 vegetable oil samples (7 oil types from Saudi hypermarkets) via microwave HNO3/H2O2 digestion and graphite-furnace AAS validated against NIST SRM 1577b. Trace levels (Pb 0.011-0.017 ug/g, Cu 0.035-0.286 ug/g, Cd 2.36-6.34 ng/g) indicated negligible health risk at 25 g/day intake.",
  },
  {
    externalSourceId: 32,
    location: "Riyadh, Saudi Arabia",
    sampleSize: 54,
    methodology: "Acid digestion (65% HNO3 + 30% H2O2); ICP-OES / ICP-AES (SPECTRO GENESIS)",
    summary:
      "Determined 11 elements (Cd, Cr, Cu, Fe, Mn, Ni, Pb, Zn, As, Se, Al) in 54 soybean, palm, and olive oil samples from Riyadh supermarkets using SPECTRO GENESIS ICP-OES. All concentrations (including Pb <= 0.087, Cd <= 0.011, Cr <= 1.898, Cu <= 0.081 mg/kg) fell within Codex/FAO-WHO safe guidelines.",
  },
  {
    externalSourceId: 33,
    location: "Bangladesh (local markets)",
    sampleSize: 42,
    methodology: "Wet acid digestion (HNO3 + H2SO4); Flame AAS (PerkinElmer 3110) & ICP-OES (JY 2000)",
    summary:
      "Analyzed 42 locally marketed beverage brands (29 soft drinks and 13 fruit juices) in Bangladesh via HNO3/H2SO4 wet digestion and AAS/ICP-OES. Toxic As, Pb, and Cd fell below minimum detection limits in all samples, while mean Cr was 0.11 mg/L in soft drinks and 0.13 mg/L in juices (Cu 0.065 mg/L in juices).",
  },
  {
    externalSourceId: 34,
    location: "Lebanon (national market retail)",
    sampleSize: 42,
    methodology: "Inductively Coupled Plasma Mass Spectrometry (ICP-MS)",
    doi: "10.1039/d5ra05243b",
    summary:
      "Screened 21 cornflake SKUs sampled across two production lots (n = 42) in Lebanon by ICP-MS for As, Cd, Cr, Hg, and Pb. All samples exceeded EFSA/EU international Cr limits and most exceeded Pb (73.8%) and Hg (76.2%) limits while remaining below lenient Lebanese standards, with adult HQ < 1.",
  },
  {
    externalSourceId: 35,
    location: "Henan Province, China (18 regions)",
    sampleSize: 6632,
    methodology: "Inductively Coupled Plasma Mass Spectrometry (ICP-MS)",
    summary:
      "Surveyed 6,632 rice samples collected between 2020 and 2022 across 18 regions of Henan Province using ICP-MS for Cd, Cr, Pb, Hg, and As. Evaluated USEPA non-carcinogenic risk across adults, children, and toddlers, finding regional urban > rural differences and potential HQ concern primarily from As.",
  },
  {
    externalSourceId: 36,
    location: "Jhang District, Punjab, Pakistan",
    sampleSize: 20,
    methodology: "Aqua regia wet digestion (HNO3:HCl 1:3 + H2O2); Flame AAS (Shimadzu AA-6300)",
    summary:
      "Measured Cd, Co, Cu, Fe, Mn, Ni, and Zn in canal-irrigated soil and Basmati rice roots, shoots, and grains across 5 cultivation sites near Jhang (4 samples x 5 replicates per site = 20 site samples) via aqua regia digestion and Shimadzu AA-6300 AAS. Mean grain Cd (2.70-9.80 mg/kg) exceeded FAO/WHO standards while Co, Cu, Fe, Mn, and Zn stayed within limits.",
  },
  {
    externalSourceId: 37,
    location: "Lahore, Punjab, Pakistan",
    sampleSize: 40,
    methodology: "Wet acid digestion (HNO3 + H2O2); Atomic Absorption Spectrophotometry (AAS at PCSIR)",
    summary:
      "Estimated Cd and Pb in liver and kidney tissues from 40 broiler chickens purchased across five Lahore markets using HNO3/H2O2 wet digestion and AAS at PCSIR Lahore. Mean organ Pb (4.50-8.50 ug/g) and Cd (25.00-27.75 ug/g) exceeded WHO limits with no significant difference across city zones.",
  },
  {
    externalSourceId: 38,
    location: "Khyber Pakhtunkhwa (KPK), Pakistan",
    sampleSize: 15,
    methodology: "Wet digestion (HNO3 + HClO4); Graphite-Furnace AAS (PerkinElmer PinAAcle 900T)",
    summary:
      "Quantified 10 heavy metals in 15 commercial black tea brands sold across KPK using HNO3/HClO4 digestion and PerkinElmer PinAAcle 900T AAS. Detected Cd (0.029-0.094 mg/kg), Cu (7.11-12.30 mg/kg), Pb (0.159-0.824 mg/kg), Mn, Zn, and Fe while Co and Cr were below detection limits; calculated infusion HI remained < 1.",
  },
];

export const RESEARCH_SOURCE_ENRICHMENT_BY_ID = new Map<number, ResearchSourceEnrichment>(
  RESEARCH_SOURCE_ENRICHMENT.map((entry) => [entry.externalSourceId, entry])
);
