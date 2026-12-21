import React, { createContext, useContext, useEffect, useState } from 'react';

// Shares the same localStorage key as the rest of the PanelSafe site
// (app/frontend/index.html, analysis.html, blog.html) so a language choice
// made anywhere on the site follows the user into this app too.
const STORAGE_KEY = 'breakerLang';

// SCOPE NOTE: this translates the app's surrounding UI (buttons, labels,
// hints, editable-table column headers). The generated unifilar diagram's
// own language is controlled independently via `diagramLang` in
// `src/utils/diagramI18n.js` and defaults to Spanish ('es') for REBT /
// Industria compliance even when the UI is in English or French, with
// options to output in Spanish, English, or French.
//   - regional_fields.json (region names + region-specific bureaucratic
//     field labels like "Número de Registro Territorial") -- these are
//     official Spanish administrative paperwork terms with no translated
//     equivalent on the actual forms an installer files.
const translations = {
  en: {
    nav_home: 'Home', nav_analysis: 'AI Analyzer', nav_unifilar: 'Diagram Generator', nav_blog: 'Blog',
    brand_sub: 'Unifilar Engine',
    disclaimer: 'This tool is designed to help users prepare electrical circuit diagrams. It is not a substitute for professional technical knowledge: a certified electrician must review the tool before any official submission.',
    compliance_title: 'REBT-standard format',
    compliance_details: 'Draft for review — an authorized installer must validate it before official submission in {region}',
    footer: 'PanelSafe Unifilar v1.0.0 | Compliant with Spain\'s Low Voltage Electrotechnical Regulation (REBT) - ITC-BT-25 & UNE-EN 60617',

    region_label: 'Autonomous Community (Region):',
    region_placeholder: 'Select a region...',
    region_metadata_suffix: 'Required Regional Data',
    title_block_section: 'Project Title Block (Cajetín)',
    tb_holder_label: 'Owner / Client',
    tb_holder_placeholder: 'Client full name',
    tb_address_label: 'Site Address',
    tb_address_placeholder: 'Street, number, city',
    tb_cups_label: 'CUPS',
    tb_date_label: 'Date',
    show_title_block: 'Show Title Block in SVG',
    show_legend: 'Show Legend in SVG',

    editor_title: 'Shorthand Code Editor',
    editor_help: 'Type board layouts using shorthand formatting or use the macros below to auto-fill common circuits.',
    macros_label: 'Add Circuits (REBT):',
    insert_main_line: '+ Main Line (IGA/SPD/RCD)',
    insert_main_title: 'Insert standard main breaker lines',
    insert_circuit_title: 'Insert standard',
    editor_placeholder: '// Write the diagram here:\n[IGA:40A:2P] -> [SPD] -> [RCD:40A:30mA:2P]\n[PIA:10A:1.5mm:T18] -> C1\n[PIA:16A:2.5mm:T20] -> C2',

    visualizer_title: 'Official Unifilar Diagram (UNE-EN 60617)',
    download_png: 'Download PNG',
    download_svg: 'Download SVG',
    print_pdf: 'Print / Save PDF',
    empty_state: 'No breaker detected. Upload a photo in the Analysis tab or enter circuits in the editor on the left.',
    main_feed_title: 'Main Feed / Service Entrance (D.I.)',
    main_feed_conductor: 'Conductors',
    main_feed_cable: 'Cable Type',
    main_feed_conduit: 'Conduit (mm)',
    supply_type: 'Supply',
    supply_single: 'Single-phase 230 V',
    supply_three: 'Three-phase 400 V',
    di_material: 'Material',
    di_length: 'D.I. Length (m)',
    di_method: 'Method (UNE)',
    di_meter_loc: 'Meter Location',
    meter_cpm: 'Individual CPM (1.5%)',
    meter_parcial: 'Partial (1.0%)',
    meter_centralizado: 'Centralized (0.5%)',
    cgp_fuse: 'CGP Fuse',
    earthing_system: 'Earthing',
    earth_resistance: 'Earth R (Ω)',
    pe_spec: 'PE Grounding',
    iga_curve: 'IGA Curve',
    iga_breaking: 'IGA Icu',
    rebt_summary_title: 'REBT Live Check (ITC-BT-15 / 19 / 25)',
    max_power_label: 'Max Admissible Power',
    di_vdrop_label: 'D.I. Voltage Drop',
    di_ampacity_label: 'D.I. Ampacity Iz',
    rebt_ok: 'REBT checks OK (0 warnings)',
    warn_di_min_section: '{code}: D.I. section ({section} mm² {material}) is below minimum {min} mm².',
    warn_di_vdrop: '{code}: D.I. voltage drop ({vdrop}%) exceeds {limit}% limit.',
    warn_di_ampacity: '{code}: D.I. corrected ampacity ({iz} A) is below IGA rating ({iga} A).',
    warn_circuit_vdrop: '{code}: Circuit {label} voltage drop ({vdrop}%) exceeds {limit}% limit.',
    warn_rcd_max_circuits: '{code}: RCD {rcdIndex} protects {count} circuits (recommended max 5).',
    warn_iga_icc: '{code}: Presumed Icc ({icc} kA) exceeds IGA breaking capacity ({breaking} kA).',
    warn_earth_touch: '{code}: Touch voltage R×IΔn ({ohms} Ω × {sensMa} mA = {volts} V) exceeds 50 V.',
    table_title: 'Electrical Panel Technical Data (Edit Values):',
    col_ref: 'Ref', col_usage: 'Usage / Load', col_power: 'Power (W)', col_voltage: 'Voltage (V)', col_cable: 'Cable (mm²)', col_tube: 'Tube (mm)',
    col_length: 'Length (m)',
    col_vdrop: 'ΔU (%)',
    rcd_without_circuits: 'Differentials with no circuits, not drawn: {count}. Write their circuits on the lines below them.',
    unreviewed_badge: 'Unreviewed',
    unreviewed_tooltip: 'Automatic suggestion, pending review',
    zoom_in: 'Zoom In', zoom_out: 'Zoom Out', zoom_reset: 'Reset',
    zoom_hint: 'Scroll to zoom · drag to pan · double-click to reset',

    usage_lighting: 'Lighting', usage_general_plugs: 'General Purpose Sockets', usage_bathroom_kitchen: 'Bathroom & Auxiliary Kitchen Sockets',
    usage_laundry: 'Washing Machine / Water Heater', usage_kitchen_oven: 'Kitchen & Oven', usage_ev_charger: 'Electric Vehicle Charger',
    usage_circuit_prefix: 'Circuit',
    output_lang_label: 'Diagram Output:',
    output_lang_es: 'ES · Español (REBT)',
    output_lang_en: 'EN · English',
    output_lang_fr: 'FR · Français',
    output_lang_note: 'Spanish is selected by default for official REBT industry compliance.',
  },
  es: {
    nav_home: 'Inicio', nav_analysis: 'Analizador IA', nav_unifilar: 'Generador Unifilar', nav_blog: 'Blog',
    brand_sub: 'Unifilar Engine',
    disclaimer: 'Esta herramienta está diseñada para ayudar a los usuarios a preparar esquemas de circuitos eléctricos. No sustituye el conocimiento técnico profesional: un electricista certificado debe revisar la herramienta antes de realizar cualquier presentación oficial.',
    compliance_title: 'Formato según normativa REBT',
    compliance_details: 'Borrador para revisión — un instalador autorizado debe validarlo antes de su presentación oficial en {region}',
    footer: 'PanelSafe Unifilar v1.0.0 | Cumplimiento Reglamento Electrotécnico de Baja Tensión (REBT) - ITC-BT-25 & UNE-EN 60617',

    region_label: 'Comunidad Autónoma:',
    region_placeholder: 'Seleccione una comunidad...',
    region_metadata_suffix: 'Datos Regionales Obligatorios',
    title_block_section: 'Carátula / Cajetín del Proyecto',
    tb_holder_label: 'Titular',
    tb_holder_placeholder: 'Nombre completo del titular',
    tb_address_label: 'Emplazamiento',
    tb_address_placeholder: 'Calle, número, localidad',
    tb_cups_label: 'CUPS',
    tb_date_label: 'Fecha',
    show_title_block: 'Mostrar Cajetín en SVG',
    show_legend: 'Mostrar Leyenda en SVG',

    editor_title: 'Editor de Código Abreviado',
    editor_help: 'Escriba el esquema del cuadro usando el formato abreviado o use las macros de abajo para autocompletar circuitos comunes.',
    macros_label: 'Añadir Circuitos (REBT):',
    insert_main_line: '+ Línea Principal (IGA/SPD/RCD)',
    insert_main_title: 'Insertar líneas estándar de protección general',
    insert_circuit_title: 'Insertar estándar de',
    editor_placeholder: '// Escribe el esquema aquí:\n[IGA:40A:2P] -> [SPD] -> [RCD:40A:30mA:2P]\n[PIA:10A:1.5mm:T18] -> C1\n[PIA:16A:2.5mm:T20] -> C2',

    visualizer_title: 'Esquema Unifilar Oficial (UNE-EN 60617)',
    download_png: 'Descargar PNG',
    download_svg: 'Descargar SVG',
    print_pdf: 'Imprimir / Guardar PDF',
    empty_state: 'Ningún interruptor detectado. Sube una foto en la pestaña de Análisis o introduce circuitos en el editor de la izquierda.',
    main_feed_title: 'Alimentación Principal / Derivación Individual (D.I.)',
    main_feed_conductor: 'Conductores',
    main_feed_cable: 'Tipo de Cable',
    main_feed_conduit: 'Tubo / Canalización (mm)',
    supply_type: 'Suministro',
    supply_single: 'Monofásico 230 V',
    supply_three: 'Trifásico 400 V',
    di_material: 'Material',
    di_length: 'Long. D.I. (m)',
    di_method: 'Instalación (UNE)',
    di_meter_loc: 'Ubicación Contador',
    meter_cpm: 'Individual CPM (1,5%)',
    meter_parcial: 'Parcial (1,0%)',
    meter_centralizado: 'Centralizado (0,5%)',
    cgp_fuse: 'Fusible CGP',
    earthing_system: 'Esquema Tierra',
    earth_resistance: 'R. Tierra (Ω)',
    pe_spec: 'Puesta a Tierra',
    iga_curve: 'Curva IGA',
    iga_breaking: 'Poder Corte IGA',
    rebt_summary_title: 'Comprobación REBT en Vivo (ITC-BT-15 / 19 / 25)',
    max_power_label: 'Potencia Máx. Admisible',
    di_vdrop_label: 'Caída Tensión D.I.',
    di_ampacity_label: 'Intensidad Admisible Iz',
    rebt_ok: 'Comprobaciones REBT correctas (0 avisos)',
    warn_di_min_section: '{code}: Sección D.I. ({section} mm² {material}) inferior al mínimo ({min} mm²).',
    warn_di_vdrop: '{code}: Caída de tensión en D.I. ({vdrop}%) supera el límite ({limit}%).',
    warn_di_ampacity: '{code}: Intensidad admisible D.I. ({iz} A) inferior al IGA ({iga} A).',
    warn_circuit_vdrop: '{code}: Circuito {label} con c.d.t. ({vdrop}%) superior al límite ({limit}%).',
    warn_rcd_max_circuits: '{code}: Diferencial {rcdIndex} protege {count} circuitos (recomendado máx. 5).',
    warn_iga_icc: '{code}: Icc presunta ({icc} kA) supera poder de corte del IGA ({breaking} kA).',
    warn_earth_touch: '{code}: Tensión de contacto R×IΔn ({ohms} Ω × {sensMa} mA = {volts} V) > 50 V.',
    table_title: 'Datos Técnicos del Cuadro Eléctrico (Editar Valores):',
    col_ref: 'Ref', col_usage: 'Uso / Consumo', col_power: 'Potencia (W)', col_voltage: 'Tensión (V)', col_cable: 'Cable (mm²)', col_tube: 'Tubo (mm)',
    col_length: 'Longitud (m)',
    col_vdrop: 'c.d.t. (%)',
    rcd_without_circuits: 'Diferenciales sin circuitos, no dibujados: {count}. Escribe sus circuitos en las líneas de debajo.',
    unreviewed_badge: 'Sin revisar',
    unreviewed_tooltip: 'Sugerencia automática, pendiente de revisión',
    zoom_in: 'Acercar', zoom_out: 'Alejar', zoom_reset: 'Restablecer',
    zoom_hint: 'Rueda para zoom · arrastra para mover · doble clic para restablecer',

    usage_lighting: 'Alumbrado', usage_general_plugs: 'Tomas de Uso General', usage_bathroom_kitchen: 'Tomas Baño y Cocina Auxiliar',
    usage_laundry: 'Lavadora / Termo', usage_kitchen_oven: 'Cocina y Horno', usage_ev_charger: 'Cargador Vehículo Eléctrico',
    usage_circuit_prefix: 'Circuito',
    output_lang_label: 'Idioma del esquema:',
    output_lang_es: 'ES · Español (REBT)',
    output_lang_en: 'EN · English',
    output_lang_fr: 'FR · Français',
    output_lang_note: 'Español seleccionado por defecto para cumplimiento oficial REBT / Industria.',
  },
  fr: {
    nav_home: 'Accueil', nav_analysis: 'Analyseur IA', nav_unifilar: 'Générateur de schéma', nav_blog: 'Blog',
    brand_sub: 'Unifilar Engine',
    disclaimer: "Cet outil est conçu pour aider les utilisateurs à préparer des schémas de circuits électriques. Il ne remplace pas les connaissances techniques professionnelles : un électricien certifié doit vérifier l'outil avant toute soumission officielle.",
    compliance_title: 'Format conforme à la norme REBT',
    compliance_details: "Brouillon à valider — un installateur agréé doit le valider avant sa présentation officielle en {region}",
    footer: "PanelSafe Unifilar v1.0.0 | Conforme au règlement électrotechnique basse tension espagnol (REBT) - ITC-BT-25 & UNE-EN 60617",

    region_label: 'Communauté autonome (région) :',
    region_placeholder: 'Sélectionnez une communauté...',
    region_metadata_suffix: 'Données régionales obligatoires',
    title_block_section: 'Cartouche du Projet',
    tb_holder_label: 'Titulaire',
    tb_holder_placeholder: 'Nom complet du titulaire',
    tb_address_label: 'Adresse du site',
    tb_address_placeholder: 'Rue, numéro, ville',
    tb_cups_label: 'CUPS',
    tb_date_label: 'Date',
    show_title_block: 'Afficher le cartouche dans SVG',
    show_legend: 'Afficher la légende dans SVG',

    editor_title: 'Éditeur de code abrégé',
    editor_help: "Saisissez la disposition du tableau au format abrégé, ou utilisez les macros ci-dessous pour préremplir les circuits courants.",
    macros_label: 'Ajouter des circuits (REBT) :',
    insert_main_line: '+ Ligne principale (IGA/SPD/RCD)',
    insert_main_title: 'Insérer les lignes standard de protection générale',
    insert_circuit_title: 'Insérer le standard',
    editor_placeholder: '// Écrivez le schéma ici :\n[IGA:40A:2P] -> [SPD] -> [RCD:40A:30mA:2P]\n[PIA:10A:1.5mm:T18] -> C1\n[PIA:16A:2.5mm:T20] -> C2',

    visualizer_title: 'Schéma unifilaire officiel (UNE-EN 60617)',
    download_png: 'Télécharger PNG',
    download_svg: 'Télécharger SVG',
    print_pdf: 'Imprimer / Enregistrer en PDF',
    empty_state: "Aucun disjoncteur détecté. Téléversez une photo dans l'onglet Analyse ou saisissez les circuits dans l'éditeur à gauche.",
    main_feed_title: 'Alimentation principale / Dérivation individuelle (D.I.)',
    main_feed_conductor: 'Conducteurs',
    main_feed_cable: 'Type de câble',
    main_feed_conduit: 'Conduit / Gaine (mm)',
    supply_type: 'Alimentation',
    supply_single: 'Monophasé 230 V',
    supply_three: 'Triphasé 400 V',
    di_material: 'Matériau',
    di_length: 'Long. D.I. (m)',
    di_method: 'Méthode (UNE)',
    di_meter_loc: 'Emplacement compteur',
    meter_cpm: 'Individuel CPM (1,5%)',
    meter_parcial: 'Partiel (1,0%)',
    meter_centralizado: 'Centralisé (0,5%)',
    cgp_fuse: 'Fusible CGP',
    earthing_system: 'Schéma Terre',
    earth_resistance: 'Rés. Terre (Ω)',
    pe_spec: 'Mise à la terre',
    iga_curve: 'Courbe IGA',
    iga_breaking: 'Pouvoir coupure',
    rebt_summary_title: 'Vérification REBT en direct (ITC-BT-15 / 19 / 25)',
    max_power_label: 'Puissance Max. Admissible',
    di_vdrop_label: 'Chute Tension D.I.',
    di_ampacity_label: 'Courant Admissible Iz',
    rebt_ok: 'Vérifications REBT conformes (0 alerte)',
    warn_di_min_section: '{code} : Section D.I. ({section} mm² {material}) inférieure au minimum ({min} mm²).',
    warn_di_vdrop: '{code} : Chute de tension D.I. ({vdrop}%) supérieure à la limite ({limit}%).',
    warn_di_ampacity: '{code} : Courant admissible D.I. ({iz} A) inférieur au calibre IGA ({iga} A).',
    warn_circuit_vdrop: '{code} : Circuit {label} avec chute ({vdrop}%) supérieure à la limite ({limit}%).',
    warn_rcd_max_circuits: '{code} : Différentiel {rcdIndex} protège {count} circuits (max recommandé 5).',
    warn_iga_icc: '{code} : Icc présumée ({icc} kA) dépasse le pouvoir de coupure IGA ({breaking} kA).',
    warn_earth_touch: '{code} : Tension de contact R×IΔn ({ohms} Ω × {sensMa} mA = {volts} V) > 50 V.',
    table_title: 'Données techniques du tableau électrique (modifier les valeurs) :',
    col_ref: 'Réf', col_usage: 'Usage / Charge', col_power: 'Puissance (W)', col_voltage: 'Tension (V)', col_cable: 'Câble (mm²)', col_tube: 'Gaine (mm)',
    col_length: 'Longueur (m)',
    col_vdrop: 'ΔU (%)',
    rcd_without_circuits: 'Différentiels sans circuit, non dessinés : {count}. Écrivez leurs circuits sur les lignes en dessous.',
    unreviewed_badge: 'Non vérifié',
    unreviewed_tooltip: 'Suggestion automatique, en attente de vérification',
    zoom_in: 'Zoomer', zoom_out: 'Dézoomer', zoom_reset: 'Réinitialiser',
    zoom_hint: 'Molette pour zoomer · glisser pour déplacer · double-clic pour réinitialiser',

    usage_lighting: 'Éclairage', usage_general_plugs: 'Prises usage général', usage_bathroom_kitchen: 'Prises salle de bain et cuisine auxiliaire',
    usage_laundry: 'Lave-linge / Chauffe-eau', usage_kitchen_oven: 'Cuisine et four', usage_ev_charger: 'Chargeur véhicule électrique',
    usage_circuit_prefix: 'Circuit',
    output_lang_label: 'Langue du schéma :',
    output_lang_es: 'ES · Español (REBT)',
    output_lang_en: 'EN · English',
    output_lang_fr: 'FR · Français',
    output_lang_note: 'Espagnol sélectionné par défaut pour la conformité officielle REBT.',
  },
};

const LanguageContext = createContext(null);

export function LanguageProvider({ children }) {
  const [lang, setLangState] = useState(() => {
    const saved = localStorage.getItem(STORAGE_KEY);
    return translations[saved] ? saved : 'es';
  });

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const setLang = (newLang) => {
    if (!translations[newLang]) return;
    setLangState(newLang);
    localStorage.setItem(STORAGE_KEY, newLang);
  };

  const t = (key, vars) => {
    let str = (translations[lang] && translations[lang][key]) || translations.en[key] || key;
    if (vars) {
      Object.entries(vars).forEach(([k, v]) => {
        str = str.replace(`{${k}}`, v);
      });
    }
    return str;
  };

  return (
    <LanguageContext.Provider value={{ lang, setLang, t }}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  const ctx = useContext(LanguageContext);
  if (!ctx) throw new Error('useLanguage must be used within a LanguageProvider');
  return ctx;
}
