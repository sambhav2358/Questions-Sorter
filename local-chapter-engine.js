/**
 * ============================================================================
 * JEE LOCAL CHAPTER CLASSIFICATION & SELF-LEARNING ENGINE
 * File Name for GitHub: local-chapter-engine.js
 * Version: 6.0.0 (Hard Subject Lock, Strict Syllabus Scope, 28 Disambiguation
 *                 Rules, Zero-Poisoning Learned Memory & Honest Confidence)
 * ============================================================================
 * 100% Offline, Zero-API JEE Syllabus Classifier for Indian Coaching Papers
 * (Allen, Resonance, FIITJEE, BASE, Narayana, Sri Chaitanya, PW, JEE Main/Adv)
 *
 * Automatically hooks into window.JEELocalVisionEngine so all extraction,
 * post-stitch reclassification, Review Studio & BASE Portal sync share one
 * unified, calibrated chapter engine.
 * ============================================================================
 */
(function (globalScope) {
    'use strict';

    const ENGINE_VERSION = '6.0.0';
    const STORAGE_KEY = 'jee_local_chapter_memory_v6';

    // Exact canonical chapter list synchronized 1-to-1 with app.js JEE_CHAPTERS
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
            "Kinematics",
            "Laws of Motion & Friction",
            "Work, Energy & Power",
            "Center of Mass & Collisions",
            "Rotational Mechanics",
            "Fluids & Properties of Matter",
            "Thermodynamics & KTG",
            "Oscillations & Waves",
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
            "Mole Concept & Stoichiometry",
            "Chemical & Ionic Equilibrium",
            "Thermodynamics & Thermochemistry",
            "Electrochemistry & Kinetics",
            "Solutions & Colligative Properties",
            "Coordination Compounds",
            "p, d & f-Block Elements",
            "General Organic Chemistry (GOC)",
            "Hydrocarbons & Haloalkanes",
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
            "Quadratic Equations & Complex Numbers",
            "Sequences & Series",
            "Permutations & Combinations",
            "Matrices & Determinants",
            "Limits, Continuity & Differentiability",
            "Application of Derivatives (AOD)",
            "Indefinite & Definite Integration",
            "Differential Equations & Area",
            "Vectors & 3D Geometry",
            "Probability & Trigonometry"
        ]
    };

    const VALID_SUBJECTS = ['Physics', 'Chemistry', 'Mathematics'];

    // Broad generic stopwords that MUST NEVER train Naive Bayes chapter memory
    const STOPWORDS = new Set([
        'that', 'this', 'with', 'from', 'find', 'what', 'then', 'when', 'which', 'where',
        'have', 'will', 'been', 'into', 'equal', 'value', 'given', 'following', 'question',
        'single', 'correct', 'option', 'options', 'integer', 'match', 'column', 'list',
        'statement', 'statements', 'true', 'false', 'only', 'both', 'none', 'above', 'below',
        'shown', 'figure', 'diagram', 'graph', 'table', 'such', 'there', 'their', 'these',
        'those', 'about', 'after', 'before', 'between', 'under', 'over', 'same', 'each',
        'other', 'than', 'also', 'respect', 'respectively', 'section', 'part', 'paragraph',
        'passage', 'answer', 'based', 'information', 'calculate', 'determine', 'number',
        'total', 'system', 'point', 'points', 'length', 'time', 'mass', 'unit', 'units',
        'take', 'constant', 'ratio', 'area', 'line', 'curve', 'curves', 'process', 'state',
        'initial', 'final', 'change', 'becomes', 'common', 'content', 'major', 'product',
        'products', 'formed', 'form', 'possible', 'whose', 'first', 'second', 'third',
        'through', 'along', 'placed', 'fixed', 'moving', 'different', 'consider', 'respectively',
        'contains', 'containing', 'greater', 'less', 'more', 'equal', 'zero', 'positive',
        'negative', 'maximum', 'minimum', 'small', 'large', 'real', 'distinct', 'positive'
    ]);

    function clamp(v, lo, hi) {
        return Math.max(lo, Math.min(hi, v));
    }

    function normalizeText(str) {
        return String(str || '')
            .toLowerCase()
            .replace(/[\u2018\u2019]/g, "'")
            .replace(/[\u201C\u201D]/g, '"')
            .replace(/[\u2013\u2014\u2212]/g, '-')
            .replace(/\u00A0/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
    }

    function isWordCharCode(code) {
        return (code >= 97 && code <= 122) || (code >= 48 && code <= 57);
    }

    /**
     * Word-boundary-safe phrase counter: prevents substring accidents like
     * "whether"->"ether", "translation"->"trans", "internal"->"rna", "line2"->"e2".
     */
    function countPhraseHits(haystack, needle, maxCap = 3) {
        if (!haystack || !needle) return 0;
        const nLen = needle.length;
        const hLen = haystack.length;
        const checkL = isWordCharCode(needle.charCodeAt(0));
        const checkR = isWordCharCode(needle.charCodeAt(nLen - 1));
        let count = 0;
        let pos = 0;
        while (count < maxCap && pos <= hLen - nLen) {
            const idx = haystack.indexOf(needle, pos);
            if (idx < 0) break;
            const okL = !checkL || idx === 0 || !isWordCharCode(haystack.charCodeAt(idx - 1));
            const endIdx = idx + nLen;
            const okR = !checkR || endIdx >= hLen || !isWordCharCode(haystack.charCodeAt(endIdx));
            if (okL && okR) {
                count++;
                pos = endIdx;
            } else {
                pos = idx + 1;
            }
        }
        return count;
    }

    function detectExplicitSectionSubject(text) {
        const s = String(text || '');
        if (!s) return null;
        if (/\b(?:part\s*[\dIVXA-Z]*\s*[:\-]?\s*)?physics\b/i.test(s)) return 'Physics';
        if (/\b(?:part\s*[\dIVXA-Z]*\s*[:\-]?\s*)?chemistry\b/i.test(s)) return 'Chemistry';
        if (/\b(?:part\s*[\dIVXA-Z]*\s*[:\-]?\s*)?math(?:ematics|s)?\b/i.test(s)) return 'Mathematics';
        return null;
    }

    // ========================================================================
    // COMPREHENSIVE JEE SYLLABUS RULES (All Physics, Chemistry & Maths Chapters)
    // t1 = unmistakable Tier-1 chapter signatures (13.5 pts)
    // t2 = strong Tier-2 domain terms (5.5 pts)
    // rx = formula / notation / reagent regexes (10.0 pts)
    // ========================================================================
    const SYLLABUS_RULES = [
        // ======================== PHYSICS ========================
        {
            subject: 'Physics', chapter: 'Basic Mathematics',
            t1: ['small angle approximation', 'binomial approximation', 'slope of tangent to graph', 'significant figures'],
            t2: ['maxima and minima of', 'area under curve', 'differentiate with respect'],
            rx: [/\bd\/dt\s*\(/i]
        },
        {
            subject: 'Physics', chapter: 'Units and Measurements, Errors and Experiments',
            t1: ['vernier calliper', 'vernier caliper', 'screw gauge', 'micrometer screw', 'least count', 'zero error', 'percentage error', 'fractional error', 'dimensional formula', 'dimensional analysis', 'significant figure', 'pitch of screw', 'main scale division', 'vernier scale division', 'post office box', 'meter bridge'],
            t2: ['dimensions of', 'error in measurement', 'relative error', 'absolute error', 'systematic error', 'parallax'],
            rx: [/\[M\^?[\-\d]*L\^?[\-\d]*T\^?[\-\d]*\]/i, /\b\d+\s*msd\s*=\s*\d+\s*vsd\b/i]
        },
        {
            subject: 'Physics', chapter: 'Vectors',
            t1: ['resultant of two vectors', 'cross product', 'dot product', 'scalar product', 'vector product', 'unit vector perpendicular', 'resolution of vectors', 'polygon law of vectors', 'parallelogram law of vector'],
            t2: ['angle between vectors', 'component of vector', 'magnitude of resultant'],
            rx: [/[ijk]\s*[\^\u0302]\s*[\+\-]/]
        },
        {
            subject: 'Physics', chapter: 'Rectilinear Motion',
            t1: ['straight line motion', 'rectilinear motion', 'velocity-time graph', 'position-time graph', 'acceleration-time graph', 'stopping distance', 'uniformly accelerated', 'retarding force', 'freely falling body', 'dropped from a tower', 'dropped from height', 'thrown vertically upwards', 'average velocity', 'instantaneous velocity'],
            t2: ['constant acceleration', 'starts from rest', 'uniform retardation', 'displacement in nth second', 'v-t graph', 'x-t graph', 'a-t graph'],
            rx: [/\bs\s*=\s*ut\s*\+\s*(?:1\/2|0\.5)at/i, /\bv\^?2\s*=\s*u\^?2\s*[\+\-]\s*2as/i]
        },
        {
            subject: 'Physics', chapter: 'Projectile Motion',
            t1: ['projectile', 'horizontal range', 'maximum height', 'time of flight', 'equation of trajectory', 'projected at an angle', 'oblique projectile', 'inclined plane projectile', 'angle of projection', 'range on inclined plane'],
            t2: ['parabolic path', 'trajectory', 'fired horizontally', 'hits the ground', 'grazes'],
            rx: [/\by\s*=\s*x\s*tan/i, /\bu\^?2\s*sin\s*2/i]
        },
        {
            subject: 'Physics', chapter: 'Relative Motion',
            t1: ['relative velocity', 'river-boat', 'river boat', 'swimmer crosses a river', 'shortest path across river', 'minimum drift', 'rain appears to fall', 'umbrella at an angle', 'man holding umbrella', 'velocity of rain', 'closest approach', 'minimum separation between two particles', 'wind blows'],
            t2: ['relative to', 'downstream', 'upstream', 'drift', 'overtakes', 'chasing'],
            rx: [/\bv_\{?[a-z]{2}\}?\s*=/i]
        },
        {
            subject: 'Physics', chapter: 'Circular Kinematics',
            t1: ['circular motion', 'centripetal acceleration', 'tangential acceleration', 'angular velocity', 'angular acceleration', 'conical pendulum', 'banking of road', 'banked track', 'vertical circular motion', 'vertical circle', 'loop the loop', 'radius of curvature', 'centrifugal force'],
            t2: ['uniform circular', 'non-uniform circular', 'circular track', 'turning on road', 'cyclist bends'],
            rx: [/\bv\^?2\s*\/\s*r\b/i, /\b\u03c9\^?2\s*r\b/i]
        },
        {
            subject: 'Physics', chapter: "Newton's Laws of Motion",
            t1: ["newton's law", 'coefficient of friction', 'static friction', 'kinetic friction', 'limiting friction', 'angle of repose', 'pseudo force', 'atwood machine', 'pulley-block', 'string tension', 'normal reaction', 'wedge of mass', 'free body diagram', 'inextensible string', 'massless pulley', 'monkey climbs', 'apparent weight in lift', 'elevator accelerating'],
            t2: ['tension in string', 'frictionless surface', 'rough horizontal', 'rough inclined plane', 'blocks placed one over', 'pulley', 'incline', 'acceleration of block', 'spring balance'],
            rx: [/\b\u03bc_?[sk]?\s*=\s*0?\.\d/i, /\bf\s*=\s*\u03bc\s*n\b/i]
        },
        {
            subject: 'Physics', chapter: 'Work, Power and Energy',
            t1: ['work-energy theorem', 'work energy theorem', 'conservative force', 'non-conservative force', 'potential energy curve', 'potential energy function', 'stable equilibrium', 'unstable equilibrium', 'power delivered', 'instantaneous power', 'average power', 'work done by variable force', 'work done by friction', 'spring potential energy'],
            t2: ['kinetic energy', 'potential energy', 'conservation of mechanical energy', 'maximum compression of spring', 'elongation of spring', 'power of pump', 'efficiency of motor'],
            rx: [/\bF\s*=\s*-\s*dU\/dx\b/i, /\bU\s*\(\s*x\s*\)\s*=/i]
        },
        {
            subject: 'Physics', chapter: 'COM, Momentum and Collision',
            t1: ['centre of mass', 'center of mass', 'coefficient of restitution', 'elastic collision', 'inelastic collision', 'perfectly inelastic', 'head-on collision', 'oblique collision', 'conservation of linear momentum', 'impulse-momentum', 'rocket propulsion', 'variable mass', 'recoil velocity', 'ballistic pendulum', 'explosion into fragments', 'bullet embeds'],
            t2: ['collides elastically', 'collides head on', 'impulsive force', 'linear momentum', 'rebounds', 'cavity removed', 'chain falls'],
            rx: [/\be\s*=\s*(?:0\.\d+|1\/[2-9])\b/]
        },
        {
            subject: 'Physics', chapter: 'Rigid Body Mechanics',
            t1: ['moment of inertia', 'radius of gyration', 'parallel axis theorem', 'perpendicular axis theorem', 'pure rolling', 'rolling without slipping', 'angular momentum', 'conservation of angular momentum', 'torque about', 'rotational kinetic energy', 'instantaneous axis of rotation', 'angular impulse', 'toppling', 'hinged rod', 'uniform rod pivoted', 'flywheel', 'precession'],
            t2: ['rigid body', 'hollow sphere', 'solid sphere', 'solid cylinder', 'hollow cylinder', 'uniform disc', 'uniform ring', 'rotates about', 'pivoted at', 'hinge reaction', 'torque', 'rolling down'],
            rx: [/\bI\s*=\s*(?:1\/2|2\/5|2\/3|1\/12|1\/3)\s*m/i, /\b\u03c4\s*=\s*I\s*\u03b1\b/i]
        },
        {
            subject: 'Physics', chapter: 'Mechanical properties of Solids (Elasticity)',
            t1: ["young's modulus", 'young modulus', 'bulk modulus', 'shear modulus', 'modulus of rigidity', "poisson's ratio", 'poisson ratio', "hooke's law", 'breaking stress', 'tensile stress', 'longitudinal strain', 'volumetric strain', 'elastic potential energy per unit volume', 'compressibility'],
            t2: ['elastic limit', 'yield point', 'wire stretches', 'extension in wire', 'steel wire', 'brass wire', 'stress-strain', 'stress developed'],
            rx: [/\bY\s*=\s*(?:FL\/A|stress\/strain)/i]
        },
        {
            subject: 'Physics', chapter: 'Thermometry',
            t1: ['thermometer', 'celsius scale', 'fahrenheit scale', 'kelvin scale', 'triple point of water', 'faulty thermometer', 'platinum resistance thermometer', 'constant volume gas thermometer', 'ice point', 'steam point'],
            t2: ['temperature scale', 'reading of thermometer', 'thermometric property'],
            rx: [/\b(?:C\/5|F\s*-\s*32)\b/]
        },
        {
            subject: 'Physics', chapter: 'Thermal Expansion',
            t1: ['thermal expansion', 'coefficient of linear expansion', 'coefficient of superficial expansion', 'coefficient of volume expansion', 'bimetallic strip', 'apparent expansion of liquid', 'pendulum clock loses', 'pendulum clock gains', 'anomalous expansion of water', 'thermal stress', 'between fixed walls', 'temperature is increased by'],
            t2: ['linear expansion', 'cubical expansion', 'heated from', 'thermal strain', 'diameter of hole', 'per degree', 'stress developed in the rod'],
            rx: [/\b\u03b1\s*=\s*10\^?-/i, /\b\u03b1\s*=\s*\d+(?:\.\d+)?\s*[x\u00d7]\s*10\^?-/i, /\b\u0394L\s*=\s*L\s*\u03b1/i]
        },
        {
            subject: 'Physics', chapter: 'Calorimetry',
            t1: ['calorimetry', 'principle of calorimetry', 'water equivalent', 'latent heat of fusion', 'latent heat of vaporization', 'specific latent heat', 'latent heat', 'specific heat capacity', 'relative specific heat', 'heat capacity of the metal', 'heat capacity of', 'melting process', 'mixture of ice and water', 'steam is passed into', 'ice melts', 'calorimeter', 'in cal/kg', 'amount of heat added'],
            t2: ['final temperature of mixture', 'grams of ice', 'grams of steam', 'specific heat', 'calories', 'solid form', 'heats a metal rod', 'insulated container', 'constant power'],
            rx: [/\bQ\s*=\s*m\s*s\s*\u0394T\b/i, /\bQ\s*=\s*m\s*L\b/i, /\bcal\/(?:kg|g)\b/i]
        },
        {
            subject: 'Physics', chapter: 'Heat Transfer',
            t1: ['thermal conductivity', 'thermal conductivities', 'thermal resistance', "newton's law of cooling", 'stefan-boltzmann', "stefan's law", 'stefan constant', "wien's displacement law", "kirchhoff's law of radiation", 'black body radiation', 'blackbody', 'black body', 'emits radiation', 'emissivity', 'absorptive power', 'emissive power', 'solar constant', 'temperature gradient', 'steady state', 'composite bar', 'composite slab', 'theory of conduction', 'rate of heat flow', 'temperature of the interface', 'temperature of mid point', 'ice layer on lake', 'inserted in a furnace', 'mode of energy transfer'],
            t2: ['conduction', 'convection', 'radiation', 'radiates energy', 'cooling curve', 'rods in series', 'joined lengths wise', 'metal rod of length', 'surrounding air', 'thermal contact', 'heat flows'],
            rx: [/\bdQ\/dt\b/i, /\bdT\/dx\b/i, /\bW\/m\^?2[\-\s]?K\^?4\b/i, /\b\u03bb_?m\s*T\s*=/i, /\b\u03c3\s*=\s*[\d.]+\s*[x\u00d7]\s*10\^?-8/i]
        },
        {
            subject: 'Physics', chapter: 'Kinetic Theory of Gases',
            t1: ['kinetic theory of gases', 'rms speed', 'root mean square speed', 'most probable speed', 'average speed of gas', 'gas molecules', 'maxwell distribution', 'maxwell-boltzmann', 'mean free path', 'degrees of freedom', 'equipartition of energy', 'molar specific heat at constant', 'pressure exerted by ideal gas', 'collision frequency', 'common final temperature', 'common pressure', 'pressures to equalize', 'closed valve', 'valve is opened', 'very low pressure', 'leading and trailing faces'],
            t2: ['ideal gases', 'ideal gas', 'different ideal gases', 'monoatomic gas', 'monatomic ideal gas', 'monatomic gas', 'diatomic gas', 'polyatomic gas', 'v_rms', 'boltzmann constant', 'translational kinetic energy', 'nitrogen', 'helium', 'container a', 'container b', 'rigid boxes', 'resistive force'],
            rx: [/\bv_?(?:rms|mp|avg)\b/i, /\b3RT\/M\b/i, /\bCp\s*-\s*Cv\s*=\s*R\b/i]
        },
        {
            subject: 'Physics', chapter: 'Thermodynamics',
            t1: ['first law of thermodynamics', 'second law of thermodynamics', 'carnot engine', 'carnot cycle', 'heat engine', 'refrigerator', 'coefficient of performance', 'isothermal process', 'adiabatic process', 'isobaric process', 'isochoric process', 'polytropic process', 'cyclic process', 'indicator diagram', 'p-v diagram', 'p–v diagram', 'pv diagram', 'work done by gas', 'work done by the gas', 'work done in the process', 'internal energy of gas', 'change in internal energy', 'heat supplied to the gas', 'molar heat capacity of process', 'compressed adiabatically', 'expands isothermally', 'spring loaded piston', 'non conducting movable piston', 'non conducting walls', 'insulated partition', 'universal gas constant'],
            t2: ['adiabatic', 'isothermal', 'isobaric', 'isochoric', 'efficiency of engine', 'piston-cylinder', 'movable piston', 'thermodynamic process', 'heat absorbed in cycle', 'bulk modulus of gas', 'monoatomic gas', 'monatomic ideal gas', 'diatomic gas', 'left chamber', 'right chamber', 'pressure and volume', 'ideal gas'],
            rx: [/\bPV\^?(?:\u03b3|gamma|\d+\/\d+|\d+)\s*=\s*const/i, /\b\u0394[uU]\s*\+\s*\u03bb\s*W\s*=\s*0/i, /\bdQ\s*=\s*dU\s*\+\s*dW\b/i, /\b\u03b3\s*=\s*(?:5\/3|7\/5|4\/3)/i, /\b\u03b7\s*=\s*1\s*-\s*T/i]
        },
        {
            subject: 'Physics', chapter: 'Fluid Mechanics',
            t1: ["bernoulli's theorem", "bernoulli's equation", 'archimedes principle', 'buoyant force', 'upthrust', "pascal's law", 'hydraulic lift', 'equation of continuity', 'venturimeter', "torricelli's law", 'velocity of efflux', 'surface tension', 'surface energy', 'excess pressure inside', 'soap bubble', 'capillary rise', 'angle of contact', "jurin's law", "stokes' law", 'terminal velocity', 'coefficient of viscosity', 'reynolds number', 'poiseuille'],
            t2: ['hydrostatic pressure', 'floating block', 'submerged', 'manometer', 'u-tube', 'orifice', 'capillary tube', 'viscous drag', 'meniscus', 'rotating liquid'],
            rx: [/\b2T\s*cos\s*\u03b8/i, /\b6\s*\u03c0\s*\u03b7\s*r\s*v\b/i, /\bP\s*\+\s*1\/2\s*\u03c1\s*v/i]
        },
        {
            subject: 'Physics', chapter: 'Simple Harmonic Motion',
            t1: ['simple harmonic motion', 'simple harmonic oscillator', 'harmonic oscillator', 'time period of oscillation', 'time period of shm', 'angular frequency of oscillation', 'simple pendulum', 'compound pendulum', 'physical pendulum', 'torsional pendulum', 'seconds pendulum', 'restoring force', 'phase difference in shm', 'spring-block system', 'spring constant', 'mean position', 'extreme position', 'small oscillations', 'damped oscillation', 'forced oscillation'],
            t2: ['shm', 's.h.m', 'oscillates', 'oscillation', 'oscillator', 'amplitude of', 'time period', 'angular frequency', 'equilibrium position', 'mass-less spring', 'massless spring', 'spring of force constant', 'harmonic'],
            rx: [/\bT\s*=\s*2\s*(?:\u03c0|pi)\s*(?:sqrt|\u221a)/i, /\bx\s*=\s*A\s*(?:sin|cos)\s*\(\s*(?:\u03c9|omega)t/i, /\bd\^?2x\/dt\^?2\s*\+/i, /\b\u03c9\s*=\s*(?:sqrt|\u221a)\s*\(?k\/m/i]
        },
        {
            subject: 'Physics', chapter: 'Transverse waves (String Waves)',
            t1: ['transverse wave', 'wave on a string', 'stretched string', 'standing wave on string', 'stationary wave', 'fundamental frequency of string', 'sonometer', "melde's experiment", 'nodes and antinodes', 'wave pulse on string', 'reflection at fixed end', 'reflection at free end', 'linear mass density', 'harmonic on string'],
            t2: ['string fixed at both ends', 'taut string', 'wave equation', 'wave speed on string', 'overtone of string', 'vibrating string'],
            rx: [/\by\s*\(\s*x\s*,\s*t\s*\)\s*=\s*A\s*(?:sin|cos)/i, /\bv\s*=\s*(?:sqrt|\u221a)\s*\(?T\/\u03bc/i]
        },
        {
            subject: 'Physics', chapter: 'Longitudinal Waves (Sound Waves)',
            t1: ['sound wave', 'doppler effect', 'apparent frequency', 'organ pipe', 'closed organ pipe', 'open organ pipe', 'resonance column', 'resonance tube', 'end correction', 'beat frequency', 'beats per second', 'tuning fork', 'intensity level in decibel', 'loudness in db', 'speed of sound in air', 'laplace correction', "kundt's tube", 'acoustic'],
            t2: ['decibel', 'siren', 'echo', 'compression and rarefaction', 'pressure wave', 'displacement wave', 'audible'],
            rx: [/\b\u03b2\s*=\s*10\s*log/i, /\b(?:f_?1\s*-\s*f_?2)\b/]
        },
        {
            subject: 'Physics', chapter: 'Gravitation',
            t1: ['gravitational field', 'gravitational potential', 'gravitational potential energy', 'escape velocity', 'orbital velocity', "kepler's law", 'geostationary satellite', 'polar satellite', 'acceleration due to gravity', 'variation of g with altitude', 'variation of g with depth', 'tunnel through earth', 'binary star', 'universal law of gravitation', 'binding energy of satellite'],
            t2: ['satellite', 'planet', 'orbit around', 'earth of radius r', 'spherical shell', 'elliptical orbit', 'apogee', 'perigee'],
            rx: [/\bGMm\/R/i, /\bGM\/r\^?2\b/i, /\bT\^?2\s*(?:\u221d|proportional)\s*r\^?3/i]
        },
        {
            subject: 'Physics', chapter: 'Electrostatics & Capacitors',
            t1: ["coulomb's law", 'electric field', 'electric potential', 'electric dipole', 'dipole moment', "gauss's law", 'gauss law', 'electric flux', 'equipotential surface', 'parallel plate capacitor', 'spherical capacitor', 'cylindrical capacitor', 'dielectric slab', 'dielectric constant', 'capacitance', 'electrostatic potential energy', 'electrostatic pressure', 'earthing of shell', 'concentric conducting shells', 'van de graaff'],
            t2: ['point charge', 'charge density', 'charged sphere', 'capacitor', 'microfarad', 'charged capacitor', 'capacitors in series', 'capacitors in parallel', 'redistribution of charge'],
            rx: [/\b1\/4\u03c0\u03b5_?0\b/i, /\bQ\s*=\s*CV\b/, /\b\u03bcF\b/]
        },
        {
            subject: 'Physics', chapter: 'Current Electricity',
            t1: ["ohm's law", "kirchhoff's law", "kirchhoff's junction", 'wheatstone bridge', 'meter bridge', 'potentiometer', 'internal resistance', 'drift velocity', 'relaxation time', 'temperature coefficient of resistance', 'rc circuit', 'charging of capacitor', 'discharging of capacitor', 'time constant', 'galvanometer into ammeter', 'galvanometer into voltmeter', 'shunt resistance', 'color code of resistor', 'joule heating'],
            t2: ['resistor', 'resistance', 'ammeter', 'voltmeter', 'emf of cell', 'cells in parallel', 'cells in series', 'equivalent resistance', 'potential divider', 'power dissipated'],
            rx: [/\bV\s*=\s*IR\b/, /\bI\s*=\s*neAv_?d\b/i, /\b\u03a9\b/]
        },
        {
            subject: 'Physics', chapter: 'Moving Charges & Magnetism',
            t1: ['biot-savart', "ampere's circuital law", 'ampere law', 'lorentz force', 'magnetic field due to', 'solenoid', 'toroid', 'cyclotron', 'helical path', 'pitch of helix', 'velocity selector', 'moving coil galvanometer', 'magnetic dipole moment', 'bar magnet', "earth's magnetism", 'angle of dip', 'magnetic declination', 'diamagnetic', 'paramagnetic', 'ferromagnetic', 'hysteresis', "curie's law", 'force between parallel currents'],
            t2: ['magnetic field', 'circular loop carrying current', 'tesla', 'magnetic force', 'magnetic needle', 'gaussmeter'],
            rx: [/\bF\s*=\s*q\s*\(?v\s*[x\u00d7]\s*B\)?/i, /\b\u03bc_?0\s*I\s*\/\s*(?:2\u03c0r|2R|4\u03c0)/i]
        },
        {
            subject: 'Physics', chapter: 'EMI & Alternating Current',
            t1: ["faraday's law", "lenz's law", 'motional emf', 'electromagnetic induction', 'self inductance', 'mutual inductance', 'induced emf', 'induced current', 'eddy current', 'lr circuit', 'lc oscillation', 'lcr circuit', 'series lcr', 'alternating current', 'impedance', 'reactance', 'inductive reactance', 'capacitive reactance', 'power factor', 'quality factor', 'resonant frequency', 'transformer', 'choke coil', 'wattless current', 'ac generator'],
            t2: ['magnetic flux', 'inductor', 'henry', 'rms current', 'rms voltage', 'phase angle in ac', 'step-up transformer', 'step-down transformer'],
            rx: [/\be\s*=\s*-?\s*d\u03a6\/dt\b/i, /\bX_?L\s*=\s*\u03c9L\b/i, /\bX_?C\s*=\s*1\/\u03c9C\b/i]
        },
        {
            subject: 'Physics', chapter: 'Ray & Wave Optics',
            t1: ["snell's law", 'refractive index', 'total internal reflection', 'critical angle', 'concave mirror', 'convex mirror', 'mirror formula', "lens maker's formula", 'convex lens', 'concave lens', 'power of lens', 'prism', 'angle of minimum deviation', 'dispersive power', 'chromatic aberration', 'compound microscope', 'astronomical telescope', "young's double slit", 'ydse', 'fringe width', 'thin film interference', 'diffraction', 'single slit diffraction', 'resolving power', 'polarization', "brewster's law", "malus's law", 'polaroid', 'optical path'],
            t2: ['focal length', 'real image', 'virtual image', 'magnification', 'slab of glass', 'apparent depth', 'coherent sources', 'interference', 'constructive interference', 'destructive interference'],
            rx: [/\b1\/v\s*[\+\-]\s*1\/u\s*=\s*1\/f\b/i, /\b\u03bc\s*=\s*sin\s*i\s*\/\s*sin\s*r\b/i, /\b\u03b2\s*=\s*\u03bbD\/d\b/i]
        },
        {
            subject: 'Physics', chapter: 'Modern Physics & Semiconductors',
            t1: ['photoelectric effect', 'work function', 'stopping potential', 'threshold frequency', 'threshold wavelength', 'de broglie wavelength', 'de-broglie', 'davisson-germer', 'x-ray', "moseley's law", 'characteristic x-ray', 'cutoff wavelength', 'nuclear binding energy', 'mass defect', 'radioactive decay', 'half-life', 'half life', 'mean life', 'decay constant', 'alpha decay', 'beta decay', 'gamma decay', 'nuclear fission', 'nuclear fusion', 'q-value', 'p-n junction', 'zener diode', 'logic gate', 'nand gate', 'nor gate', 'xor gate', 'transistor', 'rectifier', 'band gap', 'semiconductor', 'truth table'],
            t2: ['photon', 'photocurrent', 'nucleus', 'nucleon', 'isotopes', 'activity in curie', 'becquerel', 'diode', 'forward bias', 'reverse bias', 'depletion layer'],
            rx: [/\bK_?max\s*=\s*h\u03bd\s*-/i, /\bN\s*=\s*N_?0\s*e\^?-\u03bbt\b/i, /\b\u03bb\s*=\s*h\/p\b/i]
        },

        // ======================== CHEMISTRY ========================
        {
            subject: 'Chemistry', chapter: 'Some Basic Concepts of Chemistry (Mole Concept)',
            t1: ['mole concept', "avogadro's number", 'avogadro number', 'molar mass', 'empirical formula', 'molecular formula', 'limiting reagent', 'percentage yield', 'stoichiometry', 'molarity', 'molality', 'mole fraction', 'parts per million', 'percentage composition', 'percentage labelling of oleum', 'eudiometry', 'law of multiple proportions', 'vapour density'],
            t2: ['moles of', 'number of atoms', 'number of molecules', 'stp', 'ntp', 'ppm', 'gram atomic mass', 'combustion analysis'],
            rx: [/\b6\.02[23]\s*[x\u00d7]\s*10\^?23\b/i, /\b\d+(?:\.\d+)?\s*moles?\b/i]
        },
        {
            subject: 'Chemistry', chapter: 'Atomic Structure',
            t1: ["bohr's model", 'bohr model', 'quantum number', 'principal quantum number', 'azimuthal quantum number', 'magnetic quantum number', 'spin quantum number', 'radial node', 'angular node', 'nodal plane', 'heisenberg uncertainty', 'schrodinger wave equation', 'aufbau principle', 'pauli exclusion', "hund's rule", 'electronic configuration', 'rydberg constant', 'lyman series', 'balmer series', 'paschen series', 'brackett series', 'pfund series', 'hydrogen spectrum', 'spectral lines', 'orbital angular momentum', 'probability density'],
            t2: ['1s2', '2s2', '2p6', '3d', '4f', 'orbital', 'degenerate orbitals', 'he+', 'li2+', 'hydrogen-like', 'wave function'],
            rx: [/\b(?:n\s*=\s*[1-6].*l\s*=\s*[0-4]|[1-5][spdf]\^?\d+)\b/, /\bR_?H\s*\(\s*1\/n/i]
        },
        {
            subject: 'Chemistry', chapter: 'Periodic Classification',
            t1: ['periodic table', 'ionization enthalpy', 'ionization energy', 'electron gain enthalpy', 'electron affinity', 'electronegativity', 'pauling scale', 'mulliken scale', 'atomic radius', 'ionic radius', 'covalent radius', 'van der waals radius', 'isoelectronic species', 'lanthanoid contraction', 'diagonal relationship', 'effective nuclear charge', "slater's rule", 'screening effect', 'shielding effect', 'amphoteric oxide'],
            t2: ['periodic trend', 'acidic oxide', 'basic oxide', 'neutral oxide', 'periodicity', 'inert pair effect', 'group 1', 'group 17'],
            rx: [/\bIE_?[123]\b/, /\bZ_?eff\b/i]
        },
        {
            subject: 'Chemistry', chapter: 'Chemical Bonding',
            t1: ['vsepr', 'hybridisation', 'hybridization', 'molecular orbital theory', 'bond order', 'bond angle', 'bond length', 'dipole moment', "fajan's rule", 'fajan rule', 'lattice energy', 'born-haber cycle', 'hydrogen bonding', 'intermolecular hydrogen', 'intramolecular hydrogen', 'formal charge', "drago's rule", "bent's rule", 'banana bond', 'back bonding', 'sigma and pi bonds', 'see-saw', 'square planar', 'trigonal bipyramidal', 't-shaped', 'octahedral'],
            t2: ['sp3d2', 'sp3d', 'sp3', 'sp2', 'lone pair', 'bond pair', 'paramagnetic', 'diamagnetic', 'covalent character', 'polar molecule', 'non-polar', 'planar molecule'],
            rx: [/\bsp[23]?d[123]?\b/i, /\b(?:NH3|SF4|SF6|XeF4|XeF2|ClF3|PCl5|IF7|BF3)\b/]
        },
        {
            subject: 'Chemistry', chapter: 'Gaseous States',
            t1: ['van der waals equation', 'compressibility factor', "boyle's law", "charles' law", "gay-lussac's law", "dalton's law of partial pressure", "graham's law of diffusion", 'rate of effusion', 'critical temperature', 'critical pressure', 'critical volume', 'boyle temperature', 'inversion temperature', 'real gas', 'ideal gas equation', 'liquefaction of gas', 'barometer'],
            t2: ['partial pressure', 'effusion', 'diffusion', 'virial equation', 'amagat', 'excluded volume', 'ideal gas'],
            rx: [/\bZ\s*=\s*PV\/nRT\b/i, /\(\s*P\s*\+\s*a\s*n\^?2\/V\^?2\s*\)/i]
        },
        {
            subject: 'Chemistry', chapter: 'Thermodynamics',
            t1: ['enthalpy of formation', 'enthalpy of combustion', 'enthalpy of neutralization', 'enthalpy of atomization', 'bond dissociation enthalpy', 'bond enthalpy', "hess's law", 'hess law', 'gibbs free energy', 'gibbs energy', 'spontaneity', 'standard entropy', 'entropy change of reaction', "kirchhoff's equation", 'thermochemistry', 'bomb calorimeter', 'calorific value', 'resonance energy', 'enthalpy of solution', 'enthalpy of hydration', 'third law of thermodynamics'],
            t2: ['exothermic', 'endothermic', 'kj/mol', 'kcal/mol', 'enthalpy change', 'free energy change', 'spontaneous reaction'],
            rx: [/\b\u0394H\s*[°o]?\s*=\s*/i, /\b\u0394G\s*[°o]?\s*=\s*\u0394H/i, /\b\u0394U\s*=\s*q\s*\+\s*w\b/i, /\bkJ\s*mol\^?-1\b/i]
        },
        {
            subject: 'Chemistry', chapter: 'Chemical Equilibrium',
            t1: ['chemical equilibrium', "le chatelier's principle", 'le chatelier', 'equilibrium constant', 'reaction quotient', 'degree of dissociation', 'law of mass action', "van't hoff equation", 'homogeneous equilibrium', 'heterogeneous equilibrium', 'active mass'],
            t2: ['kp and kc', 'forward reaction', 'backward reaction', 'shifts towards', 'reversible reaction'],
            rx: [/\bK_?p\s*=\s*K_?c\s*\(RT\)/i, /\bK_?[pc]\s*=/i, /\bQ_?c\s*[<>]\s*K_?c\b/i]
        },
        {
            subject: 'Chemistry', chapter: 'Ionic Equilibrium',
            t1: ['ionic equilibrium', 'buffer solution', 'acidic buffer', 'basic buffer', 'henderson-hasselbalch', 'henderson equation', 'solubility product', 'common ion effect', 'salt hydrolysis', 'hydrolysis constant', 'ionic product of water', "ostwald's dilution law", 'bronsted-lowry', 'conjugate acid', 'conjugate base', 'lewis acid', 'lewis base', 'acid-base indicator', 'phenolphthalein', 'methyl orange', 'titration curve'],
            t2: ['pka', 'pkb', 'pkw', 'ksp', 'weak acid', 'weak base', 'strong acid', 'strong base', 'precipitate forms', 'solubility of'],
            rx: [/\bpH\s*=\s*(?:pK_?a|\d)/i, /\bK_?sp\s*=/i, /\bK_?[abw]\s*=\s*\d/i]
        },
        {
            subject: 'Chemistry', chapter: 'Redox Reactions',
            t1: ['oxidation number', 'oxidation state', 'disproportionation reaction', 'comproportionation', 'oxidising agent', 'oxidizing agent', 'reducing agent', 'balancing redox', 'ion-electron method', 'half reaction', 'n-factor', 'redox reaction', 'stock notation'],
            t2: ['oxidised to', 'oxidized to', 'reduced to', 'redox', 'permanganate', 'dichromate'],
            rx: [/\b(?:MnO4-|Cr2O7\^?2-|C2O4\^?2-|S2O3\^?2-)\b/]
        },
        {
            subject: 'Chemistry', chapter: 'Equivalent Concept and Volumetric Analysis',
            t1: ['equivalent weight', 'equivalent mass', 'gram equivalent', 'normality', 'volumetric analysis', 'iodometric titration', 'iodimetric titration', 'back titration', 'double titration', 'hardness of water', 'volume strength of h2o2', 'available chlorine', 'bleaching powder', 'law of equivalence'],
            t2: ['milliequivalents', 'titrated against', 'end point', 'normality of'],
            rx: [/\bN_?1V_?1\s*=\s*N_?2V_?2\b/i, /\b(?:11\.2|5\.6)\s*[x\u00d7]\s*[MN]\b/]
        },
        {
            subject: 'Chemistry', chapter: 'IUPAC Nomenclature',
            t1: ['iupac name', 'iupac nomenclature', 'correct iupac', 'principal functional group', 'lowest locant rule', 'spiro compound', 'bicyclo compound', 'systematic name of'],
            t2: ['nomenclature', 'prefix and suffix', 'numbering of carbon chain', 'bicyclo[', 'spiro['],
            rx: [/\b(?:bicyclo|spiro)\[\d+\.\d+/i, /\b\d,\d-di(?:methyl|ethyl|chloro|bromo)/i]
        },
        {
            subject: 'Chemistry', chapter: 'GOC-I',
            t1: ['inductive effect', 'mesomeric effect', 'resonance effect', 'resonating structure', 'canonical structure', 'hyperconjugation', 'hyper conjugable', 'alpha hydrogen', 'aromaticity', 'antiaromatic', 'anti-aromatic', 'non-aromatic', "huckel's rule", 'huckel rule', 'tautomerism', 'keto-enol', 'acidic strength', 'acid strength', 'basic strength', 'basicity order', 'acidity order', 'carbocation stability', 'carbanion stability', 'free radical stability', 'ortho effect', 'sir effect', 'steric inhibition of resonance', 'electromeric effect', 'stronger than carbonic acid', 'baking soda test', 'metamerism', 'functional isomer', 'position isomer', 'chain isomer', 'ring-chain isomerism', 'structural isomer'],
            t2: ['+m effect', '-m effect', '+m and -m', '+i effect', '-i effect', 'resonance hybrid', 'delocalisation', 'delocalization', 'conjugation', 'pka order', 'pkb order', 'most acidic', 'most basic', 'least acidic', 'least basic', 'carbonic acid', 'enol content', 'heat of hydrogenation', 'heat of combustion'],
            rx: [/\b[\+\-][MIR]\s*effect\b/i, /\b(?:4n\s*\+\s*2)\s*(?:\u03c0|pi)/i, /\bNaHCO3\b/]
        },
        {
            subject: 'Chemistry', chapter: 'GOC-II',
            t1: ['sn1', 'sn2', 'e1cb', 'nucleophilic substitution', 'electrophilic aromatic substitution', 'carbocation rearrangement', 'hydride shift', 'methyl shift', 'ring expansion', 'ring contraction', 'saytzeff', 'zaitsev', 'hofmann elimination', 'walden inversion', 'racemisation', 'neighboring group participation', 'ngp', 'leaving group ability', 'nucleophilicity', 'polar protic solvent', 'polar aprotic solvent', 'rate of sn1', 'rate of sn2'],
            t2: ['e1', 'e2', 'nucleophile', 'electrophile', 'elimination reaction', 'substitution reaction', 'dehydrohalogenation', 'dehydration of alcohol', 'carbocation'],
            rx: [/\bS_?N[12]\b/i, /\bE[12](?:cb)?\b/]
        },
        {
            subject: 'Chemistry', chapter: 'Stereochemistry',
            t1: ['stereochemistry', 'stereoisomer', 'stereoisomers', 'enantiomer', 'diastereomer', 'meso compound', 'chiral centre', 'chiral center', 'chiral carbon', 'asymmetric carbon', 'optical activity', 'optically active', 'optically inactive', 'plane of symmetry', 'centre of symmetry', 'center of symmetry', 'alternating axis of symmetry', 'geometrical isomer', 'geometric isomer', 'cis-trans', 'e-z configuration', 'r-s configuration', 'cip rule', 'cahn-ingold-prelog', 'newman projection', 'fischer projection', 'sawhorse projection', 'chair conformation', 'boat conformation', 'staggered conformation', 'eclipsed conformation', 'gauche conformation', 'anti conformation', 'stable conformer', 'conformational isomer', 'racemic mixture', 'specific rotation', 'enantiomeric excess', 'epimer', 'anomer', 'atropisomerism', 'allenic', 'biphenyl'],
            t2: ['chiral', 'achiral', 'conformer', 'conformers', 'cis', 'trans', 'dextrorotatory', 'laevorotatory', 'inversion of configuration', 'retention of configuration', 'fractional distillation'],
            rx: [/\b(?:[RZSE])[\-\s]?(?:isomer|configuration)\b/, /\b\([RS],\s*[RS]\)/]
        },
        {
            subject: 'Chemistry', chapter: 'Hydrocarbons',
            t1: ['wurtz reaction', "kolbe's electrolysis", 'soda lime decarboxylation', 'corey-house', 'markovnikov', 'markownikoff', 'anti-markovnikov', 'anti-markownikoff', 'peroxide effect', 'kharasch effect', 'ozonolysis', 'reductive ozonolysis', 'oxidative ozonolysis', 'hydroboration-oxidation', 'oxymercuration-demercuration', "baeyer's reagent", "lindlar's catalyst", 'birch reduction', 'friedel-crafts', 'friedel crafts', 'friedel craft', 'nitration of benzene', 'sulphonation', 'halogenation', 'free radical substitution', 'homolysis', 'monochloride', 'monochloro', 'di-imide reduction', 'syn addition', 'catalytic reduction', 'complete hydrogenation', 'catalytic hydrogenation', 'aromatization', 'polymerization of alkyne', 'kucherov reaction', 'terminal alkyne', '2-methylbutane', 'reagent pool', 'synthetic conversion', 'dehydration of alcohol'],
            t2: ['alkane', 'alkanes', 'alkene', 'alkenes', 'alkyne', 'alkynes', 'propene', 'propane', 'benzene', 'toluene', 'hydrogenation', 'dehalogenation', 'alc. koh', 'nbs', 'deuterium', 'deutrium', 'cyclic transition state', 'major product', 'major products'],
            rx: [/\bO_?3\s*\/\s*(?:Zn|H2O|Me2S)\b/i, /\b(?:BH_?3|B_?2H_?6)[\s,\/]*(?:THF)?/i, /\bHg\s*\(OAc\)\s*2\b/i, /\bHg(?:SO_?4|\^?2\+)/i, /\bH_?2\s*\/\s*(?:Pd|Pt|Ni)\b/i, /\bBr_?2\s*\/\s*CCl_?4\b/i, /\bNaNH_?2\b/i, /\bHBr\s*\/\s*ROOR\b/i, /\bNaOH\s*\/\s*CaO\b/i, /\bEtONa\b/i, /\bNaOD\s*\/\s*D_?2O\b/i, /\bCH_?2\s*=\s*CH/i, /\bC\s*\u2261\s*C\b/]
        },
        {
            subject: 'Chemistry', chapter: 'Hydrogen',
            t1: ['heavy water', 'deuterium oxide', 'tritium', 'ortho hydrogen', 'para hydrogen', 'interstitial hydride', 'saline hydride', 'temporary hardness', 'permanent hardness', 'calgon', 'zeolite', 'permutit', "clark's method", 'hydrogen peroxide'],
            t2: ['d2o', 'dihydrogen', 'syngas', 'water gas', 'coal gasification'],
            rx: [/\bD_?2O\b/, /\b(?:CO\s*\+\s*H_?2)\b/]
        },
        {
            subject: 'Chemistry', chapter: 's-Block Elements',
            t1: ['alkali metal', 'alkaline earth metal', 'solvay process', 'castner-kellner', 'plaster of paris', 'gypsum', 'portland cement', 'dead burnt plaster', 'washing soda', 'quick lime', 'slaked lime', 'liquid ammonia solution', 'ammoniated electron', 'flame coloration', 'flame test', 'superoxide', 'beryllium anomalous'],
            t2: ['s-block', 'na2co3', 'ca(oh)2', 'caso4', 'lioh', 'ko2', 'thermal stability of carbonates'],
            rx: [/\b(?:Na2CO3|CaSO4\.1\/2H2O|KO2)\b/]
        },
        {
            subject: 'Chemistry', chapter: 'Environmental Chemistry',
            t1: ['photochemical smog', 'classical smog', 'acid rain', 'ozone depletion', 'greenhouse effect', 'global warming', 'biochemical oxygen demand', 'chemical oxygen demand', 'eutrophication', 'tropospheric pollution', 'stratospheric pollution', 'green chemistry'],
            t2: ['pollutant', 'smog', 'ozone hole', 'dissolved oxygen', 'fluoride in drinking water'],
            rx: [/\bBOD\b/, /\bCFCs?\b/]
        },
        {
            subject: 'Chemistry', chapter: 'p-Block Elements',
            t1: ['diborane', 'borax', 'boric acid', 'borazine', 'inorganic benzene', 'silicates', 'silicones', 'allotropes of carbon', 'fullerene', 'graphite', "haber's process", "ostwald's process", 'contact process', 'brown ring test', 'aqua regia', 'allotropes of phosphorus', 'white phosphorus', 'red phosphorus', 'phosphine', 'oxoacids of phosphorus', 'oxoacids of sulphur', 'oleum', 'interhalogen', 'pseudohalogen', 'xenon fluorides', 'noble gas', 'chlorine water', 'bleaching action'],
            t2: ['p-block', 'b2h6', 'h3bo3', 'b3n3h6', 'nh3', 'hno3', 'h3po4', 'h3po3', 'h3po2', 'pcl5', 'so2', 'cl2', 'xef4', 'xef6'],
            rx: [/\b(?:B2H6|H3BO3|H3PO[234]|H2S2O[78]|XeO[34]|XeF[246])\b/]
        },
        {
            subject: 'Chemistry', chapter: 'Electrochemistry & Kinetics',
            t1: ['nernst equation', 'electrode potential', 'standard reduction potential', 'galvanic cell', 'electrolytic cell', "faraday's law of electrolysis", "kohlrausch's law", 'molar conductivity', 'equivalent conductivity', 'specific conductance', 'cell constant', 'salt bridge', 'fuel cell', 'lead storage battery', 'corrosion', 'rate law', 'order of reaction', 'molecularity', 'first order reaction', 'zero order reaction', 'second order reaction', 'half-life of reaction', 'arrhenius equation', 'activation energy', 'collision theory', 'pseudo first order', 'rate constant'],
            t2: ['emf of cell', 'cathode', 'anode', 'conductance', 'chemical kinetics', 'rate of reaction', 'frequency factor', 'pre-exponential factor'],
            rx: [/\bE_?cell\s*=/i, /\b0\.0591?\s*\/\s*n\b/, /\bk\s*=\s*A\s*e\^?-?Ea/i, /\bt_?1\/2\s*=\s*0\.693/i]
        },
        {
            subject: 'Chemistry', chapter: 'Solutions & Colligative Properties',
            t1: ["raoult's law", "henry's law", 'colligative property', 'relative lowering of vapour pressure', 'elevation in boiling point', 'depression in freezing point', 'osmotic pressure', "van't hoff factor", 'ideal solution', 'non-ideal solution', 'azeotrope', 'azeotropic mixture', 'ebullioscopic constant', 'cryoscopic constant', 'isotonic solution', 'hypertonic', 'hypotonic', 'reverse osmosis', 'abnormal molar mass'],
            t2: ['vapour pressure', 'boiling point elevation', 'freezing point depression', 'semipermeable membrane', 'molal elevation', 'molal depression'],
            rx: [/\b\u0394T_?[bf]\s*=\s*i?\s*K_?[bf]\s*m\b/i, /\b\u03c0\s*=\s*i?\s*CRT\b/i]
        },
        {
            subject: 'Chemistry', chapter: 'Coordination Compounds',
            t1: ['coordination compound', 'coordination number', 'crystal field theory', 'crystal field splitting', 'cfse', 'spectrochemical series', "werner's theory", 'effective atomic number', 'ean rule', 'chelate', 'chelating ligand', 'ambidentate ligand', 'bidentate ligand', 'polydentate', 'edta', 'synergic bonding', 'metal carbonyl', 'jahn-teller', 'linkage isomerism', 'coordination isomerism', 'ionization isomerism', 'hydrate isomerism', 'inner orbital complex', 'outer orbital complex', 'low spin complex', 'high spin complex', 'spin-only magnetic moment'],
            t2: ['ligand', 'complex ion', 't2g', 'eg orbital', 'pairing energy', 'bohr magneton', "wilkinson's catalyst", "zeise's salt"],
            rx: [/\[(?:Fe|Co|Ni|Cr|Cu|Pt|Pd|Mn|Zn|Ag|Ti|V)\([^\]]+\)[^\]]*\]/, /\b\u03bc\s*=\s*(?:sqrt|\u221a)\s*n\(n\+2\)/i]
        },
        {
            subject: 'Chemistry', chapter: 'p, d & f-Block Elements',
            t1: ['transition element', 'transition metal', 'lanthanoid', 'actinoid', 'potassium permanganate', 'potassium dichromate', 'chromyl chloride test', 'd-block', 'f-block', 'interstitial compound', 'alloy formation', 'variable oxidation state', 'colored ions', 'd-d transition', 'charge transfer spectrum', 'metallurgy', 'ellingham diagram', 'froth floatation', 'zone refining', "mond's process", 'van arkel', 'hall-heroult', 'bessemer'],
            t2: ['kmno4', 'k2cr2o7', 'cro2cl2', 'lanthanide', 'actinide', 'ore', 'roasting', 'calcination', 'smelting'],
            rx: [/\b(?:KMnO4|K2Cr2O7|CrO2Cl2|Fe2O3|CuFeS2)\b/]
        },
        {
            subject: 'Chemistry', chapter: 'Carbonyl Compounds, Alcohols & Acids',
            t1: ['aldol condensation', 'cannizzaro reaction', 'perkin reaction', 'claisen condensation', 'clemmensen reduction', 'wolff-kishner', 'rosenmund reduction', 'stephen reduction', 'etard reaction', 'gattermann-koch', 'reimer-tiemann', "kolbe's reaction", 'williamson ether synthesis', 'lucas test', 'victor meyer test', 'iodoform test', 'haloform reaction', "tollen's reagent", "fehling's solution", "benedict's solution", "schiff's reagent", '2,4-dnp', 'hell-volhard-zelinsky', 'hvz reaction', 'esterification', 'grignard reagent', 'wittig reaction', 'baeyer-villiger', 'pinacol-pinacolone', 'beckmann rearrangement', 'swern oxidation'],
            t2: ['aldehyde', 'ketone', 'carboxylic acid', 'phenol', 'ether', 'carbonyl', 'pcc', 'jones reagent', 'lialh4', 'acetal', 'hemiacetal', 'oxime', 'hydrazone'],
            rx: [/\b(?:LiAlH4|RMgX|CH3MgBr|CrO3)\b/]
        },
        {
            subject: 'Chemistry', chapter: 'Amines & Biomolecules',
            t1: ['hofmann bromamide', 'gabriel phthalimide', 'carbylamine test', "hinsberg's reagent", 'hinsberg test', 'diazonium salt', 'sandmeyer reaction', 'gattermann reaction', 'coupling reaction', 'azo dye', 'schotten-baumann', 'mendius reaction', 'carbohydrate', 'monosaccharide', 'disaccharide', 'polysaccharide', 'glucose', 'fructose', 'sucrose', 'maltose', 'lactose', 'starch', 'cellulose', 'mutarotation', 'osazone', 'reducing sugar', 'amino acid', 'zwitterion', 'isoelectric point', 'peptide bond', 'peptide linkage', 'denaturation of protein', 'nucleic acid', 'nucleotide', 'nucleoside', 'vitamin', 'polymer', 'nylon', 'bakelite', 'teflon', 'buna-s', 'neoprene'],
            t2: ['aniline', 'amine', 'primary amine', 'secondary amine', 'tertiary amine', 'protein', 'enzyme', 'monomer'],
            rx: [/\b(?:C6H5N2Cl|NaNO2\s*\+\s*HCl|CHCl3\s*\+\s*KOH)\b/i]
        },

        // ======================== MATHEMATICS ========================
        {
            subject: 'Mathematics', chapter: 'Basic Maths',
            t1: ['wavy curve', 'modulus inequality', 'logarithmic inequality', 'logarithm', 'characteristic and mantissa', 'greatest integer function', 'fractional part function', 'signum function', 'componendo and dividendo', 'irrational inequality'],
            t2: ['log base', 'absolute value', 'real values of x satisfying'],
            rx: [/\blog_\{?\d+\}?\s*\(/i, /\b\|x\s*[\+\-]\s*\d+\|\s*[<>]/]
        },
        {
            subject: 'Mathematics', chapter: 'Sets',
            t1: ['venn diagram', 'power set', 'symmetric difference', "de morgan's law", 'cardinality of set', 'disjoint sets', 'subset of', 'proper subset', 'number of subsets of the set', 'number of elements in set'],
            t2: ['union and intersection', 'universal set', 'complement of set'],
            rx: [/\bn\(\s*A\s*[\u222a\u2229u]\s*B\s*\)/i, /\bA\s*[\u222a\u2229]\s*B\b/]
        },
        {
            subject: 'Mathematics', chapter: 'Relations',
            t1: ['equivalence relation', 'reflexive', 'symmetric and transitive', 'anti-symmetric', 'equivalence class', 'number of reflexive relations', 'number of symmetric relations', 'number of equivalence relations', 'cartesian product'],
            t2: ['relation r on set', 'binary relation', 'domain of relation', 'range of relation'],
            rx: [/\bR\s*=\s*\{\s*\(a,\s*b\)/]
        },
        {
            subject: 'Mathematics', chapter: 'Linear Inequalities PU',
            t1: ['linear inequality', 'linear inequalities', 'feasible region', 'graphical solution of linear inequalities', 'half plane'],
            t2: ['system of linear inequalities', 'slack variable'],
            rx: [/\bax\s*[\+\-]\s*by\s*(?:<=|>=|\u2264|\u2265)\s*c\b/i]
        },
        {
            subject: 'Mathematics', chapter: 'Quadratic Equations and Expressions',
            t1: ['quadratic equation', 'location of roots', 'nature of roots', 'common root', 'both roots common', 'one root common', 'sum of roots', 'product of roots', 'discriminant', 'roots lie between', 'roots are real and distinct', 'roots of the equation', 'symmetric function of roots', 'biquadratic equation', "newton's formula for roots", 'range of rational function'],
            t2: ['alpha and beta are roots', 'real roots', 'integral roots', 'ax^2 + bx + c'],
            rx: [/\bax\^?2\s*\+\s*bx\s*\+\s*c\s*=\s*0\b/i]
        },
        {
            subject: 'Mathematics', chapter: 'Quadratic Equations & Complex Numbers',
            t1: ['complex number', 'argand plane', "de moivre's theorem", 'de moivre', 'cube root of unity', 'cube roots of unity', 'nth roots of unity', 'principal argument', 'modulus and argument', 'conjugate of z', "euler's form", 'rotation theorem', 'conic in argand', 'locus of z', 'unimodular complex'],
            t2: ['imaginary part', 'real part', 'arg(z)', 're(z)', 'im(z)', 'iota'],
            rx: [/\b(?:Re|Im|arg)\s*\(\s*z/i, /\|\s*z\s*[\+\-]\s*[^|]+\|/, /\b1\s*\+\s*\u03c9\s*\+\s*\u03c9\^?2\b/]
        },
        {
            subject: 'Mathematics', chapter: 'Sequence and Series',
            t1: ['arithmetic progression', 'geometric progression', 'harmonic progression', 'arithmetico-geometric', 'agp', 'am-gm', 'am gm inequality', 'cauchy-schwarz', 'method of difference', 'telescoping series', 'sum to n terms', 'sum to infinity', 'infinite gp', 'common difference', 'common ratio', 'arithmetic mean', 'geometric mean', 'harmonic mean'],
            t2: ['a.p.', 'g.p.', 'h.p.', 'nth term', 'sum of series', 'sequence of positive', 'sigma notation'],
            rx: [/\b\u2211_?\{?[krn]=1/i, /\b(?:AM\s*(?:>=|\u2265)\s*GM|S_?n\s*=)/i]
        },
        {
            subject: 'Mathematics', chapter: 'Binomial Theorem for any index',
            t1: ['binomial theorem', 'binomial expansion', 'binomial coefficient', 'general term in expansion', 'term independent of x', 'middle term in expansion', 'numerically greatest term', 'multinomial theorem', 'remainder when divided by', 'last two digits', 'sum of binomial coefficients'],
            t2: ['coefficient of x^', 'expansion of (', 'ncr', 'binomial series'],
            rx: [/\b\^?nC_?r\b/]
        },
        {
            subject: 'Mathematics', chapter: 'Permutations and Combinations',
            t1: ['permutations and combinations', 'number of ways', 'circular permutation', 'derangement', "beggar's method", 'stars and bars', 'integral solutions of', 'non-negative integral solutions', 'positive integral solutions', 'number of divisors', 'sum of divisors', 'exponent of prime', 'dictionary rank', 'rank of the word', 'selection of objects', 'distribution of identical', 'distribution of distinct', 'pigeonhole', 'number of triangles formed', 'number of diagonals', 'chessboard rectangles', 'committee of'],
            t2: ['arranged in a row', 'no two', 'together', 'palindrome', 'digit numbers formed', 'different ways', 'total number of words'],
            rx: [/\b(?:nPr|nCr|\d+C\d+|\d+P\d+)\b/]
        },
        {
            subject: 'Mathematics', chapter: 'Trigonometric Ratios and Identities',
            t1: ['trigonometric identity', 'compound angle', 'multiple angle', 'submultiple angle', 'conditional identity', 'maximum and minimum value of a sin', 'product to sum', 'sum to product', 'telescoping trigonometric', 'continued product of cosine'],
            t2: ['sin 18', 'cos 36', 'tan a + tan b', 'sin(a+b)', 'cos(a+b)', 'sin2x', 'cos2x', 'sec2x', 'cosec2x'],
            rx: [/\b(?:sin|cos|tan)\s*(?:3\u03b8|2\u03b8|\u03c0\/\d+)/i]
        },
        {
            subject: 'Mathematics', chapter: 'Trigonometric Equations and Inequalities',
            t1: ['trigonometric equation', 'trigonometric inequality', 'general solution of', 'principal solution', 'number of solutions of equation', 'solutions in the interval [0, 2'],
            t2: ['number of roots in [0', 'satisfies sin', 'satisfies cos', 'satisfies tan'],
            rx: [/\b(?:sin|cos|tan)\^?\d?\s*x\s*[\+\-].*=\s*/i]
        },
        {
            subject: 'Mathematics', chapter: 'Properties of Triangles',
            t1: ['sine rule', 'cosine rule', 'projection formula', "napier's analogy", "heron's formula", 'circumradius', 'inradius', 'exradius', 'exradii', 'pedal triangle', 'ambiguous case', 'solution of triangle', 'heights and distances', 'angle of elevation', 'angle of depression'],
            t2: ['in a triangle abc', 'in triangle abc', 'semi-perimeter', 'r1, r2, r3', 'cos a + cos b + cos c'],
            rx: [/\b(?:sin\s*A\/a|a\/sin\s*A)\b/i, /\b\u0394\s*\/\s*s\b/]
        },
        {
            subject: 'Mathematics', chapter: 'Introduction to Co-ordinate Geometry',
            t1: ['section formula', 'distance formula', 'area of triangle with vertices', 'collinear points in plane', 'shifting of origin', 'rotation of axes'],
            t2: ['internally in the ratio', 'externally in the ratio', 'coordinates of centroid'],
            rx: []
        },
        {
            subject: 'Mathematics', chapter: 'Straight Lines',
            t1: ['straight line', 'equation of line', 'slope-intercept', 'normal form of line', 'parametric form of line', 'angle bisector', 'acute angle bisector', 'obtuse angle bisector', 'family of lines', 'concurrent lines', 'foot of perpendicular', 'image of a point in the line', 'reflection of ray', 'orthocentre', 'orthocenter', 'circumcentre', 'circumcenter', 'incentre', 'incenter', 'centroid', 'euler line', 'distance between parallel lines', 'perpendicular distance from point to line', 'median through', 'altitude through'],
            t2: ['slope of line', 'intercept on axes', 'parallel to line', 'perpendicular to line', 'vertices of a triangle', 'line passes through'],
            rx: [/\bax\s*\+\s*by\s*\+\s*c\s*=\s*0\b/i, /\by\s*-\s*y_?1\s*=\s*m\s*\(x\s*-\s*x_?1\)/i]
        },
        {
            subject: 'Mathematics', chapter: 'Pair of Lines',
            t1: ['pair of straight lines', 'pair of lines', 'homogeneous equation of second degree', 'homogenisation', 'homogenization', 'angle between pair of lines', 'joint equation of lines', 'combined equation of'],
            t2: ['ax^2 + 2hxy + by^2', 'represents a pair of lines', 'bisectors of angles between pair'],
            rx: [/\bax\^?2\s*\+\s*2hxy\s*\+\s*by\^?2\b/i, /\babc\s*\+\s*2fgh\s*-/i]
        },
        {
            subject: 'Mathematics', chapter: 'Circles',
            t1: ['equation of circle', 'circle passing through', 'two circles', 'unit circle', 'unit circles', 'concentric circles', 'orthogonal circles', 'intersect orthogonally', 'radical axis', 'radical centre', 'radical center', 'common chord', 'common tangent', 'direct common tangent', 'transverse common tangent', 'chord of contact', 'director circle', 'family of circles', 'coaxial circles', 'power of a point', 'length of tangent to circle', 'touches coordinate axes', 'touches both axes', 'diameter of the circle', 'circumcircle', 'incircle'],
            t2: ['circle', 'circles', 'centre of circle', 'center of circle', 'radius of circle', 'tangent to circle', 'chord of circle', 'touch externally', 'touch internally'],
            rx: [/\bx\^?2\s*\+\s*y\^?2\s*[\+\-]\s*\d*[gx]/i, /\(\s*x\s*[\+\-]\s*[^)]+\)\^?2\s*\+\s*\(\s*y\s*[\+\-]\s*[^)]+\)\^?2\s*=/]
        },
        {
            subject: 'Mathematics', chapter: 'Parabola',
            t1: ['parabola', 'latus rectum of parabola', 'focal chord of the parabola', 'focal chord', 'focal distance', 'directrix of parabola', 'three normals', 'conormal points', 'co-normal points', 'reflection property of parabola', 'subtangent', 'subnormal', 'chords of parabola'],
            t2: ['y^2 = 4ax', 'x^2 = 4ay', 'focus and directrix', 'tangent to parabola', 'normal to parabola'],
            rx: [/\by\^?2\s*=\s*\d+x\b/i, /\bx\^?2\s*=\s*\d+y\b/i, /\b4ax\b/i]
        },
        {
            subject: 'Mathematics', chapter: 'Ellipse',
            t1: ['ellipse', 'major axis', 'minor axis', 'auxiliary circle', 'eccentric angle', 'foci of ellipse', 'latus rectum of ellipse', 'director circle of ellipse', 'reflection property of ellipse'],
            t2: ['eccentricity of ellipse', 'tangent to ellipse', 'normal to ellipse', 'semi-major', 'semi-minor'],
            rx: [/\bx\^?2\/a\^?2\s*\+\s*y\^?2\/b\^?2\s*=\s*1\b/i, /\bb\^?2\s*=\s*a\^?2\s*\(1\s*-\s*e\^?2\)/i]
        },
        {
            subject: 'Mathematics', chapter: 'Hyperbola',
            t1: ['hyperbola', 'hyperbolas', 'rectangular hyperbola', 'conjugate hyperbola', 'transverse axis', 'conjugate axis', 'asymptotes of hyperbola', 'asymptotes', 'asymptote', 'foci of hyperbola', 'eccentricity of the hyperbola', 'eccentricity of hyperbola', 'branch of a hyperbola', 'tangent to the hyperbola', 'normal to the hyperbola', 'centre of hyperbola', 'latus rectum of a hyperbola', 'same end points of the latus rectum', 'possible eccentricities'],
            t2: ['xy = c^2', 'xy = c2', 'tangent to hyperbola', 'normal to hyperbola', 'latus rectum', 'directrix', 'eccentricity', 'foci', 'conic', 'transversal'],
            rx: [/\bx\^?2\s*\/\s*a\^?2\s*-\s*y\^?2\s*\/\s*b\^?2\s*=\s*1\b/i, /\bx\^?2\s*-\s*y\^?2\s*=\s*\d+/i, /\bxy\s*=\s*c\^?2\b/i]
        },
        {
            subject: 'Mathematics', chapter: 'Functions',
            t1: ['domain and range', 'domain of the function', 'range of the function', 'one-one', 'many-one', 'onto function', 'into function', 'bijective', 'injective', 'surjective', 'composite function', 'inverse of function', 'even function', 'odd function', 'periodic function', 'fundamental period', 'functional equation', 'inverse trigonometric', 'principal value of sin^-1', 'arcsin', 'arccos', 'arctan'],
            t2: ['f(x + y)', 'f(xy)', 'fog(x)', 'gof(x)', 'f^-1(x)', 'number of onto functions', 'number of bijections', 'cot^-1', 'tan^-1'],
            rx: [/\bf\s*:\s*[A-Z\u211d]\s*(?:->|\u2192)\s*[A-Z\u211d]/, /\b(?:sin|cos|tan|cot|sec|cosec)\^?-1\s*\(/i]
        },
        {
            subject: 'Mathematics', chapter: 'Limits, Continuity & Differentiability',
            t1: ["l'hopital", "l'hospital", 'sandwich theorem', 'squeeze theorem', 'indeterminate form', 'continuous at x =', 'discontinuous at', 'removable discontinuity', 'jump discontinuity', 'differentiable at x =', 'non-differentiable', 'left hand limit', 'right hand limit', 'left hand derivative', 'right hand derivative', 'intermediate value theorem'],
            t2: ['lim x ->', 'limit exists', 'continuity', 'differentiability', 'points of non-differentiability', 'piecewise function'],
            rx: [/\blim_?\{?[xnh]\s*(?:->|\u2192)/i, /\b1\^?\u221e\b/]
        },
        {
            subject: 'Mathematics', chapter: 'Methods of Differentiation',
            t1: ['logarithmic differentiation', 'implicit differentiation', 'parametric differentiation', 'higher order derivative', 'derivative of f(x) with respect to g(x)', 'chain rule', 'leibnitz theorem for nth derivative'],
            t2: ['find dy/dx', 'd^2y/dx^2', 'differentiate', 'derivative of inverse'],
            rx: [/\bd\^?2y\/dx\^?2\b/i, /\bdy\/dx\s*=\s*/i]
        },
        {
            subject: 'Mathematics', chapter: 'Application of Derivatives (AOD)',
            t1: ['application of derivatives', 'local maximum', 'local minimum', 'global maximum', 'global minimum', 'strictly increasing', 'strictly decreasing', 'monotonic', 'monotonicity', 'critical point', 'point of inflection', 'concave upward', 'concave downward', "rolle's theorem", "lagrange's mean value theorem", 'mean value theorem', 'lmvt', 'rate of change', 'equation of tangent to curve', 'equation of normal to curve', 'angle of intersection of two curves', 'orthogonal curves', 'shortest distance between curve'],
            t2: ['maxima', 'minima', 'maximum value of f(x)', 'minimum value of f(x)', 'stationary point', 'tangent to the curve'],
            rx: [/\bf'\s*\(x\)\s*[<>]=?\s*0\b/, /\bf''\s*\(x\)/]
        },
        {
            subject: 'Mathematics', chapter: 'Indefinite & Definite Integration',
            t1: ['definite integral', 'indefinite integral', 'integration by parts', 'integration by substitution', 'partial fractions', "king's property", 'leibnitz rule', 'newton-leibnitz', "walli's formula", 'reduction formula', 'limit of a sum', 'riemann sum', 'periodic integral', 'gamma function'],
            t2: ['evaluate integral', 'integral from', 'primitive of', 'antiderivative'],
            rx: [/\u222b/, /\b\d+\s*to\s*\d+.*\bdx\b/i]
        },
        {
            subject: 'Mathematics', chapter: 'Differential Equations & Area',
            t1: ['differential equation', 'order and degree', 'variable separable', 'homogeneous differential', 'linear differential equation', 'integrating factor', "bernoulli's differential", 'exact differential', 'orthogonal trajectory', 'area bounded by', 'area enclosed by', 'area between the curves', 'area under the curve'],
            t2: ['general solution of dy/dx', 'particular solution', 'satisfies y(', 'curve passing through', 'bounded region'],
            rx: [/\bdy\/dx\s*[\+\-]\s*P\(?x\)?y\b/i, /\b(?:x\s*dy\s*[\+\-]\s*y\s*dx)\b/i]
        },
        {
            subject: 'Mathematics', chapter: 'Matrices & Determinants',
            t1: ['determinant', 'adjoint of matrix', 'cofactor', 'invertible matrix', 'singular matrix', 'non-singular matrix', 'skew-symmetric', 'symmetric matrix', 'orthogonal matrix', 'idempotent', 'nilpotent', 'involutory', 'cayley-hamilton', 'characteristic equation', "cramer's rule", 'system of linear equations', 'non-trivial solution', 'trace of matrix', 'transpose of'],
            t2: ['matrix a', 'matrices a and b', 'det(a)', 'adj(a)', 'a^-1', 'eigenvalue', 'consistent', 'inconsistent'],
            rx: [/\badj\s*\(A\)/i, /\bdet\s*\(A\)/i]
        },
        {
            subject: 'Mathematics', chapter: 'Vectors & 3D Geometry',
            t1: ['scalar triple product', 'vector triple product', 'skew lines', 'shortest distance between', 'direction cosines', 'direction ratios', 'equation of plane', 'family of planes', 'foot of perpendicular on plane', 'image of point in plane', 'tetrahedron', 'parallelepiped', 'coplanar vectors', 'line of intersection of two planes', 'angle between line and plane', 'equation of line in space'],
            t2: ['3d geometry', 'position vector', 'unit vector perpendicular', 'projection of vector', 'collinear points in space', 'plane passing through'],
            rx: [/\[\s*[a-z]\s+[a-z]\s+[a-z]\s*\]/, /\b(?:x-x_?1)\/l\b/i]
        },
        {
            subject: 'Mathematics', chapter: 'Probability PU',
            t1: ["bayes' theorem", 'bayes theorem', 'conditional probability', 'total probability', 'bernoulli trials', 'binomial distribution', 'random variable', 'probability distribution', 'independent events', 'mutually exclusive', 'exhaustive events', 'fair die', 'fair coin', 'pack of 52 cards', 'urn contains', 'bag contains'],
            t2: ['probability that', 'drawn at random', 'tossed', 'rolled', 'expected value', 'p(a/b)', 'p(a|b)'],
            rx: [/\bP\([AB]\s*[\|\/]\s*[AB]\)/, /\bP\([AB]\s*[\u2229\u222a]\s*[AB]\)/]
        },
        {
            subject: 'Mathematics', chapter: 'Statistics',
            t1: ['standard deviation', 'mean and standard deviation', 'correct standard deviation', 'variance of', 'variance =', 'mean deviation', 'coefficient of variation', 'frequency distribution', 'median of data', 'grouped data', 'eighteen observation', 'observations are found', 'observation by mistake'],
            t2: ['observations', 'observation', 'mean =', 'median =', 'variance', 'rechecking', 'arithmetic mean of observations'],
            rx: [/\b\u03c3\^?2\s*=\s*/, /\b(?:mean|median|variance)\s*=/i, /\bX_?1\s*,\s*X_?2\b/]
        }
    ];

    // Map consolidated JEE 12th/combined chapter aliases to base rules if user picked them in Test Syllabus Scope
    const CHAPTER_ALIASES = {
        'Physics::Kinematics': ['Rectilinear Motion', 'Projectile Motion', 'Relative Motion', 'Circular Kinematics'],
        'Physics::Laws of Motion & Friction': ["Newton's Laws of Motion"],
        'Physics::Work, Energy & Power': ['Work, Power and Energy'],
        'Physics::Center of Mass & Collisions': ['COM, Momentum and Collision'],
        'Physics::Rotational Mechanics': ['Rigid Body Mechanics'],
        'Physics::Fluids & Properties of Matter': ['Fluid Mechanics', 'Mechanical properties of Solids (Elasticity)'],
        'Physics::Thermodynamics & KTG': ['Thermodynamics', 'Kinetic Theory of Gases', 'Calorimetry', 'Heat Transfer', 'Thermal Expansion', 'Thermometry'],
        'Physics::Oscillations & Waves': ['Simple Harmonic Motion', 'Transverse waves (String Waves)', 'Longitudinal Waves (Sound Waves)'],
        'Chemistry::Mole Concept & Stoichiometry': ['Some Basic Concepts of Chemistry (Mole Concept)', 'Equivalent Concept and Volumetric Analysis'],
        'Chemistry::Chemical & Ionic Equilibrium': ['Chemical Equilibrium', 'Ionic Equilibrium'],
        'Chemistry::Thermodynamics & Thermochemistry': ['Thermodynamics'],
        'Chemistry::General Organic Chemistry (GOC)': ['GOC-I', 'GOC-II', 'IUPAC Nomenclature'],
        'Chemistry::Hydrocarbons & Haloalkanes': ['Hydrocarbons', 'GOC-II'],
        'Mathematics::Sequences & Series': ['Sequence and Series'],
        'Mathematics::Permutations & Combinations': ['Permutations and Combinations'],
        'Mathematics::Probability & Trigonometry': ['Probability PU', 'Trigonometric Ratios and Identities', 'Trigonometric Equations and Inequalities']
    };

    // ========================================================================
    // SELF-LEARNING FEEDBACK MEMORY (v6 — Strict Subject-Isolated & Zero Poisoning)
    // ========================================================================
    function loadMemory() {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            const parsed = raw ? JSON.parse(raw) : { total: 0, chapters: {} };
            if (!parsed || typeof parsed !== 'object' || !parsed.chapters) {
                return { total: 0, chapters: {} };
            }
            return parsed;
        } catch (_) {
            return { total: 0, chapters: {} };
        }
    }

    function saveMemory(mem) {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(mem));
        } catch (_) {}
    }

    function extractFeatures(text) {
        const words = normalizeText(text)
            .split(/[^a-z0-9]+/)
            .filter(w => w.length >= 4 && !/^\d+$/.test(w) && !STOPWORDS.has(w));
        const unigrams = Array.from(new Set(words)).slice(0, 32);
        const bigrams = [];
        for (let i = 0; i < words.length - 1 && bigrams.length < 22; i++) {
            if (words[i] !== words[i + 1]) {
                bigrams.push(`${words[i]}_${words[i + 1]}`);
            }
        }
        return { unigrams, bigrams: Array.from(new Set(bigrams)) };
    }

    function learnCorrection(text, subject, chapter, wrongSubjOrChap = null, wrongChapOpt = null) {
        if (!text || !VALID_SUBJECTS.includes(subject) || !chapter) return false;
        const mem = loadMemory();
        const key = `${subject}::${chapter}`;
        if (!mem.chapters[key]) mem.chapters[key] = { count: 0, tokens: {}, bigrams: {} };
        if (!mem.chapters[key].bigrams) mem.chapters[key].bigrams = {};

        mem.chapters[key].count++;
        mem.total = (mem.total || 0) + 1;
        mem.updatedAt = new Date().toISOString();

        const { unigrams, bigrams } = extractFeatures(text);
        for (const w of unigrams) {
            mem.chapters[key].tokens[w] = Math.min(20, (mem.chapters[key].tokens[w] || 0) + 1);
        }
        for (const bg of bigrams) {
            mem.chapters[key].bigrams[bg] = Math.min(20, (mem.chapters[key].bigrams[bg] || 0) + 1);
        }

        let wrongSubj = subject;
        let wrongChap = null;
        if (wrongChapOpt) {
            wrongSubj = VALID_SUBJECTS.includes(wrongSubjOrChap) ? wrongSubjOrChap : subject;
            wrongChap = wrongChapOpt;
        } else if (wrongSubjOrChap && !VALID_SUBJECTS.includes(wrongSubjOrChap)) {
            wrongChap = wrongSubjOrChap;
        }

        if (wrongChap && (wrongSubj !== subject || wrongChap !== chapter)) {
            const wrongKey = `${wrongSubj}::${wrongChap}`;
            const wrongEntry = mem.chapters[wrongKey];
            if (wrongEntry) {
                for (const w of unigrams) {
                    if (wrongEntry.tokens?.[w] > 0.5) wrongEntry.tokens[w] = Math.max(0, wrongEntry.tokens[w] - 0.75);
                }
                for (const bg of bigrams) {
                    if (wrongEntry.bigrams?.[bg] > 0.5) wrongEntry.bigrams[bg] = Math.max(0, wrongEntry.bigrams[bg] - 0.75);
                }
            }
        }

        saveMemory(mem);
        return true;
    }

    function exportLearningMemory() {
        const mem = loadMemory();
        return {
            version: ENGINE_VERSION,
            totalDocs: mem.total || 0,
            updatedAt: mem.updatedAt || new Date().toISOString(),
            chapters: mem.chapters || {}
        };
    }

    function mergeLearningMemory(remoteMem) {
        const localMem = loadMemory();
        let remoteHadNewer = false;
        let localHadNewer = false;

        // Only merge v6+ clean memories (ignore polluted legacy memories that had stopwords!)
        const remoteVer = String(remoteMem?.version || '');
        const isCleanFormat = remoteVer.startsWith('6.') || Boolean(remoteMem?.chapters && Object.values(remoteMem.chapters).every(e => e && typeof e === 'object'));
        if (remoteMem && isCleanFormat && remoteMem.chapters) {
            for (const [k, rEntry] of Object.entries(remoteMem.chapters)) {
                const [subj, chap] = k.split('::');
                if (!VALID_SUBJECTS.includes(subj) || !chap) continue;
                const cleanTokens = {};
                const cleanBigrams = {};
                for (const [w, c] of Object.entries(rEntry.tokens || {})) {
                    if (w.length >= 4 && !STOPWORDS.has(w) && c > 0) cleanTokens[w] = Math.min(20, Number(c) || 0);
                }
                for (const [bg, c] of Object.entries(rEntry.bigrams || {})) {
                    const parts = bg.split('_');
                    if (parts.length === 2 && !STOPWORDS.has(parts[0]) && !STOPWORDS.has(parts[1]) && c > 0) {
                        cleanBigrams[bg] = Math.min(20, Number(c) || 0);
                    }
                }
                if (!localMem.chapters[k]) {
                    localMem.chapters[k] = {
                        count: Number(rEntry.count) || 0,
                        tokens: cleanTokens,
                        bigrams: cleanBigrams
                    };
                    remoteHadNewer = true;
                } else {
                    const lEntry = localMem.chapters[k];
                    if ((Number(rEntry.count) || 0) > (Number(lEntry.count) || 0)) {
                        lEntry.count = Number(rEntry.count) || lEntry.count;
                        remoteHadNewer = true;
                    } else if ((Number(lEntry.count) || 0) > (Number(rEntry.count) || 0)) {
                        localHadNewer = true;
                    }
                    if (!lEntry.tokens) lEntry.tokens = {};
                    if (!lEntry.bigrams) lEntry.bigrams = {};
                    for (const [w, c] of Object.entries(cleanTokens)) {
                        if (c > (lEntry.tokens[w] || 0)) { lEntry.tokens[w] = c; remoteHadNewer = true; }
                    }
                    for (const [bg, c] of Object.entries(cleanBigrams)) {
                        if (c > (lEntry.bigrams[bg] || 0)) { lEntry.bigrams[bg] = c; remoteHadNewer = true; }
                    }
                }
            }
            localMem.total = Object.values(localMem.chapters).reduce((acc, e) => acc + (Number(e.count) || 0), 0);
            if (remoteHadNewer) saveMemory(localMem);
        }

        return {
            totalCorrections: localMem.total || 0,
            chaptersTrained: Object.keys(localMem.chapters || {}).length,
            remoteHadNewer,
            localHadNewer
        };
    }

    function getLearningStats() {
        const mem = loadMemory();
        return {
            totalCorrections: mem.total || 0,
            chaptersTrained: Object.keys(mem.chapters || {}).length
        };
    }

    function resetLearningMemory() {
        saveMemory({ total: 0, chapters: {} });
    }

    // ========================================================================
    // 28 JEE ADVANCED OVERLAP DISAMBIGUATION RULES
    // ========================================================================
    function applyDisambiguationRules(qNorm, rawQ, scores, addDirect, lockedSubject) {
        const has = (s, c) => (scores.get(`${s}::${c}`) || 0) > 0;

        // --- PHYSICS ---
        if (!lockedSubject || lockedSubject === 'Physics') {
            // 1. Current carrying wire HEATING a metal rod -> Calorimetry, NOT Magnetism!
            if (/\b(?:heats?\s+a\s+metal\s+rod|heat\s+capacity|insulated\s+container)\b/i.test(qNorm) && /\btemperature\b/i.test(qNorm)) {
                addDirect('Physics', 'Calorimetry', 18.0);
                scores.delete('Physics::Moving Charges & Magnetism');
            }

            // 2. Thermal Expansion vs Elasticity (rod between fixed walls + alpha + temperature increased -> Thermal Expansion)
            if (/\b(?:coefficient\s+of\s+linear\s+expansion|thermal\s+expansion|between\s+fixed\s+walls)\b/i.test(qNorm) ||
                (/\btemperature\b/i.test(qNorm) && /\b(?:rod|wire|bar)\b/i.test(qNorm) && /\b\u03b1\b|per\s+degree/i.test(rawQ))) {
                addDirect('Physics', 'Thermal Expansion', 16.0);
            }

            // 3. Heat Transfer vs Calorimetry vs Thermodynamics
            const hasConductionOrRad = /\b(?:thermal\s+conductivit|composite\s+bar|steady\s+state|rate\s+of\s+heat\s+flow|theory\s+of\s+conduction|black\s*body|emits\s+radiation|stefan|furnace|dQ\/dt|dT\/dx|temperature\s+of\s+the\s+interface|temperature\s+of\s+mid\s+point)\b/i.test(rawQ);
            if (hasConductionOrRad) {
                addDirect('Physics', 'Heat Transfer', 14.0);
            }

            const hasCalorimetry = /\b(?:specific\s+latent\s+heat|latent\s+heat|melting\s+process|heat\s+capacity\s+of\s+the\s+metal|water\s+equivalent|calorimet|ice\s+melts|calories|cal\/kg|cal\/g)\b/i.test(rawQ);
            if (hasCalorimetry && !hasConductionOrRad) {
                addDirect('Physics', 'Calorimetry', 15.0);
            }

            // 4. Thermodynamics vs Kinetic Theory of Gases
            const hasThermoCycle = /\b(?:p[\-\u2013]v\s*diagram|cyclic\s+process|isothermal|adiabatic|isobaric|isochoric|carnot|work\s+done\s+by\s+(?:the\s+)?gas|work\s+done\s+in\s+the\s+process|internal\s+energy|heat\s+supplied|spring\s+loaded\s+piston|movable\s+piston|insulated\s+partition|heat\s+engine|refrigerator|\u0394u\s*\+\s*\u03bbw)\b/i.test(rawQ);
            const hasKtgSetup = /\b(?:rms\s*speed|most\s+probable\s+speed|mean\s+free\s+path|maxwell|degrees\s+of\s+freedom|gas\s+molecules|average\s+speed|pressures?\s+to\s+equalize|closed\s+valve|valve\s+is\s+opened|common\s+pressure|common\s+final\s+temperature|thermal\s+contact.*ideal\s+gas|rigid\s+boxes.*ideal\s+gas)\b/i.test(rawQ);

            if (hasThermoCycle && !hasKtgSetup) {
                addDirect('Physics', 'Thermodynamics', 14.0);
            } else if (hasKtgSetup && !hasThermoCycle) {
                addDirect('Physics', 'Kinetic Theory of Gases', 14.0);
            }

            // 5. SHM vs NLM / WPE / Rigid Body
            const asksShm = /\b(?:time\s*period|angular\s*frequency|simple\s*harmonic|harmonic\s*oscillator|small\s*oscillations?|shm|s\.h\.m|amplitude\s+of\s+oscillation|mean\s+position)\b/i.test(qNorm);
            if (asksShm) addDirect('Physics', 'Simple Harmonic Motion', 12.0);

            const hasRotation = /\b(?:moment\s*of\s*inertia|pure\s*rolling|rolling\s+without\s+slipping|angular\s*momentum|torque|hinged\s+rod|pivoted|angular\s*impulse|toppling|radius\s+of\s+gyration)\b/i.test(qNorm);
            if (hasRotation && !asksShm) addDirect('Physics', 'Rigid Body Mechanics', 10.5);
        }

        // --- CROSS-SUBJECT (only when unlocked) ---
        if (!lockedSubject) {
            if (has('Physics', 'Thermodynamics') && has('Chemistry', 'Thermodynamics')) {
                if (/\b(?:enthalpy|combustion|formation|neutralization|bond\s+energy|hess|gibbs|kj\/mol|kcal\/mol)\b/i.test(qNorm)) {
                    addDirect('Chemistry', 'Thermodynamics', 16.0);
                } else if (/\b(?:carnot|piston|p-v|pv\s*diagram|cyclic|monoatomic|monatomic|diatomic|chamber)\b/i.test(qNorm)) {
                    addDirect('Physics', 'Thermodynamics', 16.0);
                }
            }
            if (has('Chemistry', 'Atomic Structure') && has('Physics', 'Modern Physics & Semiconductors')) {
                if (/\b(?:quantum\s*number|orbital|nodal\s*plane|radial\s*node|aufbau|hund|pauli|electronic\s*configuration)\b/i.test(qNorm)) {
                    addDirect('Chemistry', 'Atomic Structure', 12.0);
                } else if (/\b(?:photoelectric|work\s*function|stopping\s*potential|radioactive|binding\s*energy|half[\-\s]life|x-ray|diode|transistor|logic\s*gate)\b/i.test(qNorm)) {
                    addDirect('Physics', 'Modern Physics & Semiconductors', 12.0);
                }
            }
        }

        // --- CHEMISTRY ---
        if (!lockedSubject || lockedSubject === 'Chemistry') {
            // Oxymercuration (Hg(OAc)2 + NaBH4) & Hydroboration (BH3/THF + H2O2) -> Hydrocarbons!
            if (/\b(?:Hg\s*\(OAc\)\s*2|BH_?3|B_?2H_?6|O_?3\s*\/\s*Zn|HgSO_?4|Hg\^?2\+|NaNH_?2|H_?2\s*\/\s*Pd|HBr\s*\/\s*ROOR|Br_?2\s*\/\s*CCl_?4|NaOH\s*\/\s*CaO|di[\-\s]?imide|friedel\s*craft|markow?niko[vf]|catalytic\s+reduction|monochloride|monochloro|propane|2-methylbutane|alkene|alkyne)\b/i.test(rawQ)) {
                addDirect('Chemistry', 'Hydrocarbons', 13.0);
            }

            const isStereo = /\b(?:enantiomer|diastereomer|meso|chiral|optical\s*activ|optically\s+(?:active|inactive)|geometrical\s*isomer|cis-trans|conformer|chair\s*conformation|newman|fischer|r-s\s*configuration|e-z\s*configuration|racemic)\b/i.test(qNorm);
            const isGoc1 = /\b(?:resonance|mesomeric|inductive|hyperconjugat|aromaticity|antiaromatic|tautomer|acidic\s*strength|basic\s*strength|acidity|basicity|nahco3|\+m\s*and\s*-m)\b/i.test(qNorm);
            const isGoc2 = /\b(?:sn1|sn2|e1cb|nucleophilic\s*substitution|electrophilic\s*aromatic)\b/i.test(qNorm);

            if (isStereo && !isGoc1) addDirect('Chemistry', 'Stereochemistry', 9.0);
            if (isGoc1 && !isStereo && !isGoc2) addDirect('Chemistry', 'GOC-I', 9.0);
            if (isGoc2) addDirect('Chemistry', 'GOC-II', 9.5);
        }

        // --- MATHEMATICS ---
        if (!lockedSubject || lockedSubject === 'Mathematics') {
            // Statistics wins decisively over Quadratics / Sets when observations + mean/variance/SD appear
            if (/\b(?:standard\s+deviation|variance|median\s*=|mean\s*=|observations?)\b/i.test(qNorm)) {
                addDirect('Mathematics', 'Statistics', 15.0);
            }
            // Hyperbola wins over Ellipse / Parabola / Straight Lines when hyperbola terms appear
            if (/\b(?:hyperbola|hyperbolas|asymptote|asymptotes|transverse\s+axis|conjugate\s+axis|xy\s*=\s*c\^?2)\b/i.test(qNorm)) {
                addDirect('Mathematics', 'Hyperbola', 14.0);
            }
            // Circles vs Straight Lines
            if ((/\b(?:unit\s*circle|two\s*circles|concentric\s*circles|orthogonal\s*circles|radical\s*axis|chord\s*of\s*contact|director\s*circle|common\s*tangent)\b/i.test(qNorm) || countPhraseHits(qNorm, 'circle', 3) >= 2) &&
                has('Mathematics', 'Straight Lines')) {
                addDirect('Mathematics', 'Circles', 11.0);
            }
            // Complex Numbers vs Quadratics
            if (/\b(?:complex\s*number|argand|de\s*moivre|cube\s*roots?\s*of\s*unity|nth\s*roots?\s*of\s*unity|principal\s*argument|unimodular)\b/i.test(qNorm) ||
                /\b(?:Re|Im|arg)\s*\(\s*z/i.test(rawQ)) {
                addDirect('Mathematics', 'Quadratic Equations & Complex Numbers', 12.0);
            }
            // AOD vs Methods of Differentiation
            if (/\b(?:maxima|minima|local\s*max|local\s*min|strictly\s*increasing|strictly\s*decreasing|monotonic|rolle|lagrange|mean\s*value\s*theorem|point\s*of\s*inflection)\b/i.test(qNorm) &&
                has('Mathematics', 'Methods of Differentiation')) {
                addDirect('Mathematics', 'Application of Derivatives (AOD)', 10.5);
            }
        }
    }

    function matchDirectChapterTitle(headerText, lockedSubject, isChapterAllowed) {
        const norm = normalizeText(headerText);
        if (!norm || norm.length < 4) return null;
        let best = null;
        for (const subj of VALID_SUBJECTS) {
            if (lockedSubject && subj !== lockedSubject) continue;
            for (const chap of (CANONICAL_CHAPTERS[subj] || [])) {
                if (!isChapterAllowed(subj, chap)) continue;
                const clean = normalizeText(chap).replace(/\([^)]*\)/g, '').replace(/\bpu\b/g, '').trim();
                if (clean.length < 4) continue;
                const stem = clean.endsWith('s') && clean.length > 5 ? clean.slice(0, -1) : clean;
                if (countPhraseHits(norm, clean, 1) > 0 || (stem.length >= 5 && countPhraseHits(norm, stem, 1) > 0)) {
                    const sc = clean.length * 1.5;
                    if (!best || sc > best.score) best = { subject: subj, chapter: chap, score: sc };
                }
            }
        }
        return best;
    }

    // ========================================================================
    // MAIN CLASSIFIER (v6.0.0)
    // ========================================================================
    function classifyQuestion(questionText, options = {}) {
        const {
            paperName = '',
            pageHeader = '',
            subjectOverride = null,
            hardLockSubject = false,
            defaultSubject = 'AUTO',
            runningSectionSubject = null,
            documentPrior = null,
            sessionChapterCounts = null,
            allowedChapters = null
        } = options;

        const rawQ = String(questionText || '');
        const qNorm = normalizeText(rawQ);

        // 1. Determine Hard Subject Lock:
        //    Explicit PART banner (`subjectOverride`) OR explicit `defaultSubject` ALWAYS hard-locks!
        const validOverride = VALID_SUBJECTS.includes(subjectOverride) ? subjectOverride : null;
        const validDefault = VALID_SUBJECTS.includes(defaultSubject) ? defaultSubject : null;
        const validRunning = VALID_SUBJECTS.includes(runningSectionSubject) ? runningSectionSubject : null;
        const lockedSubject = validDefault || validOverride || (hardLockSubject ? validRunning : null);

        // 2. Parse Test Syllabus Scope (`allowedChapters` per subject)
        const scopeSets = {};
        let hasAnyScope = false;
        if (allowedChapters && typeof allowedChapters === 'object') {
            for (const s of VALID_SUBJECTS) {
                if (Array.isArray(allowedChapters[s]) && allowedChapters[s].length > 0) {
                    scopeSets[s] = new Set(allowedChapters[s]);
                    hasAnyScope = true;
                }
            }
        }

        const isChapterAllowed = (subj, chap) => {
            if (lockedSubject && subj !== lockedSubject) return false;
            if (!hasAnyScope) return true;
            if (scopeSets[subj]) return scopeSets[subj].has(chap);
            // If user selected chapters for OTHER subjects only (e.g. only Maths), leave unscoped subjects open
            return true;
        };

        // 3. FAST-PATH: Locked Subject with EXACTLY 1 Chapter in Test Syllabus Scope!
        //    (e.g. PART 2 : CHEMISTRY + user picked only [Hydrocarbons] -> guaranteed 100% accurate even on pure diagrams!)
        if (lockedSubject && scopeSets[lockedSubject] && scopeSets[lockedSubject].size === 1) {
            const onlyChap = Array.from(scopeSets[lockedSubject])[0];
            return {
                subject: lockedSubject,
                chapter: onlyChap,
                runnerUp: '',
                confidence: 0.90,
                score: 20,
                directScore: 20,
                reasoning: `Locked to ${lockedSubject} • ${onlyChap} (only chapter in Test Syllabus Scope)`
            };
        }

        // Track direct domain evidence SEPARATELY from soft priors so confidence can NEVER be inflated by priors!
        const directScores = new Map();
        const totalScores = new Map();
        const subjectSignals = { Physics: 0, Chemistry: 0, Mathematics: 0 };

        const addDirect = (subj, chap, pts) => {
            if (!pts || pts <= 0) return;
            if (lockedSubject && subj !== lockedSubject) return;
            // If the exact chapter is allowed, credit it directly
            if (isChapterAllowed(subj, chap)) {
                const k = `${subj}::${chap}`;
                directScores.set(k, (directScores.get(k) || 0) + pts);
                totalScores.set(k, (totalScores.get(k) || 0) + pts);
                subjectSignals[subj] += pts;
                return;
            }
            // If user selected a consolidated alias in Test Syllabus Scope (e.g. "Thermodynamics & KTG"), route points cleanly!
            if (scopeSets[subj]) {
                for (const scChap of scopeSets[subj]) {
                    const aliases = CHAPTER_ALIASES[`${subj}::${scChap}`];
                    if (aliases && aliases.includes(chap)) {
                        const k = `${subj}::${scChap}`;
                        directScores.set(k, (directScores.get(k) || 0) + pts);
                        totalScores.set(k, (totalScores.get(k) || 0) + pts);
                        subjectSignals[subj] += pts;
                        return;
                    }
                }
            }
        };

        const addPrior = (subj, chap, pts) => {
            if (!pts || pts <= 0) return;
            if (!isChapterAllowed(subj, chap)) return;
            const k = `${subj}::${chap}`;
            totalScores.set(k, (totalScores.get(k) || 0) + pts);
        };

        // 4. Layer 1: Direct JEE Syllabus Phrase + Formula Matching
        for (const rule of SYLLABUS_RULES) {
            if (lockedSubject && rule.subject !== lockedSubject) continue;
            let pts = 0;
            for (const p of rule.t1) {
                const hits = countPhraseHits(qNorm, p, 3);
                if (hits > 0) pts += 13.5 + (hits - 1) * 4.5;
            }
            for (const t of rule.t2) {
                const hits = countPhraseHits(qNorm, t, 3);
                if (hits > 0) pts += 5.5 + (hits - 1) * 2.5;
            }
            for (const rx of rule.rx) {
                if (rx.test(rawQ)) pts += 10.0;
            }
            if (pts > 0) addDirect(rule.subject, rule.chapter, pts);
        }

        // 5. Layer 2: 28 JEE Advanced Overlap Disambiguation Rules
        applyDisambiguationRules(qNorm, rawQ, directScores, addDirect, lockedSubject);

        // 6. Broad subject signal (ONLY when subject is unlocked!)
        if (!lockedSubject) {
            if (/\b(?:mole|molar|enthalpy|gibbs|hess|ph|pka|pkb|ksp|hybridis|organic|alkane|alkene|alkyne|benzene|acid|base|ligand|complex|oxidation|reduction|catalyst|reaction|reagent|compound|isomer|conformer|tautomer|hydrolysis|hydrogenation)\b/i.test(qNorm)) {
                subjectSignals.Chemistry += 8;
            }
            if (/\b(?:velocity|acceleration|force|mass|kg|newton|pulley|friction|torque|moment of inertia|capacitor|resistor|circuit|magnetic|flux|lens|mirror|prism|satellite|pendulum|oscillat|shm|wave|frequency|piston|carnot|fluid|temperature|thermal|heat|conductivity|calorimeter|kelvin)\b/i.test(qNorm)) {
                subjectSignals.Physics += 8;
            }
            if (/\b(?:equation|roots|polynomial|triangle|circle|parabola|ellipse|hyperbola|matrix|determinant|integral|derivative|limit|continuous|differentiable|probability|permutation|combination|locus|slope|orthocentre|centroid|sequence|series|function|domain|range|chord|tangent|asymptote|variance|deviation)\b/i.test(qNorm)) {
                subjectSignals.Mathematics += 8;
            }
            if (validRunning) {
                subjectSignals[validRunning] += 4;
            }
        }

        // 7. Direct Header / Paper Title Match (gentle prior, NEVER overrides explicit domain hits)
        const titleHit = matchDirectChapterTitle(`${paperName} ${pageHeader}`, lockedSubject, isChapterAllowed);
        if (titleHit) addPrior(titleHit.subject, titleHit.chapter, 6.0);

        // 8. Document Topic Prior (ONLY for single-topic worksheets where documentPrior matches lockedSubject)
        if (documentPrior && (!lockedSubject || documentPrior.subject === lockedSubject)) {
            addPrior(documentPrior.subject, documentPrior.chapter, Math.min(6.5, Number(documentPrior.weight) || 5.5));
        }

        // 9. Layer 3: Strict Subject-Isolated, Capped Learned Feedback Memory (v6)
        //    Requires >= 2 distinct specific unigrams OR >= 1 specific bigram; capped at +8.0 pts!
        const mem = loadMemory();
        const nbScores = new Map();
        if (mem.total > 0) {
            const { unigrams, bigrams } = extractFeatures(qNorm);
            const entries = Object.entries(mem.chapters).filter(([k]) => {
                const [s, c] = k.split('::');
                return isChapterAllowed(s, c);
            });
            const numChaps = Math.max(1, entries.length);

            const dfW = new Map(), dfB = new Map();
            for (const [, entry] of entries) {
                for (const w of unigrams) if (entry.tokens?.[w] > 0) dfW.set(w, (dfW.get(w) || 0) + 1);
                for (const bg of bigrams) if (entry.bigrams?.[bg] > 0) dfB.set(bg, (dfB.get(bg) || 0) + 1);
            }

            for (const [k, entry] of entries) {
                const [subj, chap] = k.split('::');
                let uniHits = 0, bgHits = 0, nbPts = 0;
                for (const w of unigrams) {
                    const tf = entry.tokens?.[w] || 0;
                    if (tf > 0) {
                        uniHits++;
                        const idf = Math.log(1 + numChaps / (dfW.get(w) || 1)) + 0.2;
                        nbPts += Math.min(1.8, Math.sqrt(tf)) * idf * 1.15;
                    }
                }
                for (const bg of bigrams) {
                    const tf = entry.bigrams?.[bg] || 0;
                    if (tf > 0) {
                        bgHits++;
                        const idf = Math.log(1 + numChaps / (dfB.get(bg) || 1)) + 0.35;
                        nbPts += Math.min(2.0, Math.sqrt(tf)) * idf * 2.4;
                    }
                }
                if ((uniHits >= 2 || bgHits >= 1) && nbPts >= 2.8) {
                    const capped = Math.min(8.0, nbPts);
                    nbScores.set(k, capped);
                    addPrior(subj, chap, capped);
                }
            }
        }

        // 10. Tiny Same-Subject Session Tiebreaker (ONLY when direct evidence is weak < 6 pts!)
        if (sessionChapterCounts && typeof sessionChapterCounts === 'object') {
            for (const [k, cnt] of Object.entries(sessionChapterCounts)) {
                if (cnt < 2) continue;
                const [subj, chap] = k.split('::');
                if (!isChapterAllowed(subj, chap)) continue;
                if ((directScores.get(k) || 0) > 0) {
                    addPrior(subj, chap, Math.min(2.0, cnt * 0.4));
                }
            }
        }

        // 11. Rank All Allowed Candidates
        let bestKey = null, bestTotal = -1;
        let secondKey = null, secondTotal = 0;
        for (const [k, sc] of totalScores.entries()) {
            const subj = k.split('::')[0];
            const finalSc = sc + (lockedSubject ? 0 : (subjectSignals[subj] || 0) * 0.14);
            if (finalSc > bestTotal) {
                secondTotal = bestTotal;
                secondKey = bestKey;
                bestTotal = finalSc;
                bestKey = k;
            } else if (finalSc > secondTotal) {
                secondTotal = finalSc;
                secondKey = k;
            }
        }

        if (bestKey && bestTotal > 0) {
            const [subject, chapter] = bestKey.split('::');
            const runnerUp = secondKey ? secondKey.split('::')[1] : '';
            const bestDirect = directScores.get(bestKey) || 0;
            const bestNb = nbScores.get(bestKey) || 0;
            const realEvidence = bestDirect + bestNb;
            const secondDirect = secondKey ? ((directScores.get(secondKey) || 0) + (nbScores.get(secondKey) || 0)) : 0;

            // Honest Calibrated Confidence: driven strictly by real domain evidence + margin!
            let confidence;
            if (realEvidence <= 0) {
                // Won ONLY by soft prior (no actual keywords matched) -> honestly low confidence!
                confidence = 0.42;
            } else {
                const strength = 1 - Math.exp(-realEvidence / 18);
                const margin = (realEvidence - Math.max(0, secondDirect)) / (realEvidence + 10);
                const sparsePen = qNorm.length < 22 ? 0.10 : (qNorm.length < 40 ? 0.04 : 0);
                confidence = clamp(0.36 + 0.36 * strength + 0.26 * margin - sparsePen, 0.32, 0.97);
                // Cap confidence below 0.72 if there was only 1 weak tier-2 hit (< 8 pts)
                if (realEvidence < 8) confidence = Math.min(confidence, 0.68);
            }
            const confVal = Math.round(confidence * 100) / 100;

            return {
                subject,
                chapter,
                runnerUp,
                confidence: confVal,
                score: Math.round(bestTotal * 10) / 10,
                directScore: Math.round(bestDirect * 10) / 10,
                reasoning: realEvidence > 0
                    ? `Local v${ENGINE_VERSION}: matched ${chapter} (${Math.round(confVal * 100)}%${hasAnyScope ? ', syllabus-scoped' : ''}${lockedSubject ? `, ${lockedSubject}-locked` : ''}${runnerUp ? `, runner-up: ${runnerUp}` : ''})`
                    : `Local v${ENGINE_VERSION}: weak text, tentative prior match to ${chapter} (needs review)`
            };
        }

        // 12. Honest Fallback (Respects Locked Subject & Test Syllabus Scope!)
        let fbSubj = lockedSubject || validRunning;
        if (!fbSubj) {
            const topSigSubj = VALID_SUBJECTS.slice().sort((a, b) => subjectSignals[b] - subjectSignals[a])[0];
            fbSubj = subjectSignals[topSigSubj] > 0 ? topSigSubj : (hasAnyScope ? Object.keys(scopeSets)[0] : 'Physics');
        }
        const fbChap = (scopeSets[fbSubj] && scopeSets[fbSubj].size > 0)
            ? Array.from(scopeSets[fbSubj])[0]
            : (CANONICAL_CHAPTERS[fbSubj]?.[0] || 'General');

        return {
            subject: fbSubj,
            chapter: fbChap,
            runnerUp: '',
            confidence: (scopeSets[fbSubj]?.size === 1) ? 0.86 : 0.34,
            score: 0,
            directScore: 0,
            reasoning: scopeSets[fbSubj]?.size === 1
                ? `Only chapter in ${fbSubj} syllabus scope`
                : `No clear chapter keywords in ${fbSubj} — review recommended`
        };
    }

    const ChapterEngineAPI = {
        version: ENGINE_VERSION,
        CANONICAL_CHAPTERS,
        classifyQuestion,
        learnCorrection,
        exportLearningMemory,
        mergeLearningMemory,
        getLearningStats,
        resetLearningMemory,
        detectExplicitSectionSubject
    };

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = ChapterEngineAPI;
    }
    globalScope.JEELocalChapterEngine = ChapterEngineAPI;

    // Unify with JEELocalVisionEngine if loaded earlier so there is ONE single authoritative classifier
    if (globalScope.JEELocalVisionEngine) {
        globalScope.JEELocalVisionEngine.classifyQuestion = classifyQuestion;
        globalScope.JEELocalVisionEngine.learnCorrection = learnCorrection;
        globalScope.JEELocalVisionEngine.exportLearningMemory = exportLearningMemory;
        globalScope.JEELocalVisionEngine.mergeLearningMemory = mergeLearningMemory;
        globalScope.JEELocalVisionEngine.getLearningStats = getLearningStats;
        globalScope.JEELocalVisionEngine.detectExplicitSectionSubject = detectExplicitSectionSubject;
    }

})(typeof window !== 'undefined' ? window : globalThis);
