/**
 * ============================================================================
 * JEE Local Chapter Intelligence Engine (Zero-AI, 100% Offline, Instant)
 * File Name for GitHub: local-chapter-engine.js
 * Version: 5.3.0
 * ============================================================================
 * Automatically upgrades window.JEELocalVisionEngine.classifyQuestion,
 * learnCorrection, and analyzeDocument chapter tagging while leaving all
 * PDF geometry, 2D border snapping, and cross-page stitching untouched.
 *
 * Key v5.3.0 Upgrades:
 *  0. Anti-Lock Subject Switching & Maths/Chemistry Disambiguation:
 *     - Separates explicit user subject locks from soft running section priors
 *       so a missed "MATHEMATICS" banner can never trap Maths questions in
 *       Chemistry at 44% confidence.
 *     - Handles all JEE section headers (PART-III (MATHEMATICS), SECTION-C: MATH,
 *       standalone MATHEMATICS, OCR typos like MATHEMAT1CS).
 *     - Removes false-positive Chemistry Tier-3 collisions on Maths words
 *       (period, group, element, geometry, volume, equivalent, conjugate,
 *       substitution, elimination, symmetry, identical, complex) and adds
 *       Mathematics smart fallbacks & cross-subject guards.
 *  Previous v5.1/v5.2 Upgrades:
 *  1. Optional Subject-Wise Test Syllabus Scope (`allowedChapters`):
 *     Hard-restricts classification per subject to only the chapters present
 *     in the uploaded test paper (leaves any unselected subject unrestricted).
 *  2. Zero Single-Page Prior Poisoning:
 *     Fixes the v5.0 bug where 2 Mole Concept / WPE questions on Page 1
 *     poisoned Stereochemistry / SHM on subsequent pages with +8.2 fake prior.
 *  3. Deep Stereochemistry, SHM vs WPE, Organic & Mechanics Overhaul:
 *     - Full Stereochemistry lexicon (enantiomers, diastereomers, meso, dl,
 *       chiral/achiral, R/S, E/Z, CIP, POS/COS/AOS, Newman/Fischer/chair,
 *       gauche/anti/eclipsed/staggered, GI/OI, isomer counting, DBE, etc.)
 *     - Full SHM vs WPE separation (spring + KE/PE/v_max/a_max/mean/extreme/
 *       phase/amplitude/pendulum/U-tube stays SHM; WPE only wins when zero
 *       SHM/oscillation signals exist)
 *     - Smart domain-aware fallback (never dumps organic/stereochemistry into
 *       Mole Concept or mechanics into Basic Mathematics!)
 *  4. Contrastive Self-Learning Memory (Positive + Mistake Penalty):
 *     Learns from every edit in Review Studio AND on main feed cards, storing
 *     scientific unigrams (including 2-char tokens like pH, Kp, GI, OI, dl,
 *     R/S, E/Z), bigrams, chemical formulas, AND negative mistake penalties!
 * ============================================================================
 */
(function (globalScope) {
    'use strict';

    const VERSION = '5.3.0';
    const NB_STORAGE_KEY = 'jee_local_chapter_nb_v5';

    // Exact canonical chapter strings matching app.js JEE_CHAPTERS (Zero duplicates!)
    const CANONICAL_CHAPTERS = {
        Physics: [
            "Basic Mathematics",
            "Units and Measurements, Errors and Experiments",
            "Vectors",
            "Rectilinear Motion",
            "Projectile Motion",
            "Relative Motion",
            "Circular Kinematics",
            "Newton's Laws of Motion",
            "Work, Power and Energy",
            "COM, Momentum and Collision",
            "Rigid Body Mechanics",
            "Mechanical properties of Solids (Elasticity)",
            "Thermometry",
            "Thermal Expansion",
            "Calorimetry",
            "Heat Transfer",
            "Kinetic Theory of Gases",
            "Thermodynamics",
            "Fluid Mechanics",
            "Simple Harmonic Motion",
            "Transverse waves (String Waves)",
            "Longitudinal Waves (Sound Waves)",
            "Gravitation",
            "Electrostatics & Capacitors",
            "Current Electricity",
            "Moving Charges & Magnetism",
            "EMI & Alternating Current",
            "Ray & Wave Optics",
            "Modern Physics & Semiconductors"
        ],
        Chemistry: [
            "Some Basic Concepts of Chemistry (Mole Concept)",
            "Atomic Structure",
            "Periodic Classification",
            "Chemical Bonding",
            "Gaseous States",
            "Thermodynamics",
            "Chemical Equilibrium",
            "Ionic Equilibrium",
            "Redox Reactions",
            "Equivalent Concept and Volumetric Analysis",
            "IUPAC Nomenclature",
            "GOC-I",
            "GOC-II",
            "Stereochemistry",
            "Hydrocarbons",
            "Hydrogen",
            "s-Block Elements",
            "Environmental Chemistry",
            "p-Block Elements",
            "Electrochemistry & Kinetics",
            "Solutions & Colligative Properties",
            "Coordination Compounds",
            "Carbonyl Compounds, Alcohols & Acids",
            "Amines & Biomolecules"
        ],
        Mathematics: [
            "Basic Maths",
            "Sets",
            "Relations",
            "Introduction to Functions (PU)",
            "Linear Inequalities PU",
            "Fundamentals-1 & 2",
            "Quadratic Equations and Expressions",
            "Quadratic Equations & Complex Numbers",
            "Sequence and Series",
            "Binomial Theorem for any index",
            "Permutations and Combinations",
            "Trigonometric Ratios and Identities",
            "Trigonometric Equations and Inequalities",
            "Properties of Triangles",
            "Introduction to Co-ordinate Geometry",
            "Straight Lines",
            "Pair of Lines",
            "Circles",
            "Parabola",
            "Ellipse",
            "Hyperbola",
            "Introduction to 3D Geometry PU",
            "Statistics",
            "Limits PU",
            "Methods of Differentiation",
            "Functions",
            "Probability PU",
            "Matrices & Determinants",
            "Application of Derivatives (AOD)",
            "Indefinite & Definite Integration",
            "Differential Equations & Area",
            "Vectors & 3D Geometry"
        ]
    };

    const LEGACY_ALIAS_MAP = {
        'Physics::Kinematics': 'Rectilinear Motion',
        'Physics::Laws of Motion & Friction': "Newton's Laws of Motion",
        'Physics::Work, Energy & Power': 'Work, Power and Energy',
        'Physics::Center of Mass & Collisions': 'COM, Momentum and Collision',
        'Physics::Rotational Mechanics': 'Rigid Body Mechanics',
        'Physics::Fluids & Properties of Matter': 'Fluid Mechanics',
        'Physics::Thermodynamics & KTG': 'Thermodynamics',
        'Physics::Oscillations & Waves': 'Simple Harmonic Motion',
        'Chemistry::Mole Concept & Stoichiometry': 'Some Basic Concepts of Chemistry (Mole Concept)',
        'Chemistry::Chemical & Ionic Equilibrium': 'Chemical Equilibrium',
        'Chemistry::Thermodynamics & Thermochemistry': 'Thermodynamics',
        'Chemistry::p, d & f-Block Elements': 'p-Block Elements',
        'Chemistry::General Organic Chemistry (GOC)': 'GOC-I',
        'Chemistry::Hydrocarbons & Haloalkanes': 'Hydrocarbons',
        'Mathematics::Sequences & Series': 'Sequence and Series',
        'Mathematics::Permutations & Combinations': 'Permutations and Combinations',
        'Mathematics::Limits, Continuity & Differentiability': 'Limits PU',
        'Mathematics::Probability & Trigonometry': 'Probability PU'
    };

    function canonicalizeChapter(subject, chapter) {
        if (!subject || !chapter) return chapter;
        return LEGACY_ALIAS_MAP[`${subject}::${chapter}`] || chapter;
    }

    // ========================================================================
    // 1. SCIENTIFIC & OCR TEXT NORMALIZER (Preserves Case Channel + Clean Lower)
    // ========================================================================
    const SUB_MAP = { '₀':'0','₁':'1','₂':'2','₃':'3','₄':'4','₅':'5','₆':'6','₇':'7','₈':'8','₉':'9','₊':'+','₋':'-' };
    const SUP_MAP = { '⁰':'0','¹':'1','²':'2','³':'3','⁴':'4','⁵':'5','⁶':'6','⁷':'7','⁸':'8','⁹':'9','⁺':'+','⁻':'-' };
    const GREEK_MAP = {
        'Δ':' delta ', '∆':' delta ', 'δ':' delta ',
        'μ':' mu ', 'µ':' mu ',
        'ω':' omega ', 'Ω':' ohm ',
        'λ':' lambda ', 'ε':' epsilon ', 'ϵ':' epsilon ',
        'ρ':' rho ', 'η':' eta ', 'τ':' tau ',
        'σ':' sigma ', 'θ':' theta ', 'φ':' phi ', 'ϕ':' phi ',
        'α':' alpha ', 'β':' beta ', 'γ':' gamma ',
        'π':' pi ', '°':' deg ', 'Å':' angstrom ',
        '×':' x ', '÷':' / ', '−':'-', '–':'-', '—':'-',
        '≥':' >= ', '≤':' <= ', '≠':' != ', '≈':' ~ ', '∝':' proportional ',
        '→':' -> ', '⇌':' <=> ', '⇄':' <=> ', '↔':' <-> ',
        '∫':' integral ', '∑':' sum ', '∞':' infinity ', '√':' sqrt '
    };

    function normalizeScientificText(rawInput) {
        let s = String(rawInput || '');
        if (!s) return { raw: '', cased: '', lower: '', goalCased: '', goalLower: '' };

        s = s.replace(/[₀-₉₊₋]/g, ch => SUB_MAP[ch] || ch);
        s = s.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻]/g, ch => SUP_MAP[ch] || ch);
        s = s.replace(/[Δ∆δμµωΩλεϵρητσθφϕαβγπ°Å×÷−–—≥≤≠≈∝→⇌⇄↔∫∑∞√]/g, ch => GREEK_MAP[ch] || ch);

        s = s
            .replace(/\bp\s+H\b/g, 'pH')
            .replace(/\bp\s+OH\b/g, 'pOH')
            .replace(/\bp\s+K\s*a\b/g, 'pKa')
            .replace(/\bp\s+K\s*b\b/g, 'pKb')
            .replace(/\bK\s*_?\s*sp\b/g, 'Ksp')
            .replace(/\bK\s*_?\s*p\b/g, 'Kp')
            .replace(/\bK\s*_?\s*c\b/g, 'Kc')
            .replace(/\bK\s*_?\s*a\b/g, 'Ka')
            .replace(/\bK\s*_?\s*b\b/g, 'Kb')
            .replace(/\bK\s*_?\s*w\b/g, 'Kw')
            .replace(/\bS\s*N\s*1\b/g, 'SN1')
            .replace(/\bS\s*N\s*2\b/g, 'SN2')
            .replace(/\bE\s*1\s*cb\b/gi, 'E1cb')
            .replace(/\bI\s*U\s*P\s*A\s*C\b/gi, 'IUPAC')
            .replace(/\bV\s*S\s*E\s*P\s*R\b/gi, 'VSEPR')
            .replace(/\bS\s*\.?\s*H\s*\.?\s*M\s*\.?\b/g, 'SHM')
            .replace(/\bC\s*\.?\s*O\s*\.?\s*M\s*\.?\b/g, 'COM')
            .replace(/\bE\s*M\s*F\b/gi, 'emf')
            .replace(/\bk\s*J\s*\/\s*mol/gi, 'kJ/mol')
            .replace(/\bk\s*cal\s*\/\s*mol/gi, 'kcal/mol')
            .replace(/\bJ\s*\/\s*mol/gi, 'J/mol')
            .replace(/\bm\s*\/\s*s\s*2\b/gi, 'm/s2')
            .replace(/\bm\s+s\s*-\s*2\b/gi, 'm/s2')
            .replace(/\bm\s*\/\s*s\b/gi, 'm/s')
            .replace(/\bN\s*\/\s*m\b/g, 'N/m')
            .replace(/\brad\s*\/\s*s\b/gi, 'rad/s')
            .replace(/\bdelta\s*_?\s*H\b/gi, 'deltaH')
            .replace(/\bdelta\s*_?\s*G\b/gi, 'deltaG')
            .replace(/\bdelta\s*_?\s*S\b/gi, 'deltaS')
            .replace(/\bdelta\s*_?\s*U\b/gi, 'deltaU')
            .replace(/\bdelta\s*_?\s*E\b/gi, 'deltaE')
            .replace(/\bdelta\s*_?\s*T\b/gi, 'deltaT')
            .replace(/[\r\n\t]+/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();

        const lower = s.toLowerCase();

        const goalParts = [];
        const askRx = /(?:find|calculate|determine|compute|evaluate|obtain|what\s+is|what\s+are|which\s+of\s+the\s+following|arrange|correct\s+order|decreasing\s+order|increasing\s+order|major\s+product|the\s+ratio\s+of|the\s+value\s+of|iupac\s+name|how\s+many|minimum\s+value|maximum\s+value|maximum\s+amplitude|time\s+period\s+of|identify\s+the|relationship\s+between|total\s+number\s+of)[^.?!]{0,220}/gi;
        let m;
        while ((m = askRx.exec(s)) !== null) {
            goalParts.push(m[0]);
        }
        const sentences = s.split(/(?<=[.?!])\s+/).filter(Boolean);
        if (sentences.length > 0) {
            goalParts.push(sentences[sentences.length - 1]);
        }
        const goalCased = goalParts.join(' ');
        const goalLower = goalCased.toLowerCase();

        return { raw: rawInput, cased: s, lower, goalCased, goalLower };
    }

    // ========================================================================
    // 2. SECTION HEADER & SUBJECT DETECTOR (v5.3.0 — OCR-Resilient)
    // ========================================================================
    function detectExplicitSectionSubject(headerText) {
        const raw = String(headerText || '').trim();
        if (!raw) return null;
        // Normalize common OCR typos in uppercase headers (e.g. PHYS1CS, CHEM1STRY, MATHEMAT1CS)
        const h = raw
            .toUpperCase()
            .replace(/PHYS[1I|!]CS/g, 'PHYSICS')
            .replace(/CHEM[1I|!]STRY/g, 'CHEMISTRY')
            .replace(/MATHEMAT[1I|!]CS/g, 'MATHEMATICS')
            .replace(/MATHEIVIATICS/g, 'MATHEMATICS')
            .replace(/\s+/g, ' ')
            .trim();

        const sep = String.raw`[\s\-:–—.,/|()\[\]]{0,14}`;
        const secPre = String.raw`\b(?:PART|SECTION|SEC|SUBJECT|SUB|PAPER|TEST|BOOKLET|MODULE)${sep}(?:[IVX]{1,4}|[1-4]|[A-D])?${sep}`;

        const pExplicit = new RegExp(`${secPre}PHYSICS\\b|\\bPHYSICS${sep}(?:SECTION|PART|SEC|SHEET|DPP|ASSIGNMENT|PAPER|TEST|MODULE)\\b`, 'i').test(h);
        const cExplicit = new RegExp(`${secPre}CHEMISTRY\\b|\\bCHEMISTRY${sep}(?:SECTION|PART|SEC|SHEET|DPP|ASSIGNMENT|PAPER|TEST|MODULE)\\b`, 'i').test(h);
        const mExplicit = new RegExp(`${secPre}(?:MATHEMATICS|MATHS|MATH)\\b|\\b(?:MATHEMATICS|MATHS|MATH)${sep}(?:SECTION|PART|SEC|SHEET|DPP|ASSIGNMENT|PAPER|TEST|MODULE)\\b`, 'i').test(h);

        const explicitHits = [pExplicit && 'Physics', cExplicit && 'Chemistry', mExplicit && 'Mathematics'].filter(Boolean);
        if (explicitHits.length === 1) return explicitHits[0];

        // Catch standalone subject headers (e.g. "MATHEMATICS", "PART - 3 (MATHS)", "PHYSICS - JEE MAIN")
        // Only when the header snippet is concise (< 120 chars) and mentions ONLY ONE subject!
        if (h.length <= 120) {
            const pBare = /\bPHYSICS\b/i.test(h);
            const cBare = /\bCHEMISTRY\b/i.test(h);
            const mBare = /\b(?:MATHEMATICS|MATHS|MATH)\b/i.test(h);
            const bareHits = [pBare && 'Physics', cBare && 'Chemistry', mBare && 'Mathematics'].filter(Boolean);
            if (bareHits.length === 1) return bareHits[0];
        }
        return null;
    }

    // ========================================================================
    // 3. COMPREHENSIVE JEE SYLLABUS KNOWLEDGE BASE (85 Canonical Chapters)
    // ========================================================================
    const CHAPTER_KB = {
        // ====================================================================
        // PHYSICS (29 Canonical Chapters)
        // ====================================================================
        "Physics::Basic Mathematics": {
            hdr: [/basic\s*math/i, /mathematical\s*tools/i],
            t1: [/binomial\s*approximation/i, /small\s*angle\s*approximation/i, /rate\s*of\s*change\s*of\s*area/i],
            t2: [/dy\/dx/i, /slope\s*of\s*tangent/i, /maxima\s*and\s*minima/i, /definite\s*integral/i, /average\s*value\s*of\s*function/i],
            t3: [/differentiation/i, /integration/i, /trigonometr/i, /logarithm/i]
        },
        "Physics::Units and Measurements, Errors and Experiments": {
            hdr: [/unit.*measurement/i, /error.*experiment/i, /dimension/i],
            t1: [/vernier\s*call?iper/i, /screw\s*gauge/i, /spherometer/i, /least\s*count/i, /zero\s*error/i, /dimensional\s*formula/i, /dimensions\s*of\b/i, /dimensionally\s*correct/i, /significant\s*figures?/i, /percentage\s*error/i, /fractional\s*error/i, /relative\s*error/i, /pitch\s*of\s*screw/i, /main\s*scale\s*division/i, /vernier\s*scale\s*division/i, /circular\s*scale\s*division/i],
            t2: [/\[M[^\]]*L[^\]]*T[^\]]*\]/, /dimensionless/i, /fundamental\s*quantit/i, /derived\s*unit/i, /SI\s*unit\s*of/i, /random\s*error/i, /systematic\s*error/i, /parallax/i, /order\s*of\s*magnitude/i, /error\s*in\s*measurement/i, /absolute\s*error/i, /precision\s*and\s*accuracy/i, /metre\s*bridge.*error/i],
            t3: [/measurement/i, /experiment/i, /uncertainty/i, /unit/i, /scale/i]
        },
        "Physics::Vectors": {
            hdr: [/\bvectors?\b/i],
            t1: [/unit\s*vector\s*(?:along|perpendicular|normal)/i, /resultant\s*of\s*two\s*vectors/i, /dot\s*product\s*of\s*two\s*vectors/i, /cross\s*product\s*of\s*two\s*vectors/i, /scalar\s*product/i, /vector\s*product/i, /parallelogram\s*law\s*of\s*vector/i, /triangle\s*law\s*of\s*vector/i, /polygon\s*law\s*of\s*vector/i, /coplanar\s*vectors/i, /lami'?s\s*theorem/i],
            t2: [/\bi\s*\^\s*[+-].*j\s*\^/i, /\b[a-z]\s*i\s*[+-]\s*\d*\s*j\s*[+-]\s*\d*\s*k\b/i, /angle\s*between\s*(?:two\s*)?vectors/i, /projection\s*of\s*vector/i, /component\s*of\s*vector/i, /orthogonal\s*vectors/i, /null\s*vector/i, /position\s*vector/i, /magnitude\s*of\s*resultant/i],
            t3: [/resultant/i, /magnitude/i, /direction\s*cosine/i, /perpendicular/i]
        },
        "Physics::Rectilinear Motion": {
            hdr: [/rectilinear/i, /1d\s*motion/i, /motion\s*in\s*(?:a\s*)?straight\s*line/i, /kinematics\s*1d/i],
            t1: [/distance\s*travelled\s*in\s*n\s*th\s*second/i, /retards?\s*uniformly/i, /uniform\s*retardation/i, /stopping\s*distance/i, /braking\s*distance/i, /velocity\s*-\s*time\s*graph/i, /position\s*-\s*time\s*graph/i, /acceleration\s*-\s*time\s*graph/i, /v\s*-\s*t\s*graph/i, /x\s*-\s*t\s*graph/i, /a\s*-\s*t\s*graph/i, /v\s*-\s*x\s*graph/i, /dropped\s*from\s*(?:a\s*)?(?:height|tower|balloon)/i, /thrown\s*vertically\s*(?:upward|downward)/i, /free\s*fall/i],
            t2: [/starts?\s*from\s*rest/i, /uniform\s*acceleration/i, /constant\s*acceleration/i, /average\s*velocity/i, /average\s*speed/i, /instantaneous\s*velocity/i, /instantaneous\s*acceleration/i, /displacement\s*in/i, /moves?\s*along\s*(?:a\s*)?(?:straight\s*line|x-axis)/i, /x\s*=\s*\d*t/i, /v\s*=\s*\d*t/i, /m\/s2/i, /m\/s\b/i, /gravity\s*g\s*=/i, /reaches?\s*ground/i],
            t3: [/particle/i, /velocity/i, /acceleration/i, /displacement/i, /distance/i, /speed/i]
        },
        "Physics::Projectile Motion": {
            hdr: [/projectile/i, /2d\s*motion/i],
            t1: [/projectile/i, /horizontal\s*range/i, /equation\s*of\s*trajectory/i, /time\s*of\s*flight/i, /angle\s*of\s*projection/i, /projected\s*(?:horizontally|up\s*an\s*inclined|down\s*an\s*inclined|at\s*an\s*angle)/i, /maximum\s*height\s*(?:attained|reached)/i, /range\s*on\s*(?:the\s*)?inclined\s*plane/i, /parabolic\s*path/i, /grazes?\s*(?:the\s*)?(?:top|wall)/i],
            t2: [/thrown\s*at\s*(?:an\s*)?angle/i, /fired\s*at\s*(?:an\s*)?angle/i, /launched\s*at/i, /trajectory/i, /highest\s*point\s*of\s*(?:its\s*)?path/i, /hits?\s*the\s*(?:ground|target)\s*at\s*(?:a\s*)?horizontal/i, /u\s*2\s*sin\s*2\s*theta/i, /g\s*x\s*2/i, /inclined\s*plane.*projected/i],
            t3: [/horizontal/i, /vertical\s*component/i, /range/i, /fired/i, /thrown/i]
        },
        "Physics::Relative Motion": {
            hdr: [/relative\s*motion/i, /relative\s*velocity/i],
            t1: [/river\s*-\s*boat/i, /swimmer.*river/i, /boat.*river/i, /river\s*flows?/i, /stream\s*flows?/i, /rain.*umbrella/i, /raindrops?.*falling\s*vertically/i, /man\s*(?:walking|running).*rain/i, /minimum\s*distance\s*of\s*approach/i, /closest\s*approach.*(?:ships?|particles?|cars?|boats?)/i, /relative\s*velocity/i, /relative\s*acceleration/i, /flag\s*flutter/i, /wind\s*appears?\s*to\s*blow/i, /overtakes?\s*(?:the\s*)?(?:other|train|car|bus)/i, /two\s*trains?.*(?:opposite|same)\s*direction/i, /escalator/i],
            t2: [/shortest\s*path.*river/i, /shortest\s*time.*river/i, /drift\s*of\s*(?:the\s*)?(?:boat|swimmer)/i, /still\s*water/i, /upstream/i, /downstream/i, /with\s*respect\s*to\s*(?:the\s*)?(?:car|train|lift|elevator|ground|man|observer)/i, /chase/i, /catch\s*the\s*bus/i, /aeroplane.*wind/i],
            t3: [/observer/i, /frame\s*of\s*reference/i, /drift/i, /relative/i]
        },
        "Physics::Circular Kinematics": {
            hdr: [/circular\s*(?:motion|kinematics)/i],
            t1: [/centripetal\s*acceleration/i, /tangential\s*acceleration/i, /radial\s*acceleration/i, /banking\s*of\s*(?:road|track)/i, /banked\s*(?:road|curve|track)/i, /conical\s*pendulum/i, /centrifugal\s*force/i, /angular\s*acceleration.*circular/i, /non\s*-?\s*uniform\s*circular\s*motion/i, /uniform\s*circular\s*motion/i, /death\s*well/i, /rotor\s*ride/i],
            t2: [/circular\s*(?:path|track|orbit|arc|turn|ring)/i, /radius\s*of\s*curvature/i, /v\s*2\s*\/\s*R/i, /omega\s*2\s*R/i, /rad\/s/i, /revolutions?\s*per\s*(?:minute|second)/i, /\brpm\b/i, /skidding\s*on\s*(?:a\s*)?(?:curved|circular)/i, /turn\s*of\s*radius/i, /angular\s*speed/i, /angular\s*velocity/i, /centripetal\s*force/i],
            t3: [/circular/i, /curve/i, /radius/i, /revolving/i, /rotates/i]
        },
        "Physics::Newton's Laws of Motion": {
            hdr: [/newton'?s\s*law/i, /\bnlm\b/i, /laws?\s*of\s*motion/i, /\bfriction\b/i],
            t1: [/newton'?s\s*(?:first|second|third|1st|2nd|3rd)\s*law/i, /free\s*body\s*diagram/i, /pseudo\s*force/i, /atwood\s*machine/i, /coefficient\s*of\s*(?:static|kinetic|limiting)?\s*friction/i, /angle\s*of\s*repose/i, /angle\s*of\s*friction/i, /limiting\s*friction/i, /static\s*friction/i, /kinetic\s*friction/i, /normal\s*reaction/i, /tension\s*in\s*(?:the\s*)?(?:string|rope|cord|cable|chain)/i, /constraint\s*relation/i, /wedge\s*constraint/i, /spring\s*balance/i, /weighing\s*machine/i, /apparent\s*weight.*(?:lift|elevator)/i],
            t2: [/pulley/i, /inclined\s*plane/i, /rough\s*(?:horizontal|inclined|surface|floor|plane)/i, /smooth\s*(?:wedge|incline|pulley|horizontal)/i, /massless\s*string/i, /inextensible\s*string/i, /frictionless\s*(?:pulley|surface|floor)/i, /blocks?\s*(?:of\s*mass|placed\s*(?:one\s*)?over)/i, /contact\s*force/i, /force\s*of\s*friction/i, /starts?\s*slipping/i, /just\s*begins?\s*to\s*(?:move|slide)/i, /elevator\s*(?:moving|accelerating)/i, /lift\s*(?:moving|accelerating)/i, /mu\s*=\s*0?\.\d/i, /string\s*is\s*cut/i],
            t3: [/block/i, /wedge/i, /tension/i, /friction/i, /string/i, /force/i]
        },
        "Physics::Work, Power and Energy": {
            hdr: [/work.*power.*energy/i, /work.*energy/i, /\bwpe\b/i],
            t1: [/work\s*-?\s*energy\s*theorem/i, /conservative\s*force/i, /non\s*-?\s*conservative\s*force/i, /potential\s*energy\s*(?:function|curve|graph)/i, /u\s*\(\s*x\s*\)\s*=/i, /stable\s*equilibrium.*unstable/i, /vertical\s*circle/i, /vertical\s*circular\s*motion/i, /complete\s*the\s*vertical\s*circle/i, /string\s*(?:becomes?|goes?)\s*slack/i, /maximum\s*(?:compression|elongation|extension)\s*(?:of|in)\s*(?:the\s*)?spring/i, /work\s*done\s*by\s*(?:the\s*)?(?:force|gravity|friction|spring|tension|normal)/i, /conservation\s*of\s*mechanical\s*energy/i, /instantaneous\s*power/i, /average\s*power/i, /looping\s*the\s*loop/i],
            t2: [/kinetic\s*energy/i, /potential\s*energy/i, /mechanical\s*energy/i, /spring\s*potential/i, /1\/2\s*k\s*x\s*2/i, /dU\/dx/i, /F\s*=\s*-?\s*dU/i, /power\s*delivered/i, /horse\s*power/i, /\bwatt\b/i, /\bjoule\b/i, /efficiency\s*of\s*(?:pump|motor|crane)/i, /water\s*pump/i, /chain\s*hanging\s*over.*table/i, /leaves?\s*(?:the\s*)?(?:hemisphere|sphere|track)/i],
            t3: [/work\s*done/i, /energy/i, /power/i, /compression/i]
        },
        "Physics::COM, Momentum and Collision": {
            hdr: [/center\s*of\s*mass/i, /centre\s*of\s*mass/i, /\bcom\b/i, /collision/i, /momentum/i],
            t1: [/cent(?:er|re)\s*of\s*mass/i, /coefficient\s*of\s*restitution/i, /head\s*-?\s*on\s*(?:elastic|inelastic)?\s*collision/i, /oblique\s*collision/i, /elastic\s*collision/i, /inelastic\s*collision/i, /perfectly\s*inelastic/i, /conservation\s*of\s*linear\s*momentum/i, /recoil\s*(?:velocity|speed)\s*of\s*(?:gun|cannon|wedge|plank)/i, /bullet.*(?:embedded|pierces?|wooden\s*block|ballistic\s*pendulum)/i, /ballistic\s*pendulum/i, /variable\s*mass/i, /rocket\s*propulsion/i, /thrust\s*on\s*(?:the\s*)?rocket/i, /explodes?\s*into\s*(?:two|three|\d)\s*(?:fragments?|pieces?)/i, /impulse\s*-?\s*momentum/i, /cavity\s*is\s*(?:cut|removed)/i],
            t2: [/linear\s*momentum/i, /collides?\s*(?:with|elastically|inelastically)/i, /rebounds?\s*(?:from|to\s*a\s*height)/i, /bounces?\s*(?:repeatedly|from\s*floor)/i, /impulse\s*(?:imparted|applied|exerted)/i, /man\s*walks?\s*on\s*(?:a\s*)?(?:plank|boat|trolley)/i, /shift\s*in\s*(?:the\s*)?(?:plank|boat|wedge|com)/i, /fragments?/i, /sand\s*drops?\s*on.*conveyor/i, /reduced\s*mass/i],
            t3: [/collision/i, /momentum/i, /impulse/i, /recoil/i, /bullet/i, /shell/i]
        },
        "Physics::Rigid Body Mechanics": {
            hdr: [/rigid\s*body/i, /rotation/i, /\brbd\b/i, /\brbm\b/i],
            t1: [/moment\s*of\s*inertia/i, /parallel\s*axis\s*theorem/i, /perpendicular\s*axis\s*theorem/i, /radius\s*of\s*gyration/i, /pure\s*rolling/i, /rolling\s*without\s*slipping/i, /rolls?\s*without\s*slipping/i, /instantaneous\s*axis\s*of\s*rotation/i, /\biaor\b/i, /conservation\s*of\s*angular\s*momentum/i, /angular\s*impulse/i, /toppl(?:e|ing)\s*(?:before|without)/i, /rotational\s*kinetic\s*energy/i, /torque\s*(?:about|acting|required)/i, /hinged\s*(?:rod|bar|door|plate)/i, /pivoted\s*(?:rod|disc|bar)/i, /flywheel/i, /yo\s*-?\s*yo/i],
            t2: [/angular\s*momentum/i, /angular\s*acceleration/i, /rigid\s*body/i, /uniform\s*(?:rod|disc|ring|solid\s*sphere|hollow\s*sphere|solid\s*cylinder|hollow\s*cylinder|lamina|square\s*plate)/i, /pulley\s*of\s*mass\s*[mM].*radius\s*[rR]/i, /rotates?\s*about\s*(?:a\s*)?(?:fixed\s*)?axis/i, /ladder\s*leaning\s*against/i, /rotational\s*equilibrium/i, /coupled?\s*torque/i, /spools?/i, /slipping\s*and\s*rolling/i, /kg\s*m\s*2/i],
            t3: [/torque/i, /rolling/i, /rotational/i, /axis/i, /disc/i, /cylinder/i, /rod/i]
        },
        "Physics::Mechanical properties of Solids (Elasticity)": {
            hdr: [/elasticity/i, /mechanical\s*propert.*solid/i],
            t1: [/young'?s\s*modulus/i, /bulk\s*modulus/i, /shear\s*modulus/i, /modulus\s*of\s*rigidity/i, /poisson'?s\s*ratio/i, /hooke'?s\s*law/i, /breaking\s*stress/i, /ultimate\s*tensile\s*strength/i, /elastic\s*potential\s*energy\s*per\s*unit\s*volume/i, /strain\s*energy\s*density/i, /stress\s*-\s*strain\s*(?:curve|graph)/i, /compressibility\s*of\s*(?:liquid|solid|water)/i, /elastomer/i, /yield\s*point/i],
            t2: [/longitudinal\s*stress/i, /tensile\s*stress/i, /shearing\s*stress/i, /volumetric\s*strain/i, /lateral\s*strain/i, /longitudinal\s*strain/i, /elongation\s*of\s*(?:the\s*)?(?:wire|rod|bar)\s*(?:under|due\s*to\s*(?:its\s*)?own\s*weight)/i, /cross\s*-?\s*sectional\s*area.*wire/i, /steel\s*wire.*brass\s*wire/i, /elastic\s*limit/i, /N\/m2/i, /GPa/i, /MPa/i],
            t3: [/stress/i, /strain/i, /modulus/i, /wire/i, /elastic/i]
        },
        "Physics::Thermometry": {
            hdr: [/thermometry/i],
            t1: [/faulty\s*thermometer/i, /platinum\s*resistance\s*thermometer/i, /constant\s*volume\s*gas\s*thermometer/i, /ice\s*point.*steam\s*point/i, /triple\s*point\s*of\s*water/i, /celsius.*fahrenheit/i, /fahrenheit.*celsius/i, /kelvin\s*scale.*celsius/i, /new\s*temperature\s*scale/i],
            t2: [/thermometer\s*reads/i, /lower\s*fixed\s*point/i, /upper\s*fixed\s*point/i, /freezing\s*point.*boiling\s*point.*scale/i, /thermocouple\s*thermometer/i, /pyrometer/i],
            t3: [/thermometer/i, /celsius/i, /fahrenheit/i, /temperature\s*scale/i]
        },
        "Physics::Thermal Expansion": {
            hdr: [/thermal\s*expansion/i],
            t1: [/coefficient\s*of\s*(?:linear|superficial|areal|cubical|volume|apparent|real)\s*expansion/i, /thermal\s*expansion/i, /bimetallic\s*strip/i, /thermal\s*stress/i, /apparent\s*expansion\s*of\s*liquid/i, /anomalous\s*expansion\s*of\s*water/i, /pendulum\s*clock.*(?:gains?|loses?)\s*time/i, /steel\s*scale.*correct\s*at/i, /metallic\s*tape.*temperature/i],
            t2: [/alpha\s*=.*10\s*-\s*[456]/i, /gamma\s*=\s*3\s*alpha/i, /beta\s*=\s*2\s*alpha/i, /expands?\s*when\s*heated/i, /heated\s*from.*to.*deg\s*C/i, /liquid\s*overflows/i, /tightly\s*fit.*ring.*wheel/i, /gap\s*between\s*rails/i, /change\s*in\s*moment\s*of\s*inertia.*temperature/i],
            t3: [/expansion/i, /heated/i, /temperature\s*rise/i, /rod.*length/i]
        },
        "Physics::Calorimetry": {
            hdr: [/calorimetry/i],
            t1: [/water\s*equivalent\s*of\s*(?:the\s*)?calorimeter/i, /principle\s*of\s*calorimetry/i, /latent\s*heat\s*of\s*(?:fusion|vaporisation|vaporization)/i, /specific\s*heat\s*capacity/i, /copper\s*calorimeter/i, /ice\s*at\s*-?\d+.*(?:water|steam)\s*at/i, /steam\s*at\s*100.*(?:ice|water)/i, /final\s*temperature\s*of\s*(?:the\s*)?mixture/i, /amount\s*of\s*ice\s*(?:melted|left|remaining)/i, /mechanical\s*equivalent\s*of\s*heat/i],
            t2: [/calorimeter/i, /specific\s*heat/i, /latent\s*heat/i, /80\s*cal\/g/i, /540\s*cal\/g/i, /cal\/g\s*deg\s*C/i, /J\/kg\s*K/i, /heat\s*required\s*to\s*(?:melt|convert|boil)/i, /ice\s*melts/i, /lead\s*bullet.*melts/i, /immersion\s*heater.*water/i],
            t3: [/ice/i, /steam/i, /mixture/i, /melting/i, /boiling/i]
        },
        "Physics::Heat Transfer": {
            hdr: [/heat\s*transfer/i, /conduction/i, /radiation/i],
            t1: [/thermal\s*conductivity/i, /stefan\s*-?\s*boltzmann/i, /stefan'?s\s*law/i, /wien'?s\s*displacement\s*law/i, /newton'?s\s*law\s*of\s*cooling/i, /kirchhoff'?s\s*law\s*of\s*radiation/i, /black\s*body\s*radiation/i, /perfectly\s*black\s*body/i, /emissive\s*power/i, /emissivity/i, /thermal\s*resistance/i, /temperature\s*of\s*(?:the\s*)?junction/i, /rate\s*of\s*heat\s*flow/i, /steady\s*state.*(?:rod|slab|junction)/i, /thickness\s*of\s*ice\s*(?:layer|formed)\s*on\s*(?:a\s*)?(?:lake|pond)/i, /solar\s*constant/i],
            t2: [/conduction\s*of\s*heat/i, /convection/i, /radiates?\s*heat/i, /cools?\s*from\s*\d+.*to\s*\d+.*in\s*\d+\s*min/i, /lambda\s*_?\s*m\s*T\s*=/i, /W\/m\s*K/i, /temperature\s*gradient/i, /composite\s*(?:slab|rod|wall)/i, /rods?\s*(?:in\s*series|in\s*parallel).*temperature/i, /searle'?s\s*apparatus/i, /ingen\s*-?\s*hausz/i],
            t3: [/radiation/i, /blackbody/i, /cooling/i, /heat\s*current/i, /junction/i]
        },
        "Physics::Kinetic Theory of Gases": {
            hdr: [/kinetic\s*theory/i, /\bktg\b/i],
            t1: [/root\s*mean\s*square\s*(?:speed|velocity)/i, /\bv\s*_?\s*rms\b/i, /\brms\s*(?:speed|velocity)\b/i, /most\s*probable\s*(?:speed|velocity)/i, /mean\s*free\s*path/i, /law\s*of\s*equipartition\s*of\s*energy/i, /degrees?\s*of\s*freedom/i, /maxwell\s*-?\s*boltzmann\s*(?:speed|velocity)?\s*distribution/i, /kinetic\s*theory\s*of\s*gases/i, /translational\s*kinetic\s*energy\s*of\s*(?:a\s*)?(?:gas|molecule)/i, /collision\s*frequency\s*of\s*gas/i],
            t2: [/monoatomic\s*gas/i, /diatomic\s*gas/i, /triatomic\s*gas/i, /polyatomic\s*gas/i, /gamma\s*=\s*C\s*p\s*\/\s*C\s*v/i, /mixture\s*of\s*gases.*gamma/i, /3\s*RT\s*\/\s*M/i, /3\s*k\s*T\s*\/\s*m/i, /1\/3\s*rho\s*v/i, /boltzmann\s*constant/i, /pressure\s*exerted\s*by\s*(?:an\s*)?ideal\s*gas/i],
            t3: [/molecule/i, /ideal\s*gas/i, /rms/i, /vibrational/i]
        },
        "Physics::Thermodynamics": {
            hdr: [/thermodynamics/i],
            t1: [/carnot\s*(?:engine|cycle|refrigerator)/i, /heat\s*engine/i, /coefficient\s*of\s*performance/i, /first\s*law\s*of\s*thermodynamics/i, /second\s*law\s*of\s*thermodynamics/i, /cyclic\s*process/i, /P\s*-?\s*V\s*(?:diagram|graph|indicator|cycle)/i, /V\s*-?\s*T\s*(?:diagram|graph)/i, /P\s*-?\s*T\s*(?:diagram|graph)/i, /polytropic\s*process/i, /molar\s*heat\s*capacity\s*(?:in|for|of)\s*(?:the\s*)?process/i, /adiabatic\s*(?:expansion|compression|process|wall)/i, /isothermal\s*(?:expansion|compression|process)/i, /isobaric\s*process/i, /isochoric\s*process/i, /work\s*done\s*by\s*(?:the\s*)?gas/i, /internal\s*energy\s*of\s*(?:the\s*)?gas/i],
            t2: [/dQ\s*=\s*dU\s*\+\s*dW/i, /PV\s*\^?\s*gamma/i, /TV\s*\^?\s*\(?gamma/i, /efficiency\s*of\s*(?:the\s*)?(?:engine|cycle)/i, /sink\s*temperature/i, /source\s*temperature/i, /refrigerator/i, /heat\s*pump/i, /adiabatically/i, /isothermally/i, /piston.*cylinder.*gas/i, /free\s*expansion/i, /heat\s*supplied\s*to\s*(?:the\s*)?gas/i, /heat\s*rejected/i, /C\s*p\s*-\s*C\s*v\s*=\s*R/i],
            t3: [/adiabatic/i, /isothermal/i, /isobaric/i, /isochoric/i, /piston/i, /engine/i]
        },
        "Physics::Fluid Mechanics": {
            hdr: [/fluid/i, /hydrostatic/i, /surface\s*tension/i, /viscosity/i],
            t1: [/archimedes'?\s*principle/i, /buoyant\s*force/i, /upthrust/i, /bernoulli'?s\s*(?:theorem|equation|principle)/i, /equation\s*of\s*continuity/i, /venturi\s*meter/i, /pitot\s*tube/i, /torricelli'?s\s*(?:law|theorem)/i, /speed\s*of\s*efflux/i, /velocity\s*of\s*efflux/i, /stokes'?\s*law/i, /terminal\s*velocity/i, /poiseuille'?s\s*(?:law|formula)/i, /reynolds\s*number/i, /surface\s*tension/i, /surface\s*energy/i, /capillary\s*(?:rise|tube|action)/i, /excess\s*pressure\s*(?:inside|in)\s*(?:a\s*)?(?:soap\s*bubble|drop|air\s*bubble)/i, /angle\s*of\s*contact/i, /pascal'?s\s*law/i, /hydraulic\s*(?:lift|press|brake)/i, /u\s*-?\s*tube\s*manometer/i, /barometer/i, /magnus\s*effect/i, /viscosity/i, /viscous\s*(?:force|drag)/i],
            t2: [/soap\s*bubble/i, /liquid\s*drop/i, /coalesce/i, /meniscus/i, /immiscible\s*liquids?/i, /fraction\s*(?:of\s*volume\s*)?(?:submerged|immersed)/i, /floating\s*(?:block|ice|cylinder|sphere|wood|body)/i, /apparent\s*weight\s*in\s*(?:water|liquid)/i, /relative\s*density/i, /specific\s*gravity/i, /gauge\s*pressure/i, /hydrostatic\s*pressure/i, /orifice/i, /streamline\s*flow/i, /turbulent\s*flow/i, /laminar\s*flow/i, /hydraulic/i, /Pa\s*s\b/i, /poise\b/i, /N\/m.*bubble/i, /density\s*of\s*liquid/i, /accelerated\s*container.*liquid/i, /rotating\s*cylinder.*liquid/i],
            t3: [/fluid/i, /liquid/i, /buoyancy/i, /submerged/i, /floating/i, /manometer/i, /capillary/i]
        },
        "Physics::Simple Harmonic Motion": {
            hdr: [/simple\s*harmonic/i, /\bshm\b/i, /oscillation/i],
            t1: [
                /simple\s*harmonic\s*motion/i, /\bSHM\b/, /simple\s*harmonic\s*oscillator/i, /harmonic\s*motion/i,
                /maximum\s*amplitude\s*(?:\([^)]*\)\s*)?of\s*oscillation/i,
                /amplitude\s*of\s*(?:the\s*)?(?:oscillation|shm|motion|vibration)/i,
                /time\s*period\s*of\s*(?:small\s*)?(?:oscillation|shm|vibration|pendulum|spring)/i,
                /frequency\s*of\s*(?:small\s*)?oscillation/i, /angular\s*frequency\s*of\s*(?:small\s*)?oscillation/i,
                /simple\s*pendulum/i, /compound\s*pendulum/i, /physical\s*pendulum/i, /torsional\s*pendulum/i, /seconds?\s*pendulum/i,
                /spring\s*-?\s*(?:block|mass)\s*(?:system|oscillator)/i,
                /damped\s*oscillation/i, /forced\s*oscillation/i,
                /phase\s*(?:difference|constant|angle).*(?:shm|oscillat)/i, /initial\s*phase/i,
                /mean\s*position.*extreme\s*position/i, /extreme\s*position.*mean\s*position/i,
                /restoring\s*(?:force|torque)/i,
                /x\s*=\s*A\s*(?:sin|cos)\s*\(/i, /a\s*=\s*-\s*omega\s*2\s*x/i, /F\s*=\s*-\s*k\s*x/i,
                /superposition\s*of\s*(?:two\s*)?shm/i, /lissajous/i, /executes?\s*(?:simple\s*)?harmonic/i,
                /oscillates?\s*(?:harmonically|about|with\s*(?:amplitude|time\s*period|frequency))/i
            ],
            t2: [
                /oscillat(?:e|es|ing|ion|ions|ory)/i,
                /time\s*period\s*(?:T\b|of\s*(?:the\s*)?(?:block|system|pendulum|bob|spring|particle|cylinder|liquid))/i,
                /mean\s*position/i, /extreme\s*position/i, /equilibrium\s*position.*(?:spring|oscillat|displaced|pulled)/i,
                /spring\s*constant/i, /springs?\s*in\s*(?:series|parallel)/i, /equivalent\s*spring\s*constant/i,
                /2\s*pi\s*sqrt\s*\(?\s*[ml]\s*\/\s*[kg]/i, /damping\s*constant/i,
                /amplitude\s*(?:is|of|=)\s*\d/i, /half\s*(?:the\s*)?amplitude|A\/2/i,
                /maximum\s*speed.*maximum\s*acceleration/i, /maximum\s*velocity.*maximum\s*acceleration/i,
                /kinetic\s*energy.*equal.*potential\s*energy|potential\s*energy.*equal.*kinetic\s*energy/i,
                /pendulum\s*bob/i, /displaced\s*slightly\s*(?:from|and\s*released)/i
            ],
            t3: [/oscillation/i, /pendulum/i, /amplitude/i, /harmonic/i, /time\s*period/i, /periodic/i]
        },
        "Physics::Transverse waves (String Waves)": {
            hdr: [/string\s*wave/i, /transverse\s*wave/i, /waves?\s*on\s*(?:a\s*)?string/i],
            t1: [/transverse\s*wave/i, /standing\s*wave\s*on\s*(?:a\s*)?string/i, /stationary\s*wave\s*on\s*(?:a\s*)?string/i, /sonometer/i, /melde'?s\s*experiment/i, /wave\s*on\s*(?:a\s*)?(?:stretched\s*)?string/i, /wave\s*pulse\s*on\s*(?:a\s*)?(?:string|rope|wire)/i, /linear\s*mass\s*density/i, /mass\s*per\s*unit\s*length\s*of\s*(?:the\s*)?(?:string|wire)/i, /fundamental\s*frequency\s*of\s*(?:a\s*)?(?:stretched\s*)?(?:string|wire)/i, /y\s*\(\s*x\s*,\s*t\s*\)\s*=/i, /progressive\s*wave\s*equation/i, /reflection\s*of\s*wave\s*at\s*(?:rigid|free)\s*end/i],
            t2: [/nodes?\s*and\s*antinodes?/i, /overtone.*string/i, /harmonic.*string/i, /sqrt\s*\(\s*T\s*\/\s*mu\s*\)/i, /wave\s*speed\s*(?:in|on)\s*(?:the\s*)?(?:string|wire|rope)/i, /wave\s*number\s*k/i, /kx\s*[+-]\s*omega\s*t/i, /omega\s*t\s*[+-]\s*kx/i, /loop(?:s)?\s*in\s*(?:a\s*)?string/i, /guitar\s*string/i, /piano\s*wire/i, /average\s*power\s*transmitted\s*by\s*(?:a\s*)?wave/i],
            t3: [/string/i, /wavelength/i, /crest/i, /trough/i, /wave\s*pulse/i, /node/i]
        },
        "Physics::Longitudinal Waves (Sound Waves)": {
            hdr: [/sound\s*wave/i, /longitudinal\s*wave/i, /acoustics/i],
            t1: [/doppler\s*effect/i, /apparent\s*frequency/i, /organ\s*pipe/i, /closed\s*pipe/i, /open\s*pipe/i, /resonance\s*column/i, /resonance\s*tube/i, /end\s*correction/i, /tuning\s*fork/i, /beat\s*frequency/i, /beats?\s*per\s*second/i, /loudness.*decibel/i, /sound\s*intensity\s*level/i, /speed\s*of\s*sound/i, /laplace\s*correction/i, /newton'?s\s*formula\s*for\s*sound/i, /kundt'?s\s*tube/i, /quincke'?s\s*tube/i, /longitudinal\s*wave/i, /pressure\s*wave/i, /displacement\s*wave/i, /mach\s*number/i, /sonic\s*boom/i],
            t2: [/sound\s*wave/i, /\bdB\b/, /decibel/i, /whistle/i, /siren/i, /audible/i, /ultrasonic/i, /infrasonic/i, /compression\s*and\s*rarefaction/i, /bulk\s*modulus.*sound/i, /source\s*and\s*observer/i, /listener/i, /waxed\s*tuning\s*fork/i, /filed\s*tuning\s*fork/i, /echo\b/i, /\bHz\b/],
            t3: [/sound/i, /beats/i, /pipe/i, /frequency/i, /loudness/i]
        },
        "Physics::Gravitation": {
            hdr: [/gravitation/i, /gravity/i],
            t1: [/kepler'?s\s*(?:first|second|third|1st|2nd|3rd)?\s*law/i, /escape\s*(?:velocity|speed)/i, /orbital\s*(?:velocity|speed)/i, /geostationary\s*satellite/i, /polar\s*satellite/i, /gravitational\s*(?:potential|field|force|constant|attraction)/i, /universal\s*law\s*of\s*gravitation/i, /acceleration\s*due\s*to\s*gravity\s*at\s*(?:depth|altitude|height|equator|poles)/i, /binding\s*energy\s*of\s*(?:a\s*)?satellite/i, /hollow\s*spherical\s*shell.*gravitat/i, /solid\s*sphere.*gravitational/i, /tunnel\s*(?:dug\s*)?through\s*(?:the\s*)?earth/i, /binary\s*star/i, /double\s*star/i],
            t2: [/satellite/i, /planet/i, /elliptical\s*orbit/i, /perihelion/i, /aphelion/i, /perigee/i, /apogee/i, /areal\s*velocity/i, /T\s*2\s*proportional\s*R\s*3/i, /GM\/R/i, /GMm\/r/i, /radius\s*of\s*(?:the\s*)?earth/i, /mass\s*of\s*(?:the\s*)?earth/i, /moon\s*orbits/i, /weightlessness/i, /variation\s*of\s*g\b/i],
            t3: [/gravitation/i, /earth/i, /orbit/i, /planet/i, /star/i]
        },
        "Physics::Electrostatics & Capacitors": {
            hdr: [/electrostatic/i, /capacitor/i, /capacitance/i, /gauss/i],
            t1: [/coulomb'?s\s*law/i, /gauss'?s\s*law/i, /electric\s*flux/i, /electric\s*dipole/i, /dipole\s*moment.*electric\s*field/i, /equipotential\s*surface/i, /parallel\s*plate\s*capacitor/i, /spherical\s*capacitor/i, /cylindrical\s*capacitor/i, /dielectric\s*(?:slab|constant|breakdown)/i, /equivalent\s*capacitance/i, /electrostatic\s*(?:potential|field|energy|pressure|shielding)/i, /surface\s*charge\s*density/i, /linear\s*charge\s*density/i, /volume\s*charge\s*density/i, /earthing.*conducting\s*shell/i, /concentric\s*conducting\s*shells/i, /van\s*de\s*graaff/i],
            t2: [/electric\s*field/i, /electric\s*potential/i, /point\s*charge/i, /capacitor/i, /capacitance/i, /micro\s*farad/i, /\bmu\s*F\b/i, /\bpF\b/, /\bmu\s*C\b/i, /epsilon\s*0/i, /1\/4\s*pi\s*epsilon/i, /charge\s*distribution/i, /charged\s*(?:ring|disc|rod|sphere|shell|sheet)/i, /electrostatic\s*force/i, /capacitors?\s*in\s*(?:series|parallel)/i, /energy\s*stored\s*in\s*(?:a\s*)?capacitor/i],
            t3: [/charge/i, /dielectric/i, /farad/i, /coulomb/i, /conductor/i]
        },
        "Physics::Current Electricity": {
            hdr: [/current\s*electricity/i, /electric\s*circuit/i, /ohm/i],
            t1: [/kirchhoff'?s\s*(?:current|voltage|loop|junction)?\s*law/i, /wheatstone\s*bridge/i, /meter\s*bridge/i, /metre\s*bridge/i, /potentiometer/i, /drift\s*velocity/i, /ohm'?s\s*law/i, /equivalent\s*resistance/i, /internal\s*resistance\s*of\s*(?:a\s*)?cell/i, /galvanometer\s*(?:into|converted|shunt)/i, /ammeter.*voltmeter/i, /shunt\s*resistance/i, /rc\s*circuit/i, /charging\s*and\s*discharging\s*of\s*capacitor/i, /time\s*constant\s*RC/i, /color\s*code\s*of\s*resistor/i, /temperature\s*coefficient\s*of\s*resist/i, /joule\s*heating/i, /maximum\s*power\s*transfer/i],
            t2: [/resistor/i, /resistance/i, /resistivity/i, /conductivity.*metal/i, /current\s*density/i, /terminal\s*potential\s*difference/i, /\bemf\b/i, /cells?\s*in\s*(?:series|parallel)/i, /electric\s*bulb.*watt/i, /fuse\s*wire/i, /kWh/i, /\bohm\b/i, /\bampere\b/i, /steady\s*state.*capacitor.*resistor/i, /infinite\s*ladder\s*network/i],
            t3: [/circuit/i, /battery/i, /current/i, /voltage/i, /resistor/i]
        },
        "Physics::Moving Charges & Magnetism": {
            hdr: [/magnetism/i, /moving\s*charge/i, /magnetic\s*effect/i, /biot/i],
            t1: [/biot\s*-?\s*savart/i, /ampere'?s\s*circuital\s*law/i, /lorentz\s*force/i, /cyclotron/i, /velocity\s*selector/i, /hall\s*effect/i, /magnetic\s*field\s*(?:at\s*the\s*centre|due\s*to|inside\s*a\s*solenoid|of\s*a\s*toroid)/i, /moving\s*coil\s*galvanometer/i, /magnetic\s*dipole\s*moment/i, /force\s*between\s*two\s*parallel\s*current/i, /helical\s*path.*magnetic/i, /pitch\s*of\s*(?:the\s*)?helix/i, /bar\s*magnet/i, /angle\s*of\s*dip/i, /magnetic\s*declination/i, /ferromagnetic/i, /hysteresis\s*loop/i, /curie'?s\s*law/i, /magnetic\s*susceptibility/i, /tangent\s*galvanometer/i],
            t2: [/solenoid/i, /toroid/i, /magnetic\s*field/i, /magnetic\s*force/i, /current\s*carrying\s*(?:wire|loop|coil|conductor)/i, /q\s*\(\s*v\s*x\s*B\s*\)/i, /mu\s*0\s*I/i, /\btesla\b/i, /\bgauss\b/i, /earth'?s\s*magnetic\s*field/i, /horizontal\s*component\s*of\s*earth/i, /bohr\s*magneton/i, /torque\s*on\s*(?:a\s*)?current\s*loop/i],
            t3: [/magnetic/i, /magnet/i, /compass/i, /tesla/i]
        },
        "Physics::EMI & Alternating Current": {
            hdr: [/\bemi\b/i, /electromagnetic\s*induction/i, /alternating\s*current/i, /\bac\s*circuit/i],
            t1: [/faraday'?s\s*law\s*of\s*(?:electromagnetic\s*)?induction/i, /lenz'?s\s*law/i, /motional\s*emf/i, /induced\s*emf/i, /induced\s*current/i, /induced\s*electric\s*field/i, /self\s*inductance/i, /mutual\s*inductance/i, /eddy\s*current/i, /lr\s*circuit/i, /lcr\s*circuit/i, /rlc\s*circuit/i, /lc\s*oscillation/i, /alternating\s*current/i, /ac\s*generator/i, /transformer/i, /power\s*factor/i, /wattless\s*current/i, /choke\s*coil/i, /inductive\s*reactance/i, /capacitive\s*reactance/i, /impedance\s*Z/i, /quality\s*factor\s*Q/i, /resonant\s*frequency.*LCR/i],
            t2: [/magnetic\s*flux/i, /d\s*phi\s*\/\s*dt/i, /inductor/i, /inductance/i, /\bhenry\b/i, /\bmH\b/, /\bweber\b/i, /rms\s*(?:current|voltage)/i, /peak\s*(?:current|voltage)/i, /phase\s*angle.*(?:LCR|AC|circuit)/i, /step\s*-?\s*(?:up|down)\s*transformer/i, /growth\s*of\s*current.*inductor/i, /decay\s*of\s*current.*inductor/i],
            t3: [/inductor/i, /flux/i, /coil/i, /ac\s*source/i, /transformer/i]
        },
        "Physics::Ray & Wave Optics": {
            hdr: [/optics/i, /ray\s*optics/i, /wave\s*optics/i, /refraction/i, /interference/i],
            t1: [/snell'?s\s*law/i, /total\s*internal\s*reflection/i, /\btir\b/i, /critical\s*angle.*refract/i, /lens\s*maker'?s\s*formula/i, /focal\s*length\s*of\s*(?:a\s*)?(?:lens|mirror|combination)/i, /refractive\s*index/i, /angle\s*of\s*minimum\s*deviation/i, /dispersive\s*power/i, /achromatic\s*combination/i, /compound\s*microscope/i, /astronomical\s*telescope/i, /young'?s\s*double\s*slit/i, /\bydse\b/i, /fringe\s*width/i, /single\s*slit\s*diffraction/i, /rayleigh\s*criterion/i, /resolving\s*power/i, /brewster'?s\s*(?:law|angle)/i, /malus'?\s*law/i, /polaroid/i, /polarization\s*of\s*light/i, /fresnel\s*biprism/i, /lloyd'?s\s*mirror/i, /thin\s*film\s*interference/i, /newton'?s\s*rings/i],
            t2: [/concave\s*mirror/i, /convex\s*mirror/i, /plane\s*mirror/i, /convex\s*lens/i, /concave\s*lens/i, /equiconvex/i, /plano\s*-?\s*convex/i, /glass\s*prism/i, /glass\s*slab/i, /apparent\s*depth/i, /real\s*image/i, /virtual\s*image/i, /magnification/i, /optical\s*path/i, /coherent\s*sources?/i, /constructive\s*interference/i, /destructive\s*interference/i, /diffraction/i, /dioptre/i, /silvered\s*lens/i, /myopia|hypermetropia/i],
            t3: [/mirror/i, /lens/i, /prism/i, /ray/i, /image/i, /fringe/i, /slit/i]
        },
        "Physics::Modern Physics & Semiconductors": {
            hdr: [/modern\s*physics/i, /semiconductor/i, /nuclear/i, /photoelectric/i, /x-?ray/i],
            t1: [/photoelectric\s*effect/i, /stopping\s*potential/i, /work\s*function/i, /threshold\s*(?:frequency|wavelength)/i, /compton\s*effect/i, /davisson\s*-?\s*germer/i, /characteristic\s*x\s*-?\s*ray/i, /continuous\s*x\s*-?\s*ray/i, /bragg'?s\s*law/i, /nuclear\s*(?:fission|fusion|reactor|density|radius)/i, /binding\s*energy\s*per\s*nucleon/i, /mass\s*defect/i, /q\s*-?\s*value\s*of\s*(?:the\s*)?(?:nuclear\s*)?reaction/i, /radioactive\s*decay/i, /half\s*-?\s*life\s*of\s*(?:a\s*)?radioactive/i, /mean\s*life.*decay/i, /alpha\s*decay/i, /beta\s*decay/i, /gamma\s*decay/i, /p\s*-?\s*n\s*junction/i, /zener\s*diode/i, /full\s*wave\s*rectifier/i, /half\s*wave\s*rectifier/i, /bipolar\s*junction\s*transistor/i, /common\s*emitter/i, /logic\s*gate/i, /truth\s*table/i, /nand\s*gate|nor\s*gate|xor\s*gate/i, /depletion\s*(?:layer|region)/i, /photodiode/i],
            t2: [/de\s*broglie\s*wavelength/i, /photon\s*(?:energy|momentum|flux)/i, /radiation\s*pressure/i, /coolidge\s*tube/i, /x\s*-?\s*ray/i, /nucleon/i, /radioactivity/i, /activity\s*in\s*(?:curie|becquerel|dps)/i, /semiconductor/i, /intrinsic\s*semiconductor/i, /extrinsic\s*semiconductor/i, /n\s*-?\s*type|p\s*-?\s*type/i, /forward\s*bias|reverse\s*bias/i, /forbidden\s*energy\s*gap/i, /valence\s*band.*conduction\s*band/i, /diode/i, /transistor/i, /12400\s*eV/i, /1240\s*eV/i, /\bMeV\b/],
            t3: [/photon/i, /nucleus/i, /decay/i, /diode/i, /silicon/i, /germanium/i, /\beV\b/]
        },

        // ====================================================================
        // CHEMISTRY (24 Canonical Chapters — Cleaned t3 to avoid Maths collisions!)
        // ====================================================================
        "Chemistry::Some Basic Concepts of Chemistry (Mole Concept)": {
            hdr: [/mole\s*concept/i, /some\s*basic\s*concepts/i, /stoichiometry/i],
            t1: [/limiting\s*(?:reagent|reactant)/i, /empirical\s*formula/i, /molecular\s*formula\s*(?:of\s*(?:the\s*)?(?:oxide|salt|hydrocarbon|compound)\s*(?:having|containing)\s*\d)/i, /percentage\s*purity/i, /percentage\s*yield/i, /percentage\s*composition/i, /avogadro'?s?\s*(?:number|constant|law)/i, /law\s*of\s*(?:multiple|reciprocal|definite|constant)\s*proportion/i, /conservation\s*of\s*mass/i, /principle\s*of\s*atom\s*conservation/i, /\bpoac\b/i, /eudiometry/i, /percentage\s*labelling\s*of\s*oleum/i, /free\s*SO3\s*in\s*oleum/i, /volume\s*strength\s*of\s*H2O2/i, /gram\s*atomic\s*mass/i, /gram\s*molecular\s*mass/i, /average\s*atomic\s*mass/i, /vapour\s*density\s*of\s*(?:gas|mixture)/i],
            t2: [/molarity\s*of\s*(?:the\s*)?solution/i, /molality\s*of\s*(?:the\s*)?solution/i, /mole\s*fraction/i, /moles?\s*of\b/i, /number\s*of\s*(?:atoms|molecules|moles)\s*(?:in|of|present)/i, /at\s*(?:STP|NTP)\b/i, /22\.4\s*(?:L|litre|dm3)/i, /22\.7\s*(?:L|litre)/i, /6\.02[23]\s*x?\s*10\s*23/i, /stoichiometr/i, /atomic\s*mass\s*unit/i, /\bamu\b/i, /g\/mol/i, /g\s*mol-1/i, /w\/w|w\/v|v\/v/i, /ppm\b/i, /complete\s*combustion\s*of.*hydrocarbon/i, /density\s*of\s*(?:the\s*)?solution/i],
            t3: [/molar\s*mass/i, /molecular\s*weight/i, /moles\b/i, /grams?\b/i]
        },
        "Chemistry::Atomic Structure": {
            hdr: [/atomic\s*structure/i, /structure\s*of\s*atom/i],
            t1: [/bohr'?s?\s*(?:model|orbit|radius|postulate|theory)/i, /rydberg\s*(?:constant|formula|equation)/i, /lyman\s*series/i, /balmer\s*series/i, /paschen\s*series/i, /brackett\s*series/i, /pfund\s*series/i, /spectral\s*lines?\s*(?:emitted|obtained)/i, /heisenberg'?s?\s*uncertainty/i, /schrodinger\s*wave\s*equation/i, /radial\s*node/i, /angular\s*node/i, /nodal\s*plane/i, /radial\s*probability\s*distribution/i, /principal\s*quantum\s*number/i, /azimuthal\s*quantum\s*number/i, /magnetic\s*quantum\s*number/i, /spin\s*quantum\s*number/i, /quantum\s*numbers?\s*\(?n\s*,\s*l/i, /aufbau\s*principle/i, /pauli'?s?\s*exclusion/i, /hund'?s?\s*rule/i, /electronic\s*configuration/i, /orbital\s*angular\s*momentum/i, /rutherford'?s?\s*(?:alpha|scattering)/i, /distance\s*of\s*closest\s*approach.*alpha/i, /zeeman\s*effect/i, /stark\s*effect/i],
            t2: [/hydrogen\s*-?\s*like\s*(?:atom|ion|species)/i, /\bHe\+|Li2\+|Be3\+/i, /n\s*=\s*\d\s*to\s*n\s*=\s*\d/i, /de\s*broglie/i, /wave\s*function/i, /psi\s*\(/i, /subshell/i, /degenerate\s*orbitals?/i, /unpaired\s*electrons?.*(?:atomic|configuration|Z\s*=)/i, /0\.529\s*(?:angstrom|A)/i, /-13\.6\s*eV/i, /photoelectric.*threshold/i, /black\s*body.*planck/i, /planck'?s?\s*constant/i, /isobar|isotone|isotope|isodiapher/i, /spin\s*only\s*magnetic\s*moment/i],
            t3: [/orbital/i, /electron/i, /spectrum/i, /photon/i, /wavelength/i, /shell/i]
        },
        "Chemistry::Periodic Classification": {
            hdr: [/periodic\s*(?:classification|table|properties)/i, /periodicity/i],
            t1: [/ionisation\s*(?:enthalpy|energy|potential)/i, /ionization\s*(?:enthalpy|energy|potential)/i, /electron\s*gain\s*enthalpy/i, /electron\s*affinity/i, /pauling\s*(?:scale|electronegativity)/i, /mulliken\s*(?:scale|electronegativity)/i, /allred\s*-?\s*rochow/i, /isoelectronic\s*(?:species|ions?|series)/i, /lanthanoid\s*contraction/i, /lanthanide\s*contraction/i, /diagonal\s*relationship/i, /slater'?s?\s*rule/i, /effective\s*nuclear\s*charge/i, /screening\s*(?:constant|effect)/i, /shielding\s*effect/i, /amphoteric\s*oxide/i, /acidic\s*oxide.*basic\s*oxide/i, /mendeleev'?s?\s*periodic/i, /modern\s*periodic\s*law/i, /dobereiner|newlands/i, /iupac\s*(?:name|symbol)\s*(?:of|for)\s*(?:the\s*)?element\s*(?:with\s*)?(?:atomic\s*number|Z\s*=)\s*1\d\d/i],
            t2: [/electronegativity/i, /atomic\s*radi(?:us|i)/i, /ionic\s*radi(?:us|i)/i, /covalent\s*radi(?:us|i)/i, /van\s*der\s*waals\s*radi(?:us|i)/i, /metallic\s*character/i, /non\s*-?\s*metallic\s*character/i, /successive\s*ioniz?s?ation/i, /IE1|IE2|IE3/, /Z\s*_?\s*eff/i, /periodic\s*table/i, /group\s*\d{1,2}\s*(?:and|,)\s*period\s*\d/i, /chalcogen|pnictogen|halogen\s*family/i, /order\s*of\s*(?:size|radius|radii|IE|EA|EN)/i],
            t3: [/periodic\s*table/i, /oxide/i, /atomic\s*number/i, /electronegative/i]
        },
        "Chemistry::Chemical Bonding": {
            hdr: [/chemical\s*bonding/i, /molecular\s*structure/i],
            t1: [/vsepr\s*theory/i, /hybridi[sz]ation/i, /\bsp3d2\b|\bsp3d3\b|\bsp3d\b|\bsp3\b|\bsp2\b|\bdsp2\b|\bd2sp3\b/i, /molecular\s*orbital\s*theory/i, /\bmot\b/i, /bond\s*order\s*(?:of|in|is)/i, /dipole\s*moment\s*(?:of|is|order|zero)/i, /fajan'?s?\s*rule/i, /polarising\s*power|polarizing\s*power/i, /polarisability|polarizability/i, /covalent\s*character\s*in\s*ionic/i, /hydrogen\s*bond(?:ing)?/i, /intramolecular\s*H\s*-?\s*bond/i, /intermolecular\s*H\s*-?\s*bond/i, /back\s*bonding/i, /banana\s*bond/i, /3c\s*-?\s*2e/i, /drago'?s?\s*rule/i, /bent'?s?\s*rule/i, /formal\s*charge/i, /lewis\s*(?:dot\s*)?structure/i, /born\s*-?\s*lande/i, /lattice\s*energy/i, /see\s*-?\s*saw\s*(?:shape|geometry)/i, /t\s*-?\s*shaped/i, /square\s*pyramidal/i, /trigonal\s*bipyramidal/i, /pentagonal\s*bipyramidal/i, /octahedral\s*geometry/i],
            t2: [/bond\s*angle/i, /bond\s*length/i, /bond\s*strength/i, /lone\s*pair/i, /bond\s*pair/i, /paramagnetic|diamagnetic/i, /homo\b.*lumo\b/i, /antibonding\s*orbital/i, /sigma\s*and\s*pi\s*bonds?/i, /p\s*pi\s*-\s*d\s*pi|p\s*pi\s*-\s*p\s*pi/i, /ionic\s*bond/i, /covalent\s*bond/i, /coordinate\s*bond/i, /dative\s*bond/i, /octet\s*rule/i, /planar\s*(?:molecule|species|geometry)/i, /linear\s*shape/i, /tetrahedral/i, /trigonal\s*planar/i, /pyramidal/i, /polar\s*molecule|non\s*-?\s*polar\s*molecule/i, /debye\b/i, /resonance\s*hybrid.*(?:CO3|NO3|O3|SO4)/i, /SF4|SF6|IF7|ClF3|XeF4|XeF2|I3-|NH3.*NF3/],
            t3: [/molecular\s*geometry/i, /hybridi[sz]/i, /covalent\s*bond|ionic\s*bond|bond\s*angle/i, /molecule/i, /lone\s*pair/i]
        },
        "Chemistry::Gaseous States": {
            hdr: [/gaseous\s*state/i, /states?\s*of\s*matter/i],
            t1: [/van\s*der\s*waals?\s*(?:equation|constant|gas)/i, /compressibility\s*factor/i, /graham'?s?\s*law\s*of\s*(?:diffusion|effusion)/i, /rate\s*of\s*(?:diffusion|effusion)/i, /dalton'?s?\s*law\s*of\s*partial\s*pressure/i, /boyle'?s?\s*law/i, /charles'?\s*law/i, /gay\s*-?\s*lussac'?s?\s*law/i, /boyle\s*temperature/i, /critical\s*temperature/i, /critical\s*pressure/i, /critical\s*volume/i, /inversion\s*temperature/i, /joule\s*-?\s*thomson/i, /real\s*gas\s*(?:deviates|behaves|equation)/i, /virial\s*equation/i, /amagat'?s?\s*law/i, /excluded\s*volume/i],
            t2: [/PV\s*=\s*nRT/i, /Z\s*=\s*PV\s*\/\s*nRT/i, /\(\s*P\s*\+\s*a/i, /partial\s*pressure/i, /aqueous\s*tension/i, /moist\s*gas/i, /dry\s*gas/i, /effuses?\s*through/i, /diffuses?\s*through/i, /pinhole/i, /liquefaction\s*of\s*gas/i, /ideal\s*gas\s*equation/i, /barometer.*gas/i, /0\.0821\s*L/i, /atm\s*L\s*2\s*mol/i, /bar\b|torr\b|mmHg\b/i],
            t3: [/ideal\s*gas/i, /real\s*gas/i, /gas\s*pressure/i, /diffusion/i, /effusion/i]
        },
        "Chemistry::Thermodynamics": {
            hdr: [/thermodynamics/i, /thermochemistry/i],
            t1: [/hess'?s?\s*law/i, /enthalpy\s*of\s*(?:formation|combustion|neutrali[sz]ation|atomi[sz]ation|solution|hydration|sublimation|fusion|vapori[sz]ation|hydrogenation|reaction)/i, /heat\s*of\s*(?:formation|combustion|neutrali[sz]ation|reaction|hydrogenation)/i, /bond\s*dissociation\s*(?:enthalpy|energy)/i, /bond\s*enthalp/i, /born\s*-?\s*haber\s*cycle/i, /kirchhoff'?s?\s*equation/i, /gibbs\s*(?:free\s*)?energy/i, /helmholtz\s*free\s*energy/i, /bomb\s*calorimeter/i, /standard\s*molar\s*enthalpy/i, /resonance\s*energy.*enthalpy/i, /entropy\s*change\s*of\s*(?:the\s*)?(?:reaction|universe|system|surroundings)/i, /spontaneity\s*of\s*(?:a\s*)?reaction/i, /third\s*law\s*of\s*thermodynamics/i, /intensive\s*and\s*extensive\s*propert/i, /state\s*function.*path\s*function/i],
            t2: [/deltaH/i, /deltaG/i, /deltaS/i, /deltaU/i, /delta\s*n\s*g\s*RT/i, /deltaH\s*=\s*deltaU/i, /deltaG\s*=\s*deltaH/i, /kJ\/mol/i, /kcal\/mol/i, /J\/mol/i, /J\s*K-1\s*mol-1/i, /exothermic\s*reaction|endothermic\s*reaction/i, /spontaneous\s*(?:at\s*all|above|below)/i, /calorific\s*value/i, /reversible\s*isothermal.*moles/i, /irreversible\s*adiabatic.*moles/i, /work\s*done.*-?\s*P\s*ext/i, /8\.314\s*J/i, /enthalpy/i, /entropy/i],
            t3: [/exothermic/i, /endothermic/i, /spontaneous/i, /calorimeter/i, /reversible/i]
        },
        "Chemistry::Chemical Equilibrium": {
            hdr: [/chemical\s*equilibrium/i],
            t1: [/le\s*chatelier'?s?\s*principle/i, /law\s*of\s*mass\s*action/i, /equilibrium\s*constant\s*(?:Kp|Kc|Kx|K\b)/i, /reaction\s*quotient/i, /Kp\s*=\s*Kc\s*\(\s*RT\s*\)/i, /degree\s*of\s*dissociation.*(?:PCl5|N2O4|NH3|SO3|HI|NO2|COCl2|vapour\s*density)/i, /van'?t\s*hoff\s*equation.*K/i, /homogeneous\s*equilibrium/i, /heterogeneous\s*equilibrium/i, /active\s*mass/i, /addition\s*of\s*inert\s*gas\s*at\s*constant/i],
            t2: [/\bKp\b/, /\bKc\b/, /\bKx\b/, /\bQp\b/, /\bQc\b/, /<=>/, /reversible\s*reaction/i, /forward\s*reaction.*backward\s*reaction/i, /at\s*equilibrium/i, /equilibrium\s*mixture/i, /equilibrium\s*pressure/i, /deltaG0?\s*=\s*-\s*RT\s*ln\s*K/i, /vapour\s*density.*alpha/i, /PCl5.*PCl3|N2O4.*NO2|N2.*3H2.*2NH3/],
            t3: [/equilibrium/i, /dissociation/i, /reversible/i, /catalyst.*equilibrium/i]
        },
        "Chemistry::Ionic Equilibrium": {
            hdr: [/ionic\s*equilibrium/i],
            t1: [/solubility\s*product/i, /\bKsp\b/, /henderson\s*-?\s*hasselbalch/i, /buffer\s*(?:solution|capacity|action|mixture|pH)/i, /acidic\s*buffer|basic\s*buffer/i, /common\s*ion\s*effect/i, /salt\s*hydrolysis/i, /degree\s*of\s*hydrolysis/i, /hydrolysis\s*constant/i, /ostwald'?s?\s*dilution\s*law/i, /ionic\s*product\s*of\s*water/i, /bronsted\s*-?\s*lowry/i, /conjugate\s*acid\s*-?\s*base/i, /pH\s*of\s*(?:the\s*)?(?:solution|mixture|buffer|salt|water|weak|strong)/i, /equivalence\s*point.*pH/i, /acid\s*-?\s*base\s*indicator/i, /phenolphthalein|methyl\s*orange|bromothymol/i, /precipitat(?:e|ion)\s*(?:will|occurs?|begins?).*(?:Ksp|solubility)/i],
            t2: [/\bpH\b/, /\bpOH\b/, /\bpKa\b/, /\bpKb\b/, /\bKa\b/, /\bKb\b/, /\bKw\b/, /\bKh\b/, /weak\s*acid/i, /weak\s*base/i, /strong\s*acid.*weak\s*base/i, /sparingly\s*soluble\s*salt/i, /molar\s*solubility/i, /polyprotic\s*acid/i, /amphiprotic|amphoteric\s*salt/i, /CH3COOH.*CH3COONa|NH4OH.*NH4Cl/, /AgCl|BaSO4|CaF2|Ag2CrO4|PbI2|Mg\(OH\)2/, /H3O\+|OH-\s*concentration/i],
            t3: [/solubility/i, /buffer/i, /hydrolysis/i, /precipitate/i, /indicator/i]
        },
        "Chemistry::Redox Reactions": {
            hdr: [/redox/i],
            t1: [/oxidation\s*number\s*of/i, /oxidation\s*state\s*of/i, /disproportionation\s*reaction/i, /comproportionation/i, /intramolecular\s*redox/i, /oxidi[sz]ing\s*agent.*reducing\s*agent/i, /balancing\s*(?:the\s*)?redox/i, /ion\s*-?\s*electron\s*method/i, /oxidation\s*number\s*method/i, /stock\s*notation/i, /butterfly\s*structure.*CrO5/i, /marshall'?s\s*acid|caro'?s\s*acid/i, /peroxo\s*linkage.*oxidation/i],
            t2: [/redox\s*reaction/i, /oxidi[sz]ing\s*agent/i, /reducing\s*agent/i, /oxidant|reductant/i, /half\s*-?\s*reaction/i, /n\s*-?\s*factor\s*of/i, /undergoes?\s*(?:oxidation|reduction|disproportionation)/i, /CrO5|H2SO5|H2S2O8|S4O6|Fe3O4|Pb3O4|C3O2|Br3O8/, /MnO4-.*Mn2\+|Cr2O7.*Cr3\+/],
            t3: [/oxidation/i, /reduction/i, /oxidi[sz]ed/i, /reduced/i]
        },
        "Chemistry::Equivalent Concept and Volumetric Analysis": {
            hdr: [/equivalent\s*concept/i, /volumetric/i, /titration/i],
            t1: [/equivalent\s*(?:weight|mass)\s*of/i, /gram\s*equivalent/i, /milliequivalent|\bmeq\b/i, /normality\s*of\s*(?:the\s*)?solution/i, /back\s*titration/i, /double\s*titration/i, /iodometric\s*titration|iodometry/i, /iodimetric\s*titration|iodimetry/i, /permanganometry/i, /dichrometry/i, /hardness\s*of\s*water.*(?:ppm|CaCO3)/i, /available\s*chlorine\s*in\s*bleaching/i, /volumetric\s*analysis/i, /law\s*of\s*chemical\s*equivalence/i, /completely\s*neutrali[sz]ed\s*by/i],
            t2: [/titrated\s*(?:against|with)/i, /titration\s*of/i, /end\s*point\s*of\s*titration/i, /N1V1\s*=\s*N2V2/i, /0\.\d+\s*N\s+(?:HCl|H2SO4|NaOH|KMnO4|K2Cr2O7|Na2S2O3|H2C2O4)/, /Mohr'?s\s*salt/i, /hypo\s*solution|Na2S2O3/i, /oxalic\s*acid.*KMnO4/i, /burette|pipette/i, /n\s*-?\s*factor.*equivalent/i, /methyl\s*orange.*phenolphthalein.*titration/i],
            t3: [/normality/i, /titration/i, /gram\s*equivalent|milli\s*equivalent/i, /neutrali[sz]e/i]
        },
        "Chemistry::IUPAC Nomenclature": {
            hdr: [/iupac/i, /nomenclature/i],
            t1: [/iupac\s*name\s*(?:of|for)/i, /correct\s*iupac/i, /systematic\s*iupac/i, /nomenclature\s*of/i, /principal\s*functional\s*group/i, /lowest\s*locant\s*rule/i, /spiro\s*\[/i, /bicyclo\s*\[/i],
            t2: [/\d\s*-\s*(?:methyl|ethyl|propyl|chloro|bromo|nitro|hydroxy|amino|oxo|formyl|cyano|methoxy)/i, /(?:meth|eth|prop|but|pent|hex|hept|oct|non|dec)(?:an|en|yn)(?:e|oic|al|one|ol|amide|nitrile|oate)/i, /cyclo(?:prop|but|pent|hex)/i, /word\s*root/i, /secondary\s*suffix/i, /secondary\s*prefix/i, /structural\s*formula\s*of\s*\d/i],
            t3: [/substituent/i, /locant/i, /parent\s*chain/i, /longest\s*chain/i]
        },
        "Chemistry::GOC-I": {
            hdr: [/goc\s*-?\s*i\b/i, /goc\s*-?\s*1\b/i, /general\s*organic/i],
            t1: [/inductive\s*effect/i, /mesomeric\s*effect/i, /electromeric\s*effect/i, /hyperconjugation/i, /baker\s*-?\s*nathan/i, /no\s*-?\s*bond\s*resonance/i, /huckel'?s?\s*rule/i, /aromatic\s*,?\s*anti\s*-?\s*aromatic/i, /anti\s*-?\s*aromatic/i, /non\s*-?\s*aromatic/i, /quasi\s*-?\s*aromatic/i, /homoaromatic/i, /tautomerism/i, /keto\s*-?\s*enol/i, /enol\s*content/i, /acidic\s*strength\s*(?:order|of)/i, /basic\s*strength\s*(?:order|of)/i, /stability\s*of\s*(?:the\s*)?(?:carbocation|carbanion|free\s*radical|alkene|resonating)/i, /ortho\s*effect/i, /steric\s*inhibition\s*of\s*(?:resonance|protonation)/i, /\bSIR\s*effect\b|\bSIP\s*effect\b/i, /heat\s*of\s*hydrogenation\s*order/i, /resonating\s*structures?/i, /canonical\s*(?:forms?|structures?)/i, /dancing\s*resonance/i, /bredt'?s?\s*rule/i],
            t2: [/\+I\b|-I\b|\+M\b|-M\b|\+R\b|-R\b/, /carbocation/i, /carbanion/i, /free\s*radical/i, /alpha\s*-?\s*H\s*atoms?/i, /delocali[sz]ation/i, /conjugate\s*(?:base|acid)\s*stability/i, /most\s*acidic\s*(?:hydrogen|proton|compound)/i, /most\s*basic\s*(?:nitrogen|site|compound)/i, /order\s*of\s*(?:acidity|basicity|pKa|pKb|stability)/i, /4n\s*\+\s*2\s*pi/i, /tropylium|cyclopentadienyl|azulene|annulene/i, /picric\s*acid|benzoic\s*acid.*substituted|aniline.*basicity/i, /bond\s*rotation\s*barrier/i],
            t3: [/resonance/i, /aromatic/i, /acidic/i, /basicity/i, /conjugate\s*(?:acid|base)/i]
        },
        "Chemistry::GOC-II": {
            hdr: [/goc\s*-?\s*ii\b/i, /goc\s*-?\s*2\b/i, /reaction\s*mechanism/i],
            t1: [/\bSN1\b|\bSN2\b|\bSNi\b|\bSNAr\b|\bNGP\b/, /\bE1\b.*\bE2\b|\bE1cb\b/i, /rate\s*of\s*solvolysis/i, /rate\s*of\s*(?:SN1|SN2|E1|E2)/i, /nucleophilic\s*substitution/i, /electrophilic\s*aromatic\s*substitution/i, /nucleophilic\s*aromatic\s*substitution/i, /benzyne\s*mechanism/i, /neighbouring\s*group\s*participation/i, /hydride\s*shift|methyl\s*shift|phenyl\s*shift/i, /ring\s*expansion|ring\s*contraction/i, /pinacol\s*-?\s*pinacolone/i, /saytzeff|zaitsev|hofmann\s*elimination/i, /polar\s*protic\s*solvent|polar\s*aprotic\s*solvent/i, /walden\s*inversion/i, /friedel\s*-?\s*crafts/i, /ortho\s*-?\s*para\s*directing|meta\s*directing/i, /leaving\s*group\s*ability/i, /nucleophilicity\s*order/i],
            t2: [/solvolysis/i, /rearrangement\s*of\s*carbocation/i, /electrophile/i, /nucleophile/i, /ambident\s*nucleophile/i, /elimination\s*reaction/i, /dehydrohalogenation/i, /dehydration\s*of\s*alcohol/i, /nitration\s*of\s*benzene|sulfonation/i, /DMSO|DMF|acetone|HMPA/, /AgNO3.*precipitate.*halide/i, /activating\s*group|deactivating\s*group/i, /bridgehead\s*halide/i, /allylic|benzylic.*SN/i],
            t3: [/nucleophilic|electrophilic/i, /rearrangement/i, /solvent/i, /halide/i]
        },
        "Chemistry::Stereochemistry": {
            hdr: [/stereochem/i, /isomerism/i, /stereo\b/i],
            t1: [
                /stereochemistry/i, /stereoisomer/i, /optical\s*isomer/i, /optical\s*activity/i,
                /optically\s*(?:active|inactive)/i, /geometrical?\s*isomer/i, /conformational\s*isomer/i,
                /enantiomer/i, /diastereomer/i, /meso\s*(?:compound|form|isomer|tartaric)/i,
                /racemic\s*(?:mixture|modification|form)/i, /racemi[sz]ation/i, /resolution\s*of\s*racemic/i,
                /chiral\s*(?:cent(?:er|re)|carbon|atom|molecule|axis|plane)/i, /\bachiral\b/i, /chirality/i,
                /pseudo\s*-?\s*(?:asymmetric|chiral)/i, /stereogenic/i, /stereocent(?:er|re)/i,
                /plane\s*of\s*symmetry/i, /cent(?:er|re)\s*of\s*symmetry/i, /alternating\s*axis\s*of\s*symmetry/i, /improper\s*axis/i,
                /\bPOS\b.*\bCOS\b|\bCOS\b.*\bPOS\b/,
                /cahn\s*-?\s*ingold\s*-?\s*prelog/i, /\bCIP\s*(?:rule|priority|sequence)/i,
                /\bR\s*[/-]\s*S\s*(?:configuration|nomenclature|descriptor|system)/i,
                /\bE\s*[/-]\s*Z\s*(?:configuration|nomenclature|isomer|system)/i,
                /\(\s*\d?\s*[RS]\s*,\s*\d?\s*[RS]\s*\)/,
                /newman\s*projection/i, /fischer\s*projection/i, /sawhorse\s*projection/i, /flying\s*wedge|wedge\s*-?\s*dash/i,
                /chair\s*conformation|boat\s*conformation|twist\s*boat|half\s*chair/i,
                /gauche\s*(?:conformer|form|conformation)|anti\s*(?:conformer|conformation)|staggered\s*(?:form|conformation)|eclipsed\s*(?:form|conformation)/i,
                /specific\s*rotation/i, /observed\s*rotation/i, /enantiomeric\s*excess/i, /optical\s*purity/i,
                /atropisomer/i, /homomer/i, /non\s*-?\s*superimposable/i, /superimposable\s*mirror/i, /mirror\s*image/i,
                /mutarotation/i, /\bepimer/i, /\banomer/i, /dextrorotatory|laevorotatory|levorotatory/i,
                /amine\s*inversion|umbrella\s*inversion|invertomer/i, /restricted\s*rotation/i,
                /total\s*number\s*of\s*(?:stereo|optical|geometrical|structural)?\s*isomers/i,
                /(?:exhibits?|shows?)\s*(?:geometrical|optical|stereo)\s*isomer/i
            ],
            t2: [
                /\bchiral\b/i, /asymmetric\s*(?:carbon|cent(?:er|re))/i, /conformer|rotamer|conformation/i,
                /\bcis\s*-?\s*trans\b/i, /\bcis\s*-\s*\d|\btrans\s*-\s*\d/i, /\bsyn\s*-?\s*anti\b/i,
                /\berythro\b|\bthreo\b/i, /\bmeso\b/i, /\bdl\s*-?\s*pair\b|\bd\/l\b/i,
                /dihedral\s*angle/i, /torsional\s*strain/i, /1,3\s*-?\s*diaxial/i, /flagpole/i,
                /axial.*equatorial|equatorial.*axial/i, /ring\s*flip/i,
                /allene|cumulene|biphenyl|decalin/i, /polarimeter/i, /plane\s*polari[sz]ed\s*light|\bPPL\b/i,
                /tartaric\s*acid|lactic\s*acid|2,3\s*-?\s*dichlorobutane|2,3\s*-?\s*butanediol|1,[234]\s*-?\s*dimethylcyclohexane/i,
                /structural\s*isomer|chain\s*isomer|position\s*isomer|functional\s*isomer|metamer|ring\s*-?\s*chain\s*isomer/i,
                /number\s*of\s*(?:possible\s*)?isomers/i, /possible\s*isomers/i, /isomers?\s*(?:are\s*)?possible/i,
                /\bGI\b.*\bOI\b|\bOI\b.*\bGI\b/, /double\s*bond\s*equivalent|degree\s*of\s*unsaturation/i,
                /pair\s*of\s*(?:compounds|structures).*(?:identical|relationship|isomer)/i
            ],
            t3: [/isomer/i, /plane\s*of\s*symmetry|centre\s*of\s*symmetry/i, /gauche/i, /staggered/i, /eclipsed/i]
        },
        "Chemistry::Hydrocarbons": {
            hdr: [/hydrocarbon/i, /alkane/i, /alkene/i, /alkyne/i],
            t1: [/wurtz\s*reaction/i, /wurtz\s*-?\s*fittig/i, /kolbe'?s?\s*electroly/i, /corey\s*-?\s*house/i, /sabatier\s*-?\s*senderen/i, /soda\s*lime\s*decarboxylation/i, /reductive\s*ozonolysis|oxidative\s*ozonolysis|ozonolysis/i, /hydroboration\s*-?\s*oxidation/i, /oxymercuration\s*-?\s*demercuration/i, /markovnikov'?s?\s*rule/i, /anti\s*-?\s*markovnikov/i, /kharasch\s*effect|peroxide\s*effect/i, /lindlar'?s?\s*catalyst/i, /birch\s*reduction/i, /baeyer'?s?\s*reagent/i, /kucherov'?s?\s*reaction/i, /anti\s*addition.*Br2|syn\s*addition.*OsO4/i, /allylic\s*bromination/i, /aromatisation|aromatization/i, /pyrolysis\s*of\s*alkane/i, /polymeri[sz]ation\s*of\s*acetylene/i, /red\s*hot\s*(?:iron|Fe|Cu)\s*tube/i],
            t2: [/alkane/i, /alkene/i, /alkyne/i, /terminal\s*alkyne/i, /O3\s*\/\s*Zn|O3\s*,\s*H2O/i, /BH3\s*\/\s*THF|B2H6.*H2O2/i, /Hg\(OAc\)2.*NaBH4/i, /cold\s*(?:dil\.?\s*)?(?:alk\.?\s*)?KMnO4/i, /OsO4/i, /Na\s*\/\s*liq\.?\s*NH3/i, /Pd\s*\/\s*BaSO4|Pd\s*-\s*CaCO3/i, /\bNBS\b/, /HgSO4\s*\/\s*H2SO4/i, /ammoniacal\s*(?:AgNO3|Cu2Cl2)/i, /alc\.?\s*KOH/i, /NaNH2/i, /Zn\s*dust.*dibromide/i, /free\s*radical\s*halogenation/i, /chlorination\s*of\s*(?:methane|alkane)/i, /monochlorination/i, /benzene.*AlCl3/i, /toluene/i],
            t3: [/hydrocarbon/i, /hydrogenation/i, /bromination/i, /acetylene/i, /ethylene/i]
        },
        "Chemistry::Hydrogen": {
            hdr: [/\bhydrogen\b/i],
            t1: [/protium.*deuterium.*tritium/i, /ortho\s*(?:and|-)\s*para\s*hydrogen/i, /heavy\s*water/i, /\bD2O\b/, /saline\s*hydride|ionic\s*hydride/i, /interstitial\s*hydride|metallic\s*hydride/i, /electron\s*-?\s*deficient\s*hydride|electron\s*-?\s*precise\s*hydride/i, /water\s*gas\s*shift\s*reaction/i, /coal\s*gasification/i, /syngas|synthesis\s*gas/i, /calgon'?s?\s*method/i, /permutit\s*method/i, /clark'?s?\s*method/i, /ion\s*-?\s*exchange\s*resin/i, /temporary\s*hardness.*permanent\s*hardness/i, /open\s*book\s*structure.*H2O2/i, /2\s*-?\s*ethylanthraquinol/i],
            t2: [/hydride\s*gap/i, /dihydrogen/i, /tritium/i, /deuterium/i, /hard\s*water|soft\s*water/i, /sodium\s*hexametaphosphate/i, /H2O2.*(?:dihedral|bleaching|storage|wax\s*lined|urea)/i, /CO\s*\+\s*H2/i, /Bosch\s*process/i, /Lane'?s?\s*process/i],
            t3: [/hydride/i, /hardness/i, /peroxide/i, /hydrogen/i]
        },
        "Chemistry::s-Block Elements": {
            hdr: [/s\s*-?\s*block/i, /alkali/i, /alkaline\s*earth/i],
            t1: [/alkali\s*metals?/i, /alkaline\s*earth\s*metals?/i, /solvay\s*process/i, /castner\s*-?\s*kellner/i, /plaster\s*of\s*paris/i, /dead\s*burnt\s*plaster/i, /washing\s*soda/i, /baking\s*soda/i, /caustic\s*soda/i, /quick\s*lime|slaked\s*lime|milk\s*of\s*lime/i, /bleaching\s*powder/i, /portland\s*cement/i, /ammoniated\s*electron/i, /alkali\s*metal.*liquid\s*ammonia/i, /flame\s*test.*(?:crimson|golden|lilac|violet|brick\s*red|apple\s*green)/i, /potassium\s*superoxide|\bKO2\b/i, /beryllium\s*chloride\s*(?:polymer|dimer)/i, /diagonal\s*relationship.*(?:Li.*Mg|Be.*Al)/i],
            t2: [/gypsum|CaSO4\.2H2O|CaSO4\.1\/2H2O/i, /Na2CO3|NaHCO3|CaOCl2|Ca\(OH\)2|BeCl2|BeH2/, /superoxide/i, /thermal\s*stability\s*of\s*(?:carbonates|nitrates|bicarbonates|hydroxides)/i, /solubility\s*of\s*(?:sulphates|hydroxides|carbonates)\s*of\s*group\s*[12]/i, /hydration\s*enthalpy.*Li\+/i, /photoelectric\s*cell.*(?:Cs|K)/i, /s\s*-?\s*block/i, /group\s*1\s*elements|group\s*2\s*elements/i],
            t3: [/lithium/i, /sodium/i, /potassium/i, /beryllium/i, /magnesium/i, /calcium/i]
        },
        "Chemistry::Environmental Chemistry": {
            hdr: [/environmental/i],
            t1: [/photochemical\s*smog/i, /classical\s*smog/i, /london\s*smog/i, /biochemical\s*oxygen\s*demand|\bBOD\b/, /chemical\s*oxygen\s*demand|\bCOD\b/, /eutrophication/i, /ozone\s*depletion|ozone\s*hole/i, /chlorofluorocarbon|\bCFCs?\b/, /acid\s*rain/i, /greenhouse\s*(?:effect|gas)/i, /peroxyacetyl\s*nitrate|\bPAN\b/, /stratospheric\s*pollution|tropospheric\s*pollution/i, /green\s*chemistry/i, /methaemoglobinaemia|blue\s*baby/i, /polar\s*stratospheric\s*cloud/i],
            t2: [/global\s*warming/i, /particulate\s*pollutant/i, /drinking\s*water.*(?:fluoride|nitrate|lead|sulphate)/i, /smog/i, /troposphere|stratosphere/i, /dissolved\s*oxygen/i, /pollutant/i, /freons?/i],
            t3: [/pollution/i, /atmosphere/i, /ozone/i, /environment/i]
        },
        "Chemistry::p-Block Elements": {
            hdr: [/p\s*-?\s*block/i, /boron/i, /carbon\s*family/i, /nitrogen\s*family/i, /halogen/i, /noble\s*gas/i],
            t1: [/borax\s*bead/i, /boric\s*acid|H3BO3/i, /diborane|B2H6/i, /borazine|borazole|inorganic\s*benzene/i, /orthoboric\s*acid/i, /alums?|potash\s*alum/i, /silicates?|pyrosilicate|cyclic\s*silicate|sheet\s*silicate/i, /silicones?/i, /fullerene|buckminsterfullerene|C60/i, /graphite.*diamond/i, /inert\s*pair\s*effect/i, /haber'?s?\s*process/i, /ostwald'?s?\s*process/i, /brown\s*ring\s*test/i, /white\s*phosphorus|red\s*phosphorus|black\s*phosphorus/i, /phosphine|\bPH3\b/i, /oxyacids?\s*of\s*(?:phosphorus|sulphur|chlorine)/i, /contact\s*process/i, /deacon'?s?\s*process/i, /interhalogen\s*compound/i, /pseudohalogen/i, /noble\s*gas\s*compound/i, /hydrolysis\s*of\s*XeF/i, /clathrate/i],
            t2: [/p\s*-?\s*block/i, /group\s*1[3-8]/i, /boron\s*family|carbon\s*family|nitrogen\s*family|oxygen\s*family/i, /Na2B4O7|B3N3H6|Al2O3|SiO2|SiC/, /H3PO2|H3PO3|H3PO4|H4P2O7|P4O10|P4O6/, /H2SO4|H2S2O7|H2SO3|SO2|SO3|O3/, /HOCl|HClO2|HClO3|HClO4|ClO2|ICl|BrF3|IF5|IF7/, /XeF2|XeF4|XeF6|XeO3|XeOF4|XeO2F2/, /allotrope/i, /catenation/i, /aqua\s*regia/i, /laughing\s*gas|N2O/i, /nitric\s*acid|HNO3/i, /ozone\s*tailing|tailing\s*of\s*mercury/i, /bleaching\s*action\s*of\s*(?:SO2|Cl2)/i],
            t3: [/boron/i, /silicon/i, /phosphorus/i, /sulphur|sulfur/i, /halogen/i, /xenon/i]
        },
        "Chemistry::Electrochemistry & Kinetics": {
            hdr: [/electrochemistry/i, /chemical\s*kinetics/i, /kinetics/i],
            t1: [/nernst\s*equation/i, /kohlrausch'?s?\s*law/i, /faraday'?s?\s*(?:first|second)?\s*law\s*of\s*electrolysis/i, /molar\s*conductivity/i, /equivalent\s*conductivity/i, /limiting\s*molar\s*conductivity/i, /galvanic\s*cell|daniell\s*cell|concentration\s*cell|fuel\s*cell|lead\s*storage\s*battery/i, /standard\s*electrode\s*potential|standard\s*reduction\s*potential/i, /electrochemical\s*series/i, /cell\s*constant/i, /arrhenius\s*equation/i, /activation\s*energy/i, /first\s*order\s*reaction/i, /zero\s*order\s*reaction/i, /second\s*order\s*reaction/i, /pseudo\s*first\s*order/i, /half\s*-?\s*life\s*of\s*(?:a\s*)?(?:first|zero|second|nth)\s*order/i, /order\s*and\s*molecularity/i, /rate\s*determining\s*step/i, /collision\s*theory.*kinetics/i, /temperature\s*coefficient\s*of\s*reaction\s*rate/i],
            t2: [/E0?\s*_?\s*cell/i, /0\.0591?\s*\/\s*n/i, /S\s*cm2\s*mol-1/i, /electrolysis\s*of/i, /salt\s*bridge/i, /anode.*cathode/i, /rate\s*constant\s*k/i, /rate\s*law/i, /rate\s*of\s*reaction/i, /t\s*_?\s*1\/2\s*=\s*0\.693/i, /pre\s*-?\s*exponential\s*factor/i, /Ea\s*\/\s*RT/i, /96500\s*C|96485\s*C/i, /conductance/i],
            t3: [/electrode/i, /electrolysis/i, /cathode/i, /anode/i, /kinetics/i]
        },
        "Chemistry::Solutions & Colligative Properties": {
            hdr: [/solutions?\s*(?:&|and)?\s*colligative/i, /colligative/i, /liquid\s*solution/i],
            t1: [/raoult'?s?\s*law/i, /henry'?s?\s*law/i, /colligative\s*propert/i, /relative\s*lowering\s*of\s*vapour\s*pressure/i, /elevation\s*(?:in|of)\s*boiling\s*point/i, /depression\s*(?:in|of)\s*freezing\s*point/i, /osmotic\s*pressure/i, /van'?t\s*hoff\s*factor/i, /ebullioscopic\s*constant/i, /cryoscopic\s*constant/i, /azeotrop(?:e|ic\s*mixture)/i, /isotonic\s*solution|hypertonic|hypotonic/i, /reverse\s*osmosis/i, /ideal\s*solution.*non\s*-?\s*ideal\s*solution/i, /positive\s*deviation\s*from\s*raoult|negative\s*deviation\s*from\s*raoult/i, /abnormal\s*molar\s*mass/i],
            t2: [/\bKf\b|\bKb\b.*molal/i, /pi\s*=\s*(?:i\s*)?CRT/i, /delta\s*Tb|delta\s*Tf/i, /vapour\s*pressure\s*of\s*(?:the\s*)?(?:solution|pure\s*solvent)/i, /non\s*-?\s*volatile\s*solute/i, /semipermeable\s*membrane/i, /boiling\s*point\s*of\s*(?:aqueous\s*)?solution/i, /freezing\s*point\s*of\s*(?:aqueous\s*)?solution/i],
            t3: [/solute/i, /solvent/i, /vapour\s*pressure/i, /osmosis/i]
        },
        "Chemistry::Coordination Compounds": {
            hdr: [/coordination/i, /complex\s*compounds?/i],
            t1: [/crystal\s*field\s*(?:theory|splitting|stabilisation|stabilization)/i, /\bCFT\b|\bCFSE\b/, /spectrochemical\s*series/i, /werner'?s?\s*theory/i, /effective\s*atomic\s*number|\bEAN\b/, /jahn\s*-?\s*teller/i, /synergic\s*bonding/i, /metal\s*carbonyl/i, /chelate\s*(?:effect|ligand|ring)/i, /ambidentate\s*ligand/i, /bidentate|polydentate|hexadentate/i, /coordination\s*number\s*of/i, /coordination\s*sphere/i, /linkage\s*isomer|ionisation\s*isomer|hydrate\s*isomer|coordination\s*isomer/i, /high\s*spin\s*complex|low\s*spin\s*complex/i, /inner\s*orbital\s*complex|outer\s*orbital\s*complex/i, /fac\s*-?\s*mer\s*isomer/i],
            t2: [/\[(?:Fe|Co|Ni|Cr|Cu|Pt|Pd|Mn|Ti|Zn|Ag)\([^\]]+\)[^\]]*\]/, /\bEDTA\b/i, /ligand/i, /t2g.*eg\b/i, /delta\s*_?\s*o\b|delta\s*_?\s*t\b/i, /strong\s*field\s*ligand|weak\s*field\s*ligand/i, /pairing\s*energy/i, /complex\s*ion/i, /Wilkinson'?s?\s*catalyst|Zeise'?s?\s*salt|cisplatin|ferrocene|Prussian\s*blue/i, /d2sp3|sp3d2.*complex/i],
            t3: [/coordination\s*complex|metal\s*complex|complex\s*ion/i, /ligand/i, /carbonyl/i, /denticity/i]
        },
        "Chemistry::Carbonyl Compounds, Alcohols & Acids": {
            hdr: [/carbonyl/i, /alcohol/i, /phenol/i, /ether/i, /aldehyde/i, /ketone/i, /carboxylic/i],
            t1: [/aldol\s*condensation/i, /cross\s*aldol/i, /cannizzaro\s*reaction/i, /perkin\s*reaction/i, /knoevenagel/i, /clemmensen\s*reduction/i, /wolff\s*-?\s*kishner/i, /rosenmund\s*reduction/i, /stephen\s*reduction/i, /etard\s*reaction/i, /gattermann\s*-?\s*koch/i, /reimer\s*-?\s*tiemann/i, /kolbe\s*-?\s*schmidt/i, /williamson\s*(?:ether\s*)?synthesis/i, /lucas\s*(?:test|reagent)/i, /victor\s*meyer\s*test/i, /tollens'?\s*(?:test|reagent)/i, /fehling'?s?\s*(?:test|solution)/i, /benedict'?s?\s*test/i, /iodoform\s*(?:test|reaction)/i, /haloform\s*reaction/i, /hell\s*-?\s*volhard\s*-?\s*zelinsky|\bHVZ\b/i, /claisen\s*condensation/i, /baeyer\s*-?\s*villiger/i, /beckmann\s*rearrangement/i, /fries\s*rearrangement/i, /cumene\s*process/i, /esterification/i],
            t2: [/grignard\s*reagent|\bRMgX\b|CH3MgBr|PhMgBr/i, /aldehyde/i, /ketone/i, /carboxylic\s*acid/i, /phenol/i, /alcohol.*(?:PCC|PDC|CrO3|Jones|MnO2|NaBH4|LiAlH4)/i, /2,4\s*-?\s*DNP/i, /schiff'?s?\s*(?:base|reagent)/i, /hemiacetal|acetal|ketal/i, /cyanohydrin/i, /oxime|hydrazone|semicarbazone/i, /ether.*HI\b/i, /epoxide/i, /acyl\s*chloride|acid\s*anhydride/i, /saponification/i, /NaBH4|LiAlH4|DIBAL/i],
            t3: [/alcohol/i, /ether/i, /ester/i, /carbonyl/i, /salicylic/i]
        },
        "Chemistry::Amines & Biomolecules": {
            hdr: [/amine/i, /biomolecule/i, /polymer/i, /carbohydrate/i],
            t1: [/hofmann\s*bromamide/i, /gabriel\s*phthalimide/i, /carbylamine\s*(?:test|reaction)/i, /hinsberg'?s?\s*(?:test|reagent)/i, /sandmeyer\s*reaction/i, /gattermann\s*reaction/i, /balz\s*-?\s*schiemann/i, /diazotisation|diazotization/i, /diazonium\s*salt/i, /azo\s*(?:dye|coupling)/i, /mustard\s*oil\s*reaction/i, /zwitter\s*ion/i, /isoelectric\s*point/i, /peptide\s*(?:bond|linkage)/i, /glycosidic\s*linkage/i, /reducing\s*sugar|non\s*-?\s*reducing\s*sugar/i, /osazone/i, /kiliani\s*-?\s*fischer/i, /ruff\s*degradation/i, /ninhydrin\s*test|biuret\s*test|xanthoproteic|molisch/i, /denaturation\s*of\s*protein/i, /nucleoside|nucleotide/i, /double\s*helix.*DNA/i],
            t2: [/aniline/i, /primary\s*amine|secondary\s*amine|tertiary\s*amine/i, /NaNO2\s*\/\s*HCl|HNO2/i, /PhN2\+|C6H5N2/i, /glucose|fructose|sucrose|maltose|lactose|starch|cellulose|glycogen/i, /amino\s*acid|glycine|alanine|valine|lysine|cysteine/i, /protein|enzyme|vitamin|hormone/i, /DNA|RNA|adenine|guanine|cytosine|thymine|uracil/i, /nylon\s*6|bakelite|teflon|neoprene|buna\s*-?\s*S|dacron/i],
            t3: [/amine/i, /carbohydrate/i, /sugar/i, /polymer/i, /monomer/i]
        },

        // ====================================================================
        // MATHEMATICS (32 Canonical Chapters — Upgraded v5.3)
        // ====================================================================
        "Mathematics::Basic Maths": {
            hdr: [/basic\s*math/i, /logarithm/i, /wavy\s*curve/i],
            t1: [/wavy\s*curve/i, /log\s*_?\s*\d+\s*\(/i, /mantissa\s*and\s*characteristic/i, /modulus\s*inequality/i],
            t2: [/logarithm/i, /\blog\s*_?\s*[0-9a-z]?\s*\(/i, /\bln\s*\(/i, /\|x\s*[+-]|\|[a-z]\s*[+-]/i, /rational\s*inequality/i, /real\s*values?\s*of\s*x.*satisf/i, /integer\s*values?\s*of\s*x/i],
            t3: [/inequality/i, /modulus/i, /real\s*values?\s*of\s*x/i]
        },
        "Mathematics::Sets": {
            hdr: [/\bsets?\b/i, /set\s*theory/i],
            t1: [/venn\s*diagram/i, /power\s*set/i, /cartesian\s*product\s*of\s*sets/i, /symmetric\s*difference/i, /de\s*morgan'?s?\s*law/i, /n\s*\(\s*A\s*U\s*B\s*\)/i],
            t2: [/subset/i, /superset/i, /disjoint\s*sets?/i, /universal\s*set/i, /complement\s*of\s*(?:a\s*)?set/i, /roster\s*form|set\s*builder/i, /cardinality/i],
            t3: [/union/i, /intersection/i, /elements?\s*in\s*set/i]
        },
        "Mathematics::Relations": {
            hdr: [/\brelations?\b/i],
            t1: [/equivalence\s*relation/i, /reflexive.*symmetric.*transitive/i, /reflexive\s*relation|symmetric\s*relation|transitive\s*relation/i, /anti\s*-?\s*symmetric\s*relation/i, /equivalence\s*class/i, /number\s*of\s*(?:reflexive|symmetric|equivalence)\s*relations/i],
            t2: [/binary\s*relation/i, /relation\s*R\s*on\s*(?:the\s*)?set/i, /domain\s*and\s*range\s*of\s*relation/i],
            t3: [/reflexive/i, /symmetric/i, /transitive/i]
        },
        "Mathematics::Introduction to Functions (PU)": {
            hdr: [/introduction\s*to\s*function/i],
            t1: [/greatest\s*integer\s*function/i, /fractional\s*part\s*function/i, /signum\s*function/i, /domain\s*of\s*(?:the\s*)?function/i, /range\s*of\s*(?:the\s*)?function/i],
            t2: [/\[x\]\s*denotes\s*greatest\s*integer/i, /\{x\}\s*denotes\s*fractional\s*part/i, /real\s*valued\s*function/i],
            t3: [/domain/i, /codomain/i, /range/i]
        },
        "Mathematics::Linear Inequalities PU": {
            hdr: [/linear\s*inequalit/i],
            t1: [/linear\s*inequalit/i, /system\s*of\s*linear\s*inequalit/i, /feasible\s*region/i],
            t2: [/ax\s*\+\s*by\s*[<>]/i, /solution\s*set\s*of\s*inequality/i],
            t3: [/inequality/i]
        },
        "Mathematics::Fundamentals-1 & 2": {
            hdr: [/fundamentals/i],
            t1: [/componendo\s*and\s*dividendo/i, /remainder\s*theorem.*polynomial/i, /factor\s*theorem/i],
            t2: [/algebraic\s*identit/i, /surds?/i, /rationali[sz]ing\s*factor/i],
            t3: [/polynomial/i]
        },
        "Mathematics::Quadratic Equations and Expressions": {
            hdr: [/quadratic\s*equation/i, /theory\s*of\s*equations/i],
            t1: [/location\s*of\s*roots/i, /common\s*root\s*of/i, /nature\s*of\s*roots/i, /sum\s*of\s*roots.*product\s*of\s*roots/i, /discriminant/i, /quadratic\s*(?:equation|expression|polynomial)/i, /newton'?s?\s*formula.*roots/i, /vieta'?s?\s*(?:formula|relation)/i, /both\s*roots\s*(?:are\s*)?(?:positive|negative|greater\s*than|less\s*than|lie\s*between)/i],
            t2: [/alpha\s*(?:and|,)\s*beta\s*(?:are\s*(?:the\s*)?)?roots/i, /ax\s*2\s*\+\s*bx\s*\+\s*c/i, /b\s*2\s*-\s*4\s*ac/i, /real\s*roots/i, /distinct\s*roots/i, /equal\s*roots/i, /roots\s*of\s*(?:the\s*)?(?:equation|quadratic)/i, /x\s*2\s*[+-]\s*\d*\s*[a-z]?x\s*[+-].*=\s*0/i, /real\s*solutions?\s*of\s*(?:the\s*)?equation/i],
            t3: [/roots/i, /quadratic/i, /polynomial/i]
        },
        "Mathematics::Quadratic Equations & Complex Numbers": {
            hdr: [/complex\s*number/i],
            t1: [/complex\s*number/i, /argand\s*plane/i, /de\s*moivre'?s?\s*theorem/i, /cube\s*roots?\s*of\s*unity/i, /nth\s*roots?\s*of\s*unity/i, /principal\s*argument/i, /\barg\s*\(\s*z/i, /euler'?s?\s*form.*z/i, /purely\s*imaginary|purely\s*real/i, /conjugate\s*of\s*complex/i, /conic\s*in\s*complex\s*plane/i],
            t2: [/\|z\s*[+-]/i, /z\s*bar|conjugate.*z/i, /1\s*\+\s*omega\s*\+\s*omega\s*2\s*=\s*0/i, /Re\s*\(\s*z\s*\)|Im\s*\(\s*z\s*\)/, /i\s*=\s*sqrt\s*\(\s*-1\s*\)/i, /complex\s*plane/i, /rotation\s*theorem.*complex/i],
            t3: [/imaginary/i, /argument/i, /modulus.*z/i]
        },
        "Mathematics::Sequence and Series": {
            hdr: [/sequence.*series/i, /progression/i],
            t1: [/arithmetic\s*progression|\bA\.?P\.?\b/, /geometric\s*progression|\bG\.?P\.?\b/, /harmonic\s*progression|\bH\.?P\.?\b/, /arithmetico\s*-?\s*geometric|\bA\.?G\.?P\.?\b/, /arithmetic\s*mean.*geometric\s*mean|\bAM\s*-?\s*GM\b/, /telescoping\s*series/i, /method\s*of\s*difference/i, /sum\s*to\s*infinity\s*of/i, /sum\s*of\s*first\s*n\s*terms/i, /common\s*difference/i, /common\s*ratio/i],
            t2: [/sum\s*of\s*(?:the\s*)?series/i, /nth\s*term\s*of/i, /infinite\s*series/i, /sum\s*r\s*=\s*1\s*to\s*n/i, /S\s*_?\s*n\s*=/i, /T\s*_?\s*n\s*=/i, /in\s*A\.?P\.?|in\s*G\.?P\.?|in\s*H\.?P\.?/],
            t3: [/series/i, /sequence/i, /progression/i, /terms/i]
        },
        "Mathematics::Binomial Theorem for any index": {
            hdr: [/binomial\s*theorem/i],
            t1: [/binomial\s*(?:theorem|expansion|coefficient)/i, /term\s*independent\s*of\s*x/i, /numerically\s*greatest\s*term/i, /middle\s*term\s*(?:in|of)\s*(?:the\s*)?expansion/i, /multinomial\s*theorem/i, /coefficient\s*of\s*x\s*\^?\s*\d+\s*in\s*(?:the\s*)?expansion/i, /remainder\s*when\s*\d+\s*\^?\s*\d+.*divided\s*by/i],
            t2: [/\^n\s*C\s*_?r|\bnCr\b|C\s*\(\s*n\s*,\s*r\s*\)/i, /expansion\s*of\s*\(/i, /general\s*term\s*T\s*_?\s*\{?r\s*\+\s*1\}?/i, /sum\s*of\s*binomial\s*coefficients/i],
            t3: [/expansion/i, /coefficient/i, /binomial/i]
        },
        "Mathematics::Permutations and Combinations": {
            hdr: [/permutation/i, /combination/i, /\bp\s*&?\s*c\b/i, /combinatorics/i],
            t1: [/number\s*of\s*(?:ways|arrangements|selections|permutations|combinations)/i, /circular\s*permutation/i, /derangement/i, /beggar'?s?\s*method|stars?\s*and\s*bars/i, /integral\s*solutions?\s*of\s*x1\s*\+\s*x2/i, /rank\s*of\s*(?:the\s*)?word.*dictionary/i, /alphabetical\s*order.*dictionary/i, /pigeonhole\s*principle/i, /inclusion\s*-?\s*exclusion/i, /no\s*two.*(?:together|adjacent)/i, /committee\s*of\s*\d+/i, /exponent\s*of\s*\d+\s*in\s*\d+\s*!/i, /number\s*of\s*divisors\s*of/i],
            t2: [/permutation/i, /combination/i, /factorial/i, /identical\s*(?:objects|balls|toys)/i, /distinct\s*(?:objects|balls|boxes)/i, /distributed\s*among/i, /number\s*of\s*(?:diagonals|triangles|parallelograms)\s*formed/i, /digits?\s*(?:with|without)\s*repetition/i, /palindrome/i],
            t3: [/ways/i, /arranged/i, /selected/i, /committee/i, /letters/i]
        },
        "Mathematics::Trigonometric Ratios and Identities": {
            hdr: [/trigonometric\s*ratio/i, /trigonometric\s*identit/i, /compound\s*angle/i],
            t1: [/compound\s*angle/i, /multiple\s*and\s*submultiple\s*angle/i, /conditional\s*trigonometric\s*identit/i, /sin\s*20.*sin\s*40.*sin\s*80/i, /cos\s*20.*cos\s*40.*cos\s*80/i, /maximum\s*and\s*minimum\s*value\s*of\s*a\s*sin|a\s*cos/i, /tan\s*\(?A\s*\+\s*B\)?/i],
            t2: [/\bsin\s*\^?\s*\d?\s*(?:theta|alpha|beta|phi|x|y|A|B|\d+\s*deg)/i, /\bcos\s*\^?\s*\d?\s*(?:theta|alpha|beta|phi|x|y|A|B|\d+\s*deg)/i, /\btan\s*\^?\s*\d?\s*(?:theta|alpha|beta|phi|x|y|A|B|\d+\s*deg)/i, /\b(?:cot|sec|cosec|csc)\s*\^?\s*\d?\s*(?:theta|alpha|beta|x|y|A|B|\d)/i, /trigonometric\s*(?:expression|ratio|identity)/i, /sin\s*\([^)]*\)|cos\s*\([^)]*\)|tan\s*\([^)]*\)/i],
            t3: [/sin\b/i, /cos\b/i, /tan\b/i, /cot\b/i, /sec\b/i, /cosec\b/i]
        },
        "Mathematics::Trigonometric Equations and Inequalities": {
            hdr: [/trigonometric\s*equation/i],
            t1: [/general\s*solution\s*of.*(?:sin|cos|tan)/i, /principal\s*solution\s*of.*(?:sin|cos|tan)/i, /number\s*of\s*solutions?\s*of.*(?:sin|cos|tan).*in\s*\[/i, /trigonometric\s*(?:equation|inequality)/i],
            t2: [/n\s*pi\s*[+-]/i, /2\s*n\s*pi\s*[+-]/i, /interval\s*\[0\s*,\s*2\s*pi\]/i, /solve.*(?:sin|cos|tan).*=/i],
            t3: [/general\s*solution/i, /trigonometric/i]
        },
        "Mathematics::Properties of Triangles": {
            hdr: [/properties\s*of\s*triangle/i, /solution\s*of\s*triangle/i, /\bsot\b/i],
            t1: [/sine\s*rule|cosine\s*rule|napier'?s?\s*analogy/i, /circumradius\s*R|inradius\s*r|exradius/i, /pedal\s*triangle/i, /excentral\s*triangle/i, /hero'?s?\s*formula|heron'?s?\s*formula/i, /in\s*(?:a\s*)?triangle\s*ABC.*(?:a|b|c|R|r|s)/i, /projection\s*formula.*triangle/i, /m\s*-?\s*n\s*theorem/i],
            t2: [/circumcircle\s*of\s*triangle/i, /incircle\s*of\s*triangle/i, /excircle/i, /r1\s*,?\s*r2\s*,?\s*r3/i, /semi\s*-?\s*perimeter/i, /sides?\s*a\s*,\s*b\s*,\s*c\s*of\s*(?:a\s*)?triangle/i],
            t3: [/triangle\s*ABC/i, /inradius/i, /circumradius/i]
        },
        "Mathematics::Introduction to Co-ordinate Geometry": {
            hdr: [/introduction\s*to\s*co-?ordinate/i, /point\s*and\s*cartesian/i],
            t1: [/section\s*formula/i, /distance\s*formula.*co-?ordinate/i, /area\s*of\s*triangle\s*with\s*vertices/i, /collinear\s*points.*vertices/i, /locus\s*of\s*(?:a\s*)?point\s*P/i, /shifting\s*of\s*origin|rotation\s*of\s*axes/i],
            t2: [/centroid\s*of\s*triangle/i, /incentre|incenter|circumcentre|circumcenter|orthocentre|orthocenter|excentre/i, /divides?\s*(?:internally|externally)\s*in\s*the\s*ratio/i],
            t3: [/coordinates/i, /vertices/i, /locus/i]
        },
        "Mathematics::Straight Lines": {
            hdr: [/straight\s*line/i],
            t1: [/equation\s*of\s*(?:the\s*)?straight\s*line/i, /family\s*of\s*(?:straight\s*)?lines/i, /angle\s*bisector\s*of\s*(?:two\s*)?lines/i, /acute\s*angle\s*bisector|obtuse\s*angle\s*bisector/i, /foot\s*of\s*(?:the\s*)?perpendicular\s*from/i, /image\s*of\s*(?:the\s*)?point.*in\s*the\s*line/i, /reflection\s*of\s*(?:a\s*)?(?:point|ray).*line/i, /concurrent\s*lines/i, /perpendicular\s*distance\s*from.*line/i, /distance\s*between\s*(?:two\s*)?parallel\s*lines/i, /slope\s*-?\s*intercept\s*form|normal\s*form|parametric\s*form\s*of\s*line/i, /orthocentre.*lines|circumcentre.*lines|incentre.*lines/i],
            t2: [/straight\s*line/i, /slope\s*of\s*(?:the\s*)?line/i, /x\s*-?\s*intercept|y\s*-?\s*intercept/i, /parallel\s*to\s*(?:the\s*)?line/i, /perpendicular\s*to\s*(?:the\s*)?line/i, /passes?\s*through\s*(?:the\s*)?(?:intersection\s*of|point\s*\()/i, /median\s*through|altitude\s*through/i, /ax\s*\+\s*by\s*\+\s*c\s*=\s*0/i, /\d*x\s*[+-]\s*\d*y\s*[+-]\s*\d+\s*=\s*0/i, /line\s*joining\s*(?:the\s*)?points?/i],
            t3: [/slope/i, /intercept/i, /collinear/i, /line/i]
        },
        "Mathematics::Pair of Lines": {
            hdr: [/pair\s*of\s*(?:straight\s*)?lines/i],
            t1: [/pair\s*of\s*(?:straight\s*)?lines/i, /homogeneous\s*equation\s*of\s*second\s*degree/i, /homogeni[sz]ation/i, /ax\s*2\s*\+\s*2\s*hxy\s*\+\s*by\s*2/i, /combined\s*equation\s*of\s*(?:two|pair\s*of)\s*lines/i, /joint\s*equation\s*of\s*lines/i],
            t2: [/h\s*2\s*-\s*ab/i, /abc\s*\+\s*2\s*fgh/i, /angle\s*between\s*pair\s*of\s*lines/i],
            t3: [/homogeneous/i, /joint\s*equation/i]
        },
        "Mathematics::Circles": {
            hdr: [/\bcircles?\b/i],
            t1: [/radical\s*axis/i, /radical\s*cent(?:er|re)/i, /coaxial\s*system\s*of\s*circles/i, /orthogonal\s*circles/i, /cut\s*orthogonally/i, /director\s*circle/i, /chord\s*of\s*contact.*circle/i, /power\s*of\s*a\s*point/i, /family\s*of\s*circles/i, /direct\s*common\s*tangent|transverse\s*common\s*tangent/i, /number\s*of\s*common\s*tangents/i, /equation\s*of\s*(?:the\s*)?circle/i, /pole\s*and\s*polar.*circle/i],
            t2: [/x\s*2\s*\+\s*y\s*2\s*(?:[+-]|=)/i, /tangent\s*to\s*(?:the\s*)?circle/i, /normal\s*to\s*(?:the\s*)?circle/i, /diameter\s*of\s*(?:the\s*)?circle/i, /touches?\s*(?:both\s*the\s*axes|the\s*x-axis|the\s*y-axis|the\s*circle|the\s*line)/i, /concentric\s*circles/i, /length\s*of\s*tangent.*circle/i, /chord\s*of\s*(?:the\s*)?circle/i, /centre\s*of\s*(?:the\s*)?circle|center\s*of\s*(?:the\s*)?circle/i],
            t3: [/circle/i, /chord/i, /tangent/i, /radius/i]
        },
        "Mathematics::Parabola": {
            hdr: [/parabola/i],
            t1: [/parabola/i, /latus\s*rectum.*parabola/i, /focal\s*chord.*parabola/i, /focal\s*distance.*parabola/i, /directrix.*parabola/i, /co\s*-?\s*normal\s*points/i, /y\s*2\s*=\s*4\s*ax|x\s*2\s*=\s*4\s*ay/i, /reflection\s*property\s*of\s*parabola/i],
            t2: [/latus\s*rectum/i, /focal\s*chord/i, /directrix/i, /vertex\s*and\s*focus/i, /at\s*2\s*,\s*2\s*at/i, /y\s*=\s*mx\s*\+\s*a\/m/i],
            t3: [/focus/i, /directrix/i, /vertex/i]
        },
        "Mathematics::Ellipse": {
            hdr: [/ellipse/i],
            t1: [/ellipse/i, /auxiliary\s*circle.*ellipse/i, /eccentric\s*angle/i, /major\s*axis.*minor\s*axis/i, /x\s*2\s*\/\s*a\s*2\s*\+\s*y\s*2\s*\/\s*b\s*2\s*=\s*1/i, /sum\s*of\s*focal\s*distances\s*=\s*2a/i],
            t2: [/major\s*axis|minor\s*axis/i, /foci\s*of\s*(?:the\s*)?ellipse/i, /eccentricity\s*of\s*(?:the\s*)?ellipse/i, /a\s*cos\s*theta\s*,\s*b\s*sin\s*theta/i],
            t3: [/eccentricity/i, /foci/i]
        },
        "Mathematics::Hyperbola": {
            hdr: [/hyperbola/i],
            t1: [/hyperbola/i, /rectangular\s*hyperbola/i, /conjugate\s*hyperbola/i, /asymptotes?\s*of\s*(?:the\s*)?hyperbola/i, /transverse\s*axis.*conjugate\s*axis/i, /x\s*2\s*\/\s*a\s*2\s*-\s*y\s*2\s*\/\s*b\s*2\s*=\s*1/i, /xy\s*=\s*c\s*2/i],
            t2: [/transverse\s*axis|conjugate\s*axis/i, /asymptotes?/i, /eccentricity\s*of\s*(?:the\s*)?hyperbola/i, /a\s*sec\s*theta\s*,\s*b\s*tan\s*theta/i],
            t3: [/asymptote/i, /eccentricity/i]
        },
        "Mathematics::Introduction to 3D Geometry PU": {
            hdr: [/introduction\s*to\s*3d/i],
            t1: [/octant/i, /distance\s*between.*\(x1\s*,\s*y1\s*,\s*z1\)/i, /yz\s*-?\s*plane|zx\s*-?\s*plane|xy\s*-?\s*plane/i],
            t2: [/three\s*dimensional\s*space/i, /centroid\s*of\s*tetrahedron/i],
            t3: [/3d\s*geometry/i]
        },
        "Mathematics::Statistics": {
            hdr: [/statistics/i],
            t1: [/standard\s*deviation/i, /mean\s*deviation/i, /variance\s*of\s*(?:the\s*)?(?:data|observations|first)/i, /coefficient\s*of\s*variation/i, /combined\s*variance/i, /frequency\s*distribution/i, /grouped\s*data/i],
            t2: [/mean\s*,?\s*median\s*(?:and|,)\s*mode/i, /variance/i, /observations/i, /sigma\s*2\s*=/i],
            t3: [/median/i, /mode/i, /mean/i]
        },
        "Mathematics::Limits PU": {
            hdr: [/limits?/i, /continuity/i, /differentiability/i],
            t1: [/lim\s*_?\s*\{?x\s*->/i, /l'?\s*h[oô]pital'?s?\s*rule/i, /sandwich\s*theorem|squeeze\s*theorem/i, /indeterminate\s*form/i, /left\s*hand\s*limit|right\s*hand\s*limit/i, /continuous\s*at\s*x\s*=/i, /discontinuous\s*at/i, /differentiable\s*at\s*x\s*=/i, /non\s*-?\s*differentiable/i, /intermediate\s*value\s*theorem/i],
            t2: [/limit\s*(?:as|of|exists)/i, /continuity\s*of/i, /differentiability\s*of/i, /0\/0\s*form|1\^infinity/i, /x\s*->\s*(?:0|infinity|a)/i],
            t3: [/limit/i, /continuous/i, /differentiable/i]
        },
        "Mathematics::Methods of Differentiation": {
            hdr: [/methods?\s*of\s*differentiation/i, /differentiation/i],
            t1: [/implicit\s*differentiation/i, /logarithmic\s*differentiation/i, /parametric\s*differentiation/i, /derivative\s*of.*with\s*respect\s*to/i, /higher\s*order\s*derivative/i, /d2y\/dx2/i, /chain\s*rule/i, /first\s*principle\s*of\s*differentiation/i],
            t2: [/dy\/dx/i, /f'\s*\(\s*x\s*\)/i, /f''\s*\(\s*x\s*\)/i, /differentiating\s*both\s*sides/i],
            t3: [/derivative/i, /differentiate/i]
        },
        "Mathematics::Functions": {
            hdr: [/\bfunctions?\b/i],
            t1: [/one\s*-?\s*one\s*(?:and|or)?\s*onto/i, /injective|surjective|bijective/i, /inverse\s*(?:of\s*the\s*)?function|f\s*-1\s*\(\s*x\s*\)/i, /composite\s*function|\bfog\b|\bgof\b/i, /even\s*function|odd\s*function/i, /periodic\s*function|fundamental\s*period/i, /functional\s*equation/i, /f\s*\(\s*x\s*\+\s*y\s*\)\s*=/i, /many\s*-?\s*one|into\s*function/i, /inverse\s*trigonometric\s*function|arcsin|arccos|arctan|sin-1|cos-1|tan-1/i],
            t2: [/domain\s*and\s*range/i, /f\s*:\s*R\s*->\s*R/i, /invertible\s*function/i, /period\s*of\s*f\s*\(/i],
            t3: [/function/i, /mapping/i, /bijection/i]
        },
        "Mathematics::Probability PU": {
            hdr: [/probability/i],
            t1: [/bayes'?\s*theorem/i, /conditional\s*probability/i, /total\s*probability/i, /binomial\s*distribution/i, /bernoulli\s*trials?/i, /random\s*variable.*expectation/i, /probability\s*distribution/i, /independent\s*events?/i, /mutually\s*exclusive\s*events?/i, /exhaustive\s*events?/i, /probability\s*that/i, /unbiased\s*(?:die|dice|coin)/i, /pack\s*of\s*52\s*cards/i],
            t2: [/P\s*\(\s*A\s*\|\s*B\s*\)|P\s*\(\s*A\s*\/\s*B\s*\)/, /drawn\s*at\s*random/i, /tossed\s*\d+\s*times/i, /thrown\s*(?:simultaneously|twice)/i, /urn\s*contains|bag\s*contains.*balls/i, /odds\s*in\s*favour|odds\s*against/i],
            t3: [/probability/i, /random/i, /dice/i, /coin/i, /cards/i]
        },
        "Mathematics::Matrices & Determinants": {
            hdr: [/matrices/i, /determinant/i],
            t1: [/cayley\s*-?\s*hamilton/i, /adjoint\s*of\s*(?:a\s*)?matrix|\badj\s*\(\s*A\s*\)/i, /inverse\s*of\s*(?:a\s*)?matrix/i, /skew\s*-?\s*symmetric\s*matrix|symmetric\s*matrix/i, /orthogonal\s*matrix|idempotent|nilpotent|involutory/i, /singular\s*matrix|non\s*-?\s*singular\s*matrix/i, /cramer'?s?\s*rule/i, /non\s*-?\s*trivial\s*solution/i, /system\s*of\s*(?:linear\s*)?equations.*(?:consistent|inconsistent|unique\s*solution|infinitely\s*many)/i, /characteristic\s*(?:equation|polynomial)|eigenvalue/i, /cofactor\s*matrix/i, /trace\s*of\s*(?:the\s*)?matrix/i],
            t2: [/determinant/i, /matrix\s*A/i, /3\s*x\s*3\s*matrix|2\s*x\s*2\s*matrix/i, /det\s*\(\s*A\s*\)/i, /transpose\s*of/i, /A\s*T\s*=\s*-?\s*A/i],
            t3: [/matrix/i, /matrices/i, /determinant/i]
        },
        "Mathematics::Application of Derivatives (AOD)": {
            hdr: [/application\s*of\s*derivative/i, /\baod\b/i, /maxima.*minima/i],
            t1: [/rolle'?s?\s*theorem/i, /lagrange'?s?\s*mean\s*value\s*theorem|\blmvt\b/i, /strictly\s*increasing|strictly\s*decreasing/i, /monotonicity/i, /local\s*maxima|local\s*minima|global\s*maxima|global\s*minima/i, /point\s*of\s*inflection/i, /tangent\s*and\s*normal\s*to\s*(?:the\s*)?curve/i, /subtangent|subnormal/i, /angle\s*of\s*intersection\s*of\s*(?:two\s*)?curves/i, /rate\s*of\s*change/i, /critical\s*points?\s*of/i],
            t2: [/concave\s*upward|concave\s*downward/i, /maximum\s*volume\s*of\s*(?:cylinder|cone|box)/i, /shortest\s*distance\s*between\s*(?:two\s*)?curves/i, /monotonic/i],
            t3: [/maxima/i, /minima/i, /increasing/i, /decreasing/i]
        },
        "Mathematics::Indefinite & Definite Integration": {
            hdr: [/integration/i, /definite\s*integral/i, /indefinite\s*integral/i],
            t1: [/king'?s?\s*property/i, /leibniz\s*(?:rule|theorem)\s*(?:for|of)\s*differentiation\s*under\s*integral/i, /limit\s*of\s*(?:a\s*)?sum.*integral/i, /reduction\s*formula/i, /integration\s*by\s*parts/i, /partial\s*fractions.*integral/i, /walli'?s?\s*formula/i, /definite\s*integral/i, /indefinite\s*integral/i, /primitive\s*of/i, /antiderivative/i],
            t2: [/integral\s*[^.]{0,50}\bdx\b/i, /\bdx\b/i, /integrate/i, /\+\s*C\s*(?:is|where)\s*constant\s*of\s*integration/i, /definite\s*integral|indefinite\s*integral/i],
            t3: [/integral/i, /\bdx\b/i]
        },
        "Mathematics::Differential Equations & Area": {
            hdr: [/differential\s*equation/i, /area\s*under\s*curve/i],
            t1: [/differential\s*equation/i, /integrating\s*factor/i, /variable\s*separable/i, /homogeneous\s*differential\s*equation/i, /linear\s*differential\s*equation/i, /bernoulli'?s?\s*differential/i, /orthogonal\s*trajector/i, /order\s*and\s*degree\s*of\s*(?:the\s*)?differential/i, /area\s*(?:bounded|enclosed)\s*by\s*(?:the\s*)?(?:curves?|region|parabola|line)/i, /area\s*under\s*(?:the\s*)?curve/i],
            t2: [/dy\/dx\s*[+-]\s*P\s*\(?x\)?\s*y/i, /general\s*solution\s*of.*dy\/dx/i, /particular\s*solution.*y\s*\(\s*\d/i, /area\s*of\s*(?:the\s*)?region\s*\{/i],
            t3: [/bounded\s*region/i, /curve.*area/i]
        },
        "Mathematics::Vectors & 3D Geometry": {
            hdr: [/vectors?\s*(?:&|and)\s*3d/i, /3d\s*geometry/i],
            t1: [/skew\s*lines/i, /shortest\s*distance\s*between\s*(?:two\s*)?(?:skew\s*)?lines/i, /scalar\s*triple\s*product/i, /vector\s*triple\s*product/i, /equation\s*of\s*(?:the\s*)?plane/i, /direction\s*cosines?\s*and\s*direction\s*ratios?/i, /angle\s*between\s*(?:line\s*and\s*plane|two\s*planes)/i, /foot\s*of\s*perpendicular.*plane/i, /image\s*of\s*point.*plane/i, /line\s*of\s*intersection\s*of\s*(?:two\s*)?planes/i, /coplanar\s*lines/i, /volume\s*of\s*(?:parallelepiped|tetrahedron)/i],
            t2: [/\[a\s*b\s*c\]/, /a\s*x\s*\(\s*b\s*x\s*c\s*\)/i, /r\s*\.\s*n\s*=\s*d/i, /plane\s*passing\s*through/i, /symmetric\s*form\s*of\s*line\s*in\s*3d/i, /normal\s*to\s*(?:the\s*)?plane/i],
            t3: [/plane/i, /tetrahedron/i, /coplanar/i]
        }
    };

    // ========================================================================
    // 4. SUBJECT-LEVEL FINGERPRINTS (v5.3 — Strengthened Mathematics)
    // ========================================================================
    const SUBJECT_SIGNATURES = {
        Physics: [
            { rx: /\b(?:m\/s2|m\/s|N\/m|rad\/s|kg\s*m2|N\/m2|W\/mK|J\/kg\s*K|tesla|weber|henry|farad|ohm|dioptre|Hz|dB|MeV|eV)\b/i, w: 3.5 },
            { rx: /\b(?:velocity|acceleration|friction|pulley|wedge|incline|spring\s*constant|torque|moment\s*of\s*inertia|angular\s*momentum|pendulum|oscillation|amplitude|buoyancy|viscosity|capillary|bernoulli|carnot|gravitation|satellite|kepler|capacitor|resistor|inductor|solenoid|galvanometer|refractive\s*index|focal\s*length|diffraction|photoelectric|semiconductor|diode|transistor|SHM)\b/i, w: 3.2 },
            { rx: /\b(?:block\s*of\s*mass|mass\s*m\s*=|g\s*=\s*(?:9\.8|10)|frictionless|smooth\s*surface|rigid\s*body|electric\s*field|magnetic\s*field|sound\s*wave|string\s*wave|young'?s\s*modulus|calorimeter|black\s*body)\b/i, w: 2.8 }
        ],
        Chemistry: [
            { rx: /\b(?:molarity|molality|normality|kJ\/mol|kcal\/mol|J\/mol|g\/mol|amu|pH|pOH|pKa|pKb|Ksp|Kp|Kc|IUPAC|VSEPR|hybridi[sz]ation|enantiomer|diastereomer|stereoisomer|chiral|achiral|meso|racemic|newman|fischer|conformer|carbocation|carbanion|ozonolysis|alkane|alkene|alkyne|aldehyde|ketone|carboxylic|phenol|aniline|ligand|chelate|CFSE|titration|moles?\s*of|limiting\s*reagent|oxidation\s*(?:number|state)|disproportionation|borax|diborane|solvay)\b/i, w: 4.2 },
            { rx: /\b(?:CH3|CH2|C6H6|C2H5|COOH|CHO|NH2|H2SO4|HNO3|HCl|NaOH|KOH|KMnO4|K2Cr2O7|Na2CO3|NaHCO3|CaCO3|H2O2|NH3|SO2|SO3|PCl5|N2O4|AgNO3|BaSO4|AgCl|Fe2\+|Fe3\+|Cr3\+|Mn2\+|Cu2\+|XeF2|XeF4|B2H6|H3BO3|H3PO4|NaBH4|LiAlH4|RMgX|Na2S2O3)\b/, w: 3.6 },
            { rx: /\b(?:organic\s*compound|inorganic|reagent|catalyst|precipitate|aqueous\s*solution|acidic\s*medium|basic\s*medium|alkaline|compound\s*[A-Z]\s*reacts|major\s*product|isomer|isomers|hydrolysis|electrophil|nucleophil|enthalpy|entropy|exothermic|endothermic|anion|cation|halide|oxide|hydride|hydroxide|carbonate|sulphate|nitrate)\b/i, w: 2.6 }
        ],
        Mathematics: [
            { rx: /\b(?:f\s*\(\s*x\s*\)|g\s*\(\s*x\s*\)|h\s*\(\s*x\s*\)|P\s*\(\s*x\s*\)|f'\s*\(\s*x\s*\)|dy\/dx|d2y\/dx2|lim\s*_?\s*x|integral.*dx|det\s*\(|adj\s*\(|matrix|matrices|determinant|parabola|ellipse|hyperbola|radical\s*axis|latus\s*rectum|directrix|asymptote|orthocentre|circumcentre|incentre|centroid|binomial\s*(?:coefficient|theorem|expansion)|arithmetic\s*progression|geometric\s*progression|harmonic\s*progression|\bA\.?P\.?\b|\bG\.?P\.?\b|\bH\.?P\.?\b|permutation|combination|bayes'?\s*theorem|conditional\s*probability|standard\s*deviation|variance|argand|de\s*moivre|rolle'?s?\s*theorem|lagrange'?s?\s*mean|skew\s*lines|equivalence\s*relation|greatest\s*integer|fractional\s*part)\b/i, w: 4.5 },
            { rx: /\b(?:roots?\s*of\s*(?:the\s*)?(?:equation|quadratic)|real\s*roots|distinct\s*roots|discriminant|locus\s*of|straight\s*line|pair\s*of\s*lines|tangent\s*to\s*(?:the\s*)?(?:circle|curve|parabola|ellipse|hyperbola)|normal\s*to\s*(?:the\s*)?(?:circle|curve|parabola|ellipse|hyperbola)|chord\s*of|differentiable|continuous\s*at\s*x|local\s*maxima|local\s*minima|strictly\s*(?:increasing|decreasing)|monotonic|general\s*solution|principal\s*solution|number\s*of\s*(?:real\s*solutions?|integral\s*solutions?|solutions?|ways|arrangements|selections|terms|divisors)|complex\s*number|purely\s*imaginary|cube\s*roots?\s*of\s*unity|polynomial|trigonometric|venn\s*diagram|subset|reflexive|symmetric\s*relation|transitive|one\s*-?\s*one|onto|bijective|invertible|domain\s*and\s*range|area\s*(?:bounded|enclosed)\s*by|differential\s*equation|integrating\s*factor|direction\s*(?:cosines?|ratios?)|scalar\s*triple\s*product|vector\s*triple\s*product|circumradius|inradius)\b/i, w: 3.5 },
            { rx: /\b(?:sin\s*\^?\s*\d?\s*(?:theta|alpha|beta|x|A|\d)|cos\s*\^?\s*\d?\s*(?:theta|alpha|beta|x|A|\d)|tan\s*\^?\s*\d?\s*(?:theta|alpha|beta|x|A|\d)|cot\s*(?:theta|x|A)|sec\s*(?:theta|x|A)|cosec\s*(?:theta|x|A)|arcsin|arccos|arctan|log\s*_?\s*\d*\s*\(|ln\s*\(|nCr|nPr|factorial|x\s*2\s*\+\s*y\s*2|ax\s*2\s*\+\s*bx\s*\+\s*c|y\s*2\s*=\s*4\s*ax|sum\s*of\s*(?:the\s*)?(?:series|first\s*n\s*terms)|nth\s*term|common\s*(?:difference|ratio)|probability\s*that|unbiased\s*(?:die|dice|coin)|52\s*cards|collinear|coplanar|eccentricity|foci|focal\s*chord|triangle\s*ABC)\b/i, w: 2.8 }
        ]
    };

    // ========================================================================
    // 5. JEE FACULTY MULTI-CONCEPT DISAMBIGUATION MATRIX (v5.3)
    // ========================================================================
    function applyDisambiguationRules(norm, scores, addEvidence, subjectHint) {
        const L = norm.lower;
        const C = norm.cased;
        const G = norm.goalLower;

        const boost = (key, pts, reason) => addEvidence(key, pts, reason);
        const damp = (key, factor) => {
            if (scores[key]) scores[key].score *= factor;
        };

        // --- A. PHYSICS vs CHEMISTRY: THERMODYNAMICS ---
        const isChemThermo = /enthalpy|deltaH|deltaG|hess|bond\s*(?:energy|dissociation)|combustion|neutrali[sz]ation|atomi[sz]ation|born\s*-?\s*haber|spontaneous|kirchhoff|kJ\/mol|kcal\/mol|bomb\s*calorimeter|standard\s*molar/i.test(L) ||
                             /\([sglaq]{1,2}\)\s*->/.test(C);
        const isPhysThermo = /carnot|heat\s*engine|refrigerator|coefficient\s*of\s*performance|P\s*-?\s*V\s*(?:diagram|graph|cycle)|cyclic\s*process|polytropic|piston.*cylinder|dQ\s*=\s*dU\s*\+\s*dW|work\s*done\s*by\s*(?:the\s*)?gas|molar\s*heat\s*capacity\s*(?:in|of|for)\s*(?:the\s*)?process/i.test(L);
        if (isChemThermo && !isPhysThermo && subjectHint !== 'Physics') {
            boost('Chemistry::Thermodynamics', 7.5, 'chemical thermochemistry');
            damp('Physics::Thermodynamics', 0.35);
        } else if (isPhysThermo && !isChemThermo && subjectHint !== 'Chemistry') {
            boost('Physics::Thermodynamics', 7.5, 'physics thermodynamic cycle');
            damp('Chemistry::Thermodynamics', 0.35);
        }

        // --- B. PHYSICS SHM vs WPE vs NLM (Completely Fixed!) ---
        const hasAnyShmSignal =
            /\bshm\b|simple\s*harmonic|harmonic\s*motion|oscillat|amplitude|time\s*period|mean\s*position|extreme\s*position|pendulum|restoring\s*(?:force|torque)|phase\s*(?:difference|constant)|initial\s*phase|a\s*=\s*-\s*omega|F\s*=\s*-\s*k\s*x|x\s*=\s*A\s*(?:sin|cos)|lissajous|damped\s*oscillation|forced\s*oscillation|superposition\s*of.*shm|springs?\s*in\s*(?:series|parallel)|equivalent\s*spring\s*constant|displaced\s*slightly/i.test(L);
        const hasSpring = /spring|k\s*=\s*\d|N\/m/i.test(L);
        const isWaveNotShm = /transverse\s*wave|longitudinal\s*wave|sound\s*wave|sonometer|organ\s*pipe|doppler|tuning\s*fork|beats?\s*per\s*second|wavelength|progressive\s*wave|standing\s*wave/i.test(L);

        if (hasAnyShmSignal && !isWaveNotShm) {
            const shmGoalMatch = /oscillat|amplitude|time\s*period|frequency|shm|harmonic|mean\s*position|extreme\s*position|pendulum|phase/i.test(G);
            boost('Physics::Simple Harmonic Motion', (hasSpring || shmGoalMatch) ? 10.5 : 8.5, 'SHM/oscillation signal');
            damp("Physics::Newton's Laws of Motion", 0.38);
            damp('Physics::Work, Power and Energy', 0.38);
        } else if (hasSpring && !hasAnyShmSignal && /maximum\s*(?:compression|elongation|extension)|kinetic\s*energy|potential\s*energy|work\s*done|falls?\s*(?:on|from\s*a\s*height)|hits?\s*(?:a\s*)?spring|collides?\s*with.*spring/i.test(L)) {
            boost('Physics::Work, Power and Energy', 7.0, 'non-oscillatory spring energy');
            damp("Physics::Newton's Laws of Motion", 0.55);
            damp('Physics::Simple Harmonic Motion', 0.40);
        }

        // --- C. PHYSICS RIGID BODY MECHANICS vs NLM / COM / WPE ---
        const isRollingOrRot = /moment\s*of\s*inertia|rolling\s*without\s*slipping|pure\s*rolling|rolls?\s*(?:down|up|without|on|over)|torque|angular\s*momentum|angular\s*acceleration|toppl|hinged\s*(?:rod|bar|plate)|pivoted\s*(?:rod|disc|bar)|radius\s*of\s*gyration|parallel\s*axis|perpendicular\s*axis|instantaneous\s*axis|pulley\s*of\s*mass\s*[mM].*radius/i.test(L);
        if (isRollingOrRot && !hasAnyShmSignal) {
            boost('Physics::Rigid Body Mechanics', 9.5, 'rigid body rotation/rolling');
            damp("Physics::Newton's Laws of Motion", 0.42);
            damp('Physics::Work, Power and Energy', 0.50);
            if (!/collision|restitution|explodes?|recoil|bullet/i.test(L)) {
                damp('Physics::COM, Momentum and Collision', 0.38);
            }
        }

        // --- D. PHYSICS COM & COLLISION vs WPE / NLM ---
        const isTrueComOrColl = /coefficient\s*of\s*restitution|elastic\s*collision|inelastic\s*collision|head\s*-?\s*on|recoil|ballistic\s*pendulum|explodes?\s*into|bullet.*(?:block|embedded|pierce)|linear\s*momentum|rocket\s*propulsion|variable\s*mass|cavity\s*is\s*(?:cut|removed)|shift\s*in\s*(?:the\s*)?(?:plank|boat|wedge)/i.test(L) ||
                                (/cent(?:er|re)\s*of\s*mass/i.test(L) && !isRollingOrRot);
        if (isTrueComOrColl) {
            boost('Physics::COM, Momentum and Collision', 8.5, 'COM/collision/momentum');
            damp("Physics::Newton's Laws of Motion", 0.5);
            damp('Physics::Work, Power and Energy', 0.6);
        }

        // --- E. PHYSICS KINEMATICS 4-WAY SPLIT ---
        if (/river.*(?:boat|swimmer|flows?)|rain.*(?:umbrella|man|walking|running)|relative\s*velocity|closest\s*approach.*(?:car|ship|particle|boat)|overtake/i.test(L)) {
            boost('Physics::Relative Motion', 9.0, 'relative motion scenario');
            damp('Physics::Rectilinear Motion', 0.45);
            damp('Physics::Projectile Motion', 0.45);
        }
        if (/projectile|horizontal\s*range|trajectory|time\s*of\s*flight|projected\s*(?:at\s*an\s*angle|horizontally|up\s*an\s*incline)/i.test(L)) {
            boost('Physics::Projectile Motion', 8.5, 'projectile motion signature');
            damp('Physics::Rectilinear Motion', 0.45);
        }
        if (/centripetal|tangential\s*acceleration|banking\s*of|banked\s*(?:road|track)|conical\s*pendulum|circular\s*(?:track|path|turn).*skid/i.test(L)) {
            boost('Physics::Circular Kinematics', 7.5, 'circular kinematics');
            damp('Physics::Rectilinear Motion', 0.45);
        }
        if (/vertical\s*circle|vertical\s*circular\s*motion|looping\s*the\s*loop|string\s*(?:becomes?|goes?)\s*slack|minimum\s*(?:velocity|speed)\s*at\s*(?:the\s*)?(?:lowest|bottom)\s*point|leaves?\s*(?:the\s*)?hemisphere/i.test(L)) {
            boost('Physics::Work, Power and Energy', 8.5, 'vertical circular motion (WPE)');
            damp('Physics::Circular Kinematics', 0.50);
        }

        // --- F. PHYSICS THERMAL 5-WAY SPLIT ---
        if (/thermal\s*conductivity|stefan|wien|newton'?s\s*law\s*of\s*cooling|black\s*body|emissivity|thermal\s*resistance|junction\s*temperature|cools?\s*from/i.test(L)) {
            boost('Physics::Heat Transfer', 8.5, 'heat transfer law');
            damp('Physics::Calorimetry', 0.4);
            damp('Physics::Thermodynamics', 0.4);
        }
        if (/calorimeter|water\s*equivalent|latent\s*heat|specific\s*heat.*(?:ice|steam|water|mixture)|amount\s*of\s*ice\s*melted/i.test(L)) {
            boost('Physics::Calorimetry', 8.5, 'calorimetry/phase-change');
            damp('Physics::Heat Transfer', 0.45);
            damp('Physics::Thermodynamics', 0.45);
        }
        if (/coefficient\s*of\s*(?:linear|volume|apparent)\s*expansion|bimetallic|thermal\s*stress|pendulum\s*clock.*(?:gains?|loses?)/i.test(L)) {
            boost('Physics::Thermal Expansion', 8.5, 'thermal expansion');
            damp('Physics::Simple Harmonic Motion', 0.45);
            damp('Physics::Mechanical properties of Solids (Elasticity)', 0.55);
        }
        if (/v\s*_?\s*rms|rms\s*(?:speed|velocity)|most\s*probable\s*speed|mean\s*free\s*path|degrees?\s*of\s*freedom|equipartition|maxwell.*distribution/i.test(L)) {
            boost('Physics::Kinetic Theory of Gases', 8.5, 'KTG kinetic speed/DOF');
            damp('Physics::Thermodynamics', 0.5);
        }

        // --- G. PHYSICS FLUIDS vs ELASTICITY ---
        if (/surface\s*tension|capillary|soap\s*bubble|excess\s*pressure|buoyant|upthrust|archimedes|bernoulli|venturi|torricelli|efflux|stokes|terminal\s*velocity|viscosity|poiseuille|manometer/i.test(L) && !hasAnyShmSignal) {
            boost('Physics::Fluid Mechanics', 8.5, 'fluid mechanics signature');
            damp('Physics::Mechanical properties of Solids (Elasticity)', 0.4);
        }
        if (/young'?s\s*modulus|bulk\s*modulus|shear\s*modulus|modulus\s*of\s*rigidity|poisson'?s\s*ratio|breaking\s*stress|hooke'?s\s*law|stress\s*-\s*strain/i.test(L)) {
            boost('Physics::Mechanical properties of Solids (Elasticity)', 8.5, 'elasticity modulus');
            damp('Physics::Fluid Mechanics', 0.45);
        }

        // --- H. PHYSICS WAVES SPLIT (String vs Sound vs SHM) ---
        if (/organ\s*pipe|doppler|tuning\s*fork|beats?\s*per\s*second|resonance\s*(?:tube|column)|decibel|\bdB\b|speed\s*of\s*sound|end\s*correction|sound\s*wave/i.test(L)) {
            boost('Physics::Longitudinal Waves (Sound Waves)', 9.0, 'sound wave signature');
            damp('Physics::Transverse waves (String Waves)', 0.4);
            damp('Physics::Simple Harmonic Motion', 0.45);
        }
        if (/sonometer|stretched\s*string|transverse\s*wave|linear\s*mass\s*density|wave\s*(?:on|along|in)\s*(?:a\s*)?(?:string|wire|rope)/i.test(L)) {
            boost('Physics::Transverse waves (String Waves)', 9.0, 'transverse string wave');
            damp('Physics::Longitudinal Waves (Sound Waves)', 0.4);
            damp('Physics::Simple Harmonic Motion', 0.45);
        }

        // --- I. PHYSICS MODERN vs CHEMISTRY ATOMIC STRUCTURE ---
        const isNuclearOrSemi = /nuclear|fission|fusion|binding\s*energy|mass\s*defect|radioactive|alpha\s*decay|beta\s*decay|semiconductor|diode|zener|transistor|rectifier|logic\s*gate|truth\s*table|p\s*-?\s*n\s*junction|x\s*-?\s*ray|compton|stopping\s*potential/i.test(L);
        const isChemQuantum = /quantum\s*number|azimuthal|radial\s*node|angular\s*node|nodal\s*plane|aufbau|pauli|hund'?s\s*rule|electronic\s*configuration|schrodinger|subshell|degenerate\s*orbital|heisenberg/i.test(L);
        if (isNuclearOrSemi) {
            boost('Physics::Modern Physics & Semiconductors', 9.0, 'nuclear/semiconductor/X-ray');
            damp('Chemistry::Atomic Structure', 0.3);
        } else if (isChemQuantum) {
            boost('Chemistry::Atomic Structure', 9.0, 'quantum numbers/orbitals');
            damp('Physics::Modern Physics & Semiconductors', 0.3);
        }

        // --- J. CHEMISTRY: IONIC vs CHEMICAL EQUILIBRIUM vs MOLE vs EQUIVALENT vs REDOX ---
        if (/\bpH\b|\bpOH\b|\bpKa\b|\bpKb\b|\bKsp\b|solubility\s*product|buffer\s*(?:solution|capacity|pH)|common\s*ion|salt\s*hydrolysis|henderson|ostwald\s*dilution/i.test(C)) {
            boost('Chemistry::Ionic Equilibrium', 9.5, 'ionic equilibrium (pH/Ksp/buffer)');
            damp('Chemistry::Chemical Equilibrium', 0.4);
            damp('Chemistry::Some Basic Concepts of Chemistry (Mole Concept)', 0.35);
        } else if (/\bKp\b|\bKc\b|le\s*chatelier|reaction\s*quotient|equilibrium\s*constant|law\s*of\s*mass\s*action/i.test(C)) {
            boost('Chemistry::Chemical Equilibrium', 9.0, 'chemical equilibrium (Kp/Kc)');
            damp('Chemistry::Ionic Equilibrium', 0.45);
            damp('Chemistry::Gaseous States', 0.55);
        }

        if (/normality|gram\s*equivalent|equivalent\s*(?:weight|mass)|\bmeq\b|milliequivalent|back\s*titration|double\s*titration|iodometr|iodimetr|titrated\s*(?:against|with)|available\s*chlorine|hardness\s*of\s*water.*ppm/i.test(L)) {
            boost('Chemistry::Equivalent Concept and Volumetric Analysis', 9.0, 'volumetric/equivalent analysis');
            damp('Chemistry::Some Basic Concepts of Chemistry (Mole Concept)', 0.45);
            damp('Chemistry::Redox Reactions', 0.55);
        } else if (/oxidation\s*(?:number|state)|disproportionation|comproportionation|oxidi[sz]ing\s*agent|reducing\s*agent|balancing.*redox/i.test(L)) {
            boost('Chemistry::Redox Reactions', 8.5, 'redox/oxidation state');
            damp('Chemistry::Some Basic Concepts of Chemistry (Mole Concept)', 0.45);
        }

        // --- K. CHEMISTRY ORGANIC 6-WAY DISAMBIGUATION (Stereochemistry Strengthened!) ---
        const isStereoSignal =
            /stereochem|stereoisomer|enantiomer|diastereomer|meso\b|racemic|racemi[sz]ation|optically\s*(?:active|inactive)|optical\s*(?:isomer|activity|purity)|chiral|achiral|geometrical?\s*isomer|plane\s*of\s*symmetry|cent(?:er|re)\s*of\s*symmetry|newman|fischer|sawhorse|chair\s*conformation|twist\s*boat|gauche|staggered|eclipsed|conformational|conformer|rotamer|homomer|mirror\s*image|superimposable|specific\s*rotation|enantiomeric\s*excess|atropisomer|allene|erythro|threo|1,3\s*-?\s*diaxial|axial.*equatorial|ring\s*flip|number\s*of\s*(?:possible\s*)?(?:stereo|optical|geometrical|structural)?\s*isomers|possible\s*isomers|isomers?\s*possible/i.test(L) ||
            /\b(?:R\s*[/-]\s*S|E\s*[/-]\s*Z|CIP\s*rule|POS\b.*\bCOS|GI\b.*\bOI|PPL)\b/.test(C) ||
            /\(\s*\d?\s*[RS]\s*,\s*\d?\s*[RS]\s*\)/.test(C);

        if (/iupac\s*name|correct\s*iupac|systematic\s*name/i.test(L)) {
            boost('Chemistry::IUPAC Nomenclature', 11.0, 'explicit IUPAC ask');
            damp('Chemistry::GOC-I', 0.35);
            damp('Chemistry::Hydrocarbons', 0.35);
            damp('Chemistry::Stereochemistry', 0.45);
            damp('Chemistry::Some Basic Concepts of Chemistry (Mole Concept)', 0.25);
        }
        if (isStereoSignal) {
            boost('Chemistry::Stereochemistry', 10.5, 'stereochemistry/isomerism');
            damp('Chemistry::Some Basic Concepts of Chemistry (Mole Concept)', 0.20);
            damp('Chemistry::GOC-I', 0.42);
            damp('Chemistry::Hydrocarbons', 0.42);
        }
        if (/\bSN1\b|\bSN2\b|\bE1cb\b|rate\s*of\s*(?:solvolysis|SN1|SN2|E1|E2)|nucleophilic\s*substitution|electrophilic\s*aromatic\s*substitution|leaving\s*group|hydride\s*shift|ring\s*expansion|friedel\s*-?\s*crafts/i.test(C)) {
            boost('Chemistry::GOC-II', 9.0, 'reaction mechanism (GOC-II)');
            damp('Chemistry::GOC-I', 0.5);
            damp('Chemistry::Hydrocarbons', 0.55);
            damp('Chemistry::Some Basic Concepts of Chemistry (Mole Concept)', 0.25);
        }
        if (/acidic\s*strength|basic\s*strength|stability\s*of\s*(?:carbocation|carbanion|free\s*radical)|hyperconjugation|inductive\s*effect|mesomeric\s*effect|huckel|anti\s*-?\s*aromatic|tautomerism|keto\s*-?\s*enol|ortho\s*effect|resonating\s*structure/i.test(L)) {
            boost('Chemistry::GOC-I', 9.0, 'electronic effects/stability (GOC-I)');
            damp('Chemistry::GOC-II', 0.5);
            damp('Chemistry::Hydrocarbons', 0.45);
            damp('Chemistry::Ionic Equilibrium', 0.45);
            damp('Chemistry::Some Basic Concepts of Chemistry (Mole Concept)', 0.25);
        }
        if (/ozonolysis|O3\s*\/\s*Zn|wurtz|kolbe'?s?\s*electro|hydroboration|oxymercuration|markovnikov|lindlar|birch\s*reduction|baeyer'?s?\s*reagent|kharasch|soda\s*lime\s*decarboxylation|terminal\s*alkyne/i.test(L)) {
            boost('Chemistry::Hydrocarbons', 9.5, 'hydrocarbon named reaction');
            damp('Chemistry::GOC-I', 0.45);
            damp('Chemistry::GOC-II', 0.55);
            damp('Chemistry::Some Basic Concepts of Chemistry (Mole Concept)', 0.25);
        }
        if (/aldol|cannizzaro|grignard|williamson|reimer\s*-?\s*tiemann|clemmensen|wolff\s*-?\s*kishner|tollens|fehling|iodoform|lucas\s*test|\bHVZ\b|hell\s*-?\s*volhard/i.test(L)) {
            boost('Chemistry::Carbonyl Compounds, Alcohols & Acids', 9.5, 'carbonyl/alcohol named reaction');
            damp('Chemistry::Hydrocarbons', 0.45);
            damp('Chemistry::GOC-I', 0.45);
            damp('Chemistry::Some Basic Concepts of Chemistry (Mole Concept)', 0.25);
        }
        if (/hofmann\s*bromamide|gabriel\s*phthalimide|carbylamine|hinsberg|sandmeyer|diazonium|zwitter\s*ion|peptide\s*bond|glycosidic|reducing\s*sugar|glucose|fructose|sucrose|amino\s*acid/i.test(L)) {
            boost('Chemistry::Amines & Biomolecules', 9.5, 'amines/biomolecules signature');
            damp('Chemistry::GOC-I', 0.45);
            damp('Chemistry::Some Basic Concepts of Chemistry (Mole Concept)', 0.25);
        }

        // --- L. CHEMISTRY: BONDING vs PERIODIC vs BLOCK CHEMISTRY ---
        if (/hybridi[sz]ation|vsepr|bond\s*angle|bond\s*order|dipole\s*moment|molecular\s*orbital|fajan|back\s*bonding|lone\s*pair|see\s*-?\s*saw|square\s*pyramidal|trigonal\s*bipyramidal/i.test(L)) {
            boost('Chemistry::Chemical Bonding', 9.0, 'bonding/VSEPR/MOT');
            damp('Chemistry::Periodic Classification', 0.45);
            damp('Chemistry::p-Block Elements', 0.55);
        }
        if (/ioniz?s?ation\s*(?:enthalpy|energy|potential)|electron\s*gain\s*enthalpy|electron\s*affinity|electronegativity|atomic\s*radi|ionic\s*radi|isoelectronic|lanthanoid\s*contraction|slater/i.test(L)) {
            boost('Chemistry::Periodic Classification', 9.0, 'periodic trend');
            damp('Chemistry::Chemical Bonding', 0.5);
        }
        if (/crystal\s*field|\bCFT\b|\bCFSE\b|spectrochemical|werner'?s?\s*theory|chelate|ligand|denticity|\bEDTA\b|high\s*spin|low\s*spin|jahn\s*-?\s*teller|\[(?:Fe|Co|Ni|Cr|Cu|Pt)\(/i.test(C)) {
            boost('Chemistry::Coordination Compounds', 9.5, 'coordination complex');
            damp('Chemistry::Chemical Bonding', 0.45);
        }

        // --- M. CHEMISTRY: SOLUTIONS vs ELECTROCHEMISTRY/KINETICS vs GASEOUS ---
        if (/raoult|henry'?s?\s*law|colligative|boiling\s*point\s*elevation|elevation.*boiling\s*point|depression.*freezing\s*point|osmotic\s*pressure|van'?t\s*hoff\s*factor|azeotrope|isotonic/i.test(L)) {
            boost('Chemistry::Solutions & Colligative Properties', 9.5, 'colligative/Raoult');
            damp('Chemistry::Some Basic Concepts of Chemistry (Mole Concept)', 0.40);
        }
        if (/nernst|kohlrausch|molar\s*conductivity|faraday.*electrolysis|arrhenius|activation\s*energy|first\s*order\s*reaction|zero\s*order|second\s*order|rate\s*constant/i.test(L)) {
            boost('Chemistry::Electrochemistry & Kinetics', 9.5, 'electrochem/kinetics');
        }
        if (/van\s*der\s*waals|compressibility\s*factor|graham'?s?\s*law|effusion|diffusion.*gas|dalton'?s?\s*law|boyle\s*temperature|critical\s*temperature|inversion\s*temperature/i.test(L)) {
            boost('Chemistry::Gaseous States', 9.0, 'real/ideal gas law');
            damp('Physics::Kinetic Theory of Gases', 0.45);
        }

        // --- N. MATHEMATICS KEY DISAMBIGUATION & CROSS-SUBJECT PROTECTION ---
        if (/complex\s*number|argand|de\s*moivre|cube\s*roots?\s*of\s*unity|\barg\s*\(\s*z|Re\s*\(\s*z\s*\)|Im\s*\(\s*z\s*\)|\|z\s*[+-]/i.test(C)) {
            boost('Mathematics::Quadratic Equations & Complex Numbers', 9.5, 'complex numbers');
            damp('Mathematics::Quadratic Equations and Expressions', 0.4);
            damp('Chemistry::Coordination Compounds', 0.15);
            damp('Chemistry::GOC-I', 0.25);
        }
        if (/pair\s*of\s*(?:straight\s*)?lines|homogeni[sz]ation|ax\s*2\s*\+\s*2\s*hxy\s*\+\s*by\s*2/i.test(L)) {
            boost('Mathematics::Pair of Lines', 9.0, 'pair of lines');
            damp('Mathematics::Straight Lines', 0.45);
        }
        if (/\b(?:parabola|y\s*2\s*=\s*4\s*ax|x\s*2\s*=\s*4\s*ay|co\s*-?\s*normal\s*points)/i.test(L) && !/projectile|trajectory|thrown|fired/i.test(L)) {
            boost('Mathematics::Parabola', 9.0, 'parabola conic');
        }
        if (/\bellipse\b|x\s*2\s*\/\s*a\s*2\s*\+\s*y\s*2\s*\/\s*b\s*2\s*=\s*1|major\s*axis.*minor\s*axis/i.test(L) && !/planet|satellite|kepler|orbit/i.test(L)) {
            boost('Mathematics::Ellipse', 9.0, 'ellipse conic');
        }
        if (/\bhyperbola\b|rectangular\s*hyperbola|asymptotes?\s*of|transverse\s*axis.*conjugate\s*axis/i.test(L)) {
            boost('Mathematics::Hyperbola', 9.0, 'hyperbola conic');
            damp('Chemistry::GOC-I', 0.2);
        }
        if (/\b(?:matrix|matrices|determinant|adj\s*\(|det\s*\(|skew\s*-?\s*symmetric|cramer|cayley\s*-?\s*hamilton|non\s*-?\s*singular|non\s*-?\s*trivial\s*solution)\b/i.test(L)) {
            boost('Mathematics::Matrices & Determinants', 9.5, 'matrices/determinants');
            damp('Chemistry::Stereochemistry', 0.2);
        }
        if (/\b(?:arithmetic\s*progression|geometric\s*progression|harmonic\s*progression|sum\s*of\s*first\s*n\s*terms|sum\s*to\s*infinity|common\s*difference|common\s*ratio|telescoping\s*series)\b|\b(?:A\.P\.|G\.P\.|H\.P\.|AM-GM)\b/i.test(C)) {
            boost('Mathematics::Sequence and Series', 9.0, 'sequence/series');
        }
        if (/binomial\s*(?:theorem|expansion|coefficient)|term\s*independent\s*of\s*x|coefficient\s*of\s*x\s*\^?\s*\d+\s*in\s*(?:the\s*)?expansion/i.test(L)) {
            boost('Mathematics::Binomial Theorem for any index', 9.5, 'binomial expansion');
        }
        if (/number\s*of\s*(?:ways|arrangements|selections|permutations|combinations|integral\s*solutions?)|circular\s*permutation|derangement|rank\s*of\s*(?:the\s*)?word|committee\s*of/i.test(L)) {
            boost('Mathematics::Permutations and Combinations', 9.0, 'P&C counting');
            damp('Chemistry::Stereochemistry', 0.25);
        }
        if (/bayes'?\s*theorem|conditional\s*probability|independent\s*events?|mutually\s*exclusive|pack\s*of\s*52\s*cards|unbiased\s*(?:die|dice|coin)|drawn\s*at\s*random/i.test(L)) {
            boost('Mathematics::Probability PU', 9.5, 'probability');
        }
        if (/\blim\s*_?\s*\{?x\s*->|l'?\s*hopital|sandwich\s*theorem|left\s*hand\s*limit|right\s*hand\s*limit|continuous\s*at\s*x|differentiable\s*at\s*x/i.test(L)) {
            boost('Mathematics::Limits PU', 9.0, 'limits/continuity');
        }
        if (/rolle'?s?\s*theorem|lagrange'?s?\s*mean\s*value|local\s*maxima|local\s*minima|strictly\s*increasing|strictly\s*decreasing|monotonicity|point\s*of\s*inflection/i.test(L)) {
            boost('Mathematics::Application of Derivatives (AOD)', 9.0, 'AOD/extrema');
        }
        if (/equivalence\s*relation|reflexive.*symmetric|symmetric.*transitive/i.test(L)) {
            boost('Mathematics::Relations', 9.5, 'equivalence relation');
            damp('Chemistry::Equivalent Concept and Volumetric Analysis', 0.15);
            damp('Chemistry::Stereochemistry', 0.15);
        }
        if (/skew\s*lines|shortest\s*distance\s*between.*lines|scalar\s*triple\s*product|vector\s*triple\s*product|equation\s*of\s*(?:the\s*)?plane|direction\s*cosines?|foot\s*of\s*perpendicular.*plane/i.test(L)) {
            boost('Mathematics::Vectors & 3D Geometry', 9.5, 'vectors/3D plane');
            damp('Physics::Vectors', 0.4);
        }
        if (/general\s*solution\s*of.*(?:sin|cos|tan)|principal\s*solution.*(?:sin|cos|tan)|number\s*of\s*solutions?\s*of.*(?:sin|cos|tan)/i.test(L)) {
            boost('Mathematics::Trigonometric Equations and Inequalities', 9.0, 'trig equation');
            damp('Mathematics::Trigonometric Ratios and Identities', 0.45);
        }
        // Cross-subject guard: pure mathematics expressions with zero chemical formulas/terms must damp accidental Chemistry hits
        const hasStrongMathSyntax = /f\s*\(\s*x\s*\)|dy\/dx|lim\s*_?\s*x|integral.*dx|parabola|ellipse|hyperbola|matrix|determinant|binomial\s*expansion|roots\s*of\s*(?:the\s*)?(?:equation|quadratic)|straight\s*line|radical\s*axis|orthocentre|circumcentre|incentre|arithmetic\s*progression|geometric\s*progression|trigonometric|venn\s*diagram|equivalence\s*relation|skew\s*lines|probability\s*that|standard\s*deviation|variance\s*of/i.test(L);
        const hasRealChemSignal = /\b(?:CH3|CH2|C6H6|H2SO4|HNO3|HCl|NaOH|KOH|KMnO4|NH3|pH|pKa|pKb|Ksp|Kp|Kc|molarity|molality|normality|enthalpy|entropy|reagent|isomer|enantiomer|chiral|ligand|alkane|alkene|alkyne|aldehyde|ketone|aniline|phenol|moles?\s*of|oxidation\s*(?:number|state)|hybridi[sz]ation)\b/i.test(C);
        if (hasStrongMathSyntax && !hasRealChemSignal) {
            for (const k of Object.keys(scores)) {
                if (k.startsWith('Chemistry::')) damp(k, 0.25);
            }
        }

        // --- O. SPARSE / FORMULA-ONLY CHEMISTRY & PHYSICS BOOSTERS ---
        if (/(?:CH3|C2H5|C6H5|C6H6|Ph-|COOH|CHO|CH=CH|C=C)/.test(C) && /->|product|reagent|major/i.test(L)) {
            if (/HBr.*peroxide|O3|Zn\/H2O|Na\/liq|Lindlar|BH3|Hg\(OAc\)2|alc\.?\s*KOH|NaNH2|Br2\/CCl4|KMnO4|AlCl3/i.test(C)) {
                boost('Chemistry::Hydrocarbons', 6.5, 'hydrocarbon reagent formula');
            } else if (/NaBH4|LiAlH4|PCC|CrO3|RMgX|MgBr|NaOH.*delta|Tollens|Fehling|I2\/NaOH|SOCl2|PCl5|H2SO4.*alcohol/i.test(C)) {
                boost('Chemistry::Carbonyl Compounds, Alcohols & Acids', 6.5, 'carbonyl/alcohol reagent');
            } else if (/NaNO2|HNO2|CuCN|CuCl|CHCl3.*KOH|PhSO2Cl|Br2.*KOH/i.test(C)) {
                boost('Chemistry::Amines & Biomolecules', 6.5, 'amine reagent formula');
            }
        }
        if (/(?:\d+\.?\d*\s*(?:g|gm|grams?)\s*of\s*[A-Z][a-z]?\d*|(?:mL|ml|L)\s*of\s*\d*\.?\d*\s*M\s+[A-Z])/.test(C) &&
            !/pH|pKa|Ksp|Kp|Kc|titrat|normality|\d\s*N\s+|deltaH|enthalpy|nernst|boiling\s*point|freezing\s*point|osmotic|isomer|enantiomer|chiral/i.test(C)) {
            boost('Chemistry::Some Basic Concepts of Chemistry (Mole Concept)', 5.8, 'stoichiometry mass/molarity');
        }
        if (!hasAnyShmSignal && !isRollingOrRot && !isTrueComOrColl &&
            /(?:pulley|wedge|incline|two\s*blocks?|string|rope|tension|normal\s*reaction|lift|elevator)/i.test(L) &&
            /(?:acceleration|tension|friction|mu\s*=|normal|force\s*F|minimum\s*force|maximum\s*force|slip)/i.test(L) &&
            !/work\s*done|kinetic\s*energy|potential\s*energy|power|spring\s*constant/i.test(L)) {
            boost("Physics::Newton's Laws of Motion", 6.5, 'NLM block/pulley/friction');
        }
        if (/(?:capacitor|capacitance|dielectric|mu\s*F|pF|parallel\s*plate)/i.test(L) && !/reactance|LCR|RLC|impedance|AC\s*source|inductor/i.test(L)) {
            boost('Physics::Electrostatics & Capacitors', 6.5, 'capacitor network');
            damp('Physics::Current Electricity', 0.55);
        }
        if (/(?:resistor|resistance|ohm|wheatstone|potentiometer|meter\s*bridge|galvanometer.*shunt|internal\s*resistance)/i.test(L) && !/inductor|LCR|RLC|AC\s*source|reactance/i.test(L)) {
            boost('Physics::Current Electricity', 6.5, 'DC circuit/resistance');
        }
        if (/(?:concave|convex|focal\s*length|refractive\s*index|prism|slit|fringe|polaroid|brewster|microscope|telescope)/i.test(L)) {
            boost('Physics::Ray & Wave Optics', 6.5, 'optics element');
        }
        if (/(?:percentage\s*error|maximum\s*error|fractional\s*error|dimensions?\s*of|dimensional\s*formula|vernier|screw\s*gauge|least\s*count)/i.test(L)) {
            boost('Physics::Units and Measurements, Errors and Experiments', 8.5, 'units/errors/dimensions');
        }
        if (/(?:shape|geometry|bond\s*angle|hybridi[sz]ation|dipole\s*moment|lone\s*pairs?|bond\s*order|paramagnetic|diamagnetic)/i.test(L) &&
            !/(?:ligand|complex|CFSE|CFT|crystal\s*field|\[(?:Fe|Co|Ni|Cr|Cu|Pt))/i.test(C)) {
            boost('Chemistry::Chemical Bonding', 6.5, 'molecular structure/bonding');
        }
        if (/differential\s*equation|integrating\s*factor|area\s*(?:bounded|enclosed)\s*by/i.test(L)) {
            boost('Mathematics::Differential Equations & Area', 9.0, 'diff eq / area');
            damp('Mathematics::Indefinite & Definite Integration', 0.5);
        }
    }

    // ========================================================================
    // 6. CONTRASTIVE CLOUD-SYNCABLE SELF-LEARNING ENGINE (v5.2.0 CRDT Merge)
    // ========================================================================
    const STOP_WORDS = new Set([
        'the','and','for','that','with','from','this','which','then','find','value','what','when','where','into','over',
        'each','both','between','given','shown','figure','following','correct','option','statement','true','false',
        'calculate','determine','equal','respectively','assume','consider','about','under','their','there','these',
        'have','been','will','does','such','only','more','less','than','same','two','one','three','four','five',
        'compound','compounds','solution','reaction','particle','system','block','mass','body','ratio','number'
    ]);

    const SHORT_SCI_TOKENS = new Set([
        'ph','kp','kc','ka','kb','kw','gi','oi','dl','rs','ez','e1','e2','mu','ke','pe','nm','hz','db','ev','ac','dc','rc','lc','lr'
    ]);

    const MAX_SYNCED_EVENTS = 1800;

    function hashEventKey(str) {
        let h = 0x811c9dc5;
        for (let i = 0; i < str.length; i++) {
            h ^= str.charCodeAt(i);
            h = Math.imul(h, 0x01000193);
        }
        return (h >>> 0).toString(36);
    }

    function extractNbFeatures(norm) {
        const lower = norm.lower || '';
        const cased = norm.cased || '';
        const rawWords = (lower.match(/[a-z][a-z0-9]{1,}/g) || []).filter(w => {
            if (STOP_WORDS.has(w)) return false;
            return w.length >= 3 || SHORT_SCI_TOKENS.has(w);
        });
        const feats = new Set();
        for (let i = 0; i < rawWords.length; i++) {
            feats.add(rawWords[i]);
            if (i + 1 < rawWords.length) {
                feats.add(`${rawWords[i]}_${rawWords[i + 1]}`);
            }
        }
        // Also capture cased scientific/chemical tokens (CH3, Ksp, SN1, pH, H2SO4, N/m)
        const formulas = cased.match(/\b(?:[A-Z][a-z]?\d+[A-Za-z0-9]*|SN[12]|E1cb|Ksp|pKa|pKb|pH|VSEPR|IUPAC|SHM|CFSE)\b/g) || [];
        for (const f of formulas) feats.add(`SYM:${f}`);
        return Array.from(feats).slice(0, 75);
    }

    function cloneChaptersMap(src) {
        const out = {};
        if (!src || typeof src !== 'object') return out;
        for (const [k, v] of Object.entries(src)) {
            if (!v || typeof v !== 'object') continue;
            out[k] = {
                docs: Number(v.docs) || 0,
                tokens: { ...(v.tokens || {}) },
                negTokens: { ...(v.negTokens || {}) }
            };
        }
        return out;
    }

    function rebuildStoreCounts(store) {
        const base = store.legacyBase && typeof store.legacyBase === 'object' ? store.legacyBase : null;
        const chapters = base ? cloneChaptersMap(base.chapters) : {};
        const tokenDocFreq = base && base.tokenDocFreq ? { ...base.tokenDocFreq } : {};
        let totalDocs = base ? (Number(base.totalDocs) || 0) : 0;

        const events = store.events && typeof store.events === 'object' ? store.events : {};
        const entries = Object.entries(events);

        // Trim oldest events only if over MAX_SYNCED_EVENTS
        if (entries.length > MAX_SYNCED_EVENTS) {
            entries.sort((a, b) => (Number(b[1]?.ts) || 0) - (Number(a[1]?.ts) || 0));
            const trimmed = {};
            for (let i = 0; i < MAX_SYNCED_EVENTS; i++) {
                trimmed[entries[i][0]] = entries[i][1];
            }
            store.events = trimmed;
        }

        for (const ev of Object.values(store.events || {})) {
            if (!ev || !ev.s || !ev.c || !Array.isArray(ev.f) || ev.f.length === 0) continue;
            const canonChap = canonicalizeChapter(ev.s, ev.c);
            const key = `${ev.s}::${canonChap}`;
            if (!CHAPTER_KB[key]) continue;

            totalDocs += 1;
            if (!chapters[key]) chapters[key] = { docs: 0, tokens: {}, negTokens: {} };
            chapters[key].docs += 1;
            for (const f of ev.f) {
                chapters[key].tokens[f] = (chapters[key].tokens[f] || 0) + 1;
                tokenDocFreq[f] = (tokenDocFreq[f] || 0) + 1;
            }

            if (ev.ws && ev.wc) {
                const canonWrong = canonicalizeChapter(ev.ws, ev.wc);
                const wrongKey = `${ev.ws}::${canonWrong}`;
                if (wrongKey !== key && CHAPTER_KB[wrongKey]) {
                    if (!chapters[wrongKey]) chapters[wrongKey] = { docs: 0, tokens: {}, negTokens: {} };
                    for (const f of ev.f) {
                        chapters[wrongKey].negTokens[f] = (chapters[wrongKey].negTokens[f] || 0) + 1;
                    }
                }
            }
        }

        store.version = VERSION;
        store.totalDocs = totalDocs;
        store.chapters = chapters;
        store.tokenDocFreq = tokenDocFreq;
        return store;
    }

    function normalizeLoadedStore(rawObj) {
        if (!rawObj || typeof rawObj !== 'object') {
            return { version: VERSION, updatedAt: 0, totalDocs: 0, chapters: {}, tokenDocFreq: {}, events: {}, legacyBase: null };
        }
        const updatedAt = typeof rawObj.updatedAt === 'number'
            ? rawObj.updatedAt
            : (rawObj.updatedAt ? Date.parse(rawObj.updatedAt) || 0 : 0);

        // Migrate any pre-v5.2 store (which had chapters/tokenDocFreq but no events map) into legacyBase
        const hasEventsObj = rawObj.events && typeof rawObj.events === 'object';
        let legacyBase = rawObj.legacyBase && typeof rawObj.legacyBase === 'object' ? rawObj.legacyBase : null;
        if (!hasEventsObj && !legacyBase && (Number(rawObj.totalDocs) > 0 || Object.keys(rawObj.chapters || {}).length > 0)) {
            legacyBase = {
                updatedAt,
                totalDocs: Number(rawObj.totalDocs) || 0,
                chapters: cloneChaptersMap(rawObj.chapters),
                tokenDocFreq: { ...(rawObj.tokenDocFreq || {}) }
            };
        }

        const store = {
            version: VERSION,
            updatedAt,
            totalDocs: Number(rawObj.totalDocs) || 0,
            chapters: cloneChaptersMap(rawObj.chapters),
            tokenDocFreq: { ...(rawObj.tokenDocFreq || {}) },
            events: hasEventsObj ? { ...rawObj.events } : {},
            legacyBase
        };
        if (hasEventsObj || legacyBase) {
            rebuildStoreCounts(store);
        }
        return store;
    }

    function loadNbStore() {
        try {
            const raw = localStorage.getItem(NB_STORAGE_KEY);
            if (raw) {
                const parsed = JSON.parse(raw);
                if (parsed && typeof parsed === 'object') return normalizeLoadedStore(parsed);
            }
        } catch (_) {}
        return { version: VERSION, updatedAt: 0, totalDocs: 0, chapters: {}, tokenDocFreq: {}, events: {}, legacyBase: null };
    }

    function saveNbStore(store) {
        try {
            localStorage.setItem(NB_STORAGE_KEY, JSON.stringify(store));
        } catch (_) {}
    }

    function learnCorrection(rawText, subject, chapter, wrongSubject = null, wrongChapter = null) {
        const canonChap = canonicalizeChapter(subject, chapter);
        const key = `${subject}::${canonChap}`;
        if (!CHAPTER_KB[key]) return false;

        const norm = normalizeScientificText(rawText);
        const feats = extractNbFeatures(norm);
        if (feats.length === 0) return false;

        const canonWrong = (wrongSubject && wrongChapter) ? canonicalizeChapter(wrongSubject, wrongChapter) : null;
        const wrongKey = (wrongSubject && canonWrong) ? `${wrongSubject}::${canonWrong}` : '';
        const validWrong = wrongKey && wrongKey !== key && CHAPTER_KB[wrongKey];

        const store = loadNbStore();
        if (!store.events) store.events = {};

        // Deterministic event ID per question text -> editing the same question updates its correction cleanly without double-counting
        const sigSource = `${norm.lower.slice(0, 220)}|${feats.slice(0, 12).join(',')}`;
        const eventId = `ev_${hashEventKey(sigSource)}`;
        const now = Date.now();

        store.events[eventId] = {
            ts: now,
            s: subject,
            c: canonChap,
            ws: validWrong ? wrongSubject : null,
            wc: validWrong ? canonWrong : null,
            f: feats
        };
        store.updatedAt = Math.max(store.updatedAt || 0, now);

        rebuildStoreCounts(store);
        saveNbStore(store);
        return true;
    }

    function exportLearningMemory() {
        const store = loadNbStore();
        return {
            app: 'JEE Local Chapter Engine Memory',
            version: VERSION,
            updatedAt: store.updatedAt || 0,
            updatedAtISO: store.updatedAt ? new Date(store.updatedAt).toISOString() : null,
            totalDocs: store.totalDocs || 0,
            chapters: store.chapters || {},
            tokenDocFreq: store.tokenDocFreq || {},
            events: store.events || {},
            legacyBase: store.legacyBase || null
        };
    }

    function mergeLearningMemory(remoteRaw) {
        const local = loadNbStore();
        if (!remoteRaw || typeof remoteRaw !== 'object') {
            return {
                merged: local,
                totalCorrections: local.totalDocs || 0,
                chaptersTrained: Object.keys(local.chapters || {}).length,
                localHadNewer: (local.totalDocs || 0) > 0,
                remoteHadNewer: false
            };
        }

        const remote = normalizeLoadedStore(remoteRaw);
        const mergedEvents = { ...(local.events || {}) };
        let remoteHadNewer = false;
        let localHadNewer = false;

        // Union-merge events: newest timestamp wins per eventId; never drops corrections from other devices!
        for (const [evId, rEv] of Object.entries(remote.events || {})) {
            const lEv = mergedEvents[evId];
            if (!lEv || (Number(rEv?.ts) || 0) > (Number(lEv?.ts) || 0)) {
                mergedEvents[evId] = rEv;
                remoteHadNewer = true;
            }
        }
        for (const [evId, lEv] of Object.entries(local.events || {})) {
            const rEv = remote.events?.[evId];
            if (!rEv || (Number(lEv?.ts) || 0) > (Number(rEv?.ts) || 0)) {
                localHadNewer = true;
            }
        }

        // Preserve richer/newer legacyBase if either side migrated from v5.1
        let mergedLegacy = local.legacyBase || null;
        if (remote.legacyBase) {
            const lDocs = Number(local.legacyBase?.totalDocs) || 0;
            const rDocs = Number(remote.legacyBase?.totalDocs) || 0;
            const lTs = Number(local.legacyBase?.updatedAt) || 0;
            const rTs = Number(remote.legacyBase?.updatedAt) || 0;
            if (!mergedLegacy || rDocs > lDocs || (rDocs === lDocs && rTs > lTs)) {
                mergedLegacy = remote.legacyBase;
                remoteHadNewer = true;
            } else if (lDocs > rDocs || (lDocs === rDocs && lTs > rTs)) {
                localHadNewer = true;
            }
        } else if (local.legacyBase) {
            localHadNewer = true;
        }

        const merged = {
            version: VERSION,
            updatedAt: Math.max(local.updatedAt || 0, remote.updatedAt || 0),
            totalDocs: 0,
            chapters: {},
            tokenDocFreq: {},
            events: mergedEvents,
            legacyBase: mergedLegacy
        };

        rebuildStoreCounts(merged);
        saveNbStore(merged);

        return {
            merged,
            totalCorrections: merged.totalDocs || 0,
            chaptersTrained: Object.keys(merged.chapters || {}).length,
            localHadNewer,
            remoteHadNewer
        };
    }

    function getLearningStats() {
        const store = loadNbStore();
        return {
            totalCorrections: store.totalDocs || 0,
            chaptersTrained: Object.keys(store.chapters || {}).length,
            updatedAt: store.updatedAt || 0
        };
    }

    function scoreFromNbMemory(norm, subjectFilter, allowedSet) {
        const store = loadNbStore();
        if (!store.totalDocs || !store.chapters) return {};
        const feats = extractNbFeatures(norm);
        if (feats.length === 0) return {};

        const totalDocs = Math.max(1, store.totalDocs);
        const docFreq = store.tokenDocFreq || {};
        const adjustments = {};

        for (const [key, cEntry] of Object.entries(store.chapters)) {
            if (subjectFilter && !key.startsWith(`${subjectFilter}::`)) continue;
            if (allowedSet && !allowedSet.has(key)) continue;

            let posScore = 0;
            let negScore = 0;
            for (const f of feats) {
                const df = docFreq[f] || 1;
                // IDF specificity: rare terms carry much higher weight than ubiquitous words
                const idf = Math.max(0.45, Math.min(2.2, Math.log2((totalDocs + 2) / (df + 0.5))));
                const isSpecial = f.includes('_') || f.startsWith('SYM:');
                const baseW = isSpecial ? 1.55 : 0.75;

                const pCnt = cEntry.tokens?.[f] || 0;
                if (pCnt > 0) {
                    posScore += baseW * idf * Math.min(2.4, 1 + Math.log2(pCnt));
                }
                const nCnt = cEntry.negTokens?.[f] || 0;
                if (nCnt > 0) {
                    negScore += baseW * 0.55 * idf * Math.min(2.0, 1 + Math.log2(nCnt));
                }
            }
            const net = Math.max(-4.5, Math.min(8.0, posScore - negScore));
            if (Math.abs(net) > 0.9) {
                adjustments[key] = net;
            }
        }
        return adjustments;
    }

    // ========================================================================
    // 7. HELPER: ALLOWED SYLLABUS SCOPE + SMART DOMAIN FALLBACK
    // ========================================================================
    function buildAllowedChapterSets(allowedChapters) {
        if (!allowedChapters || typeof allowedChapters !== 'object') return null;
        const perSubj = { Physics: null, Chemistry: null, Mathematics: null };
        let anyRestricted = false;

        for (const subj of ['Physics', 'Chemistry', 'Mathematics']) {
            const arr = allowedChapters[subj];
            if (Array.isArray(arr) && arr.length > 0) {
                const set = new Set();
                for (const rawChap of arr) {
                    const c = canonicalizeChapter(subj, rawChap);
                    if (CHAPTER_KB[`${subj}::${c}`]) set.add(`${subj}::${c}`);
                }
                if (set.size > 0) {
                    perSubj[subj] = set;
                    anyRestricted = true;
                }
            }
        }
        return anyRestricted ? perSubj : null;
    }

    function pickSmartFallbackChapter(bestSubject, norm, headerMatch, documentPrior, allowedForSubj) {
        const isAllowed = (chap) => !allowedForSubj || allowedForSubj.has(`${bestSubject}::${chap}`);

        if (headerMatch && headerMatch.subject === bestSubject && isAllowed(headerMatch.chapter)) {
            return headerMatch.chapter;
        }
        if (documentPrior?.subject === bestSubject) {
            const pc = canonicalizeChapter(bestSubject, documentPrior.chapter);
            if (isAllowed(pc)) return pc;
        }

        // Domain-smart fallback instead of blindly picking index 0 (Mole Concept / Basic Maths)!
        const L = norm.lower;
        const C = norm.cased;
        const preferredCandidates = [];

        if (bestSubject === 'Chemistry') {
            if (/isomer|chiral|optical|mirror|conformer|cis|trans|structure|pair\s*of/i.test(L)) {
                preferredCandidates.push('Stereochemistry', 'GOC-I');
            } else if (/CH3|CH2|C6H5|C6H6|C=C|COOH|CHO|OH\b|organic|major\s*product|reagent/i.test(C)) {
                preferredCandidates.push('GOC-I', 'Hydrocarbons', 'Stereochemistry', 'GOC-II');
            } else if (/bond|shape|hybrid|geometry|dipole|oxide|element|group|period/i.test(L)) {
                preferredCandidates.push('Chemical Bonding', 'Periodic Classification', 'p-Block Elements');
            } else if (/equilibrium|acid|base|salt|solution|pH/i.test(L)) {
                preferredCandidates.push('Ionic Equilibrium', 'Chemical Equilibrium');
            }
        } else if (bestSubject === 'Physics') {
            if (/spring|oscillat|pendulum|amplitude|period/i.test(L)) {
                preferredCandidates.push('Simple Harmonic Motion', 'Work, Power and Energy');
            } else if (/block|pulley|wedge|incline|friction|string|tension|force/i.test(L)) {
                preferredCandidates.push("Newton's Laws of Motion", 'Work, Power and Energy');
            } else if (/disc|ring|sphere|cylinder|rod|rotat|torque/i.test(L)) {
                preferredCandidates.push('Rigid Body Mechanics');
            } else if (/charge|field|potential|capacitor|circuit|current|resistor/i.test(L)) {
                preferredCandidates.push('Electrostatics & Capacitors', 'Current Electricity');
            }
        } else if (bestSubject === 'Mathematics') {
            if (/parabola|focus|directrix|latus/i.test(L)) {
                preferredCandidates.push('Parabola', 'Ellipse', 'Hyperbola');
            } else if (/ellipse|major\s*axis|minor\s*axis/i.test(L)) {
                preferredCandidates.push('Ellipse');
            } else if (/hyperbola|asymptote/i.test(L)) {
                preferredCandidates.push('Hyperbola');
            } else if (/circle|chord|diameter|radius/i.test(L)) {
                preferredCandidates.push('Circles', 'Straight Lines');
            } else if (/line|slope|intercept|vertex|vertices|centroid|locus|point/i.test(L)) {
                preferredCandidates.push('Straight Lines', 'Introduction to Co-ordinate Geometry');
            } else if (/sin|cos|tan|cot|sec|cosec|theta|triangle/i.test(L)) {
                preferredCandidates.push('Trigonometric Ratios and Identities', 'Trigonometric Equations and Inequalities', 'Properties of Triangles');
            } else if (/integral|\bdx\b|area\s*(?:bounded|enclosed)/i.test(L)) {
                preferredCandidates.push('Indefinite & Definite Integration', 'Differential Equations & Area');
            } else if (/dy\/dx|derivative|maxima|minima|tangent|increasing|decreasing/i.test(L)) {
                preferredCandidates.push('Application of Derivatives (AOD)', 'Methods of Differentiation');
            } else if (/limit|continuous|differentiable/i.test(L)) {
                preferredCandidates.push('Limits PU');
            } else if (/matrix|matrices|determinant|det\b|adj\b/i.test(L)) {
                preferredCandidates.push('Matrices & Determinants');
            } else if (/complex|imaginary|arg\b|\|z/i.test(L)) {
                preferredCandidates.push('Quadratic Equations & Complex Numbers');
            } else if (/roots?|quadratic|polynomial|equation/i.test(L)) {
                preferredCandidates.push('Quadratic Equations and Expressions');
            } else if (/series|sequence|sum|nth\s*term|progression/i.test(L)) {
                preferredCandidates.push('Sequence and Series');
            } else if (/ways|arrange|select|digit|letter|committee|binomial|expansion|coefficient/i.test(L)) {
                preferredCandidates.push('Permutations and Combinations', 'Binomial Theorem for any index');
            } else if (/probability|dice|coin|card|random/i.test(L)) {
                preferredCandidates.push('Probability PU');
            } else if (/plane|vector|3d|coplanar|octant/i.test(L)) {
                preferredCandidates.push('Vectors & 3D Geometry');
            } else if (/domain|range|f\s*\(\s*x|function|periodic|one\s*-?\s*one/i.test(L)) {
                preferredCandidates.push('Functions', 'Introduction to Functions (PU)');
            } else if (/set\b|subset|union|intersection|relation|reflexive/i.test(L)) {
                preferredCandidates.push('Sets', 'Relations');
            }
        }

        for (const c of preferredCandidates) {
            if (isAllowed(c)) return c;
        }

        if (allowedForSubj && allowedForSubj.size > 0) {
            return Array.from(allowedForSubj)[0].split('::')[1];
        }
        return CANONICAL_CHAPTERS[bestSubject][0];
    }

    // ========================================================================
    // 8. CORE MULTI-CHANNEL CLASSIFICATION ALGORITHM (v5.3)
    // ========================================================================
    function matchHeaderForChapter(headerLower) {
        if (!headerLower) return null;
        let best = null;
        for (const [key, entry] of Object.entries(CHAPTER_KB)) {
            if (!Array.isArray(entry.hdr)) continue;
            for (const rx of entry.hdr) {
                if (rx.test(headerLower)) {
                    const [subject, chapter] = key.split('::');
                    const matchLen = (headerLower.match(rx)?.[0] || '').length;
                    if (!best || matchLen > best.matchLen) {
                        best = { key, subject, chapter, matchLen };
                    }
                }
            }
        }
        return best;
    }

    function classifyQuestion(rawText, options = {}) {
        const paperName = String(options.paperName || '');
        const pageHeader = String(options.pageHeader || '');
        const defaultSubject = options.defaultSubject || 'AUTO';
        const runningSectionSubject = options.runningSectionSubject || null;
        const explicitHeaderSubj = detectExplicitSectionSubject(`${pageHeader} ${paperName}`);
        const allowedPerSubj = buildAllowedChapterSets(options.allowedChapters);

        // ONLY hard-lock subject when the user explicitly chose a subject in the UI (defaultSubject !== 'AUTO')
        // or passed hardLockSubject: true. Inferred section headers & runningSectionSubject are SOFT priors so a
        // missed "MATHEMATICS" banner can NEVER trap Maths questions inside Chemistry at 44% confidence!
        let hardLockedSubject = null;
        if (['Physics', 'Chemistry', 'Mathematics'].includes(defaultSubject)) {
            hardLockedSubject = defaultSubject;
        } else if (options.hardLockSubject && ['Physics', 'Chemistry', 'Mathematics'].includes(options.subjectOverride)) {
            hardLockedSubject = options.subjectOverride;
        }

        const softHeaderSubj = explicitHeaderSubj || null;
        const softOverrideSubj = ['Physics', 'Chemistry', 'Mathematics'].includes(options.subjectOverride) ? options.subjectOverride : null;
        const softRunningSubj = ['Physics', 'Chemistry', 'Mathematics'].includes(runningSectionSubject) ? runningSectionSubject : null;
        const softSectionSubject = hardLockedSubject || softHeaderSubj || softOverrideSubj || softRunningSubj || null;

        const isKeyAllowed = (key) => {
            const subj = key.split('::')[0];
            if (hardLockedSubject && subj !== hardLockedSubject) return false;
            if (allowedPerSubj && allowedPerSubj[subj] && !allowedPerSubj[subj].has(key)) return false;
            return true;
        };

        const norm = normalizeScientificText(rawText);
        const headerNorm = normalizeScientificText(`${paperName} ${pageHeader}`);

        const scores = {};
        const addEvidence = (key, pts, reason, meta = {}) => {
            if (!CHAPTER_KB[key]) return;
            if (!isKeyAllowed(key)) return;
            if (!scores[key]) scores[key] = { score: 0, t1Hits: 0, goalHits: 0, reasons: [] };
            scores[key].score += pts;
            if (meta.isT1) scores[key].t1Hits += 1;
            if (meta.isGoal) scores[key].goalHits += 1;
            if (reason && scores[key].reasons.length < 5 && !scores[key].reasons.includes(reason)) {
                scores[key].reasons.push(reason);
            }
        };

        // Channel 1: Direct Filename / Page Header Chapter Match
        const headerMatch = matchHeaderForChapter(headerNorm.lower);
        if (headerMatch && isKeyAllowed(headerMatch.key)) {
            addEvidence(headerMatch.key, 6.5, `header:"${headerMatch.chapter}"`, { isT1: true });
        }

        // Channel 2: Safe Document Prior & High-Threshold Session Consensus (NO 2-question poisoning!)
        if (options.documentPrior && options.documentPrior.subject && options.documentPrior.chapter) {
            const pChap = canonicalizeChapter(options.documentPrior.subject, options.documentPrior.chapter);
            const pKey = `${options.documentPrior.subject}::${pChap}`;
            if (isKeyAllowed(pKey)) {
                const priorStrength = Math.min(3.5, typeof options.documentPrior.strength === 'number'
                    ? options.documentPrior.strength
                    : 2.5);
                addEvidence(pKey, priorStrength, 'sheet-prior');
            }
        }

        if (options.sessionChapterCounts && typeof options.sessionChapterCounts === 'object') {
            const counts = options.sessionChapterCounts;
            let totalSeen = 0, topSeenKey = null, topSeenVal = 0;
            for (const [k, v] of Object.entries(counts)) {
                if (!isKeyAllowed(k)) continue;
                totalSeen += v;
                if (v > topSeenVal) { topSeenVal = v; topSeenKey = k; }
            }
            if (totalSeen >= 5 && topSeenKey && (topSeenVal / totalSeen) >= 0.85) {
                addEvidence(topSeenKey, 2.2, 'worksheet-consensus');
            } else if (totalSeen >= 3) {
                for (const [k, v] of Object.entries(counts)) {
                    if (v >= 2 && isKeyAllowed(k)) {
                        addEvidence(k, 0.55, null);
                    }
                }
            }
        }

        // Channel 3: Pure Content Subject & Chapter Pattern Matching + Goal-Clause Weighting
        // Keep rawContentSubjectScores strictly separate from soft section priors so strong content can override stale section headers!
        const rawContentSubj = { Physics: 0, Chemistry: 0, Mathematics: 0 };

        for (const [subj, rules] of Object.entries(SUBJECT_SIGNATURES)) {
            if (hardLockedSubject && subj !== hardLockedSubject) continue;
            for (const r of rules) {
                const testTarget = r.rx.ignoreCase ? norm.lower : norm.cased;
                const gRx = new RegExp(r.rx.source, r.rx.flags.includes('g') ? r.rx.flags : r.rx.flags + 'g');
                const matches = testTarget.match(gRx);
                if (matches && matches.length > 0) {
                    rawContentSubj[subj] += r.w * Math.min(3, matches.length);
                }
            }
        }

        for (const [key, entry] of Object.entries(CHAPTER_KB)) {
            const [subj] = key.split('::');
            if (!isKeyAllowed(key)) continue;

            for (const rx of (entry.t1 || [])) {
                const target = rx.ignoreCase ? norm.lower : norm.cased;
                const m = target.match(rx);
                if (m) {
                    const goalTarget = rx.ignoreCase ? norm.goalLower : norm.goalCased;
                    const inGoal = rx.test(goalTarget);
                    const pts = inGoal ? 7.0 * 1.55 : 7.0;
                    addEvidence(key, pts, m[0].trim().slice(0, 34), { isT1: true, isGoal: inGoal });
                    rawContentSubj[subj] += 4.2;
                }
            }

            for (const rx of (entry.t2 || [])) {
                const target = rx.ignoreCase ? norm.lower : norm.cased;
                const m = target.match(rx);
                if (m) {
                    const goalTarget = rx.ignoreCase ? norm.goalLower : norm.goalCased;
                    const inGoal = rx.test(goalTarget);
                    const pts = inGoal ? 3.4 * 1.45 : 3.4;
                    addEvidence(key, pts, m[0].trim().slice(0, 34), { isGoal: inGoal });
                    rawContentSubj[subj] += 2.2;
                }
            }

            let t3Total = 0;
            for (const rx of (entry.t3 || [])) {
                if (t3Total >= 3.0) break;
                const target = rx.ignoreCase ? norm.lower : norm.cased;
                if (rx.test(target)) {
                    t3Total += 1.0;
                    rawContentSubj[subj] += 0.55;
                }
            }
            if (t3Total > 0) {
                addEvidence(key, t3Total, null);
            }
        }

        // Channel 4: Multi-Concept JEE Faculty Disambiguation Matrix
        applyDisambiguationRules(norm, scores, addEvidence, hardLockedSubject);

        // Channel 5: Contrastive Self-Learning Memory (Positive + Negative Adjustments)
        const combinedAllowedSet = allowedPerSubj
            ? new Set([
                ...(allowedPerSubj.Physics ? allowedPerSubj.Physics : CANONICAL_CHAPTERS.Physics.map(c => `Physics::${c}`)),
                ...(allowedPerSubj.Chemistry ? allowedPerSubj.Chemistry : CANONICAL_CHAPTERS.Chemistry.map(c => `Chemistry::${c}`)),
                ...(allowedPerSubj.Mathematics ? allowedPerSubj.Mathematics : CANONICAL_CHAPTERS.Mathematics.map(c => `Mathematics::${c}`))
            ])
            : null;
        const nbAdjustments = scoreFromNbMemory(norm, hardLockedSubject, combinedAllowedSet);
        for (const [k, delta] of Object.entries(nbAdjustments)) {
            if (delta > 0) {
                addEvidence(k, delta, 'learned-memory');
            } else if (scores[k]) {
                scores[k].score = Math.max(0, scores[k].score + delta);
            }
        }

        // Pick winning subject: content FIRST, soft section prior ONLY as tie-breaker / sparse-diagram helper!
        let bestSubject = hardLockedSubject;
        if (!bestSubject) {
            const chapTopBySubj = { Physics: 0, Chemistry: 0, Mathematics: 0 };
            for (const [k, info] of Object.entries(scores)) {
                const s = k.split('::')[0];
                if (info.score > chapTopBySubj[s]) chapTopBySubj[s] = info.score;
            }
            const pureContentTotal = {
                Physics: rawContentSubj.Physics + chapTopBySubj.Physics * 1.2,
                Chemistry: rawContentSubj.Chemistry + chapTopBySubj.Chemistry * 1.2,
                Mathematics: rawContentSubj.Mathematics + chapTopBySubj.Mathematics * 1.2
            };

            const contentRanked = Object.entries(pureContentTotal).sort((a, b) => b[1] - a[1]);
            const [topContentSubj, topContentScore] = contentRanked[0];
            const runnerContentScore = contentRanked[1][1];

            // If question content clearly belongs to a subject (especially when overriding a stale previous-section header!),
            // trust the actual question content instead of letting a stale Chemistry/Physics running header hijack it!
            const strongUnambiguousContent =
                (topContentScore >= 6.5 && topContentScore >= runnerContentScore * 1.85 + 2.5) ||
                (topContentScore >= 4.2 && softSectionSubject && topContentSubj !== softSectionSubject && pureContentTotal[softSectionSubject] < 1.2);

            if (strongUnambiguousContent) {
                bestSubject = topContentSubj;
            } else {
                const combinedSubj = { ...pureContentTotal };
                if (allowedPerSubj) {
                    for (const subj of ['Physics', 'Chemistry', 'Mathematics']) {
                        if (allowedPerSubj[subj]) combinedSubj[subj] += 1.5;
                    }
                }
                if (softHeaderSubj) combinedSubj[softHeaderSubj] += 9.5;
                else if (softOverrideSubj) combinedSubj[softOverrideSubj] += 6.0;
                else if (softRunningSubj) combinedSubj[softRunningSubj] += 4.5;

                bestSubject = Object.entries(combinedSubj).sort((a, b) => b[1] - a[1])[0][0];
                if (combinedSubj[bestSubject] <= 0.01) bestSubject = softSectionSubject || 'Physics';
            }
        }

        const allowedForSubj = allowedPerSubj ? allowedPerSubj[bestSubject] : null;

        // Special fast-path: If user explicitly picked ONLY 1 chapter for this subject in Test Syllabus Scope!
        if (allowedForSubj && allowedForSubj.size === 1) {
            const onlyChapter = Array.from(allowedForSubj)[0].split('::')[1];
            return {
                subject: bestSubject,
                chapter: onlyChapter,
                confidence: 0.97,
                needsReview: false,
                topMatches: [{ chapter: onlyChapter, score: 20 }],
                reasoning: `Syllabus scope locked to 1 ${bestSubject} chapter`
            };
        }

        // Rank chapters strictly within winning subject (and allowed syllabus scope!)
        const ranked = Object.entries(scores)
            .filter(([k, v]) => k.startsWith(`${bestSubject}::`) && v.score > 0 && (!allowedForSubj || allowedForSubj.has(k)))
            .sort((a, b) => b[1].score - a[1].score);

        if (ranked.length === 0 || ranked[0][1].score < 0.8) {
            const fallbackChap = pickSmartFallbackChapter(bestSubject, norm, headerMatch, options.documentPrior, allowedForSubj);
            const scopeNote = allowedForSubj ? ` within ${allowedForSubj.size} selected chapters` : '';
            return {
                subject: bestSubject,
                chapter: fallbackChap,
                confidence: allowedForSubj && allowedForSubj.size <= 3 ? 0.56 : 0.44,
                needsReview: true,
                topMatches: [],
                reasoning: `Sparse/diagram-heavy text — smart fallback${scopeNote} (please verify)`
            };
        }

        const [topKey, topInfo] = ranked[0];
        const topChapter = topKey.split('::')[1];
        const runnerScore = ranked.length > 1 ? ranked[1][1].score : 0;
        const runnerChapter = ranked.length > 1 ? ranked[1][0].split('::')[1] : null;

        const evidenceStrength = 1 - Math.exp(-topInfo.score / 6.2);
        const margin = runnerScore <= 0
            ? 1.0
            : Math.max(0, Math.min(1.0, (topInfo.score - runnerScore) / Math.max(3.8, topInfo.score * 0.58)));

        let conf = 0.34 + 0.58 * (0.58 * evidenceStrength + 0.42 * margin);
        if (topInfo.t1Hits >= 1) conf += 0.05;
        if (topInfo.t1Hits >= 2) conf += 0.03;
        if (topInfo.goalHits >= 1) conf += 0.035;
        if (allowedForSubj && allowedForSubj.size <= 5) conf += 0.03;
        if (topInfo.score < 3.5) conf = Math.min(conf, 0.64);
        conf = Math.max(0.35, Math.min(0.98, Number(conf.toFixed(3))));

        const matchedTerms = topInfo.reasons.slice(0, 3).join(', ');
        const scopeTag = allowedForSubj ? ` • Scope(${allowedForSubj.size})` : '';
        const runnerNote = runnerChapter && runnerScore > topInfo.score * 0.55
            ? ` (alt: ${runnerChapter})`
            : '';

        return {
            subject: bestSubject,
            chapter: topChapter,
            confidence: conf,
            needsReview: conf < 0.75,
            topMatches: ranked.slice(0, 3).map(([k, v]) => ({
                chapter: k.split('::')[1],
                score: Number(v.score.toFixed(2))
            })),
            reasoning: matchedTerms
                ? `Signals: ${matchedTerms}${topInfo.goalHits > 0 ? ' • Goal-boosted' : ''}${scopeTag}${runnerNote}`
                : `Local pattern match (${Math.round(conf * 100)}%)${scopeTag}${runnerNote}`
        };
    }

    // ========================================================================
    // 9. AUTO-HOOK INTO window.JEELocalVisionEngine
    // ========================================================================
    function hookIntoVisionEngine() {
        const ve = globalScope.JEELocalVisionEngine;
        if (!ve || ve._chapterEngineV51Hooked) return;

        ve._chapterEngineV51Hooked = true;
        ve.chapterEngineVersion = VERSION;
        ve.classifyQuestion = classifyQuestion;
        ve.learnCorrection = learnCorrection;
        ve.getLearningStats = getLearningStats;
        ve.exportLearningMemory = exportLearningMemory;
        ve.mergeLearningMemory = mergeLearningMemory;
        ve.detectExplicitSectionSubject = detectExplicitSectionSubject;
        ve.canonicalizeChapter = canonicalizeChapter;

        if (typeof ve.analyzeDocument === 'function') {
            const origAnalyze = ve.analyzeDocument.bind(ve);
            ve.analyzeDocument = async function (pdfDoc, opts = {}) {
                const res = await origAnalyze(pdfDoc, opts);
                if (!res || !Array.isArray(res.pages)) return res;

                const paperName = opts.paperName || '';
                const defaultSubject = opts.defaultSubject || 'AUTO';
                const allowedChapters = opts.allowedChapters || null;
                let activeSectionSubj = detectExplicitSectionSubject(paperName) || (defaultSubject !== 'AUTO' ? defaultSubject : null);

                // Only set a worksheet prior if the paper TITLE itself explicitly names a single chapter!
                // Never propagate a 1-page heuristic prior onto a multi-chapter test paper!
                const titleChap = matchHeaderForChapter(normalizeScientificText(paperName).lower);
                res.detectedWorksheetPrior = titleChap
                    ? { subject: titleChap.subject, chapter: titleChap.chapter, strength: 3.5 }
                    : null;
                res.subjectPriors = {};

                for (const page of res.pages) {
                    if (!page || page.isAnswerKeyPage || !Array.isArray(page.blocks)) continue;
                    const pageHdr = page.pageHeader || page.headerText || '';
                    const hdrSubj = detectExplicitSectionSubject(pageHdr);
                    if (hdrSubj) activeSectionSubj = hdrSubj;

                    for (const b of page.blocks) {
                        const blockHdr = `${pageHdr} ${b.pageHeader || ''}`.trim();
                        const leadSnippet = String(b.firstLineSnippet || b.ocrText || '').slice(0, 120);
                        const bSubj = detectExplicitSectionSubject(blockHdr) || detectExplicitSectionSubject(leadSnippet);
                        if (bSubj) activeSectionSubj = bSubj;

                        const textPayload = `${b.sharedPassage?.text || ''} ${b.ocrText || ''} ${b.firstLineSnippet || ''} ${b.lastLineSnippet || ''}`.trim();
                        if (textPayload.length < 6) continue;

                        const cRes = classifyQuestion(textPayload, {
                            paperName,
                            pageHeader: blockHdr,
                            defaultSubject,
                            subjectOverride: b.subjectOverride || null,
                            runningSectionSubject: activeSectionSubj,
                            documentPrior: res.detectedWorksheetPrior,
                            allowedChapters
                        });

                        if (cRes.confidence >= 0.72 && cRes.subject) {
                            activeSectionSubj = cRes.subject;
                        }
                        b.subject = cRes.subject;
                        b.chapter = cRes.chapter;
                        b.chapterConfidence = cRes.confidence;
                        b.chapterReasoning = cRes.reasoning;
                    }
                }
                return res;
            };
        }
    }

    const PublicAPI = {
        version: VERSION,
        CANONICAL_CHAPTERS,
        normalizeScientificText,
        detectExplicitSectionSubject,
        canonicalizeChapter,
        classifyQuestion,
        learnCorrection,
        getLearningStats,
        exportLearningMemory,
        mergeLearningMemory,
        hookIntoVisionEngine
    };

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = PublicAPI;
    }
    globalScope.JEELocalChapterEngine = PublicAPI;

    hookIntoVisionEngine();
    if (typeof document !== 'undefined') {
        document.addEventListener('DOMContentLoaded', hookIntoVisionEngine);
    }

})(typeof window !== 'undefined' ? window : globalThis);
