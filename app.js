/**
 * ============================================================================
 * Material 3 Expressive Question Vault — Core Application Logic (app.js)
 * Version: 9.5.0 (Segregated Architecture + M3E Power Suite)
 * ============================================================================
 * - Borders & Cross-Page Stitching: local-vision-engine.js (v3.0) +
 *   optional local-ai-borders.js (Native Termux llama-server / Ollama)
 * - Chapter Classification: 100% Local Engine (78 JEE chapters + per-subject
 *   coherence + Naive Bayes self-learning from manual corrections)
 * - Answer Keys & 1-Line Hints: Gemini 3.8 Flash / 3.5 Flash-Lite (user API)
 * ============================================================================
 */
if (typeof pdfjsLib !== 'undefined' && pdfjsLib.GlobalWorkerOptions) {
    pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
}

// ===========================================================================
// v8.0 CORE #1: STRICT HTML ESCAPER, XSS SANITIZER & SUBJECT TINT HELPER (#15)
// ===========================================================================
function escapeHtml(raw) {
    return String(raw ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function escapeJsAttr(raw) {
    return escapeHtml(String(raw ?? '').replace(/\\/g, '\\\\').replace(/'/g, "\\'"));
}

function sanitizeRenderedHtml(dirtyHtml) {
    const str = String(dirtyHtml ?? '');
    if (typeof window.DOMPurify !== 'undefined' && typeof window.DOMPurify.sanitize === 'function') {
        return window.DOMPurify.sanitize(str, {
            USE_PROFILES: { html: true, svg: true, mathMl: true },
            ADD_ATTR: ['style', 'class', 'aria-hidden', 'xmlns', 'encoding', 'viewBox', 'd', 'width', 'height', 'preserveAspectRatio'],
            FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form', 'input', 'textarea', 'button', 'link', 'meta', 'style'],
            FORBID_ATTR: ['onerror', 'onload', 'onclick', 'onmouseover', 'onfocus', 'onblur', 'javascript']
        });
    }
    return str
        .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
        .replace(/<(?:iframe|object|embed|form|style|link|meta)[^>]*>/gi, '')
        .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
        .replace(/javascript:/gi, '');
}

function getSubjectBadgeClass(subject) {
    if (subject === 'Physics') return 'm3-subj-physics';
    if (subject === 'Chemistry') return 'm3-subj-chemistry';
    if (subject === 'Mathematics') return 'm3-subj-maths';
    return 'm3-primary-pill';
}

function hasValidAnswerKey(rec) {
    const ans = String(rec?.answerKey || '').trim();
    return Boolean(ans && ans.toLowerCase() !== 'not solved yet');
}

function hasValidHint(rec) {
    return String(rec?.hint || '').trim().length >= 5;
}

function isProtectedAnswerKey(rec) {
    if (!hasValidAnswerKey(rec)) return false;
    const src = String(rec?.answerKeySource || '').toUpperCase();
    // Protect explicitly tagged PDF/BULK/MANUAL keys AND any existing key without a GEMINI source tag!
    return src !== 'GEMINI';
}

function getVaultAnswerUnitStats() {
    let total = 0, withAnswer = 0, withHint = 0, missingAnswer = 0, missingHintOnly = 0;
    for (const q of state.questions) {
        const units = isStemQuestion(q) ? q.subQuestions : [q];
        for (const rec of units) {
            total++;
            const hasAns = hasValidAnswerKey(rec);
            const hasH = hasValidHint(rec);
            if (hasAns) withAnswer++;
            else missingAnswer++;
            if (hasH) withHint++;
            if (hasAns && !hasH) missingHintOnly++;
        }
    }
    return { total, withAnswer, withHint, missingAnswer, missingHintOnly };
}

function sanitizeMistakeNoteNoKey(rawNote) {
    const s = String(rawNote || '').trim();
    if (!s) return '';
    return s
        .replace(/\s*(?:\||•)\s*Key\s*:\s*[^•|\n]*/gi, '')
        .replace(/\s*•\s*/g, ' • ')
        .replace(/^\s*(?:\||•)\s*|\s*(?:\||•)\s*$/g, '')
        .replace(/\s{2,}/g, ' ')
        .trim();
}

// ===========================================================================
// v8.9 QUESTION STEMS & PACKED SUBQUESTIONS HELPERS
// ===========================================================================
function isStemQuestion(q) {
    return Boolean(q && Array.isArray(q.subQuestions) && q.subQuestions.length > 0);
}

function normalizeSubQuestions(list) {
    if (!Array.isArray(list) || list.length === 0) return [];
    return list.map((sq, idx) => ({
        id: sq.id || `sub_${Date.now().toString(36)}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
        questionNumber: String(sq.questionNumber || `${idx + 1}`),
        imageDataUrl: sq.imageDataUrl || '',
        aspectRatio: Number(sq.aspectRatio) || 0.42,
        ocrText: sq.ocrText || '',
        firstLineSnippet: sq.firstLineSnippet || '',
        lastLineSnippet: sq.lastLineSnippet || '',
        answerKey: sq.answerKey || '',
        answerKeySource: sq.answerKeySource || '',
        hint: sq.hint || '',
        mistakeNote: sanitizeMistakeNoteNoKey(sq.mistakeNote || ''),
        noteTag: sq.noteTag || '',
        solved: Boolean(sq.solved),
        starred: Boolean(sq.starred),
        timeSpent: Number(sq.timeSpent) || 0,
        reattemptTime: Number(sq.reattemptTime) || 0,
        eliminatedOptions: Array.isArray(sq.eliminatedOptions) ? sq.eliminatedOptions : [],
        whiteboardData: sq.whiteboardData || null
    }));
}

function getActiveSubQuestion(q, subIdx) {
    if (!isStemQuestion(q)) return null;
    if (typeof subIdx !== 'number' || subIdx < 0 || subIdx >= q.subQuestions.length) return null;
    return q.subQuestions[subIdx];
}

function getActiveSubOrParent(q, subIdx) {
    return getActiveSubQuestion(q, subIdx) || q;
}

function getPopupSpoilerKey(q, subIdx = state.popupSubIdx) {
    const sq = getActiveSubQuestion(q, subIdx);
    return sq ? `${q.id}::${sq.id}` : `${q.id}`;
}

function formatStemRangeLabel(parentQ) {
    if (!isStemQuestion(parentQ)) return String(parentQ?.questionNumber || '');
    const nums = parentQ.subQuestions
        .map(sq => String(sq.questionNumber || '').trim())
        .filter(Boolean);
    if (nums.length >= 2) return `${nums[0]}–${nums[nums.length - 1]}`;
    if (nums.length === 1) return nums[0];
    return String(parentQ.questionNumber || 'Stem');
}

function syncStemAggregateStatus(parentQ) {
    if (!isStemQuestion(parentQ)) return;
    parentQ.solved = parentQ.subQuestions.every(sq => Boolean(sq.solved));
    parentQ.starred = parentQ.subQuestions.some(sq => Boolean(sq.starred));
    parentQ.timeSpent = parentQ.subQuestions.reduce((acc, sq) => acc + (Number(sq.timeSpent) || 0), 0);
    parentQ.questionNumber = formatStemRangeLabel(parentQ);
}

function packQuestionsIntoStem(stemQ, childQs) {
    const existingSubs = isStemQuestion(stemQ) ? normalizeSubQuestions(stemQ.subQuestions) : [];
    const newSubs = [];
    for (const c of childQs) {
        if (!c || c.id === stemQ.id) continue;
        if (isStemQuestion(c)) {
            newSubs.push(...normalizeSubQuestions(c.subQuestions));
        } else {
            newSubs.push({
                id: `sub_${c.uid || generateQuestionUid()}`,
                questionNumber: String(c.questionNumber || `${existingSubs.length + newSubs.length + 1}`),
                imageDataUrl: c.imageDataUrl,
                aspectRatio: Number(c.aspectRatio) || 0.42,
                ocrText: c.ocrText || '',
                firstLineSnippet: c.firstLineSnippet || '',
                lastLineSnippet: c.lastLineSnippet || '',
                answerKey: c.answerKey || '',
                answerKeySource: c.answerKeySource || '',
                hint: c.hint || '',
                mistakeNote: sanitizeMistakeNoteNoKey(c.mistakeNote || ''),
                noteTag: c.noteTag || '',
                solved: Boolean(c.solved),
                starred: Boolean(c.starred),
                timeSpent: Number(c.timeSpent) || 0,
                reattemptTime: Number(c.reattemptTime) || 0,
                eliminatedOptions: Array.isArray(c.eliminatedOptions) ? [...c.eliminatedOptions] : [],
                whiteboardData: c.whiteboardData || null
            });
        }
    }
    stemQ.subQuestions = [...existingSubs, ...newSubs];
    syncStemAggregateStatus(stemQ);
    return stemQ;
}

function unpackStemIntoQuestions(stemQ) {
    if (!isStemQuestion(stemQ)) return [stemQ];
    const subs = stemQ.subQuestions;
    const baseOrder = Number(stemQ.paperOrder) || 0;
    const parentClean = {
        ...stemQ,
        questionNumber: `Stem (${formatStemRangeLabel(stemQ)})`,
        subQuestions: []
    };
    const unpackedSubs = subs.map((sq, idx) => ({
        id: generateUniqueId(),
        uid: generateQuestionUid(),
        questionNumber: String(sq.questionNumber || `${idx + 1}`),
        section: stemQ.section || '',
        paperOrder: baseOrder ? baseOrder + (idx + 1) * 0.01 : 0,
        subject: stemQ.subject,
        chapter: stemQ.chapter,
        paperName: stemQ.paperName,
        page: stemQ.page || 1,
        imageDataUrl: sq.imageDataUrl,
        aspectRatio: Number(sq.aspectRatio) || 0.42,
        ocrText: sq.ocrText || '',
        firstLineSnippet: sq.firstLineSnippet || '',
        lastLineSnippet: sq.lastLineSnippet || '',
        hint: sq.hint || '',
        answerKey: sq.answerKey || '',
        answerKeySource: sq.answerKeySource || '',
        whiteboardData: sq.whiteboardData || null,
        timeSpent: Number(sq.timeSpent) || 0,
        reattemptTime: Number(sq.reattemptTime) || 0,
        noteTag: sq.noteTag || '',
        mistakeNote: sanitizeMistakeNoteNoKey(sq.mistakeNote || ''),
        eliminatedOptions: Array.isArray(sq.eliminatedOptions) ? [...sq.eliminatedOptions] : [],
        solved: Boolean(sq.solved),
        starred: Boolean(sq.starred),
        isStitched: false,
        subQuestions: [],
        createdAt: (Number(stemQ.createdAt) || Date.now()) + idx + 1
    }));
    return [parentClean, ...unpackedSubs];
}

// Auto-detect & pack JEE Question Stems / Paragraphs / Comprehensions right after PDF extraction
// Uses 1) Deterministic `stemGroupId` from local-vision-engine.js v5.0 StemGroupLinker,
//      2) Explicit `isStemBlock` + Q-range metadata, and 3) OCR fallback for scanned PDFs!
function autoPackQuestionStemsInBatch(batchQuestions, opts = {}) {
    if (!Array.isArray(batchQuestions) || batchQuestions.length < 2) return { list: batchQuestions, packedCount: 0 };

    const STEM_HEADER_RX = /(?:^|\b)(?:question\s*stem|paragraph\s*(?:for|type|no\.?|#|-|–|:|\"|'|“|[IVX\dA-Z]\b)|linked\s*comprehension|comprehension(?:\s*(?:for|no\.?|#|-|–|:|\(|[IVX\dA-Z]\b))?|common\s*(?:data|content|information|paragraph|passage)(?:\s*(?:for|questions?))?|passage\s*(?:for|no\.?|#|-|–|:|\(|[IVX\dA-Z]\b)|direction[s]?\s*(?:for\b|\(\s*q)|read\s+the\s+following\s+(?:passage|paragraph|comprehension|data|information|stem))/i;
    const RANGE_RX = /(?:question(?:\s*nos?\.?|s)?|q\.?\s*nos?\.?|q\.?)\s*(\d{1,3})(?:\s*,\s*(?:q\.?\s*)?(\d{1,3}))*\s*(?:to|\-|–|—|&|and|,)\s*(?:q\.?\s*)?(\d{1,3})/i;
    const BARE_RANGE_RX = /\(\s*(\d{1,3})\s*(?:to|\-|–|—|&|and)\s*(\d{1,3})\s*\)/i;
    const FOLLOWUP_REF_RX = /\b(?:above\s+(?:passage|paragraph|data|information|experiment|process|system|reaction|circuit|figure|table|stem)|previous\s+question|in\s+this\s+(?:process|case|experiment|system|reaction|arrangement)|for\s+the\s+above)\b/i;

    const parseQInt = (qNumStr) => {
        const m = String(qNumStr || '').match(/(\d+)/);
        return m ? parseInt(m[1], 10) : NaN;
    };

    const looksLikeStandaloneStem = (blk) => {
        if (!blk) return false;
        if (blk.isStemBlock) return true;
        const txt = `${blk.firstLineSnippet || ''} ${blk.ocrText || ''}`.trim();
        const lead = txt.slice(0, 240);
        const hasOptions = /(?:\([A-D]\)|\b[A-D]\)\s)/.test(txt);
        return STEM_HEADER_RX.test(lead) && !hasOptions;
    };

    const reclassifyPackedStem = (cur, children) => {
        const chapEng = window.JEELocalVisionEngine || window.JEELocalChapterEngine;
        const combinedFullText = cleanQuestionTextOnly(
            `${cur.ocrText || ''} ${children.map(c => c.ocrText || '').join(' ')}`
        );
        if (chapEng && typeof chapEng.classifyQuestion === 'function' && combinedFullText.length >= 20) {
            const validSubj = ['Physics', 'Chemistry', 'Mathematics'].includes(cur.subject) ? cur.subject : null;
            const stemSubjLock = cur._subjectOverride || (opts.defaultSubject && opts.defaultSubject !== 'AUTO' ? opts.defaultSubject : validSubj);
            const reClass = chapEng.classifyQuestion(combinedFullText, {
                paperName: cur.paperName || opts.paperName || '',
                subjectOverride: stemSubjLock,
                hardLockSubject: Boolean(stemSubjLock),
                defaultSubject: opts.defaultSubject || 'AUTO',
                documentPrior: cur._reviewMeta?.subjectPrior || null,
                allowedChapters: cur._reviewMeta?.allowedChapters || opts.allowedChapters || null
            });
            if (reClass && reClass.chapter) {
                cur.subject = reClass.subject;
                cur.chapter = reClass.chapter;
                if (cur._reviewMeta) {
                    cur._reviewMeta.confidence = Math.max(cur._reviewMeta.confidence || 0, reClass.confidence || 0.78);
                    cur._reviewMeta.needsReview = cur._reviewMeta.confidence < 0.75;
                    cur._reviewMeta.chapterReasoning = reClass.reasoning || cur._reviewMeta.chapterReasoning;
                }
            }
        }
        const subNums = cur.subQuestions.map(sq => `Q.${sq.questionNumber}`).join(', ');
        if (cur._reviewMeta) {
            cur._reviewMeta.borderNote = `Auto-packed Question Stem + ${cur.subQuestions.length} Subquestions (${subNums})`;
        }
    };

    const out = [];
    const consumedIds = new Set();
    let packedCount = 0;

    for (let i = 0; i < batchQuestions.length; i++) {
        const cur = batchQuestions[i];
        if (!cur || consumedIds.has(cur.id)) continue;

        // PRIORITY 1: Deterministic `stemGroupId` pre-linked by local-vision-engine.js v5.0 StemGroupLinker!
        if (cur.isStemBlock && cur.stemGroupId) {
            const linkedChildren = [];
            for (let j = i + 1; j < batchQuestions.length; j++) {
                const cand = batchQuestions[j];
                if (cand && !consumedIds.has(cand.id) && cand.stemGroupId === cur.stemGroupId && !cand.isStemBlock) {
                    linkedChildren.push(cand);
                }
            }
            if (linkedChildren.length >= 1) {
                packQuestionsIntoStem(cur, linkedChildren);
                linkedChildren.forEach(c => consumedIds.add(c.id));
                reclassifyPackedStem(cur, linkedChildren);
                out.push(cur);
                packedCount++;
                continue;
            }
        }

        // PRIORITY 2: Range / Header Heuristic Fallback (for scanned PDFs or manual crops)
        if (looksLikeStandaloneStem(cur) && i + 1 < batchQuestions.length) {
            const txt = `${cur.stemTitle || ''} ${cur.firstLineSnippet || ''} ${cur.ocrText || ''}`.trim();
            let fromQ = Number.isFinite(Number(cur.stemFromQ)) && Number(cur.stemFromQ) > 0 ? Number(cur.stemFromQ) : null;
            let toQ = Number.isFinite(Number(cur.stemToQ)) && Number(cur.stemToQ) > 0 ? Number(cur.stemToQ) : null;
            let expectedFollowups = Number(cur.stemExpectedCount) || 0;

            if ((!fromQ || !toQ) && expectedFollowups === 0) {
                const rm = txt.slice(0, 280).match(RANGE_RX) || txt.slice(0, 280).match(BARE_RANGE_RX);
                if (rm) {
                    const n1 = parseInt(rm[1], 10);
                    const n2 = parseInt(rm[rm.length - 1], 10);
                    if (Number.isFinite(n1) && Number.isFinite(n2) && n2 >= n1 && (n2 - n1 + 1) <= 6) {
                        fromQ = n1;
                        toQ = n2;
                        expectedFollowups = n2 - n1 + 1;
                    }
                }
            }
            if (expectedFollowups === 0 && fromQ && toQ && toQ >= fromQ) {
                expectedFollowups = toQ - fromQ + 1;
            }
            const hasExplicitRange = Boolean(fromQ && toQ && expectedFollowups > 0);
            const maxCap = expectedFollowups > 0 ? expectedFollowups : 3;

            const children = [];
            for (let j = i + 1; j < batchQuestions.length && children.length < maxCap; j++) {
                const cand = batchQuestions[j];
                if (!cand || consumedIds.has(cand.id)) continue;
                if (looksLikeStandaloneStem(cand)) break;
                const candNum = parseQInt(cand.questionNumber);
                const matchesExactRange = hasExplicitRange && Number.isFinite(candNum) && candNum >= fromQ && candNum <= toQ;

                if (!matchesExactRange) {
                    if (hasExplicitRange && Number.isFinite(candNum) && candNum > toQ && children.length >= 1) break;
                    if (cand.subject && cur.subject && cand.subject !== cur.subject && children.length >= 1) break;
                    if (cand.section && cur.section && cand.section !== cur.section && children.length >= 1) break;
                    if (expectedFollowups === 0 && children.length >= 2) {
                        const candTxt = `${cand.firstLineSnippet || ''} ${cand.ocrText || ''}`;
                        if (!FOLLOWUP_REF_RX.test(candTxt)) break;
                    }
                }
                children.push(cand);
            }

            if (children.length >= 2 || (cur.isStemBlock && children.length >= 1)) {
                packQuestionsIntoStem(cur, children);
                children.forEach(c => consumedIds.add(c.id));
                reclassifyPackedStem(cur, children);
                out.push(cur);
                packedCount++;
                continue;
            }
        }
        out.push(cur);
    }
    return { list: out, packedCount };
}

// ===========================================================================
// v8.0 CORE #4: LOCAL INDEXEDDB CACHE (INSTANT STARTUP & OFFLINE RESILIENCE)
// ===========================================================================
const VaultIDBCache = (() => {
    const DB_NAME = 'JEEQuestionVaultCacheV1';
    const STORE_NAME = 'vault';
    let dbPromise = null;

    const openDb = () => {
        if (dbPromise) return dbPromise;
        dbPromise = new Promise((resolve, reject) => {
            if (typeof indexedDB === 'undefined') return reject(new Error('IndexedDB unavailable'));
            const req = indexedDB.open(DB_NAME, 1);
            req.onupgradeneeded = () => {
                const db = req.result;
                if (!db.objectStoreNames.contains(STORE_NAME)) {
                    db.createObjectStore(STORE_NAME);
                }
            };
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error || new Error('IDB open error'));
        });
        return dbPromise;
    };

    return {
        async load() {
            try {
                const db = await openDb();
                return await new Promise((resolve) => {
                    const tx = db.transaction(STORE_NAME, 'readonly');
                    const store = tx.objectStore(STORE_NAME);
                    const qReq = store.get('questions');
                    const mReq = store.get('meta');
                    let questions = null, meta = null;
                    qReq.onsuccess = () => { questions = qReq.result || null; };
                    mReq.onsuccess = () => { meta = mReq.result || null; };
                    tx.oncomplete = () => resolve({ questions, meta });
                    tx.onerror = () => resolve({ questions: null, meta: null });
                });
            } catch (_) {
                return { questions: null, meta: null };
            }
        },
        async save(questions, meta = {}) {
            try {
                const db = await openDb();
                return await new Promise((resolve) => {
                    const tx = db.transaction(STORE_NAME, 'readwrite');
                    const store = tx.objectStore(STORE_NAME);
                    store.put(questions, 'questions');
                    store.put({
                        ...meta,
                        savedAt: new Date().toISOString(),
                        count: Array.isArray(questions) ? questions.length : 0
                    }, 'meta');
                    tx.oncomplete = () => resolve(true);
                    tx.onerror = () => resolve(false);
                });
            } catch (_) {
                return false;
            }
        }
    };
})();

let idbSaveTimer = null;
function scheduleLocalCacheSave(immediate = false) {
    clearTimeout(idbSaveTimer);
    const run = async () => {
        const ok = await VaultIDBCache.save(state.questions, {
            lastKnownCloudUpdatedAt: state.lastKnownCloudUpdatedAt || null
        });
        const el = document.getElementById('idbCacheStatusInfo');
        if (el && ok) {
            el.textContent = `Offline IndexedDB Cache: ${state.questions.length} questions saved (${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})`;
        }
    };
    if (immediate) run();
    else idbSaveTimer = setTimeout(run, 320);
}

// ===========================================================================
// v8.0 CORE #10: SECTION-AWARE PAPER RECONSTRUCTION & ANSWER KEY PARSER
// ===========================================================================
function inferQuestionTypeFromRecord(q) {
    if (q?.questionType && ['NUMERICAL', 'SINGLE', 'MULTI'].includes(q.questionType)) return q.questionType;
    const ans = String(q?.answerKey || '').trim().toUpperCase();
    if (ans && ans !== 'NOT SOLVED YET') {
        const optOnly = ans.replace(/[\(\)\[\]\s,;]/g, '');
        if (/^[A-D]{2,4}$/.test(optOnly)) return 'MULTI';
        if (/^[A-D]$/.test(optOnly)) return 'SINGLE';
        if (/^-?\d+(?:\.\d+)?(?:\s*(?:TO|[-–—\/])\s*-?\d+(?:\.\d+)?)?$/i.test(ans.replace(/[\(\)]/g, ''))) return 'NUMERICAL';
    }
    const ocr = String(q?.ocrText || '') + ' ' + String(q?.firstLineSnippet || '') + ' ' + String(q?.lastLineSnippet || '');
    const optHits = (ocr.match(/(?:\([A-D]\)|\b[A-D]\)\s)/g) || []).length;
    if (optHits >= 2 || /which of the following|list-i|column-i|choose the correct/i.test(ocr)) {
        return /statement\s*\(s\)|is\s*\(are\)|one or more/i.test(ocr) ? 'MULTI' : 'MCQ';
    }
    return 'NUMERICAL';
}

function classifyAnswerStringType(ansRaw) {
    const s = String(ansRaw || '').trim().toUpperCase().replace(/^[\(\[]+|[\)\]]+$/g, '').trim();
    if (!s) return 'UNKNOWN';
    if (/^(?:BONUS|MTA|DROPPED|ALL)$/i.test(s)) return 'OTHER';
    const compact = s.replace(/[\s,;]+/g, '');
    if (/^[A-D]{2,4}$/.test(compact)) return 'MULTI';
    if (/^[A-D]$/.test(compact)) return 'SINGLE';
    if (/^-?\d+(?:\.\d+)?(?:\s*(?:TO|[-–—\/]|OR)\s*-?\d+(?:\.\d+)?)?$/i.test(s)) return 'NUMERICAL';
    return 'OTHER';
}

function normalizeDisplayAnswer(ansRaw) {
    const s = String(ansRaw || '').trim().replace(/^[\(\[]+|[\)\]]+$/g, '').trim();
    const upper = s.toUpperCase();
    const compact = upper.replace(/[\s,;]+/g, '');
    if (/^[A-D]{2,4}$/.test(compact)) {
        return Array.from(new Set(compact.split(''))).sort().join(', ');
    }
    if (/^[A-D]$/.test(compact)) return compact;
    const rangeM = s.match(/^(-?\d+(?:\.\d+)?)\s*(?:to|[-–—])\s*(-?\d+(?:\.\d+)?)$/i);
    if (rangeM) return `${rangeM[1]} to ${rangeM[2]}`;
    return s;
}

/**
 * Splits questions sharing the same `paperName` into distinct Import Batches
 * using `importBatchId` OR `createdAt` timestamp clustering (>3 min gap).
 * Works retroactively on existing collided papers!
 */
function detectImportBatchesForPaper(paperName) {
    const list = state.questions.filter(q => (q.paperName || 'Default Paper') === paperName);
    if (list.length === 0) return [];

    // 1. If explicit importBatchId tags exist on all/some items, cluster by ID + time gaps for untagged legacy items
    const sorted = [...list].sort((a, b) => (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0));
    const batches = [];
    const GAP_MS = 3 * 60 * 1000; // 3 minutes between separate PDF imports

    for (const q of sorted) {
        const ts = Number(q.createdAt) || 0;
        const bid = q.importBatchId || '';
        const last = batches[batches.length - 1];
        const sameExplicitBatch = last && bid && last.explicitBatchId && bid === last.explicitBatchId;
        const sameTimeCluster = last && (!bid || !last.explicitBatchId) && (ts - last.maxTs <= GAP_MS);

        if (last && (sameExplicitBatch || sameTimeCluster)) {
            last.questions.push(q);
            last.maxTs = Math.max(last.maxTs, ts);
            if (!last.explicitBatchId && bid) last.explicitBatchId = bid;
        } else {
            batches.push({
                batchIndex: batches.length + 1,
                explicitBatchId: bid,
                minTs: ts,
                maxTs: ts,
                questions: [q]
            });
        }
    }

    batches.forEach((b, idx) => {
        b.batchIndex = idx + 1;
        b.questionCount = b.questions.length;
        b.totalUnitCount = b.questions.reduce((acc, q) => acc + (isStemQuestion(q) ? q.subQuestions.length : 1), 0);
        b.mappedKeyCount = b.questions.reduce((acc, q) => {
            if (isStemQuestion(q)) {
                return acc + q.subQuestions.filter(sq => sq.answerKey && sq.answerKey !== 'Not solved yet' && String(sq.answerKey).trim()).length;
            }
            return acc + (q.answerKey && q.answerKey !== 'Not solved yet' && String(q.answerKey).trim() ? 1 : 0);
        }, 0);
        const d = b.minTs > 1000000000 ? new Date(b.minTs) : null;
        b.dateLabel = d
            ? d.toLocaleDateString([], { day: '2-digit', month: 'short' }) + ' ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
            : `Import #${idx + 1}`;
        b.ids = b.questions.map(q => q.id);
    });
    return batches;
}

/**
 * Reconstructs exact PDF reading order AND expands packed Stem subquestions
 * into individual answerable rows so Bulk Answer Key NEVER shifts off-by-1!
 */
function reconstructPaperStructure(paperName) {
    const rawList = state.questions.filter(q => (q.paperName || 'Default Paper') === paperName);
    const subjRank = (s) => (s === 'Physics' ? 1 : (s === 'Chemistry' ? 2 : (s === 'Mathematics' ? 3 : 4)));

    const ordered = [...rawList].sort((a, b) => {
        const hasOrdA = typeof a.paperOrder === 'number' && a.paperOrder > 0;
        const hasOrdB = typeof b.paperOrder === 'number' && b.paperOrder > 0;
        if (hasOrdA && hasOrdB && a.paperOrder !== b.paperOrder) return a.paperOrder - b.paperOrder;
        const pA = Number(a.page) || 0, pB = Number(b.page) || 0;
        if (pA !== pB) return pA - pB;
        const cA = Number(a.createdAt) || 0, cB = Number(b.createdAt) || 0;
        if (cA !== cB) return cA - cB;
        return subjRank(a.subject) - subjRank(b.subject);
    });

    // Flatten into answerable units (regular Q = 1 unit; packed Stem = N subquestion units)
    const flatUnits = [];
    for (const q of ordered) {
        if (isStemQuestion(q)) {
            q.subQuestions.forEach((sq, subIdx) => {
                flatUnits.push({
                    q,
                    subQ: sq,
                    subIdx,
                    isSubQuestion: true,
                    targetRecord: sq,
                    displayQNum: String(sq.questionNumber || `${subIdx + 1}`),
                    thumbUrl: sq.imageDataUrl || q.imageDataUrl,
                    subject: q.subject,
                    chapter: q.chapter,
                    section: q.section || ''
                });
            });
        } else {
            flatUnits.push({
                q,
                subQ: null,
                subIdx: -1,
                isSubQuestion: false,
                targetRecord: q,
                displayQNum: String(q.questionNumber || ''),
                thumbUrl: q.imageDataUrl,
                subject: q.subject,
                chapter: q.chapter,
                section: q.section || ''
            });
        }
    }

    const groups = [];
    let currGroup = null;
    let prevSubj = null;
    let prevSec = '';
    let prevNum = -1;
    const subjRunCounter = {};

    flatUnits.forEach((u, idx) => {
        const numVal = parseFloat(String(u.displayQNum || '').replace(/[^\d.]/g, ''));
        const validNum = Number.isFinite(numVal) ? numVal : -1;
        const explicitSec = String(u.section || '').trim();

        const isNewSubject = u.subject !== prevSubj;
        const isNewExplicitSec = Boolean(explicitSec && prevSec && explicitSec !== prevSec);
        const isBackwardReset = !isNewSubject && validNum > 0 && prevNum > 0 && validNum <= prevNum && (validNum === 1 || prevNum - validNum >= 2);

        if (!currGroup || isNewSubject || isNewExplicitSec || isBackwardReset) {
            subjRunCounter[u.subject] = (subjRunCounter[u.subject] || 0) + 1;
            const runIdx = subjRunCounter[u.subject];
            const secLabel = explicitSec || `Section Run ${runIdx}`;
            currGroup = {
                key: `${u.subject}::${runIdx}`,
                subject: u.subject,
                runIdx,
                section: secLabel,
                questions: []
            };
            groups.push(currGroup);
        }

        currGroup.questions.push({
            ...u,
            seqIndex: idx + 1,
            inGroupIndex: currGroup.questions.length + 1,
            sectionLabel: currGroup.section,
            inferredType: inferQuestionTypeFromRecord(u.targetRecord)
        });

        prevSubj = u.subject;
        prevSec = explicitSec || currGroup.section;
        if (validNum > 0) prevNum = validNum;
    });

    groups.forEach(g => {
        const mcqCnt = g.questions.filter(x => x.inferredType !== 'NUMERICAL').length;
        g.dominantType = mcqCnt >= g.questions.length / 2 ? 'MCQ' : 'NUMERICAL';
    });

    return { orderedQuestions: ordered, flatUnits, groups };
}

function parseAnswerKeyTextStructured(rawText) {
    const text = String(rawText || '').replace(/\r/g, '\n');
    const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
    if (lines.length === 0) return [];

    const entries = [];
    let currentSubject = null;
    let currentSection = '';
    let pendingQNums = null;

    // Pre-join multi-word answer tokens like "12.93 to 12.94", "1.87 - 1.88", "A or B" BEFORE splitting on whitespace!
    const preJoinCompositeAnswers = (str) =>
        String(str || '')
            .replace(/(-?\d+(?:\.\d+)?)\s+(?:to|[-–—])\s+(-?\d+(?:\.\d+)?)/gi, '$1__TO__$2')
            .replace(/([A-D])\s+or\s+([A-D])/gi, '$1__OR__$2')
            .replace(/([A-D])\s*,\s*(?=[A-D]\b)/gi, '$1,');

    const restoreCompositeAnswer = (tok) =>
        String(tok || '').replace(/__TO__/g, ' to ').replace(/__OR__/g, ' or ');

    const isAnswerToken = (tok) => {
        const clean = restoreCompositeAnswer(tok).trim().replace(/^[\(\[]+|[\)\]]+$/g, '').trim();
        if (!clean) return false;
        if (/^(?:BONUS|MTA|DROPPED|ALL)$/i.test(clean)) return true;
        if (/^[A-D](?:[,/&+][A-D])*$/i.test(clean)) return true;
        if (/^[A-D]\s+or\s+[A-D]$/i.test(clean)) return true;
        if (/^[A-D]{1,4}$/i.test(clean)) return true;
        if (/^-?\d+(?:\.\d+)?(?:\s*(?:to|[-–—\/])\s*-?\d+(?:\.\d+)?)?$/i.test(clean)) return true;
        return false;
    };

    const detectSubj = (line) => {
        if (/\b(?:part\s*\d*\s*[:\-]?\s*)?physics\b/i.test(line)) return 'Physics';
        if (/\b(?:part\s*\d*\s*[:\-]?\s*)?chemistry\b/i.test(line)) return 'Chemistry';
        if (/\b(?:part\s*\d*\s*[:\-]?\s*)?math(?:ematics|s)?\b/i.test(line)) return 'Mathematics';
        return null;
    };

    const detectSec = (line) => {
        const m = line.match(/\b(SECTION\s*[-–:]?\s*[IVX0-9]+(?:\s*\([ivx0-9a-z]+\))?)/i);
        return m ? m[1].replace(/\s+/g, ' ').toUpperCase() : null;
    };

    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];

        if (/^(?:answer\s*keys?|key\s*sheet|solutions?)$/i.test(line)) continue;

        const foundSubj = detectSubj(line);
        const foundSec = detectSec(line);
        if (foundSubj && line.length < 48) {
            currentSubject = foundSubj;
            if (foundSec) currentSection = foundSec;
            else currentSection = '';
            pendingQNums = null;
            continue;
        }
        if (foundSec && line.length < 42) {
            currentSection = foundSec;
            pendingQNums = null;
            continue;
        }

        // Case 1: Horizontal Q. row (Allen/Resonance table: "Q. | 1 | 2 | 3" or vertical cells)
        if (/^Q\.?(?:\s*No\.?)?[\s|:]*$/i.test(line)) {
            const qNums = [];
            let j = i + 1;
            while (j < lines.length && /^\|?\s*\d{1,3}\s*$/.test(lines[j])) {
                qNums.push(lines[j].replace(/[^\d]/g, ''));
                j++;
            }
            if (qNums.length > 0) {
                pendingQNums = qNums;
                i = j - 1;
                continue;
            }
        }
        if (/^Q\.?(?:\s*No\.?)?[\s|:]+(\d+(?:[\s|]+\d+)+)$/i.test(line)) {
            pendingQNums = line.replace(/^Q\.?(?:\s*No\.?)?[\s|:]+/i, '').split(/[\s|]+/).filter(x => /^\d+$/.test(x));
            continue;
        }

        // Case 2: Matching A. row right after a Q. row (with full range support like "12.93 to 12.94"!)
        if (pendingQNums && pendingQNums.length > 0) {
            if (/^A(?:ns)?\.?[\s|:]*$/i.test(line)) {
                const ansList = [];
                let j = i + 1;
                while (j < lines.length && ansList.length < pendingQNums.length) {
                    const tok = lines[j].replace(/^\|+/, '').trim();
                    if (detectSubj(tok) || detectSec(tok) || /^Q\.?/i.test(tok)) break;
                    if (isAnswerToken(tok)) ansList.push(tok);
                    j++;
                }
                if (ansList.length > 0) {
                    ansList.forEach((aTok, idx) => {
                        const ans = normalizeDisplayAnswer(restoreCompositeAnswer(aTok));
                        entries.push({
                            rawNum: pendingQNums[idx] || String(entries.length + 1),
                            answer: ans,
                            answerType: classifyAnswerStringType(ans),
                            subjectHint: currentSubject,
                            sectionHint: currentSection
                        });
                    });
                    pendingQNums = null;
                    i = j - 1;
                    continue;
                }
            }
            const strippedA = preJoinCompositeAnswers(line.replace(/^A(?:ns)?\.?[\s|:]+/i, '').replace(/\|/g, ' ').trim());
            const rowToks = strippedA.split(/\s+/).filter(Boolean);
            const mergedToks = [];
            for (const tk of rowToks) {
                if (mergedToks.length > 0 && /,$/.test(mergedToks[mergedToks.length - 1])) {
                    mergedToks[mergedToks.length - 1] += tk;
                } else {
                    mergedToks.push(tk);
                }
            }
            if (mergedToks.length > 0 && mergedToks.every(isAnswerToken) && mergedToks.length <= pendingQNums.length + 2) {
                mergedToks.forEach((aTok, idx) => {
                    const ans = normalizeDisplayAnswer(restoreCompositeAnswer(aTok));
                    entries.push({
                        rawNum: pendingQNums[idx] || String(entries.length + 1),
                        answer: ans,
                        answerType: classifyAnswerStringType(ans),
                        subjectHint: currentSubject,
                        sectionHint: currentSection
                    });
                });
                pendingQNums = null;
                continue;
            }
            const vertTok = line.replace(/^\|+/, '').trim();
            if (isAnswerToken(vertTok)) {
                const ansList = [vertTok];
                let j = i + 1;
                while (j < lines.length && ansList.length < pendingQNums.length) {
                    const tk = lines[j].replace(/^\|+/, '').trim();
                    if (detectSubj(tk) || detectSec(tk) || /^Q\.?/i.test(tk) || !isAnswerToken(tk)) break;
                    ansList.push(tk);
                    j++;
                }
                if (ansList.length === pendingQNums.length) {
                    ansList.forEach((aTok, idx) => {
                        const ans = normalizeDisplayAnswer(restoreCompositeAnswer(aTok));
                        entries.push({
                            rawNum: pendingQNums[idx],
                            answer: ans,
                            answerType: classifyAnswerStringType(ans),
                            subjectHint: currentSubject,
                            sectionHint: currentSection
                        });
                    });
                    pendingQNums = null;
                    i = j - 1;
                    continue;
                }
            }
        }

        // Case 3: Inline pairs like "1. (B)  2. (A, C)  3. 12.93 to 12.94"
        const pairLine = preJoinCompositeAnswers(line);
        const pairRx = /(?:^|[\s;|])(?:Q\.?\s*)?(\d{1,3})\s*[\.\)\:\-–→]\s*\(?\s*([A-Da-d](?:\s*,\s*[A-Da-d])*|-?\d+(?:\.\d+)?(?:__TO__-?\d+(?:\.\d+)?)?|BONUS|MTA)\s*\)?(?=$|[\s;|])/gi;
        let pm;
        let foundPairsOnLine = 0;
        while ((pm = pairRx.exec(pairLine)) !== null) {
            const ans = normalizeDisplayAnswer(restoreCompositeAnswer(pm[2]));
            entries.push({
                rawNum: pm[1],
                answer: ans,
                answerType: classifyAnswerStringType(ans),
                subjectHint: currentSubject,
                sectionHint: currentSection
            });
            foundPairsOnLine++;
        }
        if (foundPairsOnLine > 0) continue;

        // Case 4: Plain space/comma/newline separated answers
        const plainToks = preJoinCompositeAnswers(line.replace(/\|/g, ' ')).split(/\s+/).filter(Boolean);
        if (plainToks.length > 0 && plainToks.every(isAnswerToken)) {
            plainToks.forEach(tk => {
                const ans = normalizeDisplayAnswer(restoreCompositeAnswer(tk));
                entries.push({
                    rawNum: '',
                    answer: ans,
                    answerType: classifyAnswerStringType(ans),
                    subjectHint: currentSubject,
                    sectionHint: currentSection
                });
            });
        }
    }

    return entries;
}

const DEFAULT_GIST_ID = '9259f71c65f635b809f348a7216b6e53';

// Valid Gemini Flash Free-Tier Models: Gemini 3.8 Flash (Default) & Gemini 3.5 Flash-Lite
const GEMINI_MODELS = [
    { value: 'gemini-3.8-flash', label: 'gemini-3.8-flash (Default • High Precision)' },
    { value: 'gemini-3.5-flash-lite', label: 'gemini-3.5-flash-lite (Fast & Lightweight)' }
];

// Migrate any retired/invalid cached model ID cleanly
(function sanitizeStoredModelSelection() {
    const saved = localStorage.getItem('jee_gemini_model');
    if (saved === 'gemini-3.8-flash-lite') {
        localStorage.setItem('jee_gemini_model', 'gemini-3.5-flash-lite');
    } else if (saved !== 'gemini-3.8-flash' && saved !== 'gemini-3.5-flash-lite') {
        localStorage.setItem('jee_gemini_model', 'gemini-3.8-flash');
    }
})();

function initM3ExpressiveShapes() {
    const makeSoftStarburst = (lobes, innerR, outerR, rotOffset = 0) => {
        const pts = 180;
        let d = '';
        const mid = (outerR + innerR) / 2;
        const amp = (outerR - innerR) / 2;
        for (let i = 0; i <= pts; i++) {
            const a = (i / pts) * Math.PI * 2;
            const r = mid + amp * Math.cos(lobes * (a + rotOffset));
            const x = (0.5 + r * Math.cos(a)).toFixed(4);
            const y = (0.5 + r * Math.sin(a)).toFixed(4);
            d += (i === 0 ? `M ${x} ${y}` : ` L ${x} ${y}`);
        }
        return d + ' Z';
    };
    const makeSoftGem = () => {
        const pts = 144;
        let d = '';
        for (let i = 0; i <= pts; i++) {
            const a = (i / pts) * Math.PI * 2;
            const r = 0.455 + 0.042 * Math.cos(4 * a) - 0.012 * Math.cos(8 * a);
            const x = (0.5 + r * Math.cos(a)).toFixed(4);
            const y = (0.5 + r * Math.sin(a)).toFixed(4);
            d += (i === 0 ? `M ${x} ${y}` : ` L ${x} ${y}`);
        }
        return d + ' Z';
    };
    document.getElementById('m3Cookie12Path')?.setAttribute('d', makeSoftStarburst(12, 0.448, 0.495));
    document.getElementById('m3Clover8Path')?.setAttribute('d', makeSoftStarburst(8, 0.442, 0.495));
    document.getElementById('m3Flower4Path')?.setAttribute('d', makeSoftStarburst(4, 0.395, 0.495, Math.PI / 4));
    document.getElementById('m3Sunny16Path')?.setAttribute('d', makeSoftStarburst(16, 0.452, 0.496));
    document.getElementById('m3GemPath')?.setAttribute('d', makeSoftGem());
}

const M3_MORPH_SHAPES = [
    (a) => 0.84 + 0.11 * Math.cos(5 * a) - 0.02 * Math.cos(10 * a),
    (a) => 0.87 + 0.068 * Math.cos(9 * a),
    (a) => 0.92 - 0.24 * Math.pow(Math.abs(Math.cos(2 * a)), 2.8),
    (a) => 0.83 + 0.13 * Math.cos(12 * a),
    (a) => 0.86 + 0.078 * Math.cos(8 * a),
    () => 0.89
];

let m3MorphAnimId = null;
let m3MorphActive = false;

function computeMorphPathD(shapeIdxA, shapeIdxB, morphT, rotRad) {
    const fnA = M3_MORPH_SHAPES[shapeIdxA];
    const fnB = M3_MORPH_SHAPES[shapeIdxB];
    const steps = 96;
    const maxR = 10.6;
    let d = '';
    for (let i = 0; i <= steps; i++) {
        const theta = (i / steps) * Math.PI * 2;
        const localA = theta - rotRad;
        const rNorm = fnA(localA) * (1 - morphT) + fnB(localA) * morphT;
        const r = maxR * rNorm;
        const x = (12 + r * Math.cos(theta)).toFixed(2);
        const y = (12 + r * Math.sin(theta)).toFixed(2);
        d += (i === 0 ? `M ${x} ${y}` : ` L ${x} ${y}`);
    }
    return d + ' Z';
}

function stepM3MorphLoader(now) {
    const isWbLoading = !document.getElementById('wbLoadingBadge')?.classList.contains('hidden');
    const isMinUpload = !document.getElementById('minimizedUploadBar')?.classList.contains('hidden');
    const isMinSolver = !document.getElementById('minimizedSolverBar')?.classList.contains('hidden');
    const isUpProg = !document.getElementById('uploadProgressView')?.classList.contains('hidden');
    const isSolvSpin = !document.getElementById('solverModalSpinner')?.classList.contains('hidden');
    const isRailDockOpen = Boolean(document.getElementById('railTaskDock')?.classList.contains('is-visible'));
    const isRailUpload = isRailDockOpen && !document.getElementById('railUploadDockBtn')?.classList.contains('hidden');
    const isRailSolver = isRailDockOpen && !document.getElementById('railSolverDockBtn')?.classList.contains('hidden');

    if (!m3MorphActive && !isWbLoading && !isMinUpload && !isMinSolver && !isUpProg && !isSolvSpin && !isRailUpload && !isRailSolver) {
        m3MorphAnimId = null;
        return;
    }

    const beatDuration = 720;
    const totalBeats = now / beatDuration;
    const beatIndex = Math.floor(totalBeats);
    const rawFrac = totalBeats - beatIndex;

    const u = Math.min(1, rawFrac / 0.65);
    const easeMorph = 1 - Math.pow(1 - u, 3);

    const rotDeg = (now * 0.22) + (beatIndex + easeMorph) * 105;
    const rotRad = (rotDeg * Math.PI) / 180;

    const idxA = beatIndex % M3_MORPH_SHAPES.length;
    const idxB = (beatIndex + 1) % M3_MORPH_SHAPES.length;
    const pathD = computeMorphPathD(idxA, idxB, easeMorph, rotRad);

    document.querySelectorAll('.m3-morph-loader-path').forEach(p => {
        p.setAttribute('d', pathD);
    });

    m3MorphAnimId = requestAnimationFrame(stepM3MorphLoader);
}

function ensureM3MorphLoopRunning() {
    if (!m3MorphAnimId) {
        m3MorphAnimId = requestAnimationFrame(stepM3MorphLoader);
    }
}

function setSyncButtonExpressiveProgress(active) {
    const syncBtn = document.getElementById('syncHeaderBtn');
    const icon = document.getElementById('cloudStatusIcon');
    const svg = document.getElementById('syncMorphSvg');
    if (!syncBtn || !icon || !svg) return;

    m3MorphActive = active;
    if (!active) {
        syncBtn.classList.remove('active-state');
        svg.classList.add('hidden');
        icon.classList.remove('hidden');
        return;
    }

    syncBtn.classList.add('active-state');
    icon.classList.add('hidden');
    svg.classList.remove('hidden');
    ensureM3MorphLoopRunning();
}

// Sine Wave Progress Bar
const waveInstances = new Map();
let waveAnimFrame = null;

function renderM3WavyProgress(targetElOrId, targetPct = 50, opts = {}) {
    const el = typeof targetElOrId === 'string' ? document.getElementById(targetElOrId) : targetElOrId;
    if (!el) return;
    const compact = Boolean(opts.compact);
    const clamped = Math.max(6, Math.min(100, Number(targetPct) || 6));

    let inst = waveInstances.get(el);
    if (!inst || !el.contains(inst.canvas)) {
        el.innerHTML = `<canvas class="w-full ${compact ? 'h-[11px]' : 'h-4'} block"></canvas>`;
        const canvas = el.querySelector('canvas');
        inst = { canvas, currentPct: Math.min(clamped, 8), targetPct: clamped, phase: 0, compact };
        waveInstances.set(el, inst);
    } else {
        inst.targetPct = clamped;
        inst.compact = compact;
    }

    if (!waveAnimFrame) {
        waveAnimFrame = requestAnimationFrame(stepAllWavyBars);
    }
}

function stepAllWavyBars() {
    const rootStyle = getComputedStyle(document.documentElement);
    const primaryColor = rootStyle.getPropertyValue('--md-sys-color-primary').trim() || '#818cf8';
    const trackColor = rootStyle.getPropertyValue('--md-sys-color-secondary-container').trim() || '#312e52';
    let anyVisible = false;

    for (const [el, inst] of waveInstances.entries()) {
        if (!document.body.contains(el)) {
            waveInstances.delete(el);
            continue;
        }
        if (el.offsetParent === null) continue;
        const rect = el.getBoundingClientRect();
        if (rect.width < 4 || rect.height < 4) continue;
        anyVisible = true;

        const diff = inst.targetPct - inst.currentPct;
        if (Math.abs(diff) > 0.04) {
            inst.currentPct += diff * 0.038;
        } else {
            inst.currentPct = inst.targetPct;
        }

        inst.phase += inst.compact ? 0.065 : 0.055;

        const canvas = inst.canvas;
        const dpr = window.devicePixelRatio || 1;
        const w = canvas.clientWidth || (inst.compact ? 56 : 240);
        const h = canvas.clientHeight || (inst.compact ? 11 : 16);
        if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
            canvas.width = Math.round(w * dpr);
            canvas.height = Math.round(h * dpr);
        }

        const ctx = canvas.getContext('2d');
        ctx.save();
        ctx.scale(dpr, dpr);
        ctx.clearRect(0, 0, w, h);

        const cy = h / 2;
        const strokeW = inst.compact ? 2.6 : 4.2;
        const r = strokeW / 2;
        const usableW = Math.max(10, w - strokeW * 2);
        const waveEndX = r + (usableW * (inst.currentPct / 100));

        ctx.beginPath();
        ctx.strokeStyle = primaryColor;
        ctx.lineWidth = strokeW;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        const wavelength = inst.compact ? 15 : 34;
        const k = (Math.PI * 2) / wavelength;
        const amp = inst.compact ? 1.6 : 3.3;
        const taperLen = Math.min(inst.compact ? 5 : 14, (waveEndX - r) * 0.45);

        const smoothstep = (edge, dist) => {
            if (edge <= 0) return 0;
            const t = Math.max(0, Math.min(1, dist / edge));
            return t * t * (3 - 2 * t);
        };

        for (let x = r; x <= waveEndX; x += 1) {
            const envLeft = smoothstep(taperLen, x - r);
            const envRight = smoothstep(taperLen, waveEndX - x);
            const y = cy + amp * envLeft * envRight * Math.sin(k * (x - r) - inst.phase);
            if (x === r) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
        }
        ctx.lineTo(waveEndX, cy);
        ctx.stroke();

        const trackStartX = waveEndX + strokeW + (inst.compact ? 2 : 3);
        const trackEndX = w - r;

        if (trackEndX > trackStartX + 2) {
            ctx.beginPath();
            ctx.strokeStyle = trackColor;
            ctx.lineWidth = strokeW;
            ctx.lineCap = 'round';
            ctx.moveTo(trackStartX, cy);
            ctx.lineTo(trackEndX, cy);
            ctx.stroke();

            ctx.beginPath();
            ctx.fillStyle = primaryColor;
            ctx.arc(trackEndX, cy, inst.compact ? 1.5 : 2.5, 0, Math.PI * 2);
            ctx.fill();
        }

        ctx.restore();
    }

    if (anyVisible) {
        waveAnimFrame = requestAnimationFrame(stepAllWavyBars);
    } else {
        waveAnimFrame = null;
    }
}

const JEE_CHAPTERS = {
    Physics: [
        "Basic Mathematics", "Units and Measurements, Errors and Experiments", "Vectors", "Rectilinear Motion", "Projectile Motion", "Relative Motion", "Circular Kinematics", "Newton's Laws of Motion", "Work, Power and Energy", "COM, Momentum and Collision", "Rigid Body Mechanics", "Mechanical properties of Solids (Elasticity)", "Thermometry", "Thermal Expansion", "Calorimetry", "Heat Transfer", "Kinetic Theory of Gases", "Thermodynamics", "Fluid Mechanics", "Simple Harmonic Motion", "Transverse waves (String Waves)", "Longitudinal Waves (Sound Waves)", "Gravitation",
        "Kinematics", "Laws of Motion & Friction", "Work, Energy & Power", "Center of Mass & Collisions", "Rotational Mechanics", "Fluids & Properties of Matter", "Thermodynamics & KTG", "Oscillations & Waves", "Electrostatics & Capacitors", "Current Electricity", "Moving Charges & Magnetism", "EMI & Alternating Current", "Ray & Wave Optics", "Modern Physics & Semiconductors"
    ],
    Chemistry: [
        "Some Basic Concepts of Chemistry (Mole Concept)", "Atomic Structure", "Periodic Classification", "Chemical Bonding", "Gaseous States", "Thermodynamics", "Chemical Equilibrium", "Ionic Equilibrium", "Redox Reactions", "Equivalent Concept and Volumetric Analysis", "IUPAC Nomenclature", "GOC-I", "GOC-II", "Stereochemistry", "Hydrocarbons", "Hydrogen", "s-Block Elements", "Environmental Chemistry", "p-Block Elements",
        "Mole Concept & Stoichiometry", "Chemical & Ionic Equilibrium", "Thermodynamics & Thermochemistry", "Electrochemistry & Kinetics", "Solutions & Colligative Properties", "Coordination Compounds", "p, d & f-Block Elements", "General Organic Chemistry (GOC)", "Hydrocarbons & Haloalkanes", "Carbonyl Compounds, Alcohols & Acids", "Amines & Biomolecules"
    ],
    Mathematics: [
        "Basic Maths", "Sets", "Relations", "Introduction to Functions (PU)", "Linear Inequalities PU", "Fundamentals-1 & 2", "Quadratic Equations and Expressions", "Sequence and Series", "Binomial Theorem for any index", "Permutations and Combinations", "Trigonometric Ratios and Identities", "Trigonometric Equations and Inequalities", "Properties of Triangles", "Introduction to Co-ordinate Geometry", "Straight Lines", "Pair of Lines", "Circles", "Parabola", "Ellipse", "Hyperbola", "Introduction to 3D Geometry PU", "Statistics", "Limits PU", "Methods of Differentiation", "Functions", "Probability PU",
        "Quadratic Equations & Complex Numbers", "Sequences & Series", "Permutations & Combinations", "Matrices & Determinants", "Limits, Continuity & Differentiability", "Application of Derivatives (AOD)", "Indefinite & Definite Integration", "Differential Equations & Area", "Vectors & 3D Geometry", "Probability & Trigonometry"
    ]
};

// Realistic AIR < 100 Targeted Average Solve Time (in seconds) per JEE Chapter
// Shown strictly inside the Mastery & Mistake Analytics dialog box.
const CHAPTER_TARGET_AVG_SECONDS = {
    // Chemistry (00:45 – 02:30)
    "Environmental Chemistry": 45,
    "Hydrogen": 50,
    "s-Block Elements": 55,
    "Periodic Classification": 55,
    "p-Block Elements": 60,
    "p, d & f-Block Elements": 65,
    "Amines & Biomolecules": 65,
    "IUPAC Nomenclature": 65,
    "Chemical Bonding": 75,
    "GOC-I": 80,
    "General Organic Chemistry (GOC)": 85,
    "GOC-II": 90,
    "Coordination Compounds": 90,
    "Hydrocarbons": 95,
    "Hydrocarbons & Haloalkanes": 95,
    "Stereochemistry": 100,
    "Carbonyl Compounds, Alcohols & Acids": 105,
    "Redox Reactions": 110,
    "Gaseous States": 115,
    "Atomic Structure": 120,
    "Solutions & Colligative Properties": 120,
    "Some Basic Concepts of Chemistry (Mole Concept)": 125,
    "Mole Concept & Stoichiometry": 125,
    "Chemical Equilibrium": 125,
    "Equivalent Concept and Volumetric Analysis": 130,
    "Thermodynamics & Thermochemistry": 135,
    "Chemical & Ionic Equilibrium": 140,
    "Electrochemistry & Kinetics": 140,
    "Ionic Equilibrium": 150,

    // Physics (01:30 – 03:15)
    "Basic Mathematics": 90,
    "Units and Measurements, Errors and Experiments": 95,
    "Vectors": 100,
    "Thermometry": 100,
    "Thermal Expansion": 110,
    "Calorimetry": 115,
    "Mechanical properties of Solids (Elasticity)": 115,
    "Modern Physics & Semiconductors": 115,
    "Kinetic Theory of Gases": 120,
    "Current Electricity": 125,
    "Rectilinear Motion": 125,
    "Kinematics": 130,
    "Relative Motion": 135,
    "Projectile Motion": 135,
    "Circular Kinematics": 135,
    "Gravitation": 135,
    "Heat Transfer": 135,
    "Longitudinal Waves (Sound Waves)": 140,
    "Transverse waves (String Waves)": 145,
    "Oscillations & Waves": 145,
    "Newton's Laws of Motion": 145,
    "Laws of Motion & Friction": 150,
    "Work, Power and Energy": 150,
    "Work, Energy & Power": 150,
    "Thermodynamics & KTG": 150,
    "Simple Harmonic Motion": 155,
    "Ray & Wave Optics": 155,
    "COM, Momentum and Collision": 165,
    "Center of Mass & Collisions": 165,
    "Moving Charges & Magnetism": 165,
    "Fluid Mechanics": 175,
    "Fluids & Properties of Matter": 175,
    "Electrostatics & Capacitors": 175,
    "EMI & Alternating Current": 180,
    "Rigid Body Mechanics": 195,
    "Rotational Mechanics": 195,

    // Mathematics (01:45 – 03:30)
    "Sets": 105,
    "Basic Maths": 110,
    "Linear Inequalities PU": 110,
    "Relations": 115,
    "Statistics": 120,
    "Introduction to Co-ordinate Geometry": 120,
    "Introduction to Functions (PU)": 125,
    "Introduction to 3D Geometry PU": 125,
    "Fundamentals-1 & 2": 130,
    "Matrices & Determinants": 135,
    "Vectors & 3D Geometry": 140,
    "Limits PU": 145,
    "Trigonometric Ratios and Identities": 145,
    "Trigonometric Equations and Inequalities": 150,
    "Methods of Differentiation": 150,
    "Quadratic Equations and Expressions": 155,
    "Sequence and Series": 155,
    "Sequences & Series": 155,
    "Straight Lines": 155,
    "Pair of Lines": 160,
    "Binomial Theorem for any index": 160,
    "Properties of Triangles": 165,
    "Functions": 165,
    "Probability PU": 165,
    "Probability & Trigonometry": 165,
    "Circles": 170,
    "Limits, Continuity & Differentiability": 170,
    "Quadratic Equations & Complex Numbers": 180,
    "Permutations and Combinations": 180,
    "Permutations & Combinations": 180,
    "Parabola": 185,
    "Ellipse": 190,
    "Hyperbola": 190,
    "Application of Derivatives (AOD)": 195,
    "Differential Equations & Area": 195,
    "Indefinite & Definite Integration": 210
};

function getChapterTargetAvgSeconds(subject, chapter) {
    const subj = String(subject || '').trim();
    const chap = String(chapter || '').trim();
    // Handle shared chapter name ("Thermodynamics" exists in both Physics & Chemistry)
    if (chap === 'Thermodynamics') {
        return subj === 'Chemistry' ? 135 : 150;
    }
    if (CHAPTER_TARGET_AVG_SECONDS[chap]) {
        return CHAPTER_TARGET_AVG_SECONDS[chap];
    }
    const low = chap.toLowerCase();
    if (subj === 'Chemistry') {
        if (/block|periodic|hydrogen|environ|biomol|polymer|iupac/.test(low)) return 60;
        if (/organic|goc|stereo|hydrocarbon|carbonyl|alcohol|amine|halo/.test(low)) return 95;
        if (/equilib|thermo|electro|kinetic|mole|atomic|solution|redox|gas/.test(low)) return 130;
        return 100;
    }
    if (subj === 'Physics') {
        if (/rotat|rigid|fluid|electrostat|emi|alternat/.test(low)) return 180;
        if (/unit|error|vector|modern|semi|thermo.*exp|calor|elastic/.test(low)) return 110;
        return 145;
    }
    if (subj === 'Mathematics') {
        if (/integrat|aod|differential|conic|parabola|ellipse|hyperbola|complex|permut/.test(low)) return 190;
        if (/set|relation|stat|matrix|determinant|inequal/.test(low)) return 120;
        return 160;
    }
    return 140;
}

const SORT_MODES = [
    { value: 'Q_NUM', short: 'Q.#', label: 'Question Number' },
    { value: 'TIME_DESC', short: 'Time', label: 'Time Spent (High → Low)' },
    { value: 'NEWEST', short: 'New', label: 'Newest Added' }
];

const WHITEBOARD_COLORS = [
    { value: '#0f172a', label: 'Ink Black' },
    { value: '#2563eb', label: 'Cobalt Blue' },
    { value: '#e11d48', label: 'Crimson Red' },
    { value: '#059669', label: 'Emerald Green' },
    { value: '#7c3aed', label: 'Royal Violet' },
    { value: '#d97706', label: 'Deep Amber' }
];

const HIGHLIGHTER_COLORS = [
    { value: '#facc15', label: 'Solar Yellow' },
    { value: '#38bdf8', label: 'Sky Cyan' },
    { value: '#4ade80', label: 'Mint Green' },
    { value: '#fb7185', label: 'Rose Pink' },
    { value: '#c084fc', label: 'Lilac Purple' }
];

const STROKE_WIDTHS = [
    { value: 2.2, short: 'Fine', label: 'Fine Pen (2.2px)' },
    { value: 3.5, short: 'Med', label: 'Medium Pen (3.5px)' },
    { value: 6.0, short: 'Bold', label: 'Bold Marker (6.0px)' }
];

const PRESET_SHAPES = [
    { value: 'RECT', label: 'Rectangle / Square', icon: 'ph-rectangle' },
    { value: 'CIRCLE', label: 'Circle', icon: 'ph-circle' },
    { value: 'TRIANGLE', label: 'Equilateral Triangle', icon: 'ph-triangle' },
    { value: 'RIGHT_TRIANGLE', label: 'Right Triangle', icon: 'ph-ruler' },
    { value: 'LINE', label: 'Straight Line', icon: 'ph-line-segment', dividerTop: true },
    { value: 'AXES', label: 'X-Y Coordinate Axes', icon: 'ph-plus' }
];

const QUESTION_TAGS = [
    { value: '', label: 'None (Clear Tag)', icon: 'ph-prohibit' },
    { value: 'Concept', label: 'Concept', icon: 'ph-brain', dividerTop: true },
    { value: 'Formula', label: 'Formula', icon: 'ph-function' },
    { value: 'Calc', label: 'Calculation', icon: 'ph-calculator' },
    { value: 'Trap', label: 'Trap', icon: 'ph-warning' },
    { value: 'Redo', label: 'Redo', icon: 'ph-arrows-clockwise' }
];

const state = {
    questions: [],
    nextId: 1,
    subject: 'ALL',
    chapter: 'ALL',
    status: 'ALL',
    paper: 'ALL',
    tagFilter: 'ALL',
    sortBy: 'Q_NUM',
    search: '',
    activePopupId: null,
    isPopupAnimating: false,
    activeSettingsPage: 'HOME',
    selectedModel: localStorage.getItem('jee_gemini_model') || 'gemini-3.8-flash',
    resolvedBackendModelCache: {},
    rateLimit: {
        dateIST: '',
        dailyCount: 0,
        recentTimestamps: []
    },
    importMode: null,
    pdfDefaultSubject: 'AUTO',
    pdfSyllabusOpen: false,
    pdfSyllabusActiveTab: 'Physics',
    pdfSyllabusScope: { Physics: [], Chemistry: [], Mathematics: [] },
    pdfDoc: null,
    isExtracting: false,
    isUploadMinimized: false,
    isUploadDockedToRail: false,
    lastUploadPct: 0,
    lastUploadCount: '1/1',
    cancelExtractionRequested: false,
    extractionAbortController: null,
    currentUploadBatchIds: [],
    importRawImg: null,
    importDeskewAngle: 0,
    isImportingImage: false,
    activeSplitId: null,
    splitMode: 'SPLIT',
    activePadId: null,
    padContextIds: [],
    wbIsLoading: false,
    wbLoadToken: 0,
    wbTool: 'PEN',
    wbStylusOnly: localStorage.getItem('jee_wb_stylus_only') === 'true',
    wbDarkCanvas: localStorage.getItem('jee_wb_dark_canvas') === 'true',
    wbAutoShape: true,
    wbGridMode: 'DOTS',
    laserPoints: [],
    inkColor: '#0f172a',
    strokeWidth: 3.5,
    wbScale: 1.0,
    wbPanX: 0,
    wbPanY: 0,
    wbBoards: {},
    wbSelectedIds: [],
    padShowHint: false,
    padShowAns: false,
    blindModeActive: false,
    timerInterval: null,
    timerPaused: true,
    fabMenuOpen: false,
    lastDeletedUndo: null,
    isHandlingHash: false,
    isSyncingCloud: true,
    hasPendingCloudPush: false,
    hasUnsyncedLocalChanges: false,
    ocrWorker: null,
    isRunningBackgroundOcr: false,
    isRunningBackgroundSolver: false,
    isSolverMinimized: false,
    isSolverDockedToRail: false,
    lastSolverPct: 0,
    lastSolverCount: '0/0',
    stopSolverRequested: false,
    solverAbortController: null,
    lastRenderedIsTwoCol: null,
    lastFeedFilterSig: '',
    lastScrollTop: 0,
    // v7.0 Power Suite State
    multiSelectMode: false,
    selectedIds: new Set(),
    feedRenderedCount: 0,
    feedFilteredSnapshot: [],
    feedColHeights: [0, 0],
    highlighterColor: '#facc15',
    wbPinQuestion: false,
    wbPinExpanded: false,
    wbShowMistakeNote: false,
    popupRevealedHints: new Set(),
    popupRevealedAnswers: new Set(),
    popupRevealedNotes: new Set(),
    pdfExportScope: 'FILTERED',
    pdfExportIds: [],
    cmdPaletteResults: [],
    cmdPaletteActiveIdx: 0,
    cbtConfig: { source: 'CURRENT', count: 10, minutes: 30, shuffle: true, scheme: 'JEE_MAIN' },
    cbtSession: null,
    analyticsScope: 'GLOBAL',
    lastKnownCloudUpdatedAt: localStorage.getItem('jee_cloud_updated_at') || '',
    pendingConflictContext: null,
    popupFitHeight: false,
    popupSubIdx: 0,
    popupStemCollapsed: false,
    padSubIdx: 0,
    quickEditSubIdx: null,
    clearPendingReviewOnNextPush: false,
    quickEditQId: null,
    akPaper: '',
    akScope: 'WHOLE',
    akMode: 'AUTO',
    akTab: 'IMPORT',
    akSkippedIndices: new Set(),
    akLastPreviewRows: []
};

const generateUniqueId = () => Date.now() * 1000 + (state.nextId++ % 1000);
const generateQuestionUid = () => {
    const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
    let out = '';
    for (let i = 0; i < 10; i++) {
        out += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return out;
};

function isVerticalScreen() {
    return window.innerHeight > window.innerWidth;
}

function checkWhiteboardOrientationLock() {
    const wbModal = document.getElementById('scratchpadModal');
    const lockOverlay = document.getElementById('wbPortraitBlockOverlay');
    if (!wbModal || wbModal.classList.contains('hidden') || !lockOverlay) return;
    const vertical = isVerticalScreen();
    lockOverlay.classList.toggle('hidden', !vertical);
    lockOverlay.classList.toggle('flex', vertical);
}

function slugifyRoutePart(str, fallback = 'general') {
    const s = String(str || fallback)
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
    return s || fallback;
}

function buildQuestionSubLinkHash(q) {
    if (!q) return '';
    if (!q.uid) q.uid = generateQuestionUid();
    const paperSlug = slugifyRoutePart(q.paperName, 'paper');
    const subjSlug = slugifyRoutePart(q.subject, 'subject');
    const chapSlug = slugifyRoutePart(q.chapter, 'chapter');
    return `#/${paperSlug}/${subjSlug}/${chapSlug}/${q.uid}`;
}


// ===========================================================================
// v9.1 GLOBAL SWIPE-BACK / BROWSER BACK MANAGER (BackNav)
// Handles Android edge swipe-back & browser Back across ALL modals, dialogs,
// question lightbox, whiteboard, formula drawer, chapters drawer, settings
// subpages, FAB menu, custom dropdowns, CBT exam & bulk multi-select mode!
// ===========================================================================
const BackNav = (() => {
    const stack = [];
    let seqCounter = 0;
    let isPoppingFromHistory = false;
    let ignoreNextPopCount = 0;
    let pendingBackCount = 0;
    let pendingBackTimer = null;

    const getBaseCleanUrl = () => window.location.pathname + window.location.search;

    const flushPendingBacks = () => {
        pendingBackTimer = null;
        if (pendingBackCount <= 0) return;
        const steps = pendingBackCount;
        pendingBackCount = 0;
        ignoreNextPopCount += 1;
        try {
            history.go(-steps);
        } catch (_) {
            ignoreNextPopCount = Math.max(0, ignoreNextPopCount - 1);
        }
    };

    const scheduleFlushBacks = () => {
        if (pendingBackTimer) clearTimeout(pendingBackTimer);
        // 240ms allows modal-to-modal swaps (e.g. Popup -> Whiteboard 110ms, Settings -> Paper Manager 0ms)
        // to reuse the existing history entry via replaceState with ZERO async race!
        pendingBackTimer = setTimeout(flushPendingBacks, 240);
    };

    const push = (id, closeFn, urlOverride = null) => {
        if (!id || typeof closeFn !== 'function') return;
        const existingIdx = stack.findIndex(item => item.id === id);
        if (existingIdx !== -1) {
            stack[existingIdx].closeFn = closeFn;
            if (urlOverride) {
                try {
                    const curSt = history.state && typeof history.state === 'object' ? history.state : { m3BackSeq: stack[existingIdx].seq, m3BackId: id };
                    history.replaceState(curSt, '', urlOverride);
                } catch (_) {}
            }
            return;
        }

        const seq = ++seqCounter;
        stack.push({ id, seq, closeFn });
        const targetUrl = urlOverride || window.location.href;

        if (pendingBackCount > 0) {
            pendingBackCount -= 1;
            if (pendingBackCount === 0 && pendingBackTimer) {
                clearTimeout(pendingBackTimer);
                pendingBackTimer = null;
            }
            try {
                history.replaceState({ m3BackSeq: seq, m3BackId: id }, '', targetUrl);
            } catch (_) {}
            return;
        }

        try {
            history.pushState({ m3BackSeq: seq, m3BackId: id }, '', targetUrl);
        } catch (_) {}
    };

    const pop = (id) => {
        if (!id) return;
        const idx = stack.findIndex(item => item.id === id);
        if (idx === -1) return;
        stack.splice(idx, 1);

        if (isPoppingFromHistory) return;
        pendingBackCount += 1;
        scheduleFlushBacks();
    };

    const has = (id) => stack.some(item => item.id === id);

    const handlePopState = (ev) => {
        if (ignoreNextPopCount > 0) {
            ignoreNextPopCount -= 1;
            return;
        }
        const targetSeq = Number(ev?.state?.m3BackSeq) || 0;

        // If the user swiped back during our 240ms debounce window after closing a modal via X,
        // consume one pending programmatic back step so history stays 100% in sync!
        if (pendingBackCount > 0) {
            pendingBackCount -= 1;
            if (pendingBackCount === 0 && pendingBackTimer) {
                clearTimeout(pendingBackTimer);
                pendingBackTimer = null;
            }
            const topSeq = stack.length > 0 ? stack[stack.length - 1].seq : 0;
            if (targetSeq >= topSeq) {
                return;
            }
        }

        if (stack.length === 0) {
            checkAndOpenQuestionFromUrlHash();
            return;
        }

        const toClose = [];
        while (stack.length > 0 && stack[stack.length - 1].seq > targetSeq) {
            toClose.push(stack.pop());
        }
        if (toClose.length === 0 && stack.length > 0) {
            toClose.push(stack.pop());
        }

        isPoppingFromHistory = true;
        try {
            for (const layer of toClose) {
                try {
                    layer.closeFn();
                } catch (err) {
                    console.warn('BackNav close handler warning:', layer.id, err);
                }
            }
        } finally {
            isPoppingFromHistory = false;
        }
    };

    const syncHashPreservingState = (targetHash) => {
        try {
            const curState = history.state && typeof history.state === 'object' ? history.state : null;
            if (window.location.hash !== targetHash) {
                history.replaceState(curState, '', targetHash || getBaseCleanUrl());
            }
        } catch (_) {}
    };

    return {
        push,
        pop,
        has,
        handlePopState,
        syncHashPreservingState,
        isPopping: () => isPoppingFromHistory
    };
})();

function getModalBackCloseHandler(modalId) {
    const map = {
        imagePopupModal: () => window.app.closeImagePopup(),
        settingsModal: () => window.app.closeSettingsModal(),
        uploadModal: () => (state.isExtracting ? window.app.minimizeUploadModal() : window.app.closeUploadModal()),
        solverModal: () => (state.isRunningBackgroundSolver ? window.app.minimizeSolverModal() : window.app.closeSolverModal()),
        splitModal: () => window.app.closeSplitModal(),
        clearConfirmModal: () => window.app.closeClearConfirmModal(),
        customColorPickerModal: () => window.app.closeCustomColorPicker(false),
        batchReviewModal: () => window.app.brResolve('CANCEL'),
        manualCropModal: () => window.app.mcResolve('CANCEL'),
        analyticsModal: () => window.app.closeAnalyticsModal(),
        commandPaletteModal: () => window.app.closeCommandPalette(),
        pdfExportModal: () => window.app.closePdfExportModal(),
        cbtSetupModal: () => window.app.closeCbtSetupModal(),
        cloudConflictModal: () => window.app.resolveCloudConflict('CANCEL'),
        paperManagerModal: () => window.app.closePaperManagerModal(),
        quickEditQuestionModal: () => window.app.closeQuickEditQuestionModal(),
        bulkAnswerKeyModal: () => window.app.closeBulkAnswerKeyModal(),
        shortcutsModal: () => window.app.closeShortcutsModal(),
        m3SystemDialogModal: () => window.app.resolveM3SystemDialog(false)
    };
    return map[modalId] || (() => animateModalClose(modalId));
}

function syncUrlHashWithActiveQuestion(q) {
    if (state.isHandlingHash || !q) return;
    const targetHash = buildQuestionSubLinkHash(q);
    BackNav.syncHashPreservingState(targetHash);
}

function clearQuestionUrlHash() {
    if (state.isHandlingHash) return;
    if (window.location.hash) {
        BackNav.syncHashPreservingState('');
    }
}

function checkAndOpenQuestionFromUrlHash() {
    const rawHash = window.location.hash || '';
    if (!rawHash.startsWith('#/')) return;
    const parts = rawHash.slice(2).split('/').filter(Boolean);
    if (parts.length < 4) return;
    const uid = parts[parts.length - 1];
    const targetQ = state.questions.find(q => q.uid === uid);
    if (!targetQ) return;

    // Prevent redundant reload if this exact question is already open
    const isWbOpen = !document.getElementById('scratchpadModal')?.classList.contains('hidden');
    const isPopupOpen = !document.getElementById('imagePopupModal')?.classList.contains('hidden');
    if ((isWbOpen && state.activePadId === targetQ.id) || (isPopupOpen && state.activePopupId === targetQ.id)) {
        return;
    }

    state.isHandlingHash = true;
    try {
        if (isVerticalScreen()) {
            window.app.openImagePopup(targetQ.id, false);
        } else {
            window.app.openScratchpad(targetQ.id, isWbOpen);
        }
    } finally {
        state.isHandlingHash = false;
    }
}


const getApiKey = () => (localStorage.getItem('jee_gemini_api_key') || '').trim();
const getSelectedModel = () => {
    const m = state.selectedModel || localStorage.getItem('jee_gemini_model');
    if (m === 'gemini-3.8-flash-lite') return 'gemini-3.5-flash-lite';
    return (m === 'gemini-3.8-flash' || m === 'gemini-3.5-flash-lite') ? m : 'gemini-3.8-flash';
};
const getVerticalPads = () => ({
    padTop: Number(localStorage.getItem('jee_pad_top') ?? 10),
    padBottom: Number(localStorage.getItem('jee_pad_bottom') ?? 10)
});
const getGithubToken = () => (localStorage.getItem('jee_github_pat') || '').trim();
const getGithubGistId = () => DEFAULT_GIST_ID;
function getVaultClientId() {
    let cid = localStorage.getItem('jee_vault_client_id');
    if (!cid) {
        cid = `dev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
        localStorage.setItem('jee_vault_client_id', cid);
    }
    return cid;
}
const isCloudAutoSyncEnabled = () => localStorage.getItem('jee_cloud_autosync') !== 'false';
const isAutoSolveHintsEnabled = () => localStorage.getItem('jee_auto_solve_hints') !== 'false';
const getThemeMode = () => localStorage.getItem('jee_m3_theme_mode') || 'dark';

// ===================================================================
// STRICT IST RATE LIMITER (MAX 95/DAY IST & MAX 4/MIN, GIST-SYNCED)
// + SMART STABLE-FIRST ENDPOINT RESOLVER FOR GEMINI FLASH MODELS
// ===================================================================
const MAX_DAILY_REQ_IST = 95;
const MAX_RPM_REQ = 4;

function getCurrentISTDateString() {
    const now = new Date();
    const utcMs = now.getTime() + (now.getTimezoneOffset() * 60000);
    const istDate = new Date(utcMs + (5.5 * 3600000));
    return istDate.toISOString().slice(0, 10);
}

function normalizeRateLimitObj(raw) {
    const todayIST = getCurrentISTDateString();
    const nowMs = Date.now();
    if (!raw || raw.dateIST !== todayIST) {
        return { dateIST: todayIST, dailyCount: 0, recentTimestamps: [] };
    }
    const recent = Array.isArray(raw.recentTimestamps)
        ? raw.recentTimestamps.map(Number).filter(ts => nowMs - ts < 60000)
        : [];
    return {
        dateIST: todayIST,
        dailyCount: Math.max(0, Number(raw.dailyCount) || 0),
        recentTimestamps: recent
    };
}

function updateQuotaBadgesEverywhere() {
    const rl = normalizeRateLimitObj(state.rateLimit);
    const qBadge = document.getElementById('solverQuotaBadge');
    if (qBadge) {
        qBadge.textContent = `Quota: ${rl.dailyCount}/${MAX_DAILY_REQ_IST} IST (${rl.recentTimestamps.length}/${MAX_RPM_REQ} min)`;
    }
    const infoEl = document.getElementById('settingsSolverStatusInfo');
    if (infoEl && !state.isRunningBackgroundSolver) {
        const stats = getVaultAnswerUnitStats();
        infoEl.textContent = `Answer Keys: ${stats.withAnswer}/${stats.total} (${stats.missingAnswer} missing) • Hints: ${stats.withHint}/${stats.total} • Quota: ${rl.dailyCount}/${MAX_DAILY_REQ_IST} IST.`;
    }
}

async function fetchRateLimitFromGist() {
    const gistId = getGithubGistId();
    const token = getGithubToken();
    const headers = { 'Accept': 'application/vnd.github+json' };
    if (token) headers['Authorization'] = `Bearer ${token}`;

    try {
        const res = await fetch(`https://api.github.com/gists/${gistId}?t=${Date.now()}`, {
            headers,
            cache: 'no-store'
        });
        if (res.ok) {
            const data = await res.json();
            const manifestStr = data.files?.['jee_vault_manifest.json']?.content;
            if (manifestStr) {
                const manifest = JSON.parse(manifestStr);
                if (manifest.rateLimit) {
                    const remoteRL = normalizeRateLimitObj(manifest.rateLimit);
                    const localRL = normalizeRateLimitObj(state.rateLimit);
                    state.rateLimit = {
                        dateIST: remoteRL.dateIST,
                        dailyCount: Math.max(remoteRL.dailyCount, localRL.dailyCount),
                        recentTimestamps: Array.from(new Set([...remoteRL.recentTimestamps, ...localRL.recentTimestamps])).sort()
                    };
                    localStorage.setItem('jee_rate_limit_cache', JSON.stringify(state.rateLimit));
                    updateQuotaBadgesEverywhere();
                    return state.rateLimit;
                }
            }
        }
    } catch (e) {
        console.warn('Rate limit check fallback to local cache:', e);
    }
    const cached = JSON.parse(localStorage.getItem('jee_rate_limit_cache') || 'null');
    state.rateLimit = normalizeRateLimitObj(cached || state.rateLimit);
    updateQuotaBadgesEverywhere();
    return state.rateLimit;
}

async function saveRateLimitToGist() {
    localStorage.setItem('jee_rate_limit_cache', JSON.stringify(state.rateLimit));
    updateQuotaBadgesEverywhere();
    const token = getGithubToken();
    if (!token || state.isSyncingCloud || state.pendingConflictContext) {
        if (state.isSyncingCloud) state.hasPendingCloudPush = true;
        return;
    }

    try {
        const gistId = getGithubGistId();
        const paperGroups = {};
        state.questions.forEach(q => {
            const pName = q.paperName || 'Default Paper';
            (paperGroups[pName] = paperGroups[pName] || []).push(q);
        });

        // Preserve the existing data timestamp so quota writes NEVER look like another device edited questions!
        const preservedDataTs = state.lastKnownCloudUpdatedAt || new Date().toISOString();
        const manifestPayload = {
            app: 'JEE Sorter Cloud Vault',
            updatedAt: preservedDataTs,
            dataUpdatedAt: preservedDataTs,
            updatedBy: getVaultClientId(),
            rateLimitUpdatedAt: new Date().toISOString(),
            totalQuestions: state.questions.length,
            rateLimit: state.rateLimit,
            papers: Object.keys(paperGroups).map(p => ({
                paperName: p,
                fileName: sanitizePaperFilename(p),
                count: paperGroups[p].length
            }))
        };

        const res = await fetch(`https://api.github.com/gists/${gistId}`, {
            method: 'PATCH',
            headers: {
                'Authorization': `Bearer ${token}`,
                'Accept': 'application/vnd.github+json',
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                files: {
                    'jee_vault_manifest.json': {
                        content: JSON.stringify(manifestPayload, null, 2)
                    }
                }
            })
        });
        if (res.ok && !state.lastKnownCloudUpdatedAt) {
            state.lastKnownCloudUpdatedAt = preservedDataTs;
            localStorage.setItem('jee_cloud_updated_at', preservedDataTs);
        }
    } catch (e) {
        console.warn('Failed to push rateLimit to Gist:', e);
    }
}

// Discovers the active generateContent Flash endpoint on your API key if Google's router returns 404 for gemini-3.8-flash
async function resolveActiveBackendEndpointForModel(preferredModelName, apiKey) {
    if (state.resolvedBackendModelCache[preferredModelName]) {
        return state.resolvedBackendModelCache[preferredModelName];
    }
    const isLite = preferredModelName.includes('lite');
    try {
        const listRes = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${apiKey}`);
        if (listRes.ok) {
            const listData = await listRes.json();
            const available = (listData.models || [])
                .filter(m => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes('generateContent'))
                .map(m => String(m.name || '').replace(/^models\//, ''));

            if (available.includes(preferredModelName)) {
                state.resolvedBackendModelCache[preferredModelName] = preferredModelName;
                return preferredModelName;
            }

            const flashCandidates = available.filter(name =>
                /flash/i.test(name) && !/8b|tts|audio|image|live|omni|native/i.test(name)
            );
            const scoreModel = (name) => {
                const isPre = /preview|exp|beta|latest/i.test(name);
                const vm = name.match(/gemini-(\d+(?:\.\d+)?)/i);
                const ver = vm ? parseFloat(vm[1]) : 0;
                const liteMatchBonus = (isLite === /lite/i.test(name)) ? 100 : 0;
                const stableBonus = isPre ? 0 : 25;
                return liteMatchBonus + stableBonus + ver * 5;
            };
            flashCandidates.sort((a, b) => scoreModel(b) - scoreModel(a));
            if (flashCandidates.length > 0) {
                state.resolvedBackendModelCache[preferredModelName] = flashCandidates[0];
                return flashCandidates[0];
            }
        }
    } catch (_) {}
    return preferredModelName;
}

        async function executeRateLimitedGeminiFetch(preferredModel, payload, abortSignal = null, onLog = null, maxRetries = 3) {
    const apiKey = getApiKey();
    if (!apiKey) throw new Error('Missing Gemini API Key in Settings.');

    let attempt = 0;
    let lastErrMsg = 'Unknown Gemini error';

    while (attempt <= maxRetries) {
        if (abortSignal?.aborted) throw new DOMException('Aborted', 'AbortError');

        // 1. Verify latest rate limit counters from GitHub Gist before sending
        await fetchRateLimitFromGist();

        const isAnyProgressDialogOpen = () => {
            const solverOpen = !document.getElementById('solverModal')?.classList.contains('hidden');
            const uploadOpen = !document.getElementById('uploadModal')?.classList.contains('hidden');
            return solverOpen || uploadOpen;
        };

        const sleepOneSecAbortable = () => new Promise((resolve, reject) => {
            const t = setTimeout(resolve, 1000);
            if (abortSignal) {
                if (abortSignal.aborted) {
                    clearTimeout(t);
                    reject(new DOMException('Aborted', 'AbortError'));
                    return;
                }
                abortSignal.addEventListener('abort', () => {
                    clearTimeout(t);
                    reject(new DOMException('Aborted', 'AbortError'));
                }, { once: true });
            }
        });

        // 2. Enforce 95 requests/day (IST)
        if (state.rateLimit.dailyCount >= MAX_DAILY_REQ_IST) {
            const msg = `Daily limit reached (${state.rateLimit.dailyCount}/${MAX_DAILY_REQ_IST} requests for ${state.rateLimit.dateIST} IST). Paused until midnight IST.`;
            if (onLog) onLog(`⛔ ${msg}`, 'error');
            if (!isAnyProgressDialogOpen()) {
                toast(msg, 'warn');
            }
            throw new Error(msg);
        }

        // 3. Enforce 4 requests/minute (Wait until the 60s window clears — live 1s dynamic log countdown!)
        const nowMs = Date.now();
        state.rateLimit.recentTimestamps = state.rateLimit.recentTimestamps.filter(ts => nowMs - ts < 60000);

        if (state.rateLimit.recentTimestamps.length >= MAX_RPM_REQ) {
            const oldestInWindow = state.rateLimit.recentTimestamps[0];
            const waitMs = Math.max(1000, 60500 - (nowMs - oldestInWindow));
            const waitSec = Math.ceil(waitMs / 1000);
            const waitMsg = `Rate limit guard (4 req/min): waiting ${waitSec}s for minute window to clear...`;
            const logLineEl = onLog ? onLog(`⏳ ${waitMsg}`, 'stitch') : null;

            // Suppress toast whenever the Solver or Upload dialog is currently open
            if (!isAnyProgressDialogOpen()) {
                toast(waitMsg, 'info');
            }

            for (let rem = waitSec; rem > 0; rem--) {
                if (abortSignal?.aborted) throw new DOMException('Aborted', 'AbortError');
                if (logLineEl) {
                    logLineEl.textContent = `• ⏳ Rate limit guard (4 req/min): waiting ${rem}s for minute window to clear...`;
                }
                const subEl = document.getElementById('solverModalSubText');
                if (subEl && state.isRunningBackgroundSolver) {
                    subEl.textContent = `Cooling down rate limit (4 req/min): resuming in ${rem}s...`;
                }
                const minTxt = document.getElementById('minSolverStatusText');
                if (minTxt && state.isRunningBackgroundSolver) {
                    minTxt.textContent = `Cooling down rate limit: resuming in ${rem}s...`;
                }
                const extSubEl = document.getElementById('extractSubText');
                if (extSubEl && state.isExtracting) {
                    extSubEl.textContent = `Cooling down rate limit (4 req/min): resuming in ${rem}s...`;
                }
                updateQuotaBadgesEverywhere();
                await sleepOneSecAbortable();
            }

            if (logLineEl) {
                logLineEl.className = 'font-bold'; logLineEl.style.color = 'var(--md-sys-color-success)';
                logLineEl.textContent = '• ✓ Rate limit cooldown complete — resuming...';
            }
            updateQuotaBadgesEverywhere();
            continue;
        }

        // 4. Dispatch request to preferred model (with 404 endpoint auto-discovery)
        let targetModel = state.resolvedBackendModelCache[preferredModel] || preferredModel;
        let apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${targetModel}:generateContent?key=${apiKey}`;

        try {
            let res = await fetch(apiUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
                signal: abortSignal
            });

            if (res.status === 404) {
                const resolved = await resolveActiveBackendEndpointForModel(preferredModel, apiKey);
                if (resolved && resolved !== targetModel) {
                    targetModel = resolved;
                    apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${targetModel}:generateContent?key=${apiKey}`;
                    res = await fetch(apiUrl, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify(payload),
                        signal: abortSignal
                    });
                }
            }

            // 5. ONLY count quota when the request SUCCEEDS (res.ok === true)!
            if (res.ok) {
                state.rateLimit.dailyCount += 1;
                state.rateLimit.recentTimestamps.push(Date.now());
                await saveRateLimitToGist();
                if (onLog) {
                    onLog(`📡 Request ${state.rateLimit.dailyCount}/${MAX_DAILY_REQ_IST} (IST) succeeded via ${preferredModel} [HTTP 200]`, 'info');
                }
                return res;
            }

            // Non-OK response (e.g. 503 High Demand, 429, 500) -> DO NOT increment quota!
            const errSnippet = (await res.text().catch(() => '')).slice(0, 130);
            lastErrMsg = `HTTP ${res.status}: ${errSnippet || res.statusText}`;

            const isRetryable = [429, 500, 502, 503, 504].includes(res.status);
            if (isRetryable && attempt < maxRetries) {
                attempt++;
                const backoffSec = Math.min(12, attempt * 3);
                const retryLogEl = onLog
                    ? onLog(`⚠️ Gemini busy/failed (${res.status}) — Quota NOT charged. Retrying (${attempt}/${maxRetries}) in ${backoffSec}s...`, 'stitch')
                    : null;
                for (let rem = backoffSec; rem > 0; rem--) {
                    if (abortSignal?.aborted) throw new DOMException('Aborted', 'AbortError');
                    if (retryLogEl) {
                        retryLogEl.textContent = `• ⚠️ Gemini busy/failed (${res.status}) — Quota NOT charged. Retrying (${attempt}/${maxRetries}) in ${rem}s...`;
                    }
                    await sleepOneSecAbortable();
                }
                if (retryLogEl) {
                    retryLogEl.textContent = `• ↻ Retrying request (${attempt}/${maxRetries}) now...`;
                }
                continue;
            }

            const failErr = new Error(lastErrMsg);
            failErr.code = 'GEMINI_FAILED';
            failErr.attempts = attempt + 1;
            throw failErr;
        } catch (netErr) {
            if (netErr.name === 'AbortError' || netErr.code === 'GEMINI_FAILED') throw netErr;
            lastErrMsg = netErr.message || 'Network failure';
            if (attempt < maxRetries) {
                attempt++;
                const backoffSec = attempt * 3;
                if (onLog) {
                    onLog(`⚠️ Network error (${lastErrMsg}) — Quota NOT charged. Retrying (${attempt}/${maxRetries}) in ${backoffSec}s...`, 'stitch');
                }
                await new Promise(r => setTimeout(r, backoffSec * 1000));
                continue;
            }
            const failErr = new Error(lastErrMsg);
            failErr.code = 'GEMINI_FAILED';
            failErr.attempts = attempt + 1;
            throw failErr;
        }
    }

    const finalErr = new Error(lastErrMsg);
    finalErr.code = 'GEMINI_FAILED';
    throw finalErr;
}


// ===================================================================
// 2-STAGE HYBRID PDF SLICER:
// Stage 1: Foolproof Local 2D Vector + Pixel-Ink Projection Slicer
// Stage 2: Sends Local Candidate Borders to Gemini 3.8 Flash to Verify & Refine
// ===================================================================
function inferSubjectAndChapterFromText(text, fallbackSubject = 'AUTO') {
    if (window.JEELocalVisionEngine?.classifyQuestion) {
        const res = window.JEELocalVisionEngine.classifyQuestion(text, {
            defaultSubject: fallbackSubject
        });
        return { subject: res.subject, chapter: res.chapter };
    }
    const hay = String(text || '').toLowerCase();

    const keywordRules = [
        { rx: /straight\s*line|slope|orthocentre|incentre|circumcentre|centroid|angle\s*bisector|median\s*through|altitude\s*through/i, subj: 'Mathematics', chap: 'Straight Lines' },
        { rx: /pair\s*of\s*line|homogen/i, subj: 'Mathematics', chap: 'Pair of Lines' },
        { rx: /circle|radical\s*axis|chord\s*of\s*contact/i, subj: 'Mathematics', chap: 'Circles' },
        { rx: /parabola|latus\s*rectum|focal\s*chord/i, subj: 'Mathematics', chap: 'Parabola' },
        { rx: /ellipse|eccentricity.*foci/i, subj: 'Mathematics', chap: 'Ellipse' },
        { rx: /hyperbola|asymptote/i, subj: 'Mathematics', chap: 'Hyperbola' },
        { rx: /quadratic|roots\s*of.*equation|discriminant/i, subj: 'Mathematics', chap: 'Quadratic Equations and Expressions' },
        { rx: /sequence|series|arithmetic\s*progression|geometric\s*progression/i, subj: 'Mathematics', chap: 'Sequence and Series' },
        { rx: /binomial|coefficient/i, subj: 'Mathematics', chap: 'Binomial Theorem for any index' },
        { rx: /permutation|combination|arrangement|ways/i, subj: 'Mathematics', chap: 'Permutations and Combinations' },
        { rx: /probability|dice|coins|bayes/i, subj: 'Mathematics', chap: 'Probability PU' },
        { rx: /matrix|matrices|determinant/i, subj: 'Mathematics', chap: 'Matrices & Determinants' },
        { rx: /limit|continuity|differentiability/i, subj: 'Mathematics', chap: 'Limits, Continuity & Differentiability' },
        { rx: /integral|integration|\bdx\b/i, subj: 'Mathematics', chap: 'Indefinite & Definite Integration' },
        { rx: /gravitation|hollow\s*sphere|gravitational\s*potential|escape\s*velocity|kepler/i, subj: 'Physics', chap: 'Gravitation' },
        { rx: /moment\s*of\s*inertia|rigid\s*body|angular\s*momentum|torque|rolling/i, subj: 'Physics', chap: 'Rigid Body Mechanics' },
        { rx: /center\s*of\s*mass|collision|impulse|restitution/i, subj: 'Physics', chap: 'COM, Momentum and Collision' },
        { rx: /work|kinetic\s*energy|potential\s*energy|spring/i, subj: 'Physics', chap: 'Work, Power and Energy' },
        { rx: /friction|pulley|tension|newton|block|incline| wedge/i, subj: 'Physics', chap: "Newton's Laws of Motion" },
        { rx: /projectile|trajectory|range/i, subj: 'Physics', chap: 'Projectile Motion' },
        { rx: /thermodynamics|adiabatic|isothermal|carnot|entropy/i, subj: 'Physics', chap: 'Thermodynamics' },
        { rx: /simple\s*harmonic|shm|oscillation|pendulum/i, subj: 'Physics', chap: 'Simple Harmonic Motion' },
        { rx: /electrostatic|coulomb|gauss|capacitor|electric\s*field/i, subj: 'Physics', chap: 'Electrostatics & Capacitors' },
        { rx: /acidity|basicity|goc|resonance|inductive|tautomer|iupac|alkane|alkene/i, subj: 'Chemistry', chap: 'GOC-I' },
        { rx: /mole\s*concept|molarity|stoichiometry|equivalent/i, subj: 'Chemistry', chap: 'Some Basic Concepts of Chemistry (Mole Concept)' },
        { rx: /atomic\s*structure|bohr|quantum\s*number|orbital/i, subj: 'Chemistry', chap: 'Atomic Structure' },
        { rx: /chemical\s*bonding|hybridisation|vsepr|mot/i, subj: 'Chemistry', chap: 'Chemical Bonding' },
        { rx: /equilibrium|kp|kc|ph\b|buffer|solubility/i, subj: 'Chemistry', chap: 'Ionic Equilibrium' }
    ];

    for (const rule of keywordRules) {
        if (rule.rx.test(hay)) {
            const finalSubj = (fallbackSubject && fallbackSubject !== 'AUTO') ? fallbackSubject : rule.subj;
            return { subject: finalSubj, chapter: rule.chap };
        }
    }

    const subj = (fallbackSubject && fallbackSubject !== 'AUTO') ? fallbackSubject : 'Physics';
    return { subject: subj, chapter: JEE_CHAPTERS[subj]?.[0] || 'General' };
}

// Stage 2: Sends Local Candidate Borders to Gemini 3.8 Flash so Gemini Verifies, Splits, or Corrects them!
async function verifyAndRefineBordersWithGemini(base64Jpeg, pageNum, localCandidates, abortSignal, onLog, ) {
    const selectedModel = getSelectedModel();
    const candidateSummary = (localCandidates || []).map((c, idx) => ({
        index: idx + 1,
        questionNumber: c.questionNumber,
        xmin: c.xmin,
        ymin: c.ymin,
        xmax: c.xmax,
        ymax: c.ymax,
        firstLineSnippet: (c.firstLineSnippet || '').slice(0, 60)
    }));

    const systemPrompt = `You are a precision 2D JEE Question Paper Border Verifier & Corrector.
We ran our local algorithm on Page ${pageNum} and proposed these candidate 2D bounding boxes (normalized 0 to 1000):
${JSON.stringify(candidateSummary)}

YOUR TASK:
1. Inspect the page image carefully (it may be 1-column, 2-column, boxed table rows, matrix-match, or integer/single-choice problems).
2. Verify each proposed box (\`xmin\`, \`ymin\`, \`xmax\`, \`ymax\` in 0..1000).
3. If our local algorithm merged 2 questions into 1 box, SPLIT them into separate entries!
4. If our local algorithm missed any question or cut off a diagram/option/fraction, ADJUST \`xmin\`, \`ymin\`, \`xmax\`, \`ymax\` so every single question on the page is 100% complete with 8-12 units of clean padding.
5. Classify \`subject\` ("Physics", "Chemistry", or "Mathematics") and \`chapter\`.`;

    const payload = {
        contents: [{
            role: "user",
            parts: [
                { text: `Verify and correct these ${candidateSummary.length} proposed 2D question borders on Page ${pageNum}. Output the final corrected list of all questions on this page.` },
                { inlineData: { mimeType: "image/jpeg", data: base64Jpeg } }
            ]
        }],
        systemInstruction: { parts: [{ text: systemPrompt }] },
        generationConfig: {
            temperature: 0.0,
            responseMimeType: "application/json",
            responseSchema: {
                type: "OBJECT",
                properties: {
                    questions: {
                        type: "ARRAY",
                        items: {
                            type: "OBJECT",
                            properties: {
                                questionNumber: { type: "STRING" },
                                firstLineSnippet: { type: "STRING" },
                                lastLineSnippet: { type: "STRING" },
                                subject: { type: "STRING", enum: ["Physics", "Chemistry", "Mathematics"] },
                                chapter: { type: "STRING" },
                                xmin: { type: "INTEGER" },
                                ymin: { type: "INTEGER" },
                                xmax: { type: "INTEGER" },
                                ymax: { type: "INTEGER" },
                                isContinuationFromPrevPage: { type: "BOOLEAN" },
                                continuesToNextPage: { type: "BOOLEAN" }
                            },
                            required: ["questionNumber", "subject", "chapter", "xmin", "ymin", "xmax", "ymax"]
                        }
                    }
                },
                required: ["questions"]
            }
        }
    };

    const res = await executeRateLimitedGeminiFetch(selectedModel, payload, abortSignal, onLog,2);
    if (!res.ok) {
        const errTxt = (await res.text()).slice(0, 140);
        throw new Error(`HTTP ${res.status}: ${errTxt}`);
    }
    const data = await res.json();
    const txt = data.candidates?.[0]?.content?.parts?.[0]?.text;
    const parsed = txt ? JSON.parse(txt) : { questions: [] };
    return parsed.questions || [];
}

function snap2DBoundaryToWhitespace(sourceCanvas, colLines, targetNormY, minAllowedNorm, maxAllowedNorm, xminNorm, xmaxNorm, preferDirection = 'UP') {
    let yNorm = Math.max(minAllowedNorm, Math.min(maxAllowedNorm, targetNormY));

    if (Array.isArray(colLines) && colLines.length > 0) {
        for (let pass = 0; pass < 3; pass++) {
            let adjusted = false;
            for (const line of colLines) {
                if (yNorm >= line.topNorm - 4 && yNorm <= line.botNorm + 4) {
                    if (preferDirection === 'UP') {
                        const candidate = Math.max(minAllowedNorm, line.topNorm - 6);
                        if (candidate < yNorm) { yNorm = candidate; adjusted = true; }
                    } else {
                        const candidate = Math.min(maxAllowedNorm, line.botNorm + 6);
                        if (candidate > yNorm) { yNorm = candidate; adjusted = true; }
                    }
                }
            }
            if (!adjusted) break;
        }
    }

    const w = sourceCanvas.width, h = sourceCanvas.height;
    const x0 = Math.max(4, Math.floor((xminNorm / 1000) * w) + 6);
    const x1 = Math.min(w - 4, Math.floor((xmaxNorm / 1000) * w) - 6);
    const colW = Math.max(20, x1 - x0);

    const searchUpNorm = preferDirection === 'UP' ? 36 : 14;
    const searchDownNorm = preferDirection === 'DOWN' ? 36 : 14;
    const startMinNorm = Math.max(minAllowedNorm, yNorm - searchUpNorm);
    const endMaxNorm = Math.min(maxAllowedNorm, yNorm + searchDownNorm);

    const minPx = Math.max(4, Math.floor((startMinNorm / 1000) * h));
    const maxPx = Math.min(h - 4, Math.floor((endMaxNorm / 1000) * h));
    const centerPx = Math.max(minPx, Math.min(maxPx, Math.floor((yNorm / 1000) * h)));
    if (maxPx <= minPx + 4) return Math.round(yNorm);

    const sliceH = maxPx - minPx + 1;
    const imgData = sourceCanvas.getContext('2d').getImageData(x0, minPx, colW, sliceH).data;
    const isRowWhite = new Array(sliceH).fill(true);

    for (let r = 0; r < sliceH; r++) {
        let darkPixels = 0;
        for (let x = 0; x < colW; x += 2) {
            const idx = (r * colW + x) * 4;
            if (imgData[idx] < 236 || imgData[idx + 1] < 236 || imgData[idx + 2] < 236) {
                if (++darkPixels > 1) { isRowWhite[r] = false; break; }
            }
        }
    }

    const startIdx = centerPx - minPx;
    if (preferDirection === 'UP') {
        for (let r = startIdx; r >= 2; r--) {
            if (isRowWhite[r] && isRowWhite[r - 1] && isRowWhite[r - 2]) {
                return Math.round(((minPx + r - 1) / h) * 1000);
            }
        }
    } else {
        for (let r = startIdx; r < sliceH - 2; r++) {
            if (isRowWhite[r] && isRowWhite[r + 1] && isRowWhite[r + 2]) {
                return Math.round(((minPx + r + 1) / h) * 1000);
            }
        }
    }
    return Math.round(yNorm);
}

function autoTrim2DWhitespace(canvas) {
    const ctx = canvas.getContext('2d'), w = canvas.width, h = canvas.height;
    if (h < 50 || w < 50) return canvas;
    const imgData = ctx.getImageData(0, 0, w, h).data;
    let topRow = 0, botRow = h - 1;

    for (let y = 0; y < h; y++) {
        let hasInk = false;
        for (let x = 8; x < w - 8; x += 2) {
            const idx = (y * w + x) * 4;
            if (imgData[idx] < 240 || imgData[idx + 1] < 240 || imgData[idx + 2] < 240) { hasInk = true; break; }
        }
        if (hasInk) { topRow = Math.max(0, y - 20); break; }
    }
    for (let y = h - 1; y >= topRow; y--) {
        let hasInk = false;
        for (let x = 8; x < w - 8; x += 2) {
            const idx = (y * w + x) * 4;
            if (imgData[idx] < 240 || imgData[idx + 1] < 240 || imgData[idx + 2] < 240) { hasInk = true; break; }
        }
        if (hasInk) { botRow = Math.min(h - 1, y + 20); break; }
    }

    const trimmedH = Math.max(44, botRow - topRow + 1);
    if (trimmedH >= h - 6) return canvas;
    const trimmed = document.createElement('canvas');
    trimmed.width = w; trimmed.height = trimmedH;
    const tCtx = trimmed.getContext('2d');
    tCtx.fillStyle = '#FFFFFF';
    tCtx.fillRect(0, 0, w, trimmedH);
    tCtx.drawImage(canvas, 0, topRow, w, trimmedH, 0, 0, w, trimmedH);
    return trimmed;
}

function crop2DSliceFromPage(sourceCanvas, xminNorm, xmaxNorm, yminNorm, ymaxNorm, padTop = 8, padBottom = 8) {
    const w = sourceCanvas.width, h = sourceCanvas.height;
    const safeXMin = Math.max(0, xminNorm - 6);
    const safeXMax = Math.min(1000, xmaxNorm + 6);
    const safeYMin = Math.max(0, yminNorm - padTop);
    const safeYMax = Math.min(1000, ymaxNorm + padBottom);

    const cropX = Math.floor((safeXMin / 1000) * w);
    const cropW = Math.max(60, Math.floor(((safeXMax - safeXMin) / 1000) * w));
    const cropY = Math.floor((safeYMin / 1000) * h);
    const cropH = Math.max(44, Math.floor(((safeYMax - safeYMin) / 1000) * h));

    const outW = Math.min(1100, cropW);
    const outH = Math.floor(cropH * (outW / cropW));

    const rawCanvas = document.createElement('canvas');
    rawCanvas.width = outW; rawCanvas.height = outH;
    const ctx = rawCanvas.getContext('2d');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, outW, outH);
    ctx.drawImage(sourceCanvas, cropX, cropY, cropW, cropH, 0, 0, outW, outH);

    const finalCanvas = autoTrim2DWhitespace(rawCanvas);
    return {
        canvas: finalCanvas,
        dataUrl: finalCanvas.toDataURL('image/jpeg', 0.89),
        aspectRatio: finalCanvas.height / finalCanvas.width
    };
}

// ===================================================================
// LIVE AI ANSWER KEY & HINT SOLVER ENGINE + REAL-TIME LOGS CONSOLE
// ===================================================================
function appendSolverLog(msg, tone = 'info') {
    const box = document.getElementById('solverLiveLog');
    if (!box) return null;
    const d = document.createElement('div');
    if (tone === 'success') { d.className = 'font-bold'; d.style.color = 'var(--md-sys-color-success)'; }
    else if (tone === 'stitch') { d.className = 'font-extrabold'; d.style.color = 'var(--md-sys-color-warning)'; }
    else if (tone === 'error') { d.className = 'font-extrabold'; d.style.color = 'var(--md-sys-color-error)'; }
    else { d.className = 'font-semibold'; d.style.color = 'var(--md-sys-color-primary)'; }
    d.textContent = `• ${msg}`;
    box.appendChild(d);
    box.scrollTop = box.scrollHeight;
    return d;
}

function formatRailFraction(rawText, fallback = '0/0') {
    const m = String(rawText || '').match(/(\d+\s*\/\s*\d+)/);
    return m ? m[1].replace(/\s+/g, '') : (String(rawText || '').trim() || fallback);
}

function updateRailVerticalProgress(kind, pct, rawCountText, tooltipText = '') {
    const cleanPct = Math.max(0, Math.min(100, Math.round(Number(pct) || 0)));
    const frac = formatRailFraction(rawCountText, kind === 'upload' ? '1/1' : '0/0');
    const isUp = kind === 'upload';
    if (isUp) {
        state.lastUploadPct = cleanPct;
        state.lastUploadCount = frac;
    } else {
        state.lastSolverPct = cleanPct;
        state.lastSolverCount = frac;
    }

    const badgeEl = document.getElementById(isUp ? 'railUploadDockBadge' : 'railSolverDockBadge');
    const pctEl = document.getElementById(isUp ? 'railUploadDockPct' : 'railSolverDockPct');
    const fillEl = document.getElementById(isUp ? 'railUploadVFill' : 'railSolverVFill');
    const btnEl = document.getElementById(isUp ? 'railUploadDockBtn' : 'railSolverDockBtn');

    if (badgeEl) badgeEl.textContent = frac;
    if (pctEl) pctEl.textContent = `${cleanPct}%`;
    if (fillEl) fillEl.style.height = `${cleanPct}%`;
    if (btnEl && tooltipText) btnEl.setAttribute('data-m3-tip', tooltipText);
}

function updateSolverProgressEverywhere(pct, countBadgeText, subStatusText) {
    const cBadge = document.getElementById('solverModalCountBadge');
    const sText = document.getElementById('solverModalSubText');
    if (cBadge) cBadge.textContent = countBadgeText;
    if (sText) sText.textContent = subStatusText;
    renderM3WavyProgress('solverModalWavyBarWrap', pct);

    const minBadge = document.getElementById('minSolverCountBadge');
    const minTxt = document.getElementById('minSolverStatusText');
    if (minBadge) minBadge.textContent = countBadgeText;
    if (minTxt) minTxt.textContent = subStatusText;
    renderM3WavyProgress('minSolverWaveWrap', pct);

    const topBadgeTxt = document.getElementById('solverStatusText');
    if (topBadgeTxt) topBadgeTxt.textContent = countBadgeText;
    updateRailVerticalProgress('solver', pct, countBadgeText, `${countBadgeText} • ${subStatusText}`);
    updateQuotaBadgesEverywhere();
    ensureM3MorphLoopRunning();
}

async function fetchSingleQuestionAnswerAndHint(q, abortSignal = null, onLog = null, opts = {}) {
    const apiKey = getApiKey();
    if (!apiKey || !q || !q.imageDataUrl) return null;
    const selectedModel = getSelectedModel();
    const base64Jpeg = q.imageDataUrl.split(',')[1];
    const verifiedAns = String(opts?.existingAnswerKey || '').trim();
    const hintOnlyMode = Boolean(verifiedAns && verifiedAns.toLowerCase() !== 'not solved yet');

    const promptText = hintOnlyMode
        ? `You are an expert IIT-JEE Advanced faculty tutor.
Analyze this JEE question image (${q.subject} - ${q.chapter}).
The official verified answer key is ALREADY KNOWN: "${verifiedAns}". Do NOT alter or dispute the answer key.
Write ONLY a sharp, high-yield \`hint\` in strictly 1 single sentence giving the core physical/chemical/mathematical principle or first setup step leading to the solution.`
        : `You are an expert IIT-JEE Advanced faculty solver.
Analyze this JEE question image (${q.subject} - ${q.chapter}).
1. Determine the exact final \`answerKey\` (e.g., "(B)", "(A, C)", "4", "18", or concise final expression).
2. Write a sharp, high-yield \`hint\` in strictly 1 single sentence that gives the core physical/chemical/mathematical principle or setup without giving away the full step-by-step algebra.`;

    const schemaProps = hintOnlyMode
        ? { hint: { type: "STRING" } }
        : { answerKey: { type: "STRING" }, hint: { type: "STRING" } };
    const schemaReq = hintOnlyMode ? ["hint"] : ["answerKey", "hint"];

    const payload = {
        contents: [{
            role: "user",
            parts: [
                { text: promptText },
                { inlineData: { mimeType: "image/jpeg", data: base64Jpeg } }
            ]
        }],
        generationConfig: {
            temperature: 0.1,
            responseMimeType: "application/json",
            responseSchema: {
                type: "OBJECT",
                properties: schemaProps,
                required: schemaReq
            }
        }
    };

    const res = await executeRateLimitedGeminiFetch(selectedModel, payload, abortSignal, onLog);
    if (!res.ok) {
        const errBody = (await res.text()).slice(0, 140);
        throw new Error(`HTTP ${res.status}: ${errBody}`);
    }
    const data = await res.json();
    const txt = data.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!txt) throw new Error('Empty response from Gemini');
    const parsed = JSON.parse(txt);
    return {
        answerKey: hintOnlyMode ? verifiedAns : String(parsed.answerKey || '').trim(),
        hint: String(parsed.hint || '').trim(),
        preservedAnswerKey: hintOnlyMode
    };
}

async function runBackgroundAnswerAndHintGenerator(openModal = true, forceMode = false) {
    if (state.isRunningBackgroundSolver) {
        if (openModal) window.app.openSolverModal();
        return;
    }
    if (!getApiKey()) {
        window.app.openSettingsModal(true, 'KEYS');
        toast('Please save your Gemini API Key first!', 'warn');
        return;
    }

    const isHintsOnlyMode = forceMode === 'HINTS_ONLY';
    const isReSolveAiMode = forceMode === true;

    // Expand packed Stems into individual subquestion jobs (stitched with their shared Stem image)
    // CRITICAL PROTECTION:
    //  - Default ("Solve Missing" & auto-after-import): ONLY queues questions with NO Answer Key!
    //    Any question that already has an answer key (from PDF, Bulk Key, Manual Edit, or earlier run) is SKIPPED!
    //  - "Hints Only": ONLY generates 1-line hints for questions that already have a verified Answer Key (never modifies the key!)
    //  - "Re-Solve AI": Re-solves AI-generated/unmapped questions while protecting PDF/Bulk/Manual answer keys!
    const targets = [];
    let skippedProtectedCount = 0;

    const considerUnit = (q, sq, subIdx) => {
        const rec = sq || q;
        const hasAns = hasValidAnswerKey(rec);
        const hasH = hasValidHint(rec);
        const protectedKey = isProtectedAnswerKey(rec);

        if (isHintsOnlyMode) {
            if (hasAns && !hasH) {
                targets.push({ parentId: q.id, subId: sq?.id || null, subIdx, isSub: Boolean(sq), preserveExistingKey: true });
            }
            return;
        }
        if (isReSolveAiMode) {
            if (protectedKey) {
                skippedProtectedCount++;
                return;
            }
            targets.push({ parentId: q.id, subId: sq?.id || null, subIdx, isSub: Boolean(sq), preserveExistingKey: false });
            return;
        }
        // Default: "Solve Missing" -> NEVER send questions that already have an Answer Key (e.g. from PDF)!
        if (hasAns) {
            skippedProtectedCount++;
            return;
        }
        targets.push({ parentId: q.id, subId: sq?.id || null, subIdx, isSub: Boolean(sq), preserveExistingKey: false });
    };

    for (const q of state.questions) {
        if (isStemQuestion(q)) {
            q.subQuestions.forEach((sq, subIdx) => considerUnit(q, sq, subIdx));
        } else {
            considerUnit(q, null, -1);
        }
    }

    if (openModal) window.app.openSolverModal();

    if (targets.length === 0) {
        const emptyMsg = isHintsOnlyMode
            ? '✓ All questions with Answer Keys already have 1-Line Hints!'
            : (skippedProtectedCount > 0
                ? `✓ All ${skippedProtectedCount} questions already have Answer Keys (PDF/existing keys protected — 0 sent to Gemini)!`
                : '✓ All questions in your vault already have Answer Keys!');
        appendSolverLog(emptyMsg, 'success');
        if (openModal) toast(emptyMsg, 'success');
        return;
    }

    state.isRunningBackgroundSolver = true;
    state.stopSolverRequested = false;
    state.solverAbortController = new AbortController();

    const badge = document.getElementById('solverStatusBadge');
    const spinner = document.getElementById('solverModalSpinner');
    const titleTxt = document.getElementById('solverStepTitleText');
    const stopBtn = document.getElementById('stopSolverBtn');
    const startBtn = document.getElementById('startSolverMissingBtn');
    const hintsBtn = document.getElementById('startSolverHintsOnlyBtn');
    const forceBtn = document.getElementById('startSolverForceAllBtn');
    const prevImg = document.getElementById('solverPreviewImg');
    const prevPh = document.getElementById('solverPreviewPlaceholder');

    if (badge) { badge.classList.remove('hidden'); badge.classList.add('inline-flex'); }
    if (spinner) spinner.classList.remove('hidden');
    if (titleTxt) {
        titleTxt.textContent = isHintsOnlyMode
            ? `Generating Hints for ${targets.length} Keyed Questions...`
            : `Solving ${targets.length} Unmapped Questions with ${getSelectedModel()}...`;
    }
    if (stopBtn) { stopBtn.classList.remove('hidden'); stopBtn.classList.add('inline-flex'); }
    if (startBtn) startBtn.disabled = true;
    if (hintsBtn) hintsBtn.disabled = true;
    if (forceBtn) forceBtn.disabled = true;

    document.getElementById('solverLiveLog').innerHTML = '';
    if (skippedProtectedCount > 0) {
        appendSolverLog(`🛡️ Skipped ${skippedProtectedCount} question${skippedProtectedCount === 1 ? '' : 's'} that already have Answer Keys (PDF/manual keys protected).`, 'success');
    }
    appendSolverLog(
        isHintsOnlyMode
            ? `Starting Hints-Only batch for ${targets.length} keyed questions (Answer Keys locked)...`
            : `Starting batch solver for ${targets.length} questions without Answer Keys using ${getSelectedModel()}...`,
        'info'
    );
    updateSolverProgressEverywhere(6, `Done 0/${targets.length}`, `Initializing ${getSelectedModel()}...`);

    let solvedSuccessCount = 0;

    try {
        for (let idx = 0; idx < targets.length; idx++) {
            if (state.stopSolverRequested) break;
            const job = targets[idx];
            const liveQ = state.questions.find(item => item.id === job.parentId);
            if (!liveQ) continue;
            const liveSub = job.isSub && isStemQuestion(liveQ)
                ? (liveQ.subQuestions.find(s => s.id === job.subId) || liveQ.subQuestions[job.subIdx])
                : null;
            if (job.isSub && !liveSub) continue;
            const targetRec = liveSub || liveQ;
            const dispQNum = liveSub ? `${liveSub.questionNumber} (Stem)` : liveQ.questionNumber;

            // Live double-guard: if an answer key was added externally while queued, never overwrite it!
            const liveHasKey = hasValidAnswerKey(targetRec);
            if (!isHintsOnlyMode && !isReSolveAiMode && liveHasKey) continue;

            if (prevImg && prevPh) {
                prevImg.src = liveSub?.imageDataUrl || liveQ.imageDataUrl;
                prevImg.classList.remove('hidden');
                prevPh.classList.add('hidden');
            }

            const pct = Math.max(8, Math.round(((idx + 1) / targets.length) * 100));
            updateSolverProgressEverywhere(
                pct,
                `Done ${solvedSuccessCount}/${targets.length}`,
                `${job.preserveExistingKey ? 'Hinting' : 'Solving'} Q.${dispQNum} (${liveQ.subject} • ${liveQ.chapter})...`
            );

            try {
                let payloadQ = liveQ;
                if (liveSub) {
                    const combined = await stitchCanvasesVertically(liveQ.imageDataUrl, liveSub.imageDataUrl);
                    payloadQ = { ...liveQ, questionNumber: liveSub.questionNumber, imageDataUrl: combined.dataUrl };
                }
                const existingKeyForGuard = (job.preserveExistingKey || isProtectedAnswerKey(targetRec)) ? targetRec.answerKey : '';
                const res = await fetchSingleQuestionAnswerAndHint(
                    payloadQ,
                    state.solverAbortController.signal,
                    (logMsg, tone) => appendSolverLog(logMsg, tone),
                    { existingAnswerKey: existingKeyForGuard }
                );
                if (res && (res.answerKey || res.hint)) {
                    if (!existingKeyForGuard && res.answerKey) {
                        targetRec.answerKey = res.answerKey;
                        targetRec.answerKeySource = 'GEMINI';
                    }
                    if (res.hint) {
                        targetRec.hint = res.hint;
                    } else if (!targetRec.hint) {
                        targetRec.hint = 'Apply fundamental chapter conservation/equilibrium equations.';
                    }
                    solvedSuccessCount++;
                    appendSolverLog(
                        `✓ Q.${dispQNum} (${liveQ.subject}): ${existingKeyForGuard ? `Key Kept (${targetRec.answerKey})` : `Ans = ${targetRec.answerKey}`} | Hint = ${(targetRec.hint || '').slice(0, 62)}...`,
                        'success'
                    );
                    updateSolverProgressEverywhere(
                        pct,
                        `Done ${solvedSuccessCount}/${targets.length}`,
                        `✓ Q.${dispQNum} → ${existingKeyForGuard ? 'Hint saved (Key kept)' : `Ans: ${targetRec.answerKey}`}`
                    );
                    if (state.activePadId === liveQ.id) refreshScratchpadTopBarAndHints();
                }
            } catch (err) {
                if (err.name === 'AbortError' || state.stopSolverRequested) break;
                appendSolverLog(`⚠ Q.${dispQNum} failed: ${err.message}`, 'error');
                if (String(err.message).includes('Daily limit reached')) {
                    break;
                }
            }
        }

        if (solvedSuccessCount > 0) {
            scheduleCloudAutoSync(true);
            toast(`Updated ${solvedSuccessCount} question${solvedSuccessCount === 1 ? '' : 's'} & synced to Cloud!`, 'success');
        }
    } finally {
        state.isRunningBackgroundSolver = false;
        state.isSolverMinimized = false;
        state.isSolverDockedToRail = false;
        if (badge) { badge.classList.add('hidden'); badge.classList.remove('inline-flex'); }
        if (spinner) spinner.classList.add('hidden');
        if (titleTxt) titleTxt.textContent = `Solver Finished (${solvedSuccessCount}/${targets.length} Updated)`;
        if (stopBtn) { stopBtn.classList.add('hidden'); stopBtn.classList.remove('inline-flex'); }
        if (startBtn) startBtn.disabled = false;
        if (hintsBtn) hintsBtn.disabled = false;
        if (forceBtn) forceBtn.disabled = false;
        syncMinimizedBarsAndRailUI();
        updateQuotaBadgesEverywhere();
    }
}
// ===================================================================
// MANUAL PER-QUESTION SOLVE TIMER & THEME ENGINE
// ===================================================================
function formatTimeSeconds(sec) {
    const total = Math.max(0, Math.floor(Number(sec) || 0));
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function initQuestionTimerIdle() {
    clearInterval(state.timerInterval);
    state.timerInterval = null;
    state.timerPaused = true;
    updateTimerUI();
}

function ensureTimerTicking() {
    clearInterval(state.timerInterval);
    state.timerInterval = setInterval(() => {
        if (state.timerPaused) return;
        const isPad = Boolean(state.activePadId);
        const activeId = state.activePadId || state.activePopupId;
        if (!activeId) return;
        const q = state.questions.find(i => i.id === Number(activeId));
        if (!q) return;
        const subIdx = isPad ? state.padSubIdx : state.popupSubIdx;
        const target = getActiveSubOrParent(q, subIdx);
        if (state.blindModeActive) {
            target.reattemptTime = (Number(target.reattemptTime) || 0) + 1;
        } else {
            target.timeSpent = (Number(target.timeSpent) || 0) + 1;
            if (target !== q) syncStemAggregateStatus(q);
        }
        updateTimerUI();
    }, 1000);
}

function stopQuestionTimer() {
    clearInterval(state.timerInterval);
    state.timerInterval = null;
    state.timerPaused = true;
}

function updateTimerUI() {
    const isPad = Boolean(state.activePadId);
    const activeId = state.activePadId || state.activePopupId;
    const q = state.questions.find(i => i.id === Number(activeId));
    const target = q ? getActiveSubOrParent(q, isPad ? state.padSubIdx : state.popupSubIdx) : null;
    const rawSec = state.blindModeActive ? (target?.reattemptTime || 0) : (target?.timeSpent || 0);
    const formatted = (state.blindModeActive ? 'R ' : '') + formatTimeSeconds(rawSec);

    const padTxt = document.getElementById('padTimerText');
    const padIcon = document.getElementById('padTimerIcon');
    if (padTxt) padTxt.textContent = formatted;
    if (padIcon) {
        padIcon.className = state.timerPaused ? 'ph-fill ph-play text-[10px]' : 'ph-fill ph-pause text-[10px]';
        padIcon.style.color = state.timerPaused ? 'var(--md-sys-color-success)' : 'var(--md-sys-color-warning)';
    }

    document.querySelectorAll('.popup-timer-text').forEach(el => {
        el.textContent = formatted;
    });
    document.querySelectorAll('.popup-timer-icon').forEach(el => {
        el.className = state.timerPaused ? 'popup-timer-icon ph-fill ph-play text-xs' : 'popup-timer-icon ph-fill ph-pause text-xs';
        el.style.color = state.timerPaused ? 'var(--md-sys-color-success)' : 'var(--md-sys-color-warning)';
    });
}

let activeDropdownAnchorEl = null;

function openCustomDropdown(anchorEl, options, currentVal, onSelectCallback) {
    const menu = document.getElementById('customDropdownMenu');
    const backdrop = document.getElementById('customDropdownBackdrop');
    if (!menu || !backdrop || !anchorEl) return;

    if (activeDropdownAnchorEl === anchorEl && !menu.classList.contains('hidden')) {
        closeCustomDropdown();
        return;
    }

    if (activeDropdownAnchorEl) {
        activeDropdownAnchorEl.classList.remove('is-dropdown-open');
    }
    activeDropdownAnchorEl = anchorEl;
    anchorEl.classList.add('is-dropdown-open');

    menu.classList.remove('is-ink-popover');
    const hasRichRows = options.some(o => o.badge !== undefined || typeof o.progressPct === 'number');
    menu.classList.toggle('has-rich-rows', hasRichRows);

    const renderOptBtn = (opt, idx) => {
        const isSel = String(opt.value) === String(currentVal);
        const hasProgress = typeof opt.progressPct === 'number';
        const pct = hasProgress ? Math.max(0, Math.min(100, Math.round(opt.progressPct))) : 0;
        const dividerHtml = (!opt.pinnedTop && !opt.pinnedFooter && opt.dividerTop) ? `<div class="m3-menu-divider"></div>` : '';

        if (hasProgress || opt.badge !== undefined) {
            const isComplete = hasProgress && pct >= 100;
            const iconCls = opt.icon || (isComplete ? 'ph-check-circle' : 'ph-file-text');
            const iconColor = isComplete && !isSel ? 'color: var(--md-sys-color-success);' : '';
            return `
                ${dividerHtml}
                <button type="button" data-idx="${idx}" class="m3-custom-menu-item m3-custom-menu-rich ${hasProgress ? 'has-progress' : ''} ${isSel ? 'selected' : ''}">
                    <span class="w-full flex items-center justify-between gap-2.5 min-w-0">
                        <span class="flex items-center gap-2 min-w-0 flex-1">
                            <i class="ph-bold ${escapeHtml(iconCls)} text-xs shrink-0 ${isSel ? '' : 'opacity-75'}" style="${iconColor}"></i>
                            <span class="truncate ${isSel ? 'font-extrabold' : 'font-semibold'}" title="${escapeHtml(opt.label)}">${escapeHtml(opt.label)}</span>
                        </span>
                        <span class="flex items-center gap-1.5 shrink-0">
                            ${opt.badge !== undefined ? `<span class="m3-menu-count-pill">${escapeHtml(opt.badge)}</span>` : ''}
                            ${isSel ? `<i class="ph-bold ph-check text-xs shrink-0"></i>` : ''}
                        </span>
                    </span>
                    ${hasProgress ? `
                        <span class="m3-menu-progress-track">
                            <span class="m3-menu-progress-fill ${isComplete ? 'is-complete' : ''}" style="width: ${pct}%;"></span>
                        </span>
                    ` : ''}
                </button>
            `;
        }

        return `
            ${dividerHtml}
            <button type="button" data-idx="${idx}" class="m3-custom-menu-item ${isSel ? 'selected' : ''} ${opt.danger ? 'is-danger' : ''}">
                <span class="flex items-center gap-2.5 min-w-0 flex-1">
                    ${opt.colorDot ? `<span class="w-3.5 h-3.5 rounded-full inline-block shrink-0" style="background:${opt.colorDot}; box-shadow: 0 0 0 1.5px color-mix(in srgb, var(--md-sys-color-on-surface) 22%, transparent);"></span>` : ''}
                    ${opt.icon ? `<i class="ph-bold ${escapeHtml(opt.icon)} text-sm shrink-0 ${opt.danger ? '' : 'opacity-80'}"></i>` : ''}
                    <span class="m3-menu-item-label">${escapeHtml(opt.label)}</span>
                </span>
                ${isSel ? `<i class="ph-bold ph-check text-xs shrink-0"></i>` : ''}
            </button>
        `;
    };

    if (hasRichRows) {
        const topHtml = [];
        const midHtml = [];
        const botHtml = [];
        options.forEach((opt, idx) => {
            const htmlRow = renderOptBtn(opt, idx);
            if (opt.pinnedTop) topHtml.push(htmlRow);
            else if (opt.pinnedFooter) botHtml.push(htmlRow);
            else midHtml.push(htmlRow);
        });
        menu.innerHTML = `
            ${topHtml.length ? `<div class="m3-menu-pinned-top">${topHtml.join('')}</div>` : ''}
            <div class="m3-menu-scroll-body">${midHtml.join('')}</div>
            ${botHtml.length ? `<div class="m3-menu-pinned-footer">${botHtml.join('')}</div>` : ''}
        `;
    } else {
        menu.innerHTML = options.map((opt, idx) => renderOptBtn(opt, idx)).join('');
    }

    menu.querySelectorAll('.m3-custom-menu-item').forEach(btn => {
        btn.onclick = (e) => {
            e.stopPropagation();
            const picked = options[Number(btn.getAttribute('data-idx'))];
            closeCustomDropdown();
            if (picked && onSelectCallback) onSelectCallback(picked.value, picked.label, picked);
        };
    });

    backdrop.classList.remove('hidden');
    menu.classList.remove('hidden');

    const rect = anchorEl.getBoundingClientRect();
    const maxViewportW = Math.max(220, window.innerWidth - 20);
    const targetW = Math.min(maxViewportW, Math.max(rect.width, hasRichRows ? 308 : 200));
    menu.style.width = `${Math.round(targetW)}px`;

    const menuW = menu.offsetWidth || targetW;
    const menuH = menu.offsetHeight || 200;

    let left = rect.left;
    if (left + menuW > window.innerWidth - 10) {
        left = Math.max(10, window.innerWidth - menuW - 10);
    }

    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    let top = rect.bottom + 6;
    if (menuH > spaceBelow && spaceAbove > spaceBelow) {
        top = Math.max(12, rect.top - menuH - 6);
    } else if (top + menuH > window.innerHeight - 12) {
        top = Math.max(12, window.innerHeight - menuH - 12);
    }

    menu.style.left = `${Math.round(left)}px`;
    menu.style.top = `${Math.round(top)}px`;
    BackNav.push('customDropdown', () => closeCustomDropdown());
    const selItem = menu.querySelector('.m3-custom-menu-item.selected');
    if (selItem) {
        requestAnimationFrame(() => selItem.scrollIntoView({ block: 'nearest' }));
    }
}

function closeCustomDropdown() {
    BackNav.pop('customDropdown');
    if (activeDropdownAnchorEl) {
        activeDropdownAnchorEl.classList.remove('is-dropdown-open');
        activeDropdownAnchorEl = null;
    }
    const menu = document.getElementById('customDropdownMenu');
    if (menu) {
        menu.classList.add('hidden');
        menu.classList.remove('is-ink-popover', 'has-rich-rows');
    }
    document.getElementById('customDropdownBackdrop')?.classList.add('hidden');
}

function hexToHsl(hex) {
    hex = String(hex || '#7c3aed').replace('#', '');
    if (hex.length === 3) hex = hex.split('').map(c => c + c).join('');
    const r = parseInt(hex.substring(0, 2), 16) / 255;
    const g = parseInt(hex.substring(2, 4), 16) / 255;
    const b = parseInt(hex.substring(4, 6), 16) / 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    let h = 0, s = 0, l = (max + min) / 2;
    if (max !== min) {
        const d = max - min;
        s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
        switch (max) {
            case r: h = (g - b) / d + (g < b ? 6 : 0); break;
            case g: h = (b - r) / d + 2; break;
            case b: h = (r - g) / d + 4; break;
        }
        h /= 6;
    }
    return { h: Math.round(h * 360), s: Math.round(s * 100), l: Math.round(l * 100) };
}

function hslToRelativeLuminance(hDeg, sPct, lPct) {
    const h = ((hDeg % 360) + 360) % 360;
    const s = Math.max(0, Math.min(1, sPct / 100));
    const l = Math.max(0, Math.min(1, lPct / 100));
    const c = (1 - Math.abs(2 * l - 1)) * s;
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    const m = l - c / 2;
    let r = 0, g = 0, b = 0;
    if (h < 60) { r = c; g = x; }
    else if (h < 120) { r = x; g = c; }
    else if (h < 180) { g = c; b = x; }
    else if (h < 240) { g = x; b = c; }
    else if (h < 300) { r = x; b = c; }
    else { r = c; b = x; }
    const lin = (u) => (u <= 0.03928 ? u / 12.92 : Math.pow((u + 0.055) / 1.055, 2.4));
    return 0.2126 * lin(r + m) + 0.7152 * lin(g + m) + 0.0722 * lin(b + m);
}

// Finds the exact HSL lightness for a given hue+saturation that achieves target perceptual luminance (0..1)
function solvePerceptualLightness(hDeg, sPct, targetLuminance) {
    let lo = 0, hi = 100;
    for (let step = 0; step < 14; step++) {
        const mid = (lo + hi) / 2;
        if (hslToRelativeLuminance(hDeg, sPct, mid) < targetLuminance) lo = mid;
        else hi = mid;
    }
    return Number(((lo + hi) / 2).toFixed(1));
}

function applyDarkPaperMode(enabled, persist = true) {
    const isOn = Boolean(enabled);
    document.documentElement.classList.toggle('m3-dark-paper', isOn);
    if (persist) localStorage.setItem('jee_dark_paper_mode', String(isOn));
    const chk = document.getElementById('darkPaperModeChk');
    if (chk) chk.checked = isOn;
    const railBtn = document.getElementById('railDarkPaperBtn');
    if (railBtn) railBtn.classList.toggle('active-state', isOn);
}

function applyMaterialThemeFromSeed(hexSeed, modeOverride = null, persist = true) {
    const cleanHex = /^#[0-9A-Fa-f]{6}$/.test(hexSeed) ? hexSeed : (localStorage.getItem('jee_m3_seed_color') || '#4f46e5');
    const mode = modeOverride || getThemeMode();
    const { h, s } = hexToHsl(cleanHex);
    const root = document.documentElement;
    const chroma = Math.max(58, Math.min(86, s));
    const hSec = (h + 18) % 360;
    const hTer = (h + 60) % 360;

    root.classList.toggle('dark', mode === 'dark');
    if (persist) {
        localStorage.setItem('jee_m3_theme_mode', mode);
        localStorage.setItem('jee_m3_seed_color', cleanHex);
    }

    const setRole = (name, val) => root.style.setProperty(`--md-sys-color-${name}`, val);

    if (mode === 'light') {
        // v6.8 Flagship Android 17 M3E Light Palette — Crisp Ceramic White Cards on Airy Seed-Tinted Canvas
        const pLight = solvePerceptualLightness(h, Math.min(88, chroma + 4), 0.145);
        const sLight = solvePerceptualLightness(hSec, 44, 0.16);
        const tLight = solvePerceptualLightness(hTer, 64, 0.145);

        setRole('primary', `hsl(${h}, ${Math.min(88, chroma + 4)}%, ${pLight}%)`);
        setRole('on-primary', `#ffffff`);
        setRole('primary-container', `hsl(${h}, 86%, 88%)`);
        setRole('on-primary-container', `hsl(${h}, 88%, ${solvePerceptualLightness(h, 88, 0.028)}%)`);

        setRole('secondary', `hsl(${hSec}, 44%, ${sLight}%)`);
        setRole('on-secondary', `#ffffff`);
        setRole('secondary-container', `hsl(${hSec}, 56%, 88%)`);
        setRole('on-secondary-container', `hsl(${hSec}, 60%, ${solvePerceptualLightness(hSec, 60, 0.032)}%)`);

        setRole('tertiary', `hsl(${hTer}, 64%, ${tLight}%)`);
        setRole('on-tertiary', `#ffffff`);
        setRole('tertiary-container', `hsl(${hTer}, 66%, 88%)`);
        setRole('on-tertiary-container', `hsl(${hTer}, 76%, ${solvePerceptualLightness(hTer, 76, 0.028)}%)`);

        // Airy Light Surface Ladder (Clean pastel-neutral tint, zero muddy concrete grays!)
        setRole('background', `hsl(${h}, 24%, 95.5%)`);
        setRole('surface', `hsl(${h}, 24%, 95.5%)`);
        setRole('surface-container-lowest', `#ffffff`);
        setRole('surface-container-low', `hsl(${h}, 22%, 97.5%)`);
        setRole('surface-container', `hsl(${h}, 22%, 94%)`);
        setRole('surface-container-high', `hsl(${h}, 20%, 91.5%)`);
        setRole('surface-container-highest', `hsl(${h}, 18%, 88.5%)`);

        setRole('on-surface', `hsl(${h}, 24%, 11%)`);
        setRole('on-surface-variant', `hsl(${h}, 14%, 34%)`);
        setRole('outline', `hsl(${h}, 14%, 50%)`);
        setRole('outline-variant', `hsl(${h}, 20%, 82%)`);

        setRole('error', `hsl(354, 80%, 46%)`);
        setRole('on-error', `#ffffff`);
        setRole('error-container', `hsl(354, 92%, 93%)`);
        setRole('on-error-container', `hsl(354, 80%, 20%)`);
        setRole('success', `hsl(154, 74%, 32%)`);
        setRole('on-success', `#ffffff`);
        setRole('success-container', `hsl(154, 70%, 90%)`);
        setRole('on-success-container', `hsl(154, 80%, 15%)`);
        setRole('warning', `hsl(35, 88%, 38%)`);
        setRole('on-warning', `#ffffff`);
        setRole('warning-container', `hsl(40, 94%, 90%)`);
        setRole('on-warning-container', `hsl(35, 86%, 17%)`);

        setRole('inverse-surface', `hsl(${h}, 20%, 15%)`);
        setRole('inverse-on-surface', `hsl(${h}, 18%, 96%)`);
        setRole('inverse-primary', `hsl(${h}, ${chroma}%, ${solvePerceptualLightness(h, chroma, 0.56)}%)`);
        setRole('scrim', `hsla(${h}, 26%, 12%, 0.24)`);

        root.style.setProperty('--md-sys-elevation-1', `0 1px 3px hsla(${h}, 30%, 15%, 0.06), 0 1px 2px hsla(${h}, 30%, 15%, 0.04)`);
        root.style.setProperty('--md-sys-elevation-2', `0 6px 18px -4px hsla(${h}, 32%, 15%, 0.10), 0 2px 6px hsla(${h}, 30%, 15%, 0.05)`);
        root.style.setProperty('--md-sys-elevation-3', `0 16px 36px -8px hsla(${h}, 32%, 15%, 0.15), 0 4px 12px -2px hsla(${h}, 30%, 15%, 0.07)`);
    } else {
        // Luminance-calibrated Dark M3E roles (Tone 80 / 20 / 30 / 90 perceptual targets)
        const pDark = solvePerceptualLightness(h, chroma, 0.54);
        const onPDark = solvePerceptualLightness(h, Math.min(82, chroma), 0.032);
        const pContDark = solvePerceptualLightness(h, Math.min(68, chroma), 0.088);

        const sDark = solvePerceptualLightness(hSec, 42, 0.52);
        const sContDark = solvePerceptualLightness(hSec, 32, 0.072);

        const tDark = solvePerceptualLightness(hTer, 54, 0.52);
        const tContDark = solvePerceptualLightness(hTer, 44, 0.075);

        setRole('primary', `hsl(${h}, ${chroma}%, ${pDark}%)`);
        setRole('on-primary', `hsl(${h}, ${Math.min(82, chroma)}%, ${onPDark}%)`);
        setRole('primary-container', `hsl(${h}, ${Math.min(68, chroma)}%, ${pContDark}%)`);
        setRole('on-primary-container', `hsl(${h}, 92%, 93%)`);

        setRole('secondary', `hsl(${hSec}, 42%, ${sDark}%)`);
        setRole('on-secondary', `hsl(${hSec}, 44%, 13%)`);
        setRole('secondary-container', `hsl(${hSec}, 32%, ${sContDark}%)`);
        setRole('on-secondary-container', `hsl(${hSec}, 86%, 91%)`);

        setRole('tertiary', `hsl(${hTer}, 54%, ${tDark}%)`);
        setRole('on-tertiary', `hsl(${hTer}, 64%, 11%)`);
        setRole('tertiary-container', `hsl(${hTer}, 44%, ${tContDark}%)`);
        setRole('on-tertiary-container', `hsl(${hTer}, 86%, 91%)`);

        // Authentic Low-Chroma Dark Tonal Surface Ladder (7%–10% neutral tint so accents pop cleanly!)
        setRole('background', `hsl(${h}, 10%, 6.5%)`);
        setRole('surface', `hsl(${h}, 10%, 6.5%)`);
        setRole('surface-container-lowest', `hsl(${h}, 11%, 4.5%)`);
        setRole('surface-container-low', `hsl(${h}, 9%, 10%)`);
        setRole('surface-container', `hsl(${h}, 9%, 12.5%)`);
        setRole('surface-container-high', `hsl(${h}, 9%, 16.5%)`);
        setRole('surface-container-highest', `hsl(${h}, 9%, 21%)`);

        setRole('on-surface', `hsl(${h}, 12%, 94%)`);
        setRole('on-surface-variant', `hsl(${h}, 8%, 70%)`);
        setRole('outline', `hsl(${h}, 9%, 42%)`);
        setRole('outline-variant', `hsl(${h}, 10%, 24%)`);

        setRole('error', `hsl(354, 88%, 74%)`);
        setRole('on-error', `hsl(354, 74%, 14%)`);
        setRole('error-container', `hsl(354, 52%, 25%)`);
        setRole('on-error-container', `hsl(354, 96%, 92%)`);
        setRole('success', `hsl(154, 62%, 62%)`);
        setRole('on-success', `hsl(154, 80%, 10%)`);
        setRole('success-container', `hsl(154, 44%, 20%)`);
        setRole('on-success-container', `hsl(154, 86%, 90%)`);
        setRole('warning', `hsl(38, 90%, 68%)`);
        setRole('on-warning', `hsl(38, 82%, 12%)`);
        setRole('warning-container', `hsl(38, 52%, 22%)`);
        setRole('on-warning-container', `hsl(38, 94%, 91%)`);

        setRole('inverse-surface', `hsl(${h}, 10%, 91%)`);
        setRole('inverse-on-surface', `hsl(${h}, 12%, 12%)`);
        setRole('inverse-primary', `hsl(${h}, ${Math.min(82, chroma)}%, ${solvePerceptualLightness(h, Math.min(82, chroma), 0.15)}%)`);
        setRole('scrim', `hsla(${h}, 24%, 4%, 0.42)`);

        root.style.setProperty('--md-sys-elevation-1', `0 1px 3px rgba(0, 0, 0, 0.26), 0 1px 2px rgba(0, 0, 0, 0.18)`);
        root.style.setProperty('--md-sys-elevation-2', `0 4px 14px -2px rgba(0, 0, 0, 0.36), 0 2px 6px rgba(0, 0, 0, 0.22)`);
        root.style.setProperty('--md-sys-elevation-3', `0 14px 32px -6px rgba(0, 0, 0, 0.52), 0 4px 12px -2px rgba(0, 0, 0, 0.28)`);
    }

    document.getElementById('themeModeDarkBtn')?.classList.toggle('active', mode === 'dark');
    document.getElementById('themeModeLightBtn')?.classList.toggle('active', mode === 'light');
    const railThemeIcon = document.getElementById('railThemeIcon');
    if (railThemeIcon) {
        railThemeIcon.className = mode === 'dark' ? 'ph-bold ph-sun text-base' : 'ph-bold ph-moon text-base';
    }
    const mobileThemeIcon = document.getElementById('mobileThemeIcon');
    if (mobileThemeIcon) {
        mobileThemeIcon.className = mode === 'dark' ? 'ph-bold ph-sun text-sm' : 'ph-bold ph-moon text-sm';
    }
    requestAnimationFrame(() => updateAllSegmentedGliders());

    const customPreview = document.getElementById('customColorSwatchPreview');
    if (customPreview) customPreview.style.background = cleanHex;
    const customHexLbl = document.getElementById('customColorHexLabel');
    if (customHexLbl) customHexLbl.textContent = cleanHex.toUpperCase();

    document.querySelectorAll('.m3-swatch-btn[data-seed-hex]').forEach(btn => {
        const isMatch = (btn.getAttribute('data-seed-hex') || '').toLowerCase() === cleanHex.toLowerCase();
        btn.classList.toggle('active-swatch', isMatch);
    });

    renderDrawerChapters();
    if (!waveAnimFrame && waveInstances.size > 0) {
        waveAnimFrame = requestAnimationFrame(stepAllWavyBars);
    }
}

// ===================================================================
// 100% LOCAL MATERIAL 3 EXPRESSIVE COLOR SEED PICKER ENGINE (v4.4)
// ===================================================================
const CP_PRESET_SEEDS = [
    '#7c3aed', '#4f46e5', '#2563eb', '#0284c7', '#0891b2', '#0d9488',
    '#059669', '#65a30d', '#d97706', '#ea580c', '#e11d48', '#db2777'
];

const cpState = {
    origHex: '#7c3aed',
    h: 263,
    s: 0.76,
    v: 0.93,
    hex: '#7c3aed',
    bound: false
};

function hexToRgbObj(hex) {
    const clean = String(hex || '#7c3aed').replace('#', '');
    const full = clean.length === 3 ? clean.split('').map(c => c + c).join('') : clean.padEnd(6, '0');
    return {
        r: parseInt(full.slice(0, 2), 16) || 0,
        g: parseInt(full.slice(2, 4), 16) || 0,
        b: parseInt(full.slice(4, 6), 16) || 0
    };
}

function rgbToHexStr(r, g, b) {
    const to2 = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
    return `#${to2(r)}${to2(g)}${to2(b)}`;
}

function rgbToHsv(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const d = max - min;
    let h = 0;
    if (d !== 0) {
        if (max === r) h = ((g - b) / d) % 6;
        else if (max === g) h = (b - r) / d + 2;
        else h = (r - g) / d + 4;
        h = Math.round(h * 60);
        if (h < 0) h += 360;
    }
    const s = max === 0 ? 0 : d / max;
    return { h, s, v: max };
}

function hsvToRgb(h, s, v) {
    const c = v * s;
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    const m = v - c;
    let r = 0, g = 0, b = 0;
    if (h < 60) { r = c; g = x; }
    else if (h < 120) { r = x; g = c; }
    else if (h < 180) { g = c; b = x; }
    else if (h < 240) { g = x; b = c; }
    else if (h < 300) { r = x; b = c; }
    else { r = c; b = x; }
    return {
        r: Math.round((r + m) * 255),
        g: Math.round((g + m) * 255),
        b: Math.round((b + m) * 255)
    };
}

function cpDrawCanvasesAndUI(liveApply = true) {
    const svCanvas = document.getElementById('cpSvCanvas');
    const hueCanvas = document.getElementById('cpHueCanvas');
    const svThumb = document.getElementById('cpSvThumb');
    const hueThumb = document.getElementById('cpHueThumb');
    if (!svCanvas || !hueCanvas) return;

    // Draw Hue Bar
    const hw = Math.max(200, hueCanvas.clientWidth || 300);
    const hh = Math.max(16, hueCanvas.clientHeight || 20);
    if (hueCanvas.width !== hw || hueCanvas.height !== hh) {
        hueCanvas.width = hw; hueCanvas.height = hh;
    }
    const hCtx = hueCanvas.getContext('2d');
    const hGrad = hCtx.createLinearGradient(0, 0, hw, 0);
    [0, 60, 120, 180, 240, 300, 360].forEach(deg => {
        hGrad.addColorStop(deg / 360, `hsl(${deg}, 100%, 50%)`);
    });
    hCtx.fillStyle = hGrad;
    hCtx.fillRect(0, 0, hw, hh);

    // Draw 2D Saturation x Value Canvas
    const sw = Math.max(200, svCanvas.clientWidth || 300);
    const sh = Math.max(120, svCanvas.clientHeight || 176);
    if (svCanvas.width !== sw || svCanvas.height !== sh) {
        svCanvas.width = sw; svCanvas.height = sh;
    }
    const sCtx = svCanvas.getContext('2d');
    sCtx.fillStyle = `hsl(${cpState.h}, 100%, 50%)`;
    sCtx.fillRect(0, 0, sw, sh);

    const whiteGrad = sCtx.createLinearGradient(0, 0, sw, 0);
    whiteGrad.addColorStop(0, '#ffffff');
    whiteGrad.addColorStop(1, 'rgba(255,255,255,0)');
    sCtx.fillStyle = whiteGrad;
    sCtx.fillRect(0, 0, sw, sh);

    const blackGrad = sCtx.createLinearGradient(0, 0, 0, sh);
    blackGrad.addColorStop(0, 'rgba(0,0,0,0)');
    blackGrad.addColorStop(1, '#000000');
    sCtx.fillStyle = blackGrad;
    sCtx.fillRect(0, 0, sw, sh);

    const rgb = hsvToRgb(cpState.h, cpState.s, cpState.v);
    cpState.hex = rgbToHexStr(rgb.r, rgb.g, rgb.b);

    if (svThumb) {
        svThumb.style.left = `${(cpState.s * 100).toFixed(2)}%`;
        svThumb.style.top = `${((1 - cpState.v) * 100).toFixed(2)}%`;
        svThumb.style.background = cpState.hex;
    }
    if (hueThumb) {
        hueThumb.style.left = `${((cpState.h / 360) * 100).toFixed(2)}%`;
        hueThumb.style.background = `hsl(${cpState.h}, 100%, 50%)`;
    }

    const liveSwatch = document.getElementById('cpLiveSwatch');
    if (liveSwatch) liveSwatch.style.background = cpState.hex;
    const hexInp = document.getElementById('cpHexInput');
    if (hexInp && document.activeElement !== hexInp) {
        hexInp.value = cpState.hex.toUpperCase();
    }

    document.querySelectorAll('#cpPresetsGrid .cp-preset-dot').forEach(btn => {
        const isMatch = (btn.getAttribute('data-cp-hex') || '').toLowerCase() === cpState.hex.toLowerCase();
        btn.classList.toggle('is-active', isMatch);
        const ic = btn.querySelector('i');
        if (ic) ic.classList.toggle('opacity-0', !isMatch);
    });

    if (liveApply) {
        applyMaterialThemeFromSeed(cpState.hex, getThemeMode(), false);
    }
}

function initCustomColorPickerEvents() {
    if (cpState.bound) return;
    cpState.bound = true;

    const svWrap = document.getElementById('cpSvWrap');
    const hueWrap = document.getElementById('cpHueWrap');
    const presetsGrid = document.getElementById('cpPresetsGrid');

    if (presetsGrid) {
        presetsGrid.innerHTML = CP_PRESET_SEEDS.map(hex => `
            <button type="button" data-cp-hex="${hex}" onclick="window.app.cpPickPreset('${hex}')" class="cp-preset-dot" style="background: ${hex};" title="${hex.toUpperCase()}">
                <i class="ph-bold ph-check text-white text-xs opacity-0 drop-shadow"></i>
            </button>
        `).join('');
    }

    if (svWrap) {
        const updateSV = (clientX, clientY) => {
            const r = svWrap.getBoundingClientRect();
            cpState.s = Math.max(0, Math.min(1, (clientX - r.left) / Math.max(1, r.width)));
            cpState.v = Math.max(0.08, Math.min(1, 1 - (clientY - r.top) / Math.max(1, r.height)));
            cpDrawCanvasesAndUI(true);
        };
        svWrap.onpointerdown = (e) => {
            e.preventDefault();
            svWrap.setPointerCapture(e.pointerId);
            updateSV(e.clientX, e.clientY);
            const onMove = (ev) => updateSV(ev.clientX, ev.clientY);
            const onUp = () => {
                window.removeEventListener('pointermove', onMove);
                window.removeEventListener('pointerup', onUp);
                window.removeEventListener('pointercancel', onUp);
            };
            window.addEventListener('pointermove', onMove);
            window.addEventListener('pointerup', onUp);
            window.addEventListener('pointercancel', onUp);
        };
    }

    if (hueWrap) {
        const updateHue = (clientX) => {
            const r = hueWrap.getBoundingClientRect();
            const frac = Math.max(0, Math.min(0.999, (clientX - r.left) / Math.max(1, r.width)));
            cpState.h = Math.round(frac * 360);
            cpDrawCanvasesAndUI(true);
        };
        hueWrap.onpointerdown = (e) => {
            e.preventDefault();
            hueWrap.setPointerCapture(e.pointerId);
            updateHue(e.clientX);
            const onMove = (ev) => updateHue(ev.clientX);
            const onUp = () => {
                window.removeEventListener('pointermove', onMove);
                window.removeEventListener('pointerup', onUp);
                window.removeEventListener('pointercancel', onUp);
            };
            window.addEventListener('pointermove', onMove);
            window.addEventListener('pointerup', onUp);
            window.addEventListener('pointercancel', onUp);
        };
    }
}

function initSwipeableStatusSegmentedBar() {
    const bar = document.getElementById('statusSegmentedBar');
    if (!bar) return;
    let isPointerDown = false;
    let startX = 0;

    const pickStatusAtPoint = (clientX, clientY) => {
        const el = document.elementFromPoint(clientX, clientY);
        const btn = el?.closest?.('.status-btn');
        if (btn) {
            const st = btn.getAttribute('data-status');
            if (st && st !== state.status) window.app.setStatus(st);
        }
    };

    bar.addEventListener('pointerdown', (e) => {
        isPointerDown = true;
        startX = e.clientX;
    });
    bar.addEventListener('pointermove', (e) => {
        if (!isPointerDown || Math.abs(e.clientX - startX) < 8) return;
        pickStatusAtPoint(e.clientX, e.clientY);
    });
    window.addEventListener('pointerup', () => { isPointerDown = false; });
    window.addEventListener('pointercancel', () => { isPointerDown = false; });
}

function toast(msg, type = 'info') {
    const box = document.getElementById('toastBox');
    if (!box) return;
    const isWarn = type === 'warn';
    const isSuccess = type === 'success';
    const el = document.createElement('div');
    el.className = `m3-android-toast ${isWarn ? 'is-warn' : ''}`;
    const iconName = isWarn ? 'ph-warning-circle' : (isSuccess ? 'ph-check' : 'ph-sparkle');
    el.innerHTML = `
        <span class="m3-android-toast-badge"><i class="ph-bold ${iconName}"></i></span>
        <span class="truncate">${escapeHtml(msg)}</span>
    `;

    const dismiss = () => {
        if (el._dismissed) return;
        el._dismissed = true;
        el.classList.add('is-exiting');
        setTimeout(() => el.remove(), 200);
    };
    el.onclick = dismiss;
    // Android System Toast replaces previous passive toast cleanly
    while (box.children.length >= 2) {
        box.firstElementChild?.remove();
    }
    box.appendChild(el);
    setTimeout(dismiss, isWarn ? 3200 : 2500);
}

function showUndoSnackbar(msg, actionLabel = 'Undo', onAction = null, durationMs = 5000) {
    const host = document.getElementById('snackbarBox');
    if (!host) return;
    host.innerHTML = '';
    const el = document.createElement('div');
    el.className = 'm3-undo-snackbar';
    el.innerHTML = `
        <span class="leading-snug">${escapeHtml(msg)}</span>
        <button type="button" class="m3-undo-snackbar-btn">${escapeHtml(actionLabel)}</button>
    `;
    const dismiss = () => {
        if (el._dismissed) return;
        el._dismissed = true;
        el.classList.add('is-exiting');
        setTimeout(() => el.remove(), 200);
    };
    el.querySelector('.m3-undo-snackbar-btn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        dismiss();
        if (typeof onAction === 'function') onAction();
    });
    host.appendChild(el);
    setTimeout(dismiss, durationMs);
}

// ===================================================================
// v8.3 #2: REUSABLE M3E FROSTED PROMPT & CONFIRM SYSTEM DIALOG
// ===================================================================
let activeM3SysDialogResolver = null;
let activeM3SysDialogIsPrompt = false;

function openM3SystemDialog({
    title = 'Confirm Action',
    message = '',
    icon = 'ph-question',
    isPrompt = false,
    defaultValue = '',
    placeholder = '',
    confirmLabel = 'Confirm',
    confirmIcon = 'ph-check',
    danger = false
} = {}) {
    return new Promise((resolve) => {
        activeM3SysDialogResolver = resolve;
        activeM3SysDialogIsPrompt = Boolean(isPrompt);

        const titleEl = document.getElementById('m3SysDlgTitle');
        const msgEl = document.getElementById('m3SysDlgMessage');
        const iconWrap = document.getElementById('m3SysDlgIconWrap');
        const iconEl = document.getElementById('m3SysDlgIcon');
        const inpWrap = document.getElementById('m3SysDlgInputWrap');
        const inpEl = document.getElementById('m3SysDlgInput');
        const confirmBtn = document.getElementById('m3SysDlgConfirmBtn');
        const confirmLbl = document.getElementById('m3SysDlgConfirmLabel');
        const confirmIconEl = document.getElementById('m3SysDlgConfirmIcon');

        if (titleEl) titleEl.textContent = title;
        if (msgEl) {
            msgEl.textContent = message;
            msgEl.classList.toggle('hidden', !message);
        }
        if (iconEl) iconEl.className = `ph-bold ${icon} text-xl`;
        if (iconWrap) {
            iconWrap.className = `w-11 h-11 m3-cookie-12 flex items-center justify-center shrink-0 ${danger ? 'm3-badge-error' : 'm3-primary-pill'}`;
        }
        if (confirmBtn) {
            confirmBtn.className = `h-10 px-5 ${danger ? 'm3-btn-error' : 'm3-btn-filled'} text-xs flex items-center gap-1.5`;
        }
        if (confirmLbl) confirmLbl.textContent = confirmLabel;
        if (confirmIconEl) confirmIconEl.className = `ph-bold ${confirmIcon} text-sm`;

        if (inpWrap && inpEl) {
            inpWrap.classList.toggle('hidden', !isPrompt);
            if (isPrompt) {
                inpEl.value = defaultValue || '';
                inpEl.placeholder = placeholder || '';
            }
        }

        animateModalOpen('m3SystemDialogModal');
        if (isPrompt && inpEl) {
            setTimeout(() => { inpEl.focus(); inpEl.select(); }, 90);
        } else {
            setTimeout(() => confirmBtn?.focus(), 90);
        }
    });
}

function openM3PromptDialog(opts) {
    return openM3SystemDialog({ icon: 'ph-pencil-simple', confirmLabel: 'Save', ...opts, isPrompt: true });
}

function openM3ConfirmDialog(opts) {
    return openM3SystemDialog({ icon: 'ph-warning-circle', confirmLabel: 'Confirm', ...opts, isPrompt: false });
}


// ===================================================================
// MATERIAL 3 EXPRESSIVE INTERACTION SYSTEMS (v4.0):
// 1. Delegated Tactile Ripple Wave
// 2. Inverse-Surface Rich Tooltip Controller
// 3. Dynamic Active-Track Slider Synchronizer (Standard & Centered)
// ===================================================================
function initM3Ripples() {
    if (document._m3RippleBound) return;
    document._m3RippleBound = true;
    const RIPPLE_SELECTOR = '.m3-interactive, .m3-btn-filled, .m3-btn-tonal, .m3-btn-error, .m3-btn-error-tonal, .m3-btn-success, .m3-seg-btn, .m3-exp-btn, .m3-icon-group-btn, .m3-group-item, .m3-custom-menu-item, .m3-extended-fab, .m3-fab-menu-item, .m3-dropdown-trigger, .m3-dropdown-field, .m3-swatch-btn, .m3-filter-chip, .m3-stepper-btn, .m3-nudge-btn, .br-palette-pill, .m3-custom-color-trigger, .m3-rail-dest, .m3-bottom-dest, .m3-split-lead, .m3-split-trail, .m3-float-tool-btn, .syl-chip';

    document.addEventListener('pointerdown', (e) => {
        const target = e.target?.closest?.(RIPPLE_SELECTOR);
        if (!target || target.disabled || target.tagName === 'INPUT') return;
        // Avoid double ripple when clicking an interactive control nested inside an .m3-group-item
        if (target.classList.contains('m3-group-item') && e.target.closest('button, input, a')) return;

        const rect = target.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const size = Math.max(rect.width, rect.height);
        const wave = document.createElement('span');
        wave.className = 'm3-ripple-wave';
        wave.style.width = `${size}px`;
        wave.style.height = `${size}px`;
        wave.style.left = `${e.clientX - rect.left - size / 2}px`;
        wave.style.top = `${e.clientY - rect.top - size / 2}px`;
        target.appendChild(wave);
        wave.addEventListener('animationend', () => wave.remove(), { once: true });
    }, { passive: true });
}

function initM3Tooltips() {
    if (document._m3TooltipBound) return;
    document._m3TooltipBound = true;
    const tipEl = document.getElementById('m3Tooltip');
    if (!tipEl) return;

    let showTimer = null;
    let activeTarget = null;

    const hideTip = () => {
        clearTimeout(showTimer);
        activeTarget = null;
        tipEl.classList.remove('visible');
    };

    const showTipFor = (el) => {
        const text = el.getAttribute('data-m3-tip') || el.getAttribute('title');
        if (!text || !text.trim()) return;
        if (el.hasAttribute('title')) {
            el.setAttribute('data-m3-tip', text);
            el.removeAttribute('title');
        }
        activeTarget = el;
        tipEl.textContent = text;
        tipEl.classList.remove('visible');
        tipEl.style.left = '-9999px';
        tipEl.style.top = '-9999px';

        requestAnimationFrame(() => {
            if (activeTarget !== el || !document.body.contains(el)) return;
            const r = el.getBoundingClientRect();
            const tw = tipEl.offsetWidth || 120;
            const th = tipEl.offsetHeight || 28;

            let left = r.left + (r.width - tw) / 2;
            left = Math.max(8, Math.min(window.innerWidth - tw - 8, left));
            let top = r.bottom + 8;
            if (top + th > window.innerHeight - 10) {
                top = Math.max(8, r.top - th - 8);
            }
            tipEl.style.left = `${Math.round(left)}px`;
            tipEl.style.top = `${Math.round(top)}px`;
            tipEl.classList.add('visible');
        });
    };

    document.addEventListener('pointerover', (e) => {
        if (e.pointerType === 'touch') return;
        const el = e.target?.closest?.('[title], [data-m3-tip]');
        if (!el) return;
        if (el === activeTarget) return;
        clearTimeout(showTimer);
        showTimer = setTimeout(() => showTipFor(el), 380);
    });

    document.addEventListener('pointerout', (e) => {
        if (!activeTarget) { clearTimeout(showTimer); return; }
        const related = e.relatedTarget;
        if (!related || !activeTarget.contains(related)) hideTip();
    });

    document.addEventListener('pointerdown', hideTip, { passive: true });
    window.addEventListener('scroll', hideTip, true);
    window.addEventListener('blur', hideTip);
}

function updateM3SliderTrack(sliderEl) {
    if (!sliderEl) return;
    const min = Number(sliderEl.min ?? 0);
    const max = Number(sliderEl.max ?? 100);
    const val = Number(sliderEl.value ?? 0);
    const span = Math.max(0.0001, max - min);
    const pct = Math.max(0, Math.min(100, ((val - min) / span) * 100));

    // Centered slider detection (e.g. angle slider -15..+15 fills outward from 50%)
    if (min < 0 && max > 0) {
        const zeroPct = ((0 - min) / span) * 100;
        sliderEl.style.setProperty('--slider-start', `${Math.min(zeroPct, pct).toFixed(2)}%`);
        sliderEl.style.setProperty('--slider-end', `${Math.max(zeroPct, pct).toFixed(2)}%`);
    } else {
        sliderEl.style.setProperty('--slider-start', '0%');
        sliderEl.style.setProperty('--slider-end', `${pct.toFixed(2)}%`);
    }
    sliderEl.style.setProperty('--slider-pct', `${pct.toFixed(2)}%`);
}

let sliderBubbleHideTimer = null;
function positionM3SliderBubble(sliderEl, show = true) {
    const bubble = document.getElementById('m3SliderBubble');
    if (!bubble || !sliderEl) return;
    if (!show) {
        bubble.classList.remove('visible');
        return;
    }
    const min = Number(sliderEl.min ?? 0);
    const max = Number(sliderEl.max ?? 100);
    const val = Number(sliderEl.value ?? 0);
    const frac = Math.max(0, Math.min(1, (val - min) / Math.max(0.0001, max - min)));
    const rect = sliderEl.getBoundingClientRect();
    const isAngle = sliderEl.id === 'imageDeskewSlider';
    bubble.textContent = isAngle ? `${val.toFixed(1)}°` : `${Math.round(val)}%`;
    const thumbX = rect.left + 8 + frac * Math.max(0, rect.width - 16);
    const clampedX = Math.max(28, Math.min(window.innerWidth - 28, thumbX));
    bubble.style.left = `${Math.round(clampedX)}px`;
    bubble.style.top = `${Math.max(8, Math.round(rect.top - 36))}px`;
    bubble.classList.add('visible');
    clearTimeout(sliderBubbleHideTimer);
    sliderBubbleHideTimer = setTimeout(() => bubble.classList.remove('visible'), 1100);
}

function initM3Sliders() {
    document.querySelectorAll('input[type="range"].split-slider').forEach(updateM3SliderTrack);
    if (document._m3SliderBound) return;
    document._m3SliderBound = true;
    document.addEventListener('input', (e) => {
        if (e.target && e.target.matches('input[type="range"].split-slider')) {
            updateM3SliderTrack(e.target);
            positionM3SliderBubble(e.target, true);
        }
    });
    document.addEventListener('pointerdown', (e) => {
        if (e.target && e.target.matches('input[type="range"].split-slider')) {
            positionM3SliderBubble(e.target, true);
        }
    }, { passive: true });
    const hideBubble = () => positionM3SliderBubble(document.activeElement, false);
    window.addEventListener('pointerup', hideBubble, { passive: true });
    window.addEventListener('pointercancel', hideBubble, { passive: true });
}

// Image Import & Auto-Deskew
function estimateImageSkewAngle(img) {
    const w = 360;
    const h = Math.max(80, Math.round((img.height / (img.width || 1)) * w));
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h).data;

    const ink = new Uint8Array(w * h);
    let sumLuma = 0;
    for (let i = 0; i < w * h; i++) {
        sumLuma += (data[i * 4] * 0.299 + data[i * 4 + 1] * 0.587 + data[i * 4 + 2] * 0.114);
    }
    const thresh = (sumLuma / (w * h)) * 0.82;
    for (let i = 0; i < w * h; i++) {
        const luma = data[i * 4] * 0.299 + data[i * 4 + 1] * 0.587 + data[i * 4 + 2] * 0.114;
        ink[i] = luma < thresh ? 1 : 0;
    }

    let bestAngle = 0, maxVariance = -1;
    const cx = w / 2, cy = h / 2;

    for (let deg = -12; deg <= 12; deg += 0.4) {
        const rad = (deg * Math.PI) / 180;
        const sinA = Math.sin(rad), cosA = Math.cos(rad);
        const rowCounts = new Int32Array(h);

        for (let y = 6; y < h - 6; y += 2) {
            for (let x = 10; x < w - 10; x += 2) {
                if (ink[y * w + x]) {
                    const projY = Math.round(cy - (x - cx) * sinA + (y - cy) * cosA);
                    if (projY >= 0 && projY < h) rowCounts[projY]++;
                }
            }
        }

        let variance = 0;
        for (let r = 1; r < h; r++) {
            const diff = rowCounts[r] - rowCounts[r - 1];
            variance += diff * diff;
        }
        if (variance > maxVariance) {
            maxVariance = variance;
            bestAngle = deg;
        }
    }
    return Math.abs(bestAngle) < 0.45 ? 0 : +bestAngle.toFixed(1);
}

function renderDeskewedAndCleanedImage(img, angleDeg, cleanContrast = true) {
    const canvas = document.getElementById('imageImportCanvas');
    if (!canvas || !img) return null;

    const scale = Math.min(1, 1200 / Math.max(img.width, 1));
    const w = Math.round(img.width * scale);
    const h = Math.round(img.height * scale);
    canvas.width = w;
    canvas.height = h;

    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, w, h);

    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.rotate((Number(angleDeg) * Math.PI) / 180);
    ctx.drawImage(img, -w / 2, -h / 2, w, h);
    ctx.restore();

    if (cleanContrast) {
        const imgData = ctx.getImageData(0, 0, w, h);
        const d = imgData.data;
        for (let i = 0; i < d.length; i += 4) {
            const luma = d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114;
            if (luma > 205) {
                d[i] = 255; d[i + 1] = 255; d[i + 2] = 255;
            } else {
                const darkened = Math.max(0, Math.round((luma - 30) * 0.85));
                d[i] = darkened; d[i + 1] = darkened; d[i + 2] = darkened;
            }
        }
        ctx.putImageData(imgData, 0, 0);
    }
    return canvas;
}

async function loadSingleImageForImport(fileOrBlob, labelName = 'Image') {
    if (!fileOrBlob) return;
    const url = URL.createObjectURL(fileOrBlob);
    const img = new Image();
    img.onload = () => {
        URL.revokeObjectURL(url);
        state.importMode = 'IMAGE';
        state.importRawImg = img;
        state.pdfDoc = null;

        document.getElementById('selectedFileLabel').textContent = labelName;
        document.getElementById('selectedFileTypeBadge').textContent = 'Detected: Question Photo / Screenshot • Auto-Deskew Active';
        document.getElementById('unifiedFileIcon').className = 'ph-duotone ph-image text-2xl';
        document.getElementById('pdfSetupSubView').classList.add('hidden');
        document.getElementById('pdfSetupSubView').classList.remove('grid');
        document.getElementById('imageSetupSubView').classList.remove('hidden');

        const startBtn = document.getElementById('startExtractBtn');
        const startLbl = document.getElementById('startExtractBtnLbl');
        if (startBtn) startBtn.disabled = false;
        if (startLbl) startLbl.textContent = 'Add Question Image';

        const detectedAngle = estimateImageSkewAngle(img);
        state.importDeskewAngle = detectedAngle;
        document.getElementById('imageDeskewSlider').value = detectedAngle;
        updateM3SliderTrack(document.getElementById('imageDeskewSlider'));
        document.getElementById('imageDeskewVal').textContent = `${detectedAngle}°`;
        renderDeskewedAndCleanedImage(img, detectedAngle, document.getElementById('imageCleanContrastChk').checked);
    };
    img.src = url;
}


// ===================================================================
// SUBJECT-WISE TEST SYLLABUS SCOPE PICKER HELPERS (v4.5)
// ===================================================================
function getCanonicalChaptersForSubject(subj) {
    if (window.JEELocalChapterEngine?.CANONICAL_CHAPTERS?.[subj]) {
        return window.JEELocalChapterEngine.CANONICAL_CHAPTERS[subj];
    }
    return JEE_CHAPTERS[subj] || [];
}

function getActivePdfSyllabusScope() {
    const scope = state.pdfSyllabusScope || { Physics: [], Chemistry: [], Mathematics: [] };
    const total = (scope.Physics?.length || 0) + (scope.Chemistry?.length || 0) + (scope.Mathematics?.length || 0);
    if (total === 0) return null;
    return {
        Physics: [...(scope.Physics || [])],
        Chemistry: [...(scope.Chemistry || [])],
        Mathematics: [...(scope.Mathematics || [])]
    };
}

function resetPdfSyllabusScope() {
    state.pdfSyllabusOpen = false;
    state.pdfSyllabusActiveTab = 'Physics';
    state.pdfSyllabusScope = { Physics: [], Chemistry: [], Mathematics: [] };
    const searchInp = document.getElementById('pdfSyllabusSearchInput');
    if (searchInp) searchInp.value = '';
    const body = document.getElementById('pdfSyllabusBody');
    if (body) body.classList.add('hidden');
    const caret = document.getElementById('pdfSyllabusCaretIcon');
    if (caret) caret.style.transform = '';
    renderPdfSyllabusPickerUI();
}

function renderPdfSyllabusPickerUI() {
    const scope = state.pdfSyllabusScope;
    const activeTab = state.pdfSyllabusActiveTab || 'Physics';
    const filterTxt = (document.getElementById('pdfSyllabusSearchInput')?.value || '').trim().toLowerCase();

    const pLen = scope.Physics.length;
    const cLen = scope.Chemistry.length;
    const mLen = scope.Mathematics.length;
    const total = pLen + cLen + mLen;

    const pill = document.getElementById('pdfSyllabusSummaryPill');
    if (pill) {
        if (total === 0) {
            pill.textContent = 'All Chapters';
            pill.className = 'px-2.5 py-1 rounded-full m3-surface-high text-[10px] font-extrabold';
        } else {
            const parts = [];
            if (pLen) parts.push(`P:${pLen}`);
            if (cLen) parts.push(`C:${cLen}`);
            if (mLen) parts.push(`M:${mLen}`);
            pill.textContent = `${total} selected (${parts.join(' ')})`;
            pill.className = 'px-2.5 py-0.5 rounded-full m3-primary-pill text-[10px] font-extrabold';
        }
    }

    ['Physics', 'Chemistry', 'Mathematics'].forEach(subj => {
        const tabBtn = document.getElementById(`pdfSylTab_${subj}`);
        const cntEl = document.getElementById(`pdfSylCount_${subj}`);
        if (tabBtn) tabBtn.classList.toggle('active', subj === activeTab);
        if (cntEl) cntEl.textContent = scope[subj].length > 0 ? `(${scope[subj].length})` : '';
    });
    requestAnimationFrame(() => updateAllSegmentedGliders());

    const grid = document.getElementById('pdfSyllabusChipGrid');
    if (grid) {
        const allChaps = getCanonicalChaptersForSubject(activeTab);
        const selSet = new Set(scope[activeTab]);
        const filtered = allChaps.filter(ch => !filterTxt || ch.toLowerCase().includes(filterTxt));
        grid.innerHTML = filtered.length === 0
            ? `<div class="text-[11px] m3-text-muted italic px-1 py-1">No matching chapters in ${activeTab}</div>`
            : filtered.map(ch => {
                const isSel = selSet.has(ch);
                const safeCh = ch.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
                return `
                    <button type="button" onclick="window.app.togglePdfSyllabusChapter('${activeTab}', '${safeCh}')" class="syl-chip ${isSel ? 'is-selected' : ''}">
                        ${isSel ? `<i class="ph-bold ph-check text-[10px]"></i>` : ''}
                        <span>${ch}</span>
                    </button>
                `;
            }).join('');
    }

    const strip = document.getElementById('pdfSyllabusSelectedStrip');
    if (strip) {
        if (total === 0) {
            strip.classList.add('hidden');
            strip.classList.remove('flex');
            strip.innerHTML = '';
        } else {
            strip.classList.remove('hidden');
            strip.classList.add('flex');
            const badges = [];
            for (const [subj, shortTag] of [['Physics', 'P'], ['Chemistry', 'C'], ['Mathematics', 'M']]) {
                for (const ch of scope[subj]) {
                    const safeCh = ch.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
                    badges.push(`
                        <button type="button" onclick="window.app.togglePdfSyllabusChapter('${subj}', '${safeCh}')" class="syl-selected-pill" title="Remove ${ch}">
                            <span class="opacity-70">${shortTag}:</span>
                            <span>${ch}</span>
                            <i class="ph-bold ph-x text-[9px] ml-0.5"></i>
                        </button>
                    `);
                }
            }
            strip.innerHTML = badges.join('');
        }
    }
}

async function onUnifiedFileSelected(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name || '');

    if (isPdf) {
        state.importMode = 'PDF';
        state.importRawImg = null;
        document.getElementById('selectedFileLabel').textContent = file.name;
        document.getElementById('selectedFileTypeBadge').textContent = 'Detected: PDF Test Paper • Local Slicer + Gemini 3.8 Flash Border Verifier Ready';
        document.getElementById('unifiedFileIcon').className = 'ph-duotone ph-file-pdf text-2xl';
        document.getElementById('imageSetupSubView').classList.add('hidden');
        document.getElementById('pdfSetupSubView').classList.remove('hidden');
        document.getElementById('pdfSetupSubView').classList.add('grid');

        const titleEl = document.getElementById('paperTitleInput');
        if (!titleEl.value.trim()) titleEl.value = file.name.replace(/\.pdf$/i, '').replace(/_/g, ' ');

        try {
            const buf = await file.arrayBuffer();
            state.pdfDoc = await pdfjsLib.getDocument({ data: buf }).promise;
            document.getElementById('startPageInput').value = 1;
            document.getElementById('endPageInput').value = state.pdfDoc.numPages;
            document.getElementById('startExtractBtn').disabled = false;
            document.getElementById('startExtractBtnLbl').textContent = 'Extract Questions';
            resetPdfSyllabusScope();
            toast(`Loaded PDF (${state.pdfDoc.numPages} pages)`, 'success');
            if (document.getElementById('pdfUseLocalAiBordersChk')?.checked) {
                window.app.refreshLocalAiBorderStatus(false);
            }
        } catch (_) {
            toast('Could not read PDF file', 'warn');
        }
    } else if (file.type.startsWith('image/') || /\.(png|jpe?g|webp|bmp|gif)$/i.test(file.name || '')) {
        await loadSingleImageForImport(file, file.name);
    } else {
        toast('Unsupported file format. Select a PDF or Image.', 'warn');
    }
    e.target.value = '';
}

async function classifyAndSolveImportedImageWithGemini(base64Jpeg) {
    const apiKey = getApiKey();
    if (!apiKey) return null;
    const selectedModel = getSelectedModel();

    const allChaps = [...JEE_CHAPTERS.Physics, ...JEE_CHAPTERS.Chemistry, ...JEE_CHAPTERS.Mathematics];
    const payload = {
        contents: [{
            role: "user",
            parts: [
                { text: "Classify this question into Physics, Chemistry, or Mathematics, pick its chapter, extract the question number if visible, and provide a 1-sentence hint and final answerKey." },
                { inlineData: { mimeType: "image/jpeg", data: base64Jpeg } }
            ]
        }],
        generationConfig: {
            temperature: 0.1,
            responseMimeType: "application/json",
            responseSchema: {
                type: "OBJECT",
                properties: {
                    questionNumber: { type: "STRING" },
                    subject: { type: "STRING", enum: ["Physics", "Chemistry", "Mathematics"] },
                    chapter: { type: "STRING", enum: allChaps },
                    answerKey: { type: "STRING" },
                    hint: { type: "STRING" }
                },
                required: ["subject", "chapter", "answerKey", "hint"]
            }
        }
    };

    try {
        const res = await executeRateLimitedGeminiFetch(selectedModel, payload);
        if (!res.ok) return null;
        const data = await res.json();
        const txt = data.candidates?.[0]?.content?.parts?.[0]?.text;
        return txt ? JSON.parse(txt) : null;
    } catch (_) {
        return null;
    }
}

function cleanQuestionTextOnly(rawText) {
    if (!rawText) return '';
    const lines = String(rawText).split(/\r?\n/);
    const cleanLines = [];

    for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line) continue;
        // Skip pure lone punctuation or bare page numbers
        if (/^[\W_]+$/.test(line) || /^\d{1,2}$/.test(line)) continue;
        const hasLetters = /[a-zA-Z]/.test(line);
        const hasSciFormula = /(?:=|->|⇌|⇄|Δ|∆|μ|µ|ω|λ|θ|π|√|\^|\/|\b(?:pH|pKa|pKb|Ksp|Kp|Kc|SN1|SN2|E1|E2|SHM|COM|IUPAC|VSEPR|CFSE|GI|OI|POS|COS|CH3|CH2|C6H6|COOH|CHO|OH|NH2|H2O|HCl|H2SO4|NaOH|KMnO4|O3|Br2|HBr|N\/m|m\/s|kJ|mol|eV|Hz|dB)\b)/i.test(line);

        if (hasLetters || hasSciFormula) {
            cleanLines.push(line);
        }
    }
    return (cleanLines.length > 0 ? cleanLines.join(' ') : String(rawText))
        .replace(/\s+/g, ' ')
        .trim();
}

async function getLocalTesseractWorker() {
    if (!state.ocrWorker) state.ocrWorker = await Tesseract.createWorker('eng');
    return state.ocrWorker;
}

async function recognizeImageTextWithTesseract(imageSource) {
    try {
        const worker = await getLocalTesseractWorker();
        const ret = await worker.recognize(imageSource);
        return cleanQuestionTextOnly(ret?.data?.text || '');
    } catch (_) {
        return '';
    }
}

async function runBackgroundLocalOcrForExistingQuestions(manualNotify = false) {
    if (state.isRunningBackgroundOcr) {
        if (manualNotify) toast('Local OCR indexing is already running!', 'info');
        return;
    }
    const targets = manualNotify
        ? state.questions
        : state.questions.filter(q => !q.ocrText || String(q.ocrText).trim().length < 15);

    if (targets.length === 0) {
        if (manualNotify) toast('All questions already have clean OCR text indexed ✓', 'success');
        return;
    }

    state.isRunningBackgroundOcr = true;
    const badge = document.getElementById('ocrStatusBadge');
    const badgeTxt = document.getElementById('ocrStatusText');
    const settingsBtnLbl = document.getElementById('settingsOcrBtnLabel');
    const settingsOcrWave = document.getElementById('settingsOcrWavyBar');
    if (badge) { badge.classList.remove('hidden'); badge.classList.add('inline-flex'); }
    if (settingsOcrWave) settingsOcrWave.classList.remove('hidden');

    let completed = 0, updatedAny = false;
    try {
        for (const q of targets) {
            if (!state.questions.some(item => item.id === q.id)) continue;
            completed++;
            const pct = Math.round((completed / targets.length) * 100);
            if (badgeTxt) badgeTxt.textContent = `${completed}/${targets.length}`;
            if (settingsBtnLbl) settingsBtnLbl.textContent = `Indexing Question ${completed} of ${targets.length} (${pct}%)...`;
            if (settingsOcrWave) renderM3WavyProgress(settingsOcrWave, pct);

            const extracted = await recognizeImageTextWithTesseract(q.imageDataUrl);
            const fallback = `${q.firstLineSnippet || ''} ${q.lastLineSnippet || ''}`.trim();
            q.ocrText = cleanQuestionTextOnly(`${extracted} ${fallback}`) || `Q.${q.questionNumber}`;
            updatedAny = true;
            if (state.search) renderFeed();
        }
        if (updatedAny) {
            scheduleCloudAutoSync(true);
            if (manualNotify) toast(`Indexed clean question text for ${completed} questions!`, 'success');
        }
    } finally {
        state.isRunningBackgroundOcr = false;
        if (badge) { badge.classList.add('hidden'); badge.classList.remove('inline-flex'); }
        if (settingsOcrWave) settingsOcrWave.classList.add('hidden');
        if (settingsBtnLbl) settingsBtnLbl.textContent = 'Re-Index Clean Question Text OCR';
    }
}

function updateApiKeyIndicator() {
    const dot = document.getElementById('apiKeyDot');
    if (!dot) return;
    if (getApiKey()) {
        dot.className = 'w-2 h-2 rounded-full absolute top-2 right-2';
        dot.style.background = 'var(--md-sys-color-primary)';
    } else {
        dot.className = 'w-2 h-2 rounded-full animate-ping absolute top-2 right-2';
        dot.style.background = 'var(--md-sys-color-warning)';
    }
}

function updateCloudStatusUI(status = 'idle', detail = '') {
    const syncBtn = document.getElementById('syncHeaderBtn');
    const icon = document.getElementById('cloudStatusIcon');
    const txt = document.getElementById('cloudStatusText');
    const dot = document.getElementById('syncPendingDot');
    const infoEl = document.getElementById('cloudLastSyncInfo');
    const settingsCloudWave = document.getElementById('settingsCloudWavyBar');
    if (!syncBtn || !icon || !txt) return;

    const lastSync = localStorage.getItem('jee_cloud_last_sync') || '';
    const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
    const hasPending = Boolean(state.hasUnsyncedLocalChanges || state.hasPendingCloudPush || cloudSyncTimer);

    if (dot) {
        dot.classList.toggle('hidden', status === 'syncing' || (!hasPending && !isOffline));
    }

    if (status === 'syncing') {
        setSyncButtonExpressiveProgress(true);
        if (settingsCloudWave) {
            settingsCloudWave.classList.remove('hidden');
            renderM3WavyProgress(settingsCloudWave, 75);
        }
        txt.textContent = detail || 'Sync';
        syncBtn.setAttribute('data-m3-tip', 'Syncing with GitHub Cloud...');
    } else if (isOffline) {
        setSyncButtonExpressiveProgress(false);
        if (settingsCloudWave) settingsCloudWave.classList.add('hidden');
        syncBtn.classList.remove('active-state');
        icon.className = 'ph-bold ph-cloud-slash text-sm';
        icon.style.color = 'var(--md-sys-color-warning)';
        txt.textContent = hasPending ? 'Queued' : 'Offline';
        syncBtn.setAttribute('data-m3-tip', hasPending
            ? 'Offline — changes saved locally & will auto-sync when online'
            : 'Offline — working from local IndexedDB cache');
    } else if (status === 'error') {
        setSyncButtonExpressiveProgress(false);
        if (settingsCloudWave) settingsCloudWave.classList.add('hidden');
        syncBtn.classList.remove('active-state');
        icon.className = 'ph-bold ph-cloud-warning text-sm';
        icon.style.color = 'var(--md-sys-color-error)';
        txt.textContent = 'Err';
        syncBtn.setAttribute('data-m3-tip', detail ? `Cloud Sync Error: ${detail}` : 'Cloud Sync Error — tap to retry');
        if (infoEl && detail) infoEl.textContent = `Last Cloud Error: ${detail}`;
    } else {
        setSyncButtonExpressiveProgress(false);
        if (settingsCloudWave) settingsCloudWave.classList.add('hidden');
        syncBtn.classList.remove('active-state');
        icon.className = hasPending ? 'ph-bold ph-cloud-arrow-up text-sm' : 'ph-bold ph-cloud-check text-sm';
        icon.style.color = hasPending ? 'var(--md-sys-color-warning)' : 'var(--md-primary)';
        txt.textContent = `${state.questions.length}`;
        syncBtn.setAttribute('data-m3-tip', hasPending
            ? 'Unsynced local edits queued — syncing shortly (tap to push now)'
            : `All ${state.questions.length} questions synced with GitHub Cloud`);
        if (infoEl) {
            const lStats = (window.JEELocalChapterEngine || window.JEELocalVisionEngine)?.getLearningStats?.();
            const lNote = lStats?.totalCorrections ? ` • Learned: ${lStats.totalCorrections} rules` : '';
            infoEl.textContent = lastSync
                ? `Last Cloud Sync: ${lastSync}${lNote} • Gist ID: ${DEFAULT_GIST_ID}`
                : `Linked Gist ID: ${DEFAULT_GIST_ID}${lNote}`;
        }
    }
}

let aspectUpdateTimer = null;
function ensureQuestionAspectRatio(q) {
    if (typeof q.aspectRatio === 'number' && q.aspectRatio > 0) return;
    q.aspectRatio = 0.42;
    const img = new Image();
    img.onload = () => {
        if (img.width > 0) {
            q.aspectRatio = img.height / img.width;
            const plane = document.getElementById('mainFeedContainer')?.firstElementChild;
            const isAnimatingPlane = plane && (
                plane.classList.contains('m3-feed-portal-reveal') ||
                plane.classList.contains('m3-plane-glide-right') ||
                plane.classList.contains('m3-plane-glide-left') ||
                plane.classList.contains('m3-plane-elevate')
            );
            const feedEl = document.getElementById('mainFeedContainer');
            const isUserScrolled = feedEl && feedEl.scrollTop > 12;
            if (!state.isExtracting && !isAnimatingPlane && !isUserScrolled) {
                clearTimeout(aspectUpdateTimer);
                aspectUpdateTimer = setTimeout(() => renderFeed(), 180);
            }
        }
    };
    img.src = q.imageDataUrl; // MUST be outside img.onload!
}



function sortAndRefreshQuestions(skipRender = false) {
    const paperDupCheck = new Map();
    state.questions.forEach(q => {
        if (q.id === undefined || q.id === null) q.id = generateUniqueId();
        if (!q.uid) q.uid = generateQuestionUid();
        if (q.hint === undefined) q.hint = '';
        if (q.answerKey === undefined) q.answerKey = '';
        if (q.whiteboardData === undefined) q.whiteboardData = null;
        if (q.timeSpent === undefined) q.timeSpent = 0;
        if (q.reattemptTime === undefined) q.reattemptTime = 0;
        if (q.noteTag === undefined) q.noteTag = '';
        if (q.mistakeNote === undefined) q.mistakeNote = '';
        if (q.section === undefined) q.section = '';
        if (!Array.isArray(q.eliminatedOptions)) q.eliminatedOptions = [];
        if (Array.isArray(q.subQuestions) && q.subQuestions.length > 0) {
            q.subQuestions = normalizeSubQuestions(q.subQuestions);
            syncStemAggregateStatus(q);
        } else {
            q.subQuestions = [];
        }
        ensureQuestionAspectRatio(q);

        const pKey = q.paperName || 'Default Paper';
        const qKey = String(q.questionNumber || '').trim();
        if (!paperDupCheck.has(pKey)) paperDupCheck.set(pKey, { seen: new Set(), hasDup: false });
        const info = paperDupCheck.get(pKey);
        if (info.seen.has(qKey)) info.hasDup = true;
        else info.seen.add(qKey);
    });

    state.questions.sort((a, b) => {
        if (state.sortBy === 'TIME_DESC') {
            const tDiff = (Number(b.timeSpent) || 0) - (Number(a.timeSpent) || 0);
            if (tDiff !== 0) return tDiff;
        } else if (state.sortBy === 'NEWEST') {
            const cDiff = (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0);
            if (cDiff !== 0) return cDiff;
        }
        const samePaper = (a.paperName || '') === (b.paperName || '');
        const pInfo = paperDupCheck.get(a.paperName || 'Default Paper');
        if (samePaper && (pInfo?.hasDup || (a.paperOrder && b.paperOrder))) {
            if (typeof a.paperOrder === 'number' && typeof b.paperOrder === 'number' && a.paperOrder !== b.paperOrder) {
                return a.paperOrder - b.paperOrder;
            }
            const pDiff = (Number(a.page) || 0) - (Number(b.page) || 0);
            if (pDiff !== 0) return pDiff;
            const cDiff = (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0);
            if (cDiff !== 0) return cDiff;
        }
        const nA = parseFloat(String(a.questionNumber).replace(/[^\d.]/g, '')) || 9999;
        const nB = parseFloat(String(b.questionNumber).replace(/[^\d.]/g, '')) || 9999;
        return nA !== nB ? nA - nB : String(a.questionNumber).localeCompare(String(b.questionNumber));
    });
    scheduleLocalCacheSave(false);
    updateCloudStatusUI(state.isSyncingCloud ? 'syncing' : 'idle');
    updateQuotaBadgesEverywhere();
    if (!skipRender && !state.isExtracting) {
        renderAll();
    }
}

let cloudSyncTimer = null;
function scheduleCloudAutoSync(skipFullRender = false, allowEmptyPush = false) {
    state.hasUnsyncedLocalChanges = true;
    if (!skipFullRender) {
        sortAndRefreshQuestions();
    } else {
        scheduleLocalCacheSave(false);
        refreshCountsAndDrawerOnly();
    }
    if (!getGithubToken() || !isCloudAutoSyncEnabled() || state.isExtracting) {
        updateCloudStatusUI(state.isSyncingCloud ? 'syncing' : 'idle');
        return;
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        state.hasPendingCloudPush = true;
        updateCloudStatusUI('idle');
        return;
    }
    if (state.pendingConflictContext) {
        state.hasPendingCloudPush = true;
        updateCloudStatusUI('idle');
        return;
    }
    clearTimeout(cloudSyncTimer);
    cloudSyncTimer = setTimeout(() => {
        cloudSyncTimer = null;
        pushToCloudGist(false, allowEmptyPush);
    }, 1200);
    updateCloudStatusUI(state.isSyncingCloud ? 'syncing' : 'idle');
}

const sanitizePaperFilename = (p) => `jee_vault_paper_${String(p || 'Default_Paper').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 45) || 'Default'}.json`;
const LEARNING_MEMORY_GIST_FILE = 'jee_chapter_learning_memory.json';

async function syncLearningMemoryFromGistFiles(gistFiles) {
    const eng = window.JEELocalChapterEngine || window.JEELocalVisionEngine;
    if (!eng || typeof eng.mergeLearningMemory !== 'function') {
        return { totalCorrections: 0, chaptersTrained: 0, localHadNewer: false, remoteHadNewer: false };
    }
    const fileObj = gistFiles?.[LEARNING_MEMORY_GIST_FILE];
    if (!fileObj) {
        const localStats = typeof eng.getLearningStats === 'function' ? eng.getLearningStats() : { totalCorrections: 0, chaptersTrained: 0 };
        return {
            totalCorrections: localStats.totalCorrections || 0,
            chaptersTrained: localStats.chaptersTrained || 0,
            localHadNewer: (localStats.totalCorrections || 0) > 0,
            remoteHadNewer: false
        };
    }
    try {
        let rawJson = fileObj.content;
        if (fileObj.truncated && fileObj.raw_url) {
            rawJson = await (await fetch(fileObj.raw_url, { cache: 'no-store' })).text();
        }
        if (rawJson) {
            const parsed = JSON.parse(rawJson);
            return eng.mergeLearningMemory(parsed);
        }
    } catch (e) {
        console.warn('Could not parse cloud learning memory:', e);
    }
    return eng.mergeLearningMemory(null);
}

async function refreshLearningMemoryFromCloudQuietly(timeoutMs = 2500) {
    const eng = window.JEELocalChapterEngine || window.JEELocalVisionEngine;
    if (!eng || typeof eng.mergeLearningMemory !== 'function') return null;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const gistId = getGithubGistId();
        const token = getGithubToken();
        const headers = { 'Accept': 'application/vnd.github+json' };
        if (token) headers['Authorization'] = `Bearer ${token}`;
        const res = await fetch(`https://api.github.com/gists/${gistId}?t=${Date.now()}`, {
            headers,
            cache: 'no-store',
            signal: controller.signal
        });
        if (!res.ok) return null;
        const gistData = await res.json();
        return await syncLearningMemoryFromGistFiles(gistData.files);
    } catch (_) {
        return null;
    } finally {
        clearTimeout(timer);
    }
}

async function pushToCloudGist(manualNotify = false, allowEmptyPush = false, forceOverwrite = false) {
    const tokenInp = document.getElementById('githubTokenInput');
    if (tokenInp?.value.trim()) localStorage.setItem('jee_github_pat', tokenInp.value.trim());

    const token = getGithubToken();
    if (!token) {
        if (manualNotify) {
            window.app.openSettingsModal(false, 'KEYS');
            toast('Paste your GitHub Personal Access Token (gist scope) first!', 'warn');
        }
        return;
    }

    if (state.questions.length === 0 && !allowEmptyPush) {
        if (manualNotify) toast('Vault is empty — pulling from Cloud instead to protect your backup!', 'info');
        await pullFromCloudGist(manualNotify);
        return;
    }

    if (!forceOverwrite && state.pendingConflictContext) {
        state.hasPendingCloudPush = true;
        return;
    }
    if (state.isSyncingCloud) { state.hasPendingCloudPush = true; return; }
    state.isSyncingCloud = true;
    state.hasPendingCloudPush = false;
    updateCloudStatusUI('syncing', 'Push');

    try {
        const paperGroups = {};
        state.questions.forEach(q => {
            if (!q.uid) q.uid = generateQuestionUid();
            const pName = q.paperName || 'Default Paper';
            (paperGroups[pName] = paperGroups[pName] || []).push(q);
        });

        const pushNowIso = new Date().toISOString();
        const myClientId = getVaultClientId();
        const filesPayload = {
            'jee_vault_manifest.json': {
                content: JSON.stringify({
                    app: 'JEE Sorter Cloud Vault',
                    updatedAt: pushNowIso,
                    dataUpdatedAt: pushNowIso,
                    updatedBy: myClientId,
                    totalQuestions: state.questions.length,
                    rateLimit: normalizeRateLimitObj(state.rateLimit),
                    papers: Object.keys(paperGroups).map(p => ({
                        paperName: p,
                        fileName: sanitizePaperFilename(p),
                        count: paperGroups[p].length
                    }))
                }, null, 2)
            }
        };

        for (const [pName, qList] of Object.entries(paperGroups)) {
            filesPayload[sanitizePaperFilename(pName)] = { content: JSON.stringify(qList) };
        }

        const gistId = getGithubGistId();
        const checkRes = await fetch(`https://api.github.com/gists/${gistId}?t=${Date.now()}`, {
            headers: { 'Authorization': `Bearer ${token}`, 'Accept': 'application/vnd.github+json' },
            cache: 'no-store'
        });
        if (checkRes.ok) {
            const existingGist = await checkRes.json();
            // v8.2 Multi-Device Cloud Sync Conflict Guard (Device-Aware — Zero Self-Conflicts!)
            const remoteManifestStr = existingGist.files?.['jee_vault_manifest.json']?.content;
            if (!forceOverwrite && remoteManifestStr && state.lastKnownCloudUpdatedAt) {
                try {
                    const rm = JSON.parse(remoteManifestStr);
                    const isSameDevice = Boolean(rm?.updatedBy && rm.updatedBy === myClientId);
                    const remoteDataIso = rm?.dataUpdatedAt || rm?.updatedAt || '';
                    const remoteMs = remoteDataIso ? new Date(remoteDataIso).getTime() : 0;
                    const localKnownMs = new Date(state.lastKnownCloudUpdatedAt).getTime();
                    // Only flag a conflict if a DIFFERENT device pushed newer vault data (never for same-device / background solver quota writes)
                    if (!isSameDevice && remoteMs && localKnownMs && remoteMs > localKnownMs + 5000) {
                        state.pendingConflictContext = {
                            manualNotify,
                            allowEmptyPush,
                            remoteManifest: rm,
                            existingGist
                        };
                        state.isSyncingCloud = false;
                        updateCloudStatusUI('idle');
                        window.app.openCloudConflictModal(rm);
                        return;
                    }
                } catch (_) {}
            }
            // Merge cloud learning memory into localStorage BEFORE pushing so no other device's corrections are ever overwritten
            await syncLearningMemoryFromGistFiles(existingGist.files);
            Object.keys(existingGist.files || {}).forEach(oldFile => {
                if (oldFile.startsWith('jee_vault_paper_') && !filesPayload[oldFile]) filesPayload[oldFile] = null;
            });
            if (state.clearPendingReviewOnNextPush && existingGist.files?.['jee_vault_pending_review.json']) {
                filesPayload['jee_vault_pending_review.json'] = null;
            }
        }

        const chapEng = window.JEELocalChapterEngine || window.JEELocalVisionEngine;
        if (chapEng && typeof chapEng.exportLearningMemory === 'function') {
            const memPayload = chapEng.exportLearningMemory();
            if ((memPayload.totalDocs || 0) > 0) {
                filesPayload[LEARNING_MEMORY_GIST_FILE] = {
                    content: JSON.stringify(memPayload)
                };
            }
        }

        const res = await fetch(`https://api.github.com/gists/${gistId}`, {
            method: 'PATCH',
            headers: {
                'Authorization': `Bearer ${token}`,
                'Accept': 'application/vnd.github+json',
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                description: 'JEE Sorter Question Vault Cloud Backup (Auto-Synced)',
                files: filesPayload
            })
        });

        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const pushedManifest = JSON.parse(filesPayload['jee_vault_manifest.json'].content);
        if (pushedManifest?.updatedAt) {
            state.lastKnownCloudUpdatedAt = pushedManifest.updatedAt;
            localStorage.setItem('jee_cloud_updated_at', pushedManifest.updatedAt);
        }
        state.hasUnsyncedLocalChanges = false;
        state.clearPendingReviewOnNextPush = false;
        scheduleLocalCacheSave(true);
        localStorage.setItem('jee_cloud_last_sync', new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
        updateCloudStatusUI('idle');
        if (manualNotify) {
            const lStats = (window.JEELocalChapterEngine || window.JEELocalVisionEngine)?.getLearningStats?.();
            const lNote = lStats?.totalCorrections ? ` + ${lStats.totalCorrections} learned chapter rules` : '';
            toast(`Synced ${state.questions.length} questions${lNote} to GitHub Cloud!`, 'success');
        }
    } catch (err) {
        state.hasUnsyncedLocalChanges = true;
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
            state.hasPendingCloudPush = true;
        }
        updateCloudStatusUI('error', err.message);
        if (manualNotify) toast(`Cloud Push failed: ${err.message}`, 'warn');
    } finally {
        state.isSyncingCloud = false;
        if (state.hasPendingCloudPush && !state.pendingConflictContext) {
            state.hasPendingCloudPush = false;
            pushToCloudGist(false);
        }
    }
}

async function pullFromCloudGist(manualNotify = false, opts = {}) {
    const tokenInp = document.getElementById('githubTokenInput');
    if (tokenInp?.value.trim()) localStorage.setItem('jee_github_pat', tokenInp.value.trim());

    const token = getGithubToken();
    state.isSyncingCloud = true;
    updateCloudStatusUI('syncing', 'Pull');
    if (state.questions.length === 0) renderFeed();

    try {
        const gistId = getGithubGistId();
        const headers = { 'Accept': 'application/vnd.github+json' };
        if (token) headers['Authorization'] = `Bearer ${token}`;

        const res = await fetch(`https://api.github.com/gists/${gistId}?t=${Date.now()}`, {
            headers,
            cache: 'no-store'
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);

        const gistData = await res.json();
        const memSyncRes = await syncLearningMemoryFromGistFiles(gistData.files);
        const manifestContent = gistData.files?.['jee_vault_manifest.json']?.content;
        let parsedManifest = null;
        if (manifestContent) {
            try {
                parsedManifest = JSON.parse(manifestContent);
                if (parsedManifest.rateLimit) {
                    state.rateLimit = normalizeRateLimitObj(parsedManifest.rateLimit);
                    localStorage.setItem('jee_rate_limit_cache', JSON.stringify(state.rateLimit));
                }
            } catch (_) {}
        }

        // Parse any pending BASE Portal review questions pushed from Kiwi extension!
        let cloudPendingReviewItems = [];
        const pendingFileObj = gistData.files?.['jee_vault_pending_review.json'];
        if (pendingFileObj) {
            try {
                let rawPend = pendingFileObj.content || '';
                if (pendingFileObj.truncated && pendingFileObj.raw_url) {
                    rawPend = await (await fetch(pendingFileObj.raw_url, { cache: 'no-store' })).text();
                }
                const parsedPend = rawPend ? JSON.parse(rawPend) : [];
                if (Array.isArray(parsedPend) && parsedPend.length > 0) {
                    cloudPendingReviewItems = parsedPend;
                }
            } catch (_) {}
        }

        // If booted instantly from IndexedDB and Cloud data timestamp matches (and no pending review items), skip redundant full re-render!
        const remotePullTs = parsedManifest?.dataUpdatedAt || parsedManifest?.updatedAt || '';
        if (opts?.silentBackground && cloudPendingReviewItems.length === 0 && remotePullTs && state.lastKnownCloudUpdatedAt &&
            (remotePullTs === state.lastKnownCloudUpdatedAt || parsedManifest?.updatedBy === getVaultClientId()) && state.questions.length > 0) {
            if (remotePullTs !== state.lastKnownCloudUpdatedAt) {
                state.lastKnownCloudUpdatedAt = remotePullTs;
                localStorage.setItem('jee_cloud_updated_at', remotePullTs);
            }
            state.isSyncingCloud = false;
            updateCloudStatusUI('idle');
            return;
        }

        const restoredQuestions = [];
        let anyMissingUid = false;

        for (const [fName, fileObj] of Object.entries(gistData.files || {})) {
            if (!fName.startsWith('jee_vault_paper_')) continue;
            let rawJson = fileObj.content;
            if (fileObj.truncated && fileObj.raw_url) {
                rawJson = await (await fetch(fileObj.raw_url, { cache: 'no-store' })).text();
            }
            if (rawJson) {
                const parsed = JSON.parse(rawJson);
                if (Array.isArray(parsed)) restoredQuestions.push(...parsed);
            }
        }

        state.wbBoards = {};
        state.questions = restoredQuestions.map(r => {
            if (!r.uid) anyMissingUid = true;
            return {
                ...r,
                id: r.id || generateUniqueId(),
                uid: r.uid || generateQuestionUid(),
                hint: r.hint || '',
                answerKey: r.answerKey || '',
                whiteboardData: r.whiteboardData || null,
                timeSpent: Number(r.timeSpent) || 0,
                reattemptTime: Number(r.reattemptTime) || 0,
                noteTag: r.noteTag || '',
                mistakeNote: sanitizeMistakeNoteNoKey(r.mistakeNote || ''),
                eliminatedOptions: Array.isArray(r.eliminatedOptions) ? r.eliminatedOptions : [],
                subQuestions: Array.isArray(r.subQuestions) && r.subQuestions.length > 0 ? normalizeSubQuestions(r.subQuestions) : []
            };
        });                
        const finalPullTs = parsedManifest?.dataUpdatedAt || parsedManifest?.updatedAt || '';
        if (finalPullTs) {
            state.lastKnownCloudUpdatedAt = finalPullTs;
            localStorage.setItem('jee_cloud_updated_at', finalPullTs);
        }
        state.hasUnsyncedLocalChanges = false;
        await VaultIDBCache.save(state.questions, { lastKnownCloudUpdatedAt: state.lastKnownCloudUpdatedAt || null });
        localStorage.setItem('jee_cloud_last_sync', new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
        await runSynchronizedCloudPortalReveal();

        if (manualNotify) {
            const memNote = memSyncRes?.totalCorrections ? ` & ${memSyncRes.totalCorrections} learned chapter rules` : '';
            toast(`Pulled ${state.questions.length} questions${memNote} from GitHub Cloud!`, 'success');
        }
        if ((anyMissingUid || memSyncRes?.localHadNewer) && token) scheduleCloudAutoSync(true);
        if (cloudPendingReviewItems.length > 0) {
            setTimeout(async () => {
                try {
                    const revRes = await ingestExternalQuestionBatch(cloudPendingReviewItems, {
                        sourceLabel: 'BASE Portal Review',
                        fromExtensionBridge: true
                    });
                    state.clearPendingReviewOnNextPush = true;
                    if (token) {
                        await pushToCloudGist(false, false, true);
                    } else if (revRes.cancelled) {
                        toast('Review dismissed locally.', 'info');
                    }
                } catch (e) {
                    console.warn('Cloud pending review error:', e);
                }
            }, 360);
        }
        checkAndOpenQuestionFromUrlHash();
        runBackgroundLocalOcrForExistingQuestions(false);
    } catch (err) {
        state.isSyncingCloud = false;
        updateCloudStatusUI('error', err.message);
        renderFeed();
        if (manualNotify) toast(`Cloud Pull failed: ${err.message}`, 'warn');
    }
}

function exportBackupJson() {
    if (state.questions.length === 0) return toast('No questions in Cloud Vault to export yet!', 'warn');
    const chapEng = window.JEELocalChapterEngine || window.JEELocalVisionEngine;
    const chapterLearningMemory = chapEng?.exportLearningMemory ? chapEng.exportLearningMemory() : null;
    const blob = new Blob([JSON.stringify({
        app: 'Material 3 Question Vault',
        exportedAt: new Date().toISOString(),
        count: state.questions.length,
        chapterLearningMemory,
        questions: state.questions
    }, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `jee-questions-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast(`Exported ${state.questions.length} questions to JSON backup!`, 'success');
}

async function ingestExternalQuestionBatch(records, opts = {}) {
    if (!Array.isArray(records) || records.length === 0) {
        return { added: 0, updated: 0, reviewed: 0, cancelled: false };
    }
    const sourceLabel = opts.sourceLabel || 'Import';
    const isDirectPortalSync = Boolean(opts.fromExtensionBridge);

    const preparedBatch = records.map(r => ({
        ...r,
        id: generateUniqueId(),
        uid: r.uid || generateQuestionUid(),
        hint: r.hint || '',
        answerKey: r.answerKey || '',
        whiteboardData: r.whiteboardData || null,
        timeSpent: Number(r.timeSpent) || 0,
        reattemptTime: Number(r.reattemptTime) || 0,
        noteTag: r.noteTag || '',
        mistakeNote: sanitizeMistakeNoteNoKey(r.mistakeNote || ''),
        eliminatedOptions: Array.isArray(r.eliminatedOptions) ? r.eliminatedOptions : []
    }));

    // Smart chapter handling:
    // - If portal already supplied an EXACT canonical chapter -> skip detection completely!
    // - Only classify & flag for review if "Cumulative", blank, unmapped, or missing image!
    const chapEngine = window.JEELocalVisionEngine || window.JEELocalChapterEngine;
    const CUMULATIVE_RX = /^(?:cumulative|general|mixed|misc|other|-|—|n\/a|)$/i;
    let autoClassifiedCount = 0;
    const needsReviewList = [];

    const findCanonicalChapterMatch = (subj, chapName) => {
        const list = JEE_CHAPTERS[subj] || [];
        const low = String(chapName || '').trim().toLowerCase();
        return list.find(c => c.toLowerCase() === low) || null;
    };

    for (const q of preparedBatch) {
        const validSubj = ['Physics', 'Chemistry', 'Mathematics'].includes(q.subject) ? q.subject : null;
        const rawChap = String(q.chapter || '').trim();
        const certainty = String(q.chapterCertainty || '').toUpperCase();
        const hasBadImage = !q.imageDataUrl || String(q.imageDataUrl).length < 150;

        // 1. Exact portal chapter (or already matches canonical Vault chapter) -> accept directly, zero detection!
        if (!hasBadImage && validSubj && certainty === 'EXACT' && !CUMULATIVE_RX.test(rawChap)) {
            continue;
        }
        const directCanon = validSubj ? findCanonicalChapterMatch(validSubj, rawChap) : null;
        if (!hasBadImage && validSubj && directCanon && certainty !== 'CUMULATIVE' && certainty !== 'UNMAPPED') {
            q.chapter = directCanon;
            continue;
        }

        // 2. Otherwise (Cumulative, blank, unmapped portal chapter, or bad image) -> classify locally & check confidence
        const isCumulativeOrEmpty = CUMULATIVE_RX.test(rawChap) || certainty === 'CUMULATIVE';
        const isUnmappedPortalChap = !isCumulativeOrEmpty && (certainty === 'UNMAPPED' || (validSubj && !directCanon));

        if (!isCumulativeOrEmpty && !isUnmappedPortalChap && !hasBadImage) continue;

        let textForClass = cleanQuestionTextOnly(`${q.rawBaseChapter || ''} ${q.ocrText || ''} ${q.firstLineSnippet || ''} ${q.lastLineSnippet || ''}`);
        if (textForClass.length < 24 && !hasBadImage) {
            const tess = await recognizeImageTextWithTesseract(q.imageDataUrl);
            if (tess) {
                textForClass = cleanQuestionTextOnly(`${textForClass} ${tess}`);
                q.ocrText = textForClass;
            }
        }

        let predicted = null;
        if (chapEngine && typeof chapEngine.classifyQuestion === 'function') {
            predicted = chapEngine.classifyQuestion(textForClass, {
                paperName: q.paperName || '',
                subjectOverride: validSubj,
                hardLockSubject: Boolean(validSubj),
                defaultSubject: validSubj || 'AUTO'
            });
        }
        if (!predicted || !predicted.chapter) {
            const fb = inferSubjectAndChapterFromText(`${q.paperName || ''} ${textForClass}`, validSubj || 'AUTO');
            predicted = { subject: fb.subject, chapter: fb.chapter, confidence: 0.45, reasoning: 'Keyword fallback match' };
        }

        const conf = typeof predicted.confidence === 'number' ? predicted.confidence : 0.55;
        q.subject = validSubj || predicted.subject;
        q.chapter = predicted.chapter;
        autoClassifiedCount++;

        if (conf < 0.78 || isUnmappedPortalChap || hasBadImage) {
            const reasonPrefix = hasBadImage
                ? 'Question image looks incomplete — verify or skip'
                : (isUnmappedPortalChap
                    ? `Portal chapter "${q.rawBaseChapter || rawChap}" didn't directly match Vault list`
                    : 'Portal marked chapter as "Cumulative"');
            q._reviewMeta = {
                confidence: hasBadImage ? 0.2 : conf,
                needsReview: true,
                aiBorderVerified: false,
                borderNote: `${sourceLabel}: ${reasonPrefix}`,
                chapterReasoning: predicted.reasoning || `Local best match (${Math.round(conf * 100)}% confidence) — confirm or pick the right chapter`
            };
            needsReviewList.push(q);
        }
    }

    // 3. Open Review Studio first thing if any question has confusion / low confidence
    const skippedIds = new Set();
    let reviewedCount = 0;
    if (needsReviewList.length > 0) {
        if (!isDirectPortalSync) window.app.closeSettingsModal();
        const exactCount = preparedBatch.length - needsReviewList.length;
        const bannerText = exactCount > 0
            ? `${sourceLabel}: Review ${needsReviewList.length} uncertain/Cumulative question${needsReviewList.length === 1 ? '' : 's'} (${exactCount} exact-chapter question${exactCount === 1 ? '' : 's'} ready to save automatically).`
            : `${sourceLabel}: Confirm chapter for ${needsReviewList.length} uncertain/Cumulative question${needsReviewList.length === 1 ? '' : 's'} (edits train local memory).`;

        const reviewRes = await openBatchReviewModal(needsReviewList, new Map(), { customBannerText: bannerText });
        if (reviewRes.action === 'CANCEL') {
            toast(`${sourceLabel} discarded.`, 'info');
            return { added: 0, updated: 0, reviewed: 0, cancelled: true };
        }
        reviewedCount = reviewRes.questions.length;
        const keptMap = new Map(reviewRes.questions.map(rq => [rq.id, rq]));
        for (const nr of needsReviewList) {
            const updated = keptMap.get(nr.id);
            if (!updated) {
                skippedIds.add(nr.id);
            } else {
                nr.subject = updated.subject;
                nr.chapter = updated.chapter;
                nr.questionNumber = updated.questionNumber;
                nr.imageDataUrl = updated.imageDataUrl;
                nr.aspectRatio = updated.aspectRatio;
            }
        }
    }

    const finalBatch = preparedBatch
        .filter(q => !skippedIds.has(q.id))
        .map(q => {
            const {
                _sourceSlices, _origSourceSlices, _subjectOverride, _reviewMeta,
                _skipInReview, _origChapter, _origSubject, rawBaseChapter, chapterCertainty,
                ...cleanQ
            } = q;
            return cleanQ;
        });

    let addedCount = 0;
    let updatedCount = 0;
    for (const incoming of finalBatch) {
        const existingIdx = String(incoming.uid || '').startsWith('base_')
            ? state.questions.findIndex(ex => ex.uid === incoming.uid)
            : -1;
        if (existingIdx !== -1) {
            const prev = state.questions[existingIdx];
            state.questions[existingIdx] = {
                ...prev,
                ...incoming,
                id: prev.id,
                solved: prev.solved || incoming.solved,
                starred: prev.starred || incoming.starred,
                hint: prev.hint || incoming.hint,
                whiteboardData: prev.whiteboardData || incoming.whiteboardData,
                timeSpent: Math.max(Number(prev.timeSpent) || 0, Number(incoming.timeSpent) || 0)
            };
            updatedCount++;
        } else {
            state.questions.push(incoming);
            addedCount++;
        }
    }

    if (addedCount > 0 || updatedCount > 0) {
        scheduleCloudAutoSync();
        const cumNote = autoClassifiedCount > 0 ? ` • Auto-mapped ${autoClassifiedCount}` : '';
        if (updatedCount > 0 && addedCount === 0) {
            toast(`⚡ ${sourceLabel}: Updated ${updatedCount} existing question${updatedCount === 1 ? '' : 's'}${cumNote} & syncing to Cloud!`, 'success');
        } else if (updatedCount > 0) {
            toast(`⚡ ${sourceLabel}: Added ${addedCount} & updated ${updatedCount}${cumNote}!`, 'success');
        } else {
            toast(`⚡ ${sourceLabel}: Added ${addedCount} question${addedCount === 1 ? '' : 's'}${cumNote} & syncing to Cloud!`, 'success');
        }
        runBackgroundLocalOcrForExistingQuestions(false);
    }

    return { added: addedCount, updated: updatedCount, reviewed: reviewedCount, cancelled: false };
}

async function importBackupJson(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
        const parsed = JSON.parse(await file.text());
        if (parsed && !Array.isArray(parsed) && parsed.chapterLearningMemory) {
            (window.JEELocalChapterEngine || window.JEELocalVisionEngine)?.mergeLearningMemory?.(parsed.chapterLearningMemory);
        }
        const records = Array.isArray(parsed) ? parsed : (parsed.questions || []);
        if (!records.length) return toast('Invalid or empty backup JSON file', 'warn');

        await ingestExternalQuestionBatch(records, { sourceLabel: 'JSON Import', fromExtensionBridge: false });
    } catch (err) {
        toast('Failed to import JSON: ' + err.message, 'warn');
    } finally {
        event.target.value = '';
    }
}

// ===========================================================================
// v8.8: DIRECT BASE PORTAL EXTENSION BRIDGE (AUTO-INGEST + STARTUP REVIEW)
// ===========================================================================
let extBridgeQueueBusy = false;
let extBridgeBootReady = false;

function notifyExtensionVaultReady() {
    extBridgeBootReady = true;
    try {
        window.postMessage({ source: 'JEE_VAULT_APP', type: 'VAULT_READY' }, window.location.origin);
    } catch (_) {}
}

function initExtensionVaultBridge() {
    if (window.__JEE_VAULT_APP_BRIDGE_BOUND__) return;
    window.__JEE_VAULT_APP_BRIDGE_BOUND__ = true;

    window.addEventListener('message', async (ev) => {
        if (ev.source !== window || ev.origin !== window.location.origin) return;
        const msg = ev.data;
        if (!msg || msg.source !== 'JEE_VAULT_EXT') return;

        if (msg.type === 'EXT_BRIDGE_READY') {
            if (extBridgeBootReady) notifyExtensionVaultReady();
            return;
        }

        if (msg.type === 'DELIVER_BATCHES' && Array.isArray(msg.batches) && msg.batches.length > 0) {
            if (extBridgeQueueBusy) return;
            extBridgeQueueBusy = true;
            const batchIds = Array.isArray(msg.batchIds) ? msg.batchIds : msg.batches.map(b => b.batchId).filter(Boolean);
            const allQuestions = msg.batches.flatMap(b => (Array.isArray(b.questions) ? b.questions : []));

            try {
                const res = await ingestExternalQuestionBatch(allQuestions, {
                    sourceLabel: 'BASE Portal Sync',
                    fromExtensionBridge: true
                });
                window.postMessage({
                    source: 'JEE_VAULT_APP',
                    type: 'BATCH_IMPORT_ACK',
                    batchIds,
                    clearQueue: true,
                    added: res.added,
                    updated: res.updated,
                    reviewed: res.reviewed,
                    discarded: res.cancelled
                }, window.location.origin);
            } catch (err) {
                console.warn('Extension bridge ingest failed:', err);
                toast(`BASE Portal Sync error: ${err.message}`, 'warn');
                window.postMessage({
                    source: 'JEE_VAULT_APP',
                    type: 'BATCH_IMPORT_ACK',
                    batchIds,
                    clearQueue: false
                }, window.location.origin);
            } finally {
                extBridgeQueueBusy = false;
            }
        }
    });
}

async function stitchCanvasesVertically(topDataUrl, botDataUrl) {
    const loadImg = (src) => new Promise((res, rej) => {
        const img = new Image(); img.onload = () => res(img); img.onerror = rej; img.src = src;
    });
    const [topImg, botImg] = await Promise.all([loadImg(topDataUrl), loadImg(botDataUrl)]);
    const targetW = Math.max(topImg.width, botImg.width);
    const topH = Math.round(topImg.height * (targetW / topImg.width));
    const botH = Math.round(botImg.height * (targetW / botImg.width));

    const c = document.createElement('canvas');
    c.width = targetW; c.height = topH + botH + 4;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(topImg, 0, 0, targetW, topH);
    ctx.drawImage(botImg, 0, topH + 4, targetW, botH);
    return { dataUrl: c.toDataURL('image/jpeg', 0.88), aspectRatio: c.height / c.width };
}

function appendExtractLog(msg, tone = 'info') {
    const box = document.getElementById('extractLiveLog');
    if (!box) return null;
    const d = document.createElement('div');
    if (tone === 'success') { d.className = 'font-bold'; d.style.color = 'var(--md-sys-color-success)'; }
    else if (tone === 'stitch') { d.className = 'font-extrabold'; d.style.color = 'var(--md-sys-color-warning)'; }
    else if (tone === 'error') { d.className = 'font-extrabold'; d.style.color = 'var(--md-sys-color-error)'; }
    else { d.className = 'font-semibold'; d.style.color = 'var(--md-sys-color-primary)'; }
    d.textContent = `• ${msg}`;
    box.appendChild(d);
    box.scrollTop = box.scrollHeight;
    return d;
}

function setUploadButtonsLock(isUploading) {
    const topClose = document.getElementById('uploadTopCloseBtn');
    const minBtn = document.getElementById('minimizeUploadBtn');
    const cancelBtn = document.getElementById('cancelExtractBtn');
    const startBtn = document.getElementById('startExtractBtn');
    if (topClose) topClose.disabled = isUploading;
    if (startBtn) startBtn.disabled = isUploading;
    if (minBtn) {
        minBtn.classList.toggle('hidden', !isUploading);
        minBtn.classList.toggle('flex', isUploading);
    }
    if (cancelBtn) {
        cancelBtn.classList.toggle('hidden', !isUploading);
        cancelBtn.classList.toggle('inline-flex', isUploading);
    }
    if (isUploading) ensureM3MorphLoopRunning();
}

function updateUploadProgressEverywhere(pct, pageBadgeText, subStatusText) {
    document.getElementById('extractPageBadge').textContent = pageBadgeText;
    document.getElementById('extractSubText').textContent = subStatusText;
    renderM3WavyProgress('extractWavyBarWrap', pct);

    const minBadge = document.getElementById('minBarPageBadge');
    const minTxt = document.getElementById('minBarStatusText');
    if (minBadge) minBadge.textContent = pageBadgeText;
    if (minTxt) minTxt.textContent = subStatusText;
    renderM3WavyProgress('minBarWaveWrap', pct);
    updateRailVerticalProgress('upload', pct, pageBadgeText, `${pageBadgeText} • ${subStatusText}`);
    ensureM3MorphLoopRunning();
}

function cancelPdfExtraction() {
    if (!state.isExtracting) return;
    state.cancelExtractionRequested = true;
    try { state.extractionAbortController?.abort(); } catch (_) {}

    const cancelSet = new Set(state.currentUploadBatchIds);
    state.questions = state.questions.filter(q => !cancelSet.has(q.id));
    state.currentUploadBatchIds = [];
    state.isExtracting = false;
    state.isUploadMinimized = false;
    state.isUploadDockedToRail = false;

    syncMinimizedBarsAndRailUI();
    setUploadButtonsLock(false);
    setUploadStudioExpanded(false);
    BackNav.pop('modal:uploadModal');
    document.getElementById('uploadModal').classList.add('hidden');
    toast('Upload cancelled & all questions from that PDF were rolled back.', 'warn');
}

        // Full-Document Local Vision Engine Pipeline (Optional Manual Cropper & Optional Gemini Verifier)
// ===================================================================
// LIVE EXTRACTION VISUALIZER STUDIO HELPERS (ZERO-SCROLL + REAL-TIME)
// ===================================================================
let extractResizeObserver = null;

function setUploadStudioExpanded(expanded) {
    const dialog = document.getElementById('uploadModalDialog');
    const body = document.getElementById('uploadModalBody');
    const delayWrap = document.getElementById('extractVisualDelayHeaderWrap');
    const setupView = document.getElementById('uploadSetupView');
    const progView = document.getElementById('uploadProgressView');

    if (dialog) dialog.classList.toggle('upload-studio-expanded', Boolean(expanded));
    if (body) {
        if (expanded) {
            body.className = 'p-0 overflow-hidden flex-1 min-h-0 flex flex-col';
        } else {
            body.className = 'p-4 sm:p-5 overflow-y-auto space-y-4 flex-1 min-h-0';
        }
    }
    if (delayWrap) {
        delayWrap.classList.toggle('hidden', !expanded);
        delayWrap.classList.toggle('inline-flex', Boolean(expanded));
    }
    if (setupView) setupView.classList.toggle('hidden', Boolean(expanded));
    if (progView) progView.classList.toggle('hidden', !expanded);

    if (expanded) {
        ensureExtractViewportObserver();
        requestAnimationFrame(() => {
            fitExtractPageFrame(true);
            if (!waveAnimFrame) waveAnimFrame = requestAnimationFrame(stepAllWavyBars);
        });
        setTimeout(() => {
            if (state.isExtracting && !state.isUploadMinimized) fitExtractPageFrame(true);
        }, 390);
    }
}

let lastFittedExtractSize = { w: 0, h: 0 };

function fitExtractPageFrame(force = false) {
    const viewport = document.getElementById('extractPdfViewport');
    const frame = document.getElementById('extractPageFrame');
    const canvas = document.getElementById('pdfWorkCanvas');
    if (!viewport || !frame || !canvas) return;
    if (viewport.offsetParent === null) return;

    const cw = canvas.width || 600;
    const ch = canvas.height || 840;
    const availW = Math.max(120, viewport.clientWidth - 24);
    const availH = Math.max(160, viewport.clientHeight - 24);
    const scale = Math.min(availW / cw, availH / ch);

    const targetW = Math.max(100, Math.floor(cw * scale));
    const targetH = Math.max(120, Math.floor(ch * scale));
    if (!force && Math.abs(targetW - lastFittedExtractSize.w) < 2 && Math.abs(targetH - lastFittedExtractSize.h) < 2) {
        return;
    }
    lastFittedExtractSize = { w: targetW, h: targetH };
    frame.style.width = `${targetW}px`;
    frame.style.height = `${targetH}px`;
}

function ensureExtractViewportObserver() {
    const viewport = document.getElementById('extractPdfViewport');
    if (!viewport || extractResizeObserver || typeof ResizeObserver === 'undefined') return;
    extractResizeObserver = new ResizeObserver(() => {
        if (state.isExtracting && !state.isUploadMinimized) {
            fitExtractPageFrame();
        }
    });
    extractResizeObserver.observe(viewport);
}

function isExtractVisualPacingEnabled() {
    const chk = document.getElementById('extractVisualDelayChk');
    return chk ? Boolean(chk.checked) : true;
}

function abortablePacingSleep(ms, signal, allowSkipWhenPacingOff = true) {
    if (ms <= 0) return Promise.resolve();
    return new Promise((resolve, reject) => {
        const start = performance.now();
        const checkTick = () => {
            if (signal?.aborted || state.cancelExtractionRequested) {
                reject(new DOMException('Aborted', 'AbortError'));
                return;
            }
            if (allowSkipWhenPacingOff && !isExtractVisualPacingEnabled()) {
                resolve();
                return;
            }
            const elapsed = performance.now() - start;
            if (elapsed >= ms) {
                resolve();
                return;
            }
            setTimeout(checkTick, Math.min(65, ms - elapsed));
        };
        checkTick();
    });
}

function updateExtractActiveTelemetry({ pageNum = null, stagePill = null, stageTone = 'warn', qBadge = null, phaseText = null, chapterText = null, doneCount = null }) {
    if (pageNum !== null) {
        const pEl = document.getElementById('extractPreviewPagePill');
        if (pEl) pEl.textContent = `Page ${pageNum}`;
    }
    if (stagePill !== null) {
        const stEl = document.getElementById('extractLiveStagePill');
        if (stEl) {
            stEl.textContent = stagePill;
            const toneCls = stageTone === 'success' ? 'm3-badge-success' : (stageTone === 'primary' ? 'm3-primary-pill' : 'm3-badge-warn');
            stEl.className = `px-2.5 py-0.5 rounded-full ${toneCls} text-[10.5px] font-extrabold truncate`;
        }
    }
    if (qBadge !== null) {
        const qb = document.getElementById('extractActiveQBadge');
        if (qb) qb.textContent = qBadge;
    }
    if (phaseText !== null) {
        const pt = document.getElementById('extractActivePhaseText');
        if (pt) pt.textContent = phaseText;
    }
    if (chapterText !== null) {
        const ct = document.getElementById('extractActiveChapterText');
        if (ct) ct.textContent = chapterText;
    }
    if (doneCount !== null) {
        const dc = document.getElementById('extractDoneCountPill');
        if (dc) dc.textContent = `${doneCount} done`;
    }
}

let extractStaticSignature = '';

function showExtractPageSweepOverlay(message = 'Scanning layout...') {
    const layer = document.getElementById('extractOverlayLayer');
    if (!layer) return;
    extractStaticSignature = '';
    layer.innerHTML = `<div class="ex-page-sweep-track"><div class="ex-page-sweep-line"></div></div>`;
    updateExtractActiveTelemetry({ stagePill: message, stageTone: 'primary' });
}

function ensureExtractPersistentLayers() {
    const layer = document.getElementById('extractOverlayLayer');
    if (!layer) return null;
    if (!layer.querySelector('#exStaticLayer')) {
        layer.innerHTML = `
            <div id="exStaticLayer"></div>
            <div id="exScrimLayer">
                <div id="exScrimTop" class="ex-scrim-pane"></div>
                <div id="exScrimBot" class="ex-scrim-pane"></div>
                <div id="exScrimLeft" class="ex-scrim-pane"></div>
                <div id="exScrimRight" class="ex-scrim-pane"></div>
            </div>
            <div id="exActiveBox" class="ex-active-box">
                <div class="ex-scan-beam-track"><div class="ex-scan-beam"></div></div>
                <span class="ex-active-badge"></span>
            </div>
        `;
    }
    return {
        staticLayer: layer.querySelector('#exStaticLayer'),
        scrimTop: layer.querySelector('#exScrimTop'),
        scrimBot: layer.querySelector('#exScrimBot'),
        scrimLeft: layer.querySelector('#exScrimLeft'),
        scrimRight: layer.querySelector('#exScrimRight'),
        boxEl: layer.querySelector('#exActiveBox')
    };
}

function renderExtractPageBoxes({ doneBoxes = [], pendingBoxes = [], activeBox = null }) {
    const dom = ensureExtractPersistentLayers();
    if (!dom) return;

    // Only rebuild static done/ghost boxes when they actually change
    const sig = `${doneBoxes.length}|${pendingBoxes.length}|${doneBoxes.map(d => d.qNum).join(',')}`;
    if (sig !== extractStaticSignature) {
        extractStaticSignature = sig;
        const frag = document.createDocumentFragment();
        for (const pb of pendingBoxes) {
            const d = document.createElement('div');
            d.className = 'ex-ghost-box';
            d.style.left = `${(pb.xmin / 10).toFixed(2)}%`;
            d.style.top = `${(pb.ymin / 10).toFixed(2)}%`;
            d.style.width = `${Math.max(2, (pb.xmax - pb.xmin) / 10).toFixed(2)}%`;
            d.style.height = `${Math.max(1.5, (pb.ymax - pb.ymin) / 10).toFixed(2)}%`;
            frag.appendChild(d);
        }
        for (const db of doneBoxes) {
            const d = document.createElement('div');
            d.className = 'ex-done-box';
            d.style.left = `${(db.xmin / 10).toFixed(2)}%`;
            d.style.top = `${(db.ymin / 10).toFixed(2)}%`;
            d.style.width = `${Math.max(2, (db.xmax - db.xmin) / 10).toFixed(2)}%`;
            d.style.height = `${Math.max(1.5, (db.ymax - db.ymin) / 10).toFixed(2)}%`;
            const tag = db.isStitched ? `🔗 Q.${db.qNum}` : `✓ Q.${db.qNum}`;
            d.innerHTML = `<span class="ex-done-pill">${tag}</span>`;
            frag.appendChild(d);
        }
        dom.staticLayer.replaceChildren(frag);
    }

    if (!activeBox) {
        dom.boxEl.style.display = 'none';
        dom.scrimTop.style.opacity = '0';
        dom.scrimBot.style.opacity = '0';
        dom.scrimLeft.style.opacity = '0';
        dom.scrimRight.style.opacity = '0';
        return;
    }

    dom.boxEl.style.display = '';
    const leftPct = Math.max(0.4, Math.min(97.5, activeBox.xmin / 10));
    const topPct = Math.max(0.4, Math.min(98, activeBox.ymin / 10));
    const widthPct = Math.max(2, Math.min(99.6 - leftPct, (activeBox.xmax - activeBox.xmin) / 10));
    const heightPct = Math.max(1.5, Math.min(99.6 - topPct, (activeBox.ymax - activeBox.ymin) / 10));
    const rightStartPct = Math.min(100, leftPct + widthPct);
    const botStartPct = Math.min(100, topPct + heightPct);

    // 4 lightweight GPU scrim panes framing the active question cleanly
    dom.scrimTop.style.opacity = '1';
    dom.scrimTop.style.left = '0%';
    dom.scrimTop.style.top = '0%';
    dom.scrimTop.style.width = '100%';
    dom.scrimTop.style.height = `${topPct.toFixed(2)}%`;

    dom.scrimBot.style.opacity = '1';
    dom.scrimBot.style.left = '0%';
    dom.scrimBot.style.top = `${botStartPct.toFixed(2)}%`;
    dom.scrimBot.style.width = '100%';
    dom.scrimBot.style.height = `${Math.max(0, 100 - botStartPct).toFixed(2)}%`;

    dom.scrimLeft.style.opacity = '1';
    dom.scrimLeft.style.left = '0%';
    dom.scrimLeft.style.top = `${topPct.toFixed(2)}%`;
    dom.scrimLeft.style.width = `${leftPct.toFixed(2)}%`;
    dom.scrimLeft.style.height = `${heightPct.toFixed(2)}%`;

    dom.scrimRight.style.opacity = '1';
    dom.scrimRight.style.left = `${rightStartPct.toFixed(2)}%`;
    dom.scrimRight.style.top = `${topPct.toFixed(2)}%`;
    dom.scrimRight.style.width = `${Math.max(0, 100 - rightStartPct).toFixed(2)}%`;
    dom.scrimRight.style.height = `${heightPct.toFixed(2)}%`;

    dom.boxEl.classList.remove('is-adjusting', 'is-ocr', 'is-locked', 'badge-below');
    if (activeBox.mode === 'adjusting') dom.boxEl.classList.add('is-adjusting');
    else if (activeBox.mode === 'ocr') dom.boxEl.classList.add('is-ocr');
    else if (activeBox.mode === 'locked') dom.boxEl.classList.add('is-locked');
    // Flip badge cleanly below the box when active box is near the very top of the page
    if (topPct < 7.5) dom.boxEl.classList.add('badge-below');

    dom.boxEl.style.left = `${leftPct.toFixed(2)}%`;
    dom.boxEl.style.top = `${topPct.toFixed(2)}%`;
    dom.boxEl.style.width = `${widthPct.toFixed(2)}%`;
    dom.boxEl.style.height = `${heightPct.toFixed(2)}%`;

    const badgeEl = dom.boxEl.querySelector('.ex-active-badge');
    if (badgeEl) badgeEl.textContent = activeBox.label || '';
}

async function renderQuickLivePreviewPage(pdfDoc, pageNum, previewCanvas, previewCtx) {
    try {
        const pdfPage = await pdfDoc.getPage(pageNum);
        const vp = pdfPage.getViewport({ scale: 1.5 });
        previewCanvas.width = Math.max(100, Math.round(vp.width));
        previewCanvas.height = Math.max(100, Math.round(vp.height));
        previewCtx.fillStyle = '#FFFFFF';
        previewCtx.fillRect(0, 0, previewCanvas.width, previewCanvas.height);
        await pdfPage.render({ canvasContext: previewCtx, viewport: vp }).promise;
        fitExtractPageFrame(true);
    } catch (_) {}
}

async function startPdfExtraction() {
    if (!state.pdfDoc || state.isExtracting) return;

    let paperName = document.getElementById('paperTitleInput').value.trim() || 'Test Paper';

    // v9.0 Duplicate Paper Name Guard: prevent accidental collision with an existing paper!
    const existingPapersSet = new Set(state.questions.map(q => (q.paperName || 'Default Paper').trim()));
    if (existingPapersSet.has(paperName)) {
        let suffix = 2;
        while (existingPapersSet.has(`${paperName} (${suffix})`)) suffix++;
        const suggested = `${paperName} (${suffix})`;
        const chosenName = await openM3PromptDialog({
            title: 'Paper Name Already Exists',
            message: `"${paperName}" is already in your Vault. Use a distinct name so it stays cleanly separate from your previous paper (or keep the same name to append intentionally).`,
            icon: 'ph-warning-circle',
            defaultValue: suggested,
            placeholder: suggested,
            confirmLabel: 'Continue Import',
            confirmIcon: 'ph-arrow-right'
        });
        if (chosenName === null || chosenName === false) return;
        const cleanChosen = String(chosenName || '').trim();
        if (cleanChosen) {
            paperName = cleanChosen;
            const titleEl = document.getElementById('paperTitleInput');
            if (titleEl) titleEl.value = paperName;
        }
    }

    state.isExtracting = true;
    state.isUploadMinimized = false;
    state.cancelExtractionRequested = false;
    state.extractionAbortController = new AbortController();
    state.currentUploadBatchIds = [];
    setUploadButtonsLock(true);

    const importBatchId = `batch_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const defaultSubj = state.pdfDefaultSubject || 'AUTO';
    const useLocalAiBorders = Boolean(document.getElementById('pdfUseLocalAiBordersChk')?.checked);
    const reviewBeforeSaving = Boolean(document.getElementById('pdfReviewAfterExtractChk')?.checked);
    const autoParseAnswerKeys = Boolean(document.getElementById('pdfAutoParseAnswerKeyChk')?.checked);
    const useGeminiVerifier = Boolean(document.getElementById('pdfGeminiVerifyBordersChk')?.checked);
    let runningPaperSection = '';
    let manualModeForRemaining = Boolean(document.getElementById('pdfManualCropModeChk')?.checked);
    const startP = Math.max(1, parseInt(document.getElementById('startPageInput').value, 10) || 1);
    const endP = Math.min(state.pdfDoc.numPages, parseInt(document.getElementById('endPageInput').value, 10) || state.pdfDoc.numPages);
    const { padTop, padBottom } = getVerticalPads();

    setUploadStudioExpanded(true);
    document.getElementById('extractLiveLog').innerHTML = '';
    updateUploadProgressEverywhere(4, `Page ${startP}/${endP}`, `Scanning document Pages ${startP}–${endP}...`);
    updateExtractActiveTelemetry({
        pageNum: `${startP} / ${endP}`,
        stagePill: 'Full-Doc Scan...',
        stageTone: 'primary',
        qBadge: `P.${startP}`,
        phaseText: `Scanning document geometry & sequences...`,
        chapterText: `Full-document engine (Pages ${startP}–${endP})`,
        doneCount: 0
    });

    const previewCanvas = document.getElementById('pdfWorkCanvas');
    const previewCtx = previewCanvas.getContext('2d');

    const batchQuestions = [];
    const pageCanvasMap = new Map();
    const blockUidToQObj = new Map();
    let prevQuestion = null;
    let extractedCount = 0;

    const activeAllowedChapters = getActivePdfSyllabusScope();
    const sessionChapterCounts = {};
    let runningSectionSubject = (defaultSubj !== 'AUTO' ? defaultSubj : null) ||
        (window.JEELocalChapterEngine?.detectExplicitSectionSubject?.(paperName) || null);

    try {
        const countPages = Math.max(1, endP - startP + 1);
        const engine = window.JEELocalVisionEngine;

        if (!engine || typeof engine.analyzeDocument !== 'function') {
            throw new Error('local-vision-engine.js failed to load. Check that local-vision-engine.js is in the same folder as index.html.');
        }

        await renderQuickLivePreviewPage(state.pdfDoc, startP, previewCanvas, previewCtx);
        showExtractPageSweepOverlay(`Full-Document Scan (Pages ${startP}–${endP})...`);
        appendExtractLog(`⚡ Starting Full-Document Extraction (Local Vision Engine v${engine.version}, Pages ${startP}–${endP})...`, 'info');
        const cloudMemRes = await refreshLearningMemoryFromCloudQuietly(2500);
        const memStatsNow = (window.JEELocalChapterEngine || window.JEELocalVisionEngine)?.getLearningStats?.();
        if (cloudMemRes?.remoteHadNewer) {
            appendExtractLog(`🧠 Synced latest cloud learning memory (${cloudMemRes.totalCorrections} rules across ${cloudMemRes.chaptersTrained} chapters)`, 'success');
        } else if (memStatsNow?.totalCorrections > 0) {
            appendExtractLog(`🧠 Active learned chapter memory: ${memStatsNow.totalCorrections} rules (${memStatsNow.chaptersTrained} chapters)`, 'info');
        }
        if (activeAllowedChapters) {
            const scopeDesc = ['Physics', 'Chemistry', 'Mathematics']
                .filter(s => activeAllowedChapters[s]?.length > 0)
                .map(s => `${s}: ${activeAllowedChapters[s].length} ch`)
                .join(' • ');
            appendExtractLog(`🎯 Test Syllabus Scope active (${scopeDesc})`, 'success');
        }

        // Optional Native Local AI Border Server Connection
        let localAiBordersReady = false;
        const aiBatchSummary = {
            requested: Boolean(useLocalAiBorders && !manualModeForRemaining),
            connected: false,
            backend: '',
            modelName: '',
            pagesChecked: 0,
            pagesRefined: 0,
            pagesFailed: 0,
            totalMs: 0,
            offlineReason: ''
        };
        const aiBorders = window.JEELocalAIBorders;
        if (useLocalAiBorders && aiBorders && !manualModeForRemaining) {
            try {
                const conn = await aiBorders.connect({
                    waitForBootMs: 9000,
                    abortSignal: state.extractionAbortController.signal,
                    onProgress: (info) => {
                        updateUploadProgressEverywhere(5, 'Local AI', info.message || 'Connecting to Termux AI...');
                    }
                });
                localAiBordersReady = Boolean(conn && conn.ok);
                aiBatchSummary.connected = localAiBordersReady;
                aiBatchSummary.backend = conn.kind || 'llama_cpp';
                aiBatchSummary.modelName = conn.modelName || 'local-ai';
                appendExtractLog(`🤖 Local AI connected (${conn.kind}: ${conn.modelName} @ ${conn.url}) ✓`, 'success');
            } catch (aiConnErr) {
                if (aiConnErr.name === 'AbortError' || state.cancelExtractionRequested) throw aiConnErr;
                aiBatchSummary.offlineReason = aiConnErr.message;
                appendExtractLog(`⚠ LOCAL AI OFFLINE: ${aiConnErr.message}`, 'error');
                toast('Local AI server is OFFLINE — fell back to Local v5.0 borders!', 'warn');
            }
        }

        // =============================================================
        // PHASE 1: FULL-DOCUMENT MULTI-PAGE GEOMETRY, DP, STITCH & STEM LINKING!
        // Running analyzeDocument across ALL pages at once enables:
        //   - Multi-page repeated header/footer stripping
        //   - Document-wide 1-col / 2-col consensus
        //   - Cross-page PART/SECTION carryover & section-segmented DP
        //   - Cross-page orphan & multi-page Stem stitching
        //   - Deterministic StemGroupLinker across page breaks
        //   - Multi-page Answer Key table extraction & Solutions cutoff
        // =============================================================
        const docAnalysis = await engine.analyzeDocument(state.pdfDoc, {
            paperName,
            defaultSubject: defaultSubj,
            startPage: startP,
            endPage: endP,
            renderScale: 2.2,
            enableAnswerKeyCutoff: true,
            enableAnswerKeyParsing: false,
            allowedChapters: activeAllowedChapters,
            abortSignal: state.extractionAbortController.signal,
            onProgress: (info) => {
                const scaledPct = Math.max(5, Math.min(44, Math.round(5 + ((info.percent || 0) / 100) * 39)));
                if (info.phase === 'PAGE_RENDERED' && info.canvas) {
                    previewCanvas.width = info.canvas.width;
                    previewCanvas.height = info.canvas.height;
                    previewCtx.drawImage(info.canvas, 0, 0);
                    fitExtractPageFrame(true);
                    showExtractPageSweepOverlay(`Scanning Page ${info.pageNum}/${endP}...`);
                }
                updateUploadProgressEverywhere(
                    scaledPct,
                    `Scan ${info.pageNum || startP}/${endP}`,
                    info.message || `Analyzing document geometry...`
                );
                updateExtractActiveTelemetry({
                    pageNum: `${info.pageNum || startP} / ${endP}`,
                    stagePill: 'Full-Doc Geometry',
                    stageTone: 'primary',
                    qBadge: `P.${info.pageNum || startP}`,
                    phaseText: info.message || 'Scanning layout...',
                    chapterText: 'Building section sequence, stems & page stitches',
                    doneCount: 0
                });
            }
        });

        if (state.cancelExtractionRequested) return;

        const liveWorksheetPrior = docAnalysis.detectedWorksheetPrior || null;
        if (liveWorksheetPrior) {
            appendExtractLog(`📘 Paper title chapter prior: ${liveWorksheetPrior.subject} • ${liveWorksheetPrior.chapter}`, 'success');
        }
        const detectedAnswerKeyPagesText = Array.isArray(docAnalysis.answerKeyPagesText) ? [...docAnalysis.answerKeyPagesText] : [];
        if (detectedAnswerKeyPagesText.length > 0) {
            appendExtractLog(`🔑 Captured ${detectedAnswerKeyPagesText.length} Answer Key page${detectedAnswerKeyPagesText.length === 1 ? '' : 's'} offline!`, 'success');
        }

        const allDocBlocksByUid = new Map((docAnalysis.allBlocks || []).map(blk => [blk.uid, blk]));
        const questionPages = (docAnalysis.pages || []).filter(p => !p.isAnswerKeyPage && p.canvas);
        const skippedKeyPages = (docAnalysis.pages || []).filter(p => p.isAnswerKeyPage).length;
        if (skippedKeyPages > 0) {
            appendExtractLog(`📑 Auto-skipped ${skippedKeyPages} Answer Key / Solutions page${skippedKeyPages === 1 ? '' : 's'}.`, 'stitch');
        }
        const totalQPages = Math.max(1, questionPages.length);

        // =============================================================
        // PHASE 2: LIVE PAGE-BY-PAGE CROPPING, OCR & CHAPTER CLASSIFICATION
        // =============================================================
        for (let qPageIdx = 0; qPageIdx < questionPages.length; qPageIdx++) {
            if (state.cancelExtractionRequested) return;
            const pageInfo = questionPages[qPageIdx];
            const pageNum = pageInfo.pageNum;
            const pageBasePct = Math.round(45 + (qPageIdx / totalQPages) * 53);
            const pageSpanPct = 53 / totalQPages;

            const canvas = pageInfo.canvas;
            pageCanvasMap.set(pageNum, canvas);
            previewCanvas.width = canvas.width;
            previewCanvas.height = canvas.height;
            previewCtx.drawImage(canvas, 0, 0);
            fitExtractPageFrame(true);

            const localCandidates = (pageInfo.blocks || []).map(b => ({
                ...b,
                isContinuationFromPrevPage: Boolean(b.isContinuationFromPrev || b.stitchWithPrev),
                continuesToNextPage: Boolean(b.continuesToNext)
            }));

            const isTwoCol = localCandidates.some(b => b.xmin > 400);
            const skewNote = pageInfo.skewAngle ? ` (auto-deskewed ${pageInfo.skewAngle}°)` : '';
            const stemCnt = localCandidates.filter(b => b.isStemBlock).length;
            appendExtractLog(`Page ${pageNum}: ${localCandidates.length} ${isTwoCol ? '2-Col' : '1-Col'} blocks${stemCnt ? ` (${stemCnt} Stem${stemCnt > 1 ? 's' : ''})` : ''}${skewNote}`, 'info');

            let blocks = localCandidates;
            let usedManualThisPage = false;
            let usedAiBorderAdjustment = false;
            let pageBorderNote = `Local v${engine.version} full-doc engine`;

            let pageDone = false;
            while (!pageDone) {
                if (manualModeForRemaining) {
                    appendExtractLog(`Page ${pageNum}: Opening Manual Cropper (${localCandidates.length} lines)...`, 'info');
                    const mcRes = await openManualPageCropper(
                        canvas,
                        pageNum,
                        endP,
                        localCandidates,
                        defaultSubj,
                        paperName,
                        Boolean(prevQuestion),
                        extractedCount + 1,
                        {
                            reasonText: 'Manual Crop Mode: Local Engine pre-placed lines, chapters & stitch flags. Adjust anything needed.',
                            allowRetryGemini: Boolean(getApiKey()),
                            manualAllChecked: true
                        }
                    );
                    if (mcRes.action === 'CANCEL') { cancelPdfExtraction(); return; }
                    if (mcRes.action === 'RETRY_GEMINI') { manualModeForRemaining = false; continue; }
                    manualModeForRemaining = mcRes.switchToManualAll;
                    blocks = mcRes.blocks;
                    usedManualThisPage = true;
                    pageBorderNote = 'Manually reviewed separator lines';
                    pageDone = true;
                } else if (localAiBordersReady && aiBorders && localCandidates.length > 0) {
                    try {
                        const verifyPct = Math.round(pageBasePct + pageSpanPct * 0.25);
                        updateUploadProgressEverywhere(
                            verifyPct,
                            `AI P.${pageNum}/${endP}`,
                            `Local AI (${aiBatchSummary.modelName}) inspecting Page ${pageNum} borders...`
                        );
                        updateExtractActiveTelemetry({
                            stagePill: 'Local AI Check...',
                            stageTone: 'primary',
                            phaseText: `Verifying Page ${pageNum} borders with ${aiBatchSummary.modelName}...`
                        });
                        const vRes = await aiBorders.verifyPageBorders(
                            canvas,
                            pageNum,
                            localCandidates,
                            { abortSignal: state.extractionAbortController.signal }
                        );
                        blocks = vRes.blocks;
                        usedAiBorderAdjustment = Boolean(vRes.changed);
                        aiBatchSummary.totalMs += Number(vRes.elapsedMs) || 0;
                        if (vRes.verified) {
                            aiBatchSummary.pagesChecked++;
                            if (vRes.changed) aiBatchSummary.pagesRefined++;
                        } else {
                            aiBatchSummary.pagesFailed++;
                        }
                        pageBorderNote = `${vRes.note} (${(vRes.elapsedMs / 1000).toFixed(1)}s)`;
                        appendExtractLog(
                            `Page ${pageNum}: ${vRes.verified ? (vRes.changed ? '✂️ AI refined borders' : '✓ AI verified borders') : '⚠ AI unverified'} — ${vRes.note} (${(vRes.elapsedMs / 1000).toFixed(1)}s)`,
                            vRes.verified ? (vRes.changed ? 'stitch' : 'success') : 'error'
                        );
                    } catch (aiPageErr) {
                        if (aiPageErr.name === 'AbortError' || state.cancelExtractionRequested) throw aiPageErr;
                        aiBatchSummary.pagesFailed++;
                        pageBorderNote = `Local AI error: ${aiPageErr.message.slice(0, 70)} — kept v5.0 borders`;
                        appendExtractLog(`Page ${pageNum}: ⚠ Local AI failed (${aiPageErr.message}) — keeping local v5.0 borders.`, 'error');
                    }
                    pageDone = true;
                } else if (useGeminiVerifier && getApiKey()) {
                    try {
                        const base64Jpeg = canvas.toDataURL('image/jpeg', 0.84).split(',')[1];
                        appendExtractLog(`Page ${pageNum}: Verifying ${localCandidates.length} borders with ${getSelectedModel()}...`, 'info');
                        updateExtractActiveTelemetry({
                            stagePill: 'Gemini Check...',
                            stageTone: 'primary',
                            phaseText: `Verifying Page ${pageNum} borders with ${getSelectedModel()}...`
                        });
                        const verified = await verifyAndRefineBordersWithGemini(
                            base64Jpeg,
                            pageNum,
                            localCandidates,
                            state.extractionAbortController.signal,
                            (m, t) => appendExtractLog(m, t)
                        );
                        if (Array.isArray(verified) && verified.length > 0) {
                            blocks = verified.map(v => ({
                                ...v,
                                xmin: Number(v.xmin) ?? 12,
                                xmax: Number(v.xmax) ?? 988,
                                ymin: Number(v.ymin) ?? 0,
                                ymax: Number(v.ymax) ?? 1000,
                                ocrText: '',
                                colLines: []
                            }));
                            usedAiBorderAdjustment = true;
                            pageBorderNote = `Gemini verified ${blocks.length} borders`;
                            appendExtractLog(`Page ${pageNum}: ${getSelectedModel()} verified ${blocks.length} boxes ✓`, 'success');
                        }
                        pageDone = true;
                    } catch (verErr) {
                        if (verErr.name === 'AbortError' || state.cancelExtractionRequested) throw verErr;
                        appendExtractLog(`Page ${pageNum}: Gemini failed (${verErr.message}). Opening Manual Cropper...`, 'error');
                        const mcRes = await openManualPageCropper(
                            canvas,
                            pageNum,
                            endP,
                            localCandidates,
                            defaultSubj,
                            paperName,
                            Boolean(prevQuestion),
                            extractedCount + 1,
                            {
                                reasonText: `Gemini failed: ${verErr.message.slice(0, 75)}. Local Engine lines are ready.`,
                                allowRetryGemini: true,
                                manualAllChecked: false
                            }
                        );
                        if (mcRes.action === 'CANCEL') { cancelPdfExtraction(); return; }
                        if (mcRes.action === 'RETRY_GEMINI') continue;
                        manualModeForRemaining = mcRes.switchToManualAll;
                        blocks = mcRes.blocks;
                        usedManualThisPage = true;
                        pageDone = true;
                    }
                } else {
                    pageDone = true;
                }
            }

            if (state.cancelExtractionRequested) return;

            if (usedAiBorderAdjustment && !usedManualThisPage) {
                for (let i = 0; i < blocks.length; i++) {
                    const b = blocks[i];
                    const sameColPrev = i > 0 && Math.abs(blocks[i - 1].xmin - b.xmin) < 120 ? blocks[i - 1] : null;
                    const sameColNext = i < blocks.length - 1 && Math.abs(blocks[i + 1].xmin - b.xmin) < 120 ? blocks[i + 1] : null;

                    const minAllowed = sameColPrev ? Math.min(b.ymin, sameColPrev.ymax + 2) : 2;
                    b.ymin = snap2DBoundaryToWhitespace(canvas, b.colLines, Number(b.ymin) || 0, minAllowed, 985, b.xmin, b.xmax, 'UP');

                    const maxAllowed = sameColNext ? Math.max(b.ymin + 25, sameColNext.ymin - 2) : 996;
                    const rawYMax = Math.min(maxAllowed, Number(b.ymax) || maxAllowed);
                    b.ymax = snap2DBoundaryToWhitespace(canvas, b.colLines, rawYMax, b.ymin + 25, maxAllowed, b.xmin, b.xmax, 'DOWN');
                }
            }

            const pageDoneBoxes = [];
            for (let i = 0; i < blocks.length; i++) {
                if (state.cancelExtractionRequested) return;
                const qVisualStartedAt = performance.now();
                const b = blocks[i];
                const slicePct = Math.max(46, Math.min(99, Math.round(pageBasePct + pageSpanPct * ((i + 1) / Math.max(1, blocks.length)))));

                const xmin = Math.max(0, Math.min(950, Number(b.xmin) ?? 12));
                const xmax = Math.max(xmin + 80, Math.min(1000, Number(b.xmax) ?? 988));
                const ymin = Math.max(0, Math.min(990, Number(b.ymin) || 0));
                const ymax = Math.max(ymin + 20, Math.min(1000, Number(b.ymax) || 1000));
                const pendingBoxes = blocks.slice(i + 1).map(pb => ({
                    xmin: Math.max(0, Math.min(950, Number(pb.xmin) ?? 12)),
                    xmax: Math.max(80, Math.min(1000, Number(pb.xmax) ?? 988)),
                    ymin: Math.max(0, Math.min(990, Number(pb.ymin) || 0)),
                    ymax: Math.max(20, Math.min(1000, Number(pb.ymax) || 1000))
                }));
                const isStemBlk = Boolean(b.isStemBlock);
                const previewQNum = String(b.questionNumber || '').replace(/[^0-9a-zA-Z\-–]/g, '') || `${extractedCount + 1}`;
                const displayQTag = isStemBlk
                    ? (b.stemFromQ && b.stemToQ ? `STEM ${b.stemFromQ}–${b.stemToQ}` : 'STEM')
                    : (previewQNum.toUpperCase() === 'CONT' ? 'CONT' : `Q.${previewQNum}`);

                const finalBox = { xmin, xmax, ymin, ymax };
                renderExtractPageBoxes({
                    doneBoxes: pageDoneBoxes,
                    pendingBoxes,
                    activeBox: { ...finalBox, mode: 'ocr', label: `${displayQTag} • Extracting` }
                });
                updateUploadProgressEverywhere(slicePct, `Page ${pageNum}/${endP}`, `${displayQTag}: Cropping & matching chapter...`);
                updateExtractActiveTelemetry({
                    pageNum: `${pageNum} / ${endP}`,
                    stagePill: isStemBlk ? 'Question Stem' : 'Cropping & OCR',
                    stageTone: 'primary',
                    qBadge: displayQTag,
                    phaseText: isStemBlk ? 'Capturing shared stem & diagrams...' : 'Extracting text & matching chapter...',
                    chapterText: b.sectionLabel || 'Matching JEE syllabus',
                    doneCount: extractedCount
                });

                const cropRes = crop2DSliceFromPage(canvas, xmin, xmax, ymin, ymax, padTop, padBottom);

                let fullQuestionText = b.ocrText || '';
                const meaningfulWordCount = (fullQuestionText.match(/[a-zA-Z]{3,}/g) || []).length;
                if (fullQuestionText.length < 40 || meaningfulWordCount < 6) {
                    const tessText = await recognizeImageTextWithTesseract(cropRes.canvas);
                    if (tessText) {
                        fullQuestionText = fullQuestionText
                            ? cleanQuestionTextOnly(`${fullQuestionText} ${tessText}`)
                            : tessText;
                    }
                }
                if (state.cancelExtractionRequested) return;

                const parentStemBlk = b.stemParentUid ? allDocBlocksByUid.get(b.stemParentUid) : null;
                const parentStemQ = b.stemParentUid ? blockUidToQObj.get(b.stemParentUid) : null;
                const stemContextText = parentStemQ?.ocrText || parentStemBlk?.ocrText || b.sharedPassage?.text || '';
                const passagePrefix = stemContextText ? `${stemContextText} ` : '';
                const combinedOcrText = cleanQuestionTextOnly(`${passagePrefix}${fullQuestionText} ${b.firstLineSnippet || ''} ${b.lastLineSnippet || ''}`);

                const blockHeaderStr = `${pageInfo.headerText || ''} ${b.pageHeader || ''}`.trim();
                const leadHeaderCheck = String(b.firstLineSnippet || combinedOcrText || '').slice(0, 120);
                if (b.sectionLabel) runningPaperSection = b.sectionLabel;
                const detectedSecSubj =
                    b.subjectOverride ||
                    window.JEELocalChapterEngine?.detectExplicitSectionSubject?.(blockHeaderStr) ||
                    window.JEELocalChapterEngine?.detectExplicitSectionSubject?.(leadHeaderCheck);
                if (detectedSecSubj) runningSectionSubject = detectedSecSubj;

                let finalSubject = ['Physics', 'Chemistry', 'Mathematics'].includes(b.subject) ? b.subject : null;
                let finalChapter = b.chapter || null;
                let chapterConfidence = typeof b.chapterConfidence === 'number' ? b.chapterConfidence : 0.78;
                let chapterReasoning = b.chapterReasoning || '';
                let directMatchScore = 0;

                // Explicit PART banner (`b.subjectOverride`) or explicit user Default Subject MUST HARD-LOCK the subject!
                const lockedSubjFromBanner = (defaultSubj !== 'AUTO')
                    ? defaultSubj
                    : (b.subjectOverride || detectedSecSubj || null);
                const isSubjectHardLocked = Boolean(lockedSubjFromBanner);
                const subjectPrior = (docAnalysis.subjectPriors && lockedSubjFromBanner ? docAnalysis.subjectPriors[lockedSubjFromBanner] : null) || liveWorksheetPrior || null;

                const activeChapClassifier = window.JEELocalChapterEngine || engine;
                if (!usedManualThisPage && typeof activeChapClassifier.classifyQuestion === 'function') {
                    const reClass = activeChapClassifier.classifyQuestion(combinedOcrText, {
                        paperName,
                        pageHeader: blockHeaderStr,
                        subjectOverride: lockedSubjFromBanner,
                        hardLockSubject: isSubjectHardLocked,
                        defaultSubject: defaultSubj,
                        runningSectionSubject,
                        documentPrior: subjectPrior,
                        sessionChapterCounts,
                        allowedChapters: activeAllowedChapters
                    });
                    finalSubject = reClass.subject;
                    finalChapter = reClass.chapter;
                    chapterConfidence = reClass.confidence;
                    chapterReasoning = reClass.reasoning || chapterReasoning;
                    directMatchScore = Number(reClass.directScore) || 0;
                    // Only drift runningSectionSubject when NO explicit PART banner locked it & direct evidence is strong
                    if (!isSubjectHardLocked && defaultSubj === 'AUTO' && finalSubject && directMatchScore >= 12 && chapterConfidence >= 0.80) {
                        runningSectionSubject = finalSubject;
                    }
                }
                if (!finalSubject || !finalChapter) {
                    const inferred = inferSubjectAndChapterFromText(`${paperName} ${combinedOcrText}`, lockedSubjFromBanner || defaultSubj);
                    finalSubject = finalSubject || inferred.subject;
                    finalChapter = finalChapter || inferred.chapter;
                }
                // Only record high-confidence DIRECT domain matches in sessionChapterCounts (prevents snowball poisoning!)
                if (directMatchScore >= 12 && chapterConfidence >= 0.84 && finalSubject && finalChapter) {
                    const ck = `${finalSubject}::${finalChapter}`;
                    sessionChapterCounts[ck] = (sessionChapterCounts[ck] || 0) + 1;
                }

                // Exact cross-page / cross-column stitch resolution using full-document engine verdict!
                const stitchRootTarget = (b.stitchRootUid && blockUidToQObj.has(b.stitchRootUid))
                    ? blockUidToQObj.get(b.stitchRootUid)
                    : prevQuestion;
                const isEngineStitch = Boolean(b.stitchWithPrev || b.isContinuationFromPrev);
                let isStitch = Boolean(stitchRootTarget && !isStemBlk && (b.manualStitchWithPrev === true || isEngineStitch));

                // Optional Native Local AI visual stitch verification for ambiguous top-of-page slices
                let aiStitchNote = '';
                if (stitchRootTarget && !isStemBlk && i === 0 && !usedManualThisPage && localAiBordersReady && aiBorders &&
                    stitchRootTarget.page === pageNum - 1 && (!b.hasExplicitAnchor || isStitch)) {
                    try {
                        const stVerdict = await aiBorders.verifyCrossPageStitch(
                            stitchRootTarget.imageDataUrl,
                            cropRes.dataUrl,
                            { prevQNum: stitchRootTarget.questionNumber, abortSignal: state.extractionAbortController.signal }
                        );
                        if (typeof stVerdict.shouldStitch === 'boolean' && stVerdict.confidence >= 0.72) {
                            isStitch = stVerdict.shouldStitch;
                            aiStitchNote = ` [AI Stitch: ${stVerdict.reason || (isStitch ? 'continued' : 'separate')}]`;
                        }
                    } catch (_) {}
                }

                if (isStitch && stitchRootTarget) {
                    const reasonTag = aiStitchNote || (Array.isArray(b.stitchReasons) && b.stitchReasons.length ? ` [${b.stitchReasons[0]}]` : '');
                    appendExtractLog(`🔗 Stitched ${stitchRootTarget.isStemBlock ? 'STEM' : 'Q.'}${stitchRootTarget.questionNumber} (Page ${stitchRootTarget.page} → Page ${pageNum})${reasonTag}`, 'stitch');
                    const stitchRes = await stitchCanvasesVertically(stitchRootTarget.imageDataUrl, cropRes.dataUrl);
                    stitchRootTarget.imageDataUrl = stitchRes.dataUrl;
                    stitchRootTarget.aspectRatio = stitchRes.aspectRatio;
                    stitchRootTarget.isStitched = true;
                    stitchRootTarget.continuesToNextPage = Boolean(b.continuesToNextPage || b.continuesToNext);
                    stitchRootTarget.ocrText = cleanQuestionTextOnly(`${stitchRootTarget.ocrText || ''} ${combinedOcrText}`);
                    if (!Array.isArray(stitchRootTarget._sourceSlices)) stitchRootTarget._sourceSlices = [];
                    stitchRootTarget._sourceSlices.push({ pageNum, xmin, xmax, ymin, ymax, padTop, padBottom });
                    if (stitchRootTarget._reviewMeta) {
                        stitchRootTarget._reviewMeta.borderNote = `Stitched Pages ${stitchRootTarget.page}→${pageNum}${reasonTag}`;
                    }
                    const stitchSubjLock = stitchRootTarget._subjectOverride || (defaultSubj !== 'AUTO' ? defaultSubj : null);
                    const postStitchClass = (window.JEELocalChapterEngine || engine).classifyQuestion(stitchRootTarget.ocrText, {
                        paperName,
                        pageHeader: b.pageHeader || '',
                        subjectOverride: stitchSubjLock || stitchRootTarget.subject,
                        hardLockSubject: Boolean(stitchSubjLock),
                        defaultSubject: defaultSubj,
                        runningSectionSubject,
                        documentPrior: subjectPrior,
                        allowedChapters: activeAllowedChapters
                    });
                    stitchRootTarget.subject = postStitchClass.subject;
                    stitchRootTarget.chapter = postStitchClass.chapter;
                    if (stitchRootTarget._reviewMeta) {
                        stitchRootTarget._reviewMeta.confidence = postStitchClass.confidence;
                        stitchRootTarget._reviewMeta.needsReview = postStitchClass.confidence < 0.75;
                    }
                    renderExtractPageBoxes({
                        doneBoxes: pageDoneBoxes,
                        pendingBoxes,
                        activeBox: { ...finalBox, mode: 'locked', label: `🔗 Stitched → ${stitchRootTarget.isStemBlock ? 'STEM' : 'Q.' + stitchRootTarget.questionNumber}` }
                    });
                    if (isExtractVisualPacingEnabled()) {
                        const remMs = Math.max(0, 750 - (performance.now() - qVisualStartedAt));
                        if (remMs > 0) await abortablePacingSleep(remMs, state.extractionAbortController.signal);
                    }
                    pageDoneBoxes.push({ xmin, xmax, ymin, ymax, qNum: stitchRootTarget.questionNumber, isStitched: true });
                    continue;
                }

                const rawQNum = String(b.questionNumber || '').replace(/[^0-9a-zA-Z]/g, '') || `${extractedCount + 1}`;
                const cleanNum = rawQNum.replace(/\D/g, '') || `${extractedCount + 1}`;
                const sliceSpec = { pageNum, xmin, xmax, ymin, ymax, padTop, padBottom };
                const secMatch = `${blockHeaderStr} ${leadHeaderCheck}`.match(/\b(SECTION\s*[-–:]?\s*[IVX0-9]+(?:\s*\([ivx0-9a-z]+\))?)/i);
                if (secMatch && !b.sectionLabel) runningPaperSection = secMatch[1].replace(/\s+/g, ' ').toUpperCase();

                const qObj = {
                    id: generateUniqueId(),
                    uid: generateQuestionUid(),
                    importBatchId,
                    questionNumber: isStemBlk
                        ? (b.stemFromQ && b.stemToQ ? `${b.stemFromQ}–${b.stemToQ}` : 'STEM')
                        : (rawQNum.toUpperCase() === 'CONT' ? cleanNum : rawQNum),
                    isStemBlock: isStemBlk,
                    stemGroupId: b.stemGroupId || null,
                    stemFromQ: b.stemFromQ || null,
                    stemToQ: b.stemToQ || null,
                    stemExpectedCount: Number(b.stemExpectedCount) || 0,
                    stemTitle: b.stemTitle || '',
                    section: b.sectionLabel || runningPaperSection || '',
                    paperOrder: extractedCount + 1,
                    subject: finalSubject,
                    chapter: finalChapter,
                    paperName,
                    page: pageNum,
                    imageDataUrl: cropRes.dataUrl,
                    aspectRatio: cropRes.aspectRatio,
                    ocrText: combinedOcrText,
                    firstLineSnippet: b.firstLineSnippet || '',
                    lastLineSnippet: b.lastLineSnippet || '',
                    hint: '',
                    answerKey: '',
                    whiteboardData: null,
                    timeSpent: 0,
                    reattemptTime: 0,
                    noteTag: '',
                    eliminatedOptions: [],
                    solved: false,
                    starred: false,
                    isStitched: false,
                    subQuestions: [],
                    continuesToNextPage: Boolean(b.continuesToNextPage || b.continuesToNext),
                    createdAt: Date.now() + extractedCount,
                    _subjectOverride: lockedSubjFromBanner,
                    _sourceSlices: [sliceSpec],
                    _origSourceSlices: [{ ...sliceSpec }],
                    _reviewMeta: {
                        confidence: chapterConfidence,
                        needsReview: chapterConfidence < 0.75,
                        aiBorderVerified: Boolean(b.aiBorderVerified),
                        borderNote: b.aiBorderNote || (aiBatchSummary.offlineReason ? `Local v5.0 (AI offline: ${aiBatchSummary.offlineReason.slice(0, 65)})` : pageBorderNote),
                        chapterReasoning,
                        subjectPrior,
                        allowedChapters: activeAllowedChapters
                    }
                };

                batchQuestions.push(qObj);
                if (b.uid) blockUidToQObj.set(b.uid, qObj);
                state.currentUploadBatchIds.push(qObj.id);
                extractedCount++;
                prevQuestion = qObj;

                const confPctLog = Math.round((chapterConfidence || 0.78) * 100);
                renderExtractPageBoxes({
                    doneBoxes: pageDoneBoxes,
                    pendingBoxes,
                    activeBox: { ...finalBox, mode: 'locked', label: `✓ ${displayQTag} • ${qObj.chapter}` }
                });
                updateExtractActiveTelemetry({
                    stagePill: 'Saved ✓',
                    stageTone: 'success',
                    qBadge: displayQTag,
                    phaseText: `${qObj.subject} (${confPctLog}% match)`,
                    chapterText: qObj.chapter,
                    doneCount: extractedCount
                });
                appendExtractLog(`✓ ${displayQTag} (${qObj.subject} • ${qObj.chapter} • ${confPctLog}%)`, 'success');

                if (isExtractVisualPacingEnabled()) {
                    const remMs = Math.max(0, 520 - (performance.now() - qVisualStartedAt));
                    if (remMs > 0) await abortablePacingSleep(remMs, state.extractionAbortController.signal);
                }
                pageDoneBoxes.push({ xmin, xmax, ymin, ymax, qNum: qObj.questionNumber, chapter: qObj.chapter, isStitched: false });
            }
        }

        if (state.cancelExtractionRequested) return;

        // =============================================================
        // v9.0 AUTO-APPLY OFFLINE PARSED PDF ANSWER KEYS (BEFORE PACKING STEMS!)
        // Skips Stem headers so all N follow-up questions align 1-to-1 with keys,
        // and carries those exact keys straight into `subQuestions` when packed!
        // =============================================================
        if (autoParseAnswerKeys && detectedAnswerKeyPagesText.length > 0 && batchQuestions.length > 0) {
            try {
                const parsedAk = parseAnswerKeyTextStructured(detectedAnswerKeyPagesText.join('\n'));
                if (parsedAk.length > 0) {
                    let appliedAkCount = 0;
                    const orderedNonStems = batchQuestions
                        .filter(q => !q.isStemBlock)
                        .sort((a, b) => (a.paperOrder || 0) - (b.paperOrder || 0));
                    const hasSubjHints = parsedAk.some(e => Boolean(e.subjectHint));
                    const applyEntry = (qItem, entry) => {
                        if (!entry || !entry.answer) return;
                        qItem.answerKey = entry.answer;
                        qItem.answerKeySource = 'PDF';
                        if (entry.answerType && ['NUMERICAL', 'SINGLE', 'MULTI'].includes(entry.answerType)) {
                            qItem.questionType = entry.answerType;
                        }
                        appliedAkCount++;
                    };
                    if (hasSubjHints) {
                        const keyBySubj = new Map();
                        parsedAk.forEach(e => {
                            const sk = e.subjectHint || 'UNKNOWN';
                            if (!keyBySubj.has(sk)) keyBySubj.set(sk, []);
                            keyBySubj.get(sk).push(e);
                        });
                        const cursors = {};
                        orderedNonStems.forEach(qItem => {
                            const sk = qItem.subject || 'UNKNOWN';
                            const bucket = keyBySubj.get(sk) || [];
                            const idx = cursors[sk] || 0;
                            cursors[sk] = idx + 1;
                            applyEntry(qItem, bucket[idx]);
                        });
                    } else {
                        orderedNonStems.forEach((qItem, qIdx) => applyEntry(qItem, parsedAk[qIdx]));
                    }
                    if (appliedAkCount > 0) {
                        appendExtractLog(`🔑 Auto-mapped ${appliedAkCount}/${orderedNonStems.length} Answer Keys offline from PDF!`, 'success');
                    }
                }
            } catch (akErr) {
                console.warn('Auto answer-key parse warning:', akErr);
            }
        }

        // =============================================================
        // v9.0 AUTO-PACK QUESTION STEMS & FOLLOW-UP SUBQUESTIONS
        // =============================================================
        const stemPackRes = autoPackQuestionStemsInBatch(batchQuestions, { paperName, defaultSubject: defaultSubj, allowedChapters: activeAllowedChapters });
        let finalBatchToSave = stemPackRes.list;
        if (stemPackRes.packedCount > 0) {
            appendExtractLog(`📑 Auto-packed ${stemPackRes.packedCount} Question Stem group${stemPackRes.packedCount === 1 ? '' : 's'} with subquestions!`, 'success');
        }

        // =============================================================
        // POST-EXTRACTION REVIEW STUDIO (Optional)
        // =============================================================
        if (reviewBeforeSaving && finalBatchToSave.length > 0) {
            const reviewRes = await openBatchReviewModal(finalBatchToSave, pageCanvasMap, aiBatchSummary);
            if (reviewRes.action === 'CANCEL') {
                cancelPdfExtraction();
                return;
            }
            finalBatchToSave = reviewRes.questions;
        }

        const cleanBatch = finalBatchToSave.map(q => {
            const { _sourceSlices, _origSourceSlices, _subjectOverride, _reviewMeta, _skipInReview, _origChapter, _origSubject, isStemBlock, stemGroupId, stemFromQ, stemToQ, stemExpectedCount, stemTitle, ...cleanQ } = q;
            return cleanQ;
        });

        state.isUploadMinimized = false;
        state.isUploadDockedToRail = false;
        syncMinimizedBarsAndRailUI();

        state.questions.push(...cleanBatch);
        state.currentUploadBatchIds = [];
        state.isExtracting = false;
        setUploadButtonsLock(false);
        updateUploadProgressEverywhere(100, `Done`, `Saved ${cleanBatch.length} questions!`);
        sortAndRefreshQuestions(false);

        toast(`Saved ${cleanBatch.length} questions! Syncing to Cloud...`, 'success');
        window.app.closeUploadModal();
        await pushToCloudGist(false);

        if (isAutoSolveHintsEnabled() && getApiKey()) {
            runBackgroundAnswerAndHintGenerator(false, false);
        }
    } catch (err) {
        if (err.name === 'AbortError' || state.cancelExtractionRequested) return;
        state.isExtracting = false;
        state.isUploadMinimized = false;
        state.isUploadDockedToRail = false;
        syncMinimizedBarsAndRailUI();
        setUploadButtonsLock(false);
        appendExtractLog(`⚠ Error: ${err.message}`, 'error');
        toast('Extraction error: ' + err.message, 'warn');
    }
}

const normalizeForSearch = (str) => String(str || '').toLowerCase().replace(/[^\w\s.]/g, ' ').replace(/\s+/g, ' ').trim();

function getFiltered() {
    const queryTokens = normalizeForSearch(state.search).split(' ').filter(Boolean);
    return state.questions.filter(q => {
        if (state.subject !== 'ALL' && q.subject !== state.subject) return false;
        if (state.chapter !== 'ALL' && q.chapter !== state.chapter) return false;
        if (state.paper !== 'ALL' && q.paperName !== state.paper) return false;
        if (state.tagFilter !== 'ALL' && q.noteTag !== state.tagFilter) return false;
        if (state.status === 'UNSOLVED' && q.solved) return false;
        if (state.status === 'SOLVED' && !q.solved) return false;
        if (state.status === 'STARRED' && !q.starred) return false;
        if (queryTokens.length > 0) {
            const subHay = isStemQuestion(q)
                ? q.subQuestions.map(sq => `q.${sq.questionNumber} ${sq.questionNumber} ${sq.ocrText || ''} ${sq.hint || ''} ${sq.mistakeNote || ''}`).join(' ')
                : '';
            const haystack = normalizeForSearch(
                `q.${q.questionNumber} ${q.questionNumber} ${q.subject || ''} ${q.chapter || ''} ${q.paperName || ''} ${q.noteTag || ''} ${q.mistakeNote || ''} ${q.ocrText || ''} ${q.hint || ''} ${q.firstLineSnippet || ''} ${q.lastLineSnippet || ''} ${subHay}`
            );
            for (const token of queryTokens) if (!haystack.includes(token)) return false;
        }
        return true;
    });
}

function syncNavRailAndBottomBar() {
    const all = state.questions;
    const counts = {
        ALL: all.length,
        Physics: all.filter(q => q.subject === 'Physics').length,
        Chemistry: all.filter(q => q.subject === 'Chemistry').length,
        Mathematics: all.filter(q => q.subject === 'Mathematics').length
    };
    for (const [k, v] of Object.entries(counts)) {
        const b = document.getElementById(`railCount_${k}`);
        if (b) b.textContent = v;
    }
    document.querySelectorAll('#androidNavRail [data-rail-subj]').forEach(btn => {
        const s = btn.getAttribute('data-rail-subj');
        btn.classList.toggle('is-active', s === state.subject);
    });
    document.querySelectorAll('#androidBottomNav [data-bottom-nav]').forEach(btn => {
        const key = btn.getAttribute('data-bottom-nav');
        btn.classList.toggle('is-active', key === 'VAULT');
    });
}

let chapterMorphRafId = null;
let chapterMorphGeo = null;
let chapterMorphLastContentKey = '';
let chapterMorphLastMode = '';
let feedLastScrolledFlag = false;
let feedLastFabCollapsed = false;

function invalidateChapterMorphGeo() {
    chapterMorphGeo = null;
    chapterMorphLastMode = '';
}

function scheduleChapterMorphSync() {
    if (chapterMorphRafId) return;
    chapterMorphRafId = requestAnimationFrame(() => {
        chapterMorphRafId = null;
        applyChapterMorphFrame();
    });
}

function resetChapterMorphState() {
    if (chapterMorphRafId) {
        cancelAnimationFrame(chapterMorphRafId);
        chapterMorphRafId = null;
    }
    const chapChipWrap = document.getElementById('activeChapterChipWrap');
    const statusBar = document.getElementById('statusSegmentedBar');
    const bridge = document.getElementById('m3ChapterMorphBridge');
    const heroEl = document.querySelector('#m3HeroBento .m3-bento-hero');
    const masteryEl = document.querySelector('#m3HeroBento .m3-bento-mastery');

    if (chapChipWrap) {
        chapChipWrap.classList.add('hidden');
        chapChipWrap.classList.remove('is-mobile-overlay');
        chapChipWrap.style.width = '';
        chapChipWrap.style.marginRight = '';
        chapChipWrap.style.opacity = '';
        chapChipWrap.style.pointerEvents = '';
    }
    if (statusBar) {
        statusBar.style.transform = '';
    }
    if (bridge) {
        bridge.style.opacity = '0';
        bridge.style.visibility = 'hidden';
        bridge.style.clipPath = '';
        bridge.style.transform = '';
    }
    if (heroEl) {
        heroEl.style.opacity = '';
        heroEl.style.pointerEvents = '';
    }
    if (masteryEl) {
        masteryEl.style.opacity = '';
        masteryEl.style.transform = '';
    }
    chapterMorphGeo = null;
    chapterMorphLastMode = 'NONE';
}

// Measures geometry ONCE after render/resize/chapter switch — ZERO getBoundingClientRect() during scroll!
function measureChapterMorphGeo() {
    const chapChipWrap = document.getElementById('activeChapterChipWrap');
    const chapChipInner = document.getElementById('activeChapterChipInner');
    const statusBar = document.getElementById('statusSegmentedBar');
    const bridge = document.getElementById('m3ChapterMorphBridge');
    const sheet = document.getElementById('mainWorkspaceSheet');
    const feed = document.getElementById('mainFeedContainer');
    const heroEl = document.querySelector('#m3HeroBento .m3-bento-hero');
    const heroTitleEl = heroEl?.querySelector('.m3-bento-display-title');
    const masteryEl = document.querySelector('#m3HeroBento .m3-bento-mastery');
    const indEl = document.getElementById('activeChapterIndicator');

    if (!chapChipWrap || !chapChipInner || !bridge || !sheet || !feed) return null;

    const isDesktop = window.innerWidth >= 768;
    const gapPx = isDesktop ? 8 : 6;

    // Ensure slot is mounted at its static final size ONCE so scroll NEVER triggers Flexbox reflow!
    chapChipWrap.classList.remove('hidden');
    chapChipWrap.classList.toggle('is-mobile-overlay', !isDesktop);
    chapChipWrap.style.width = '';
    chapChipWrap.style.marginRight = isDesktop ? `${gapPx}px` : '0px';

    const innerRect = chapChipInner.getBoundingClientRect();
    const endW = Math.max(78, Math.min(isDesktop ? 235 : 158, Math.ceil(innerRect.width || 110)));
    const endH = Math.max(30, Math.round(innerRect.height || (isDesktop ? 36 : 32)));
    chapChipWrap.style.width = `${endW}px`;

    if (!heroEl || !heroTitleEl) {
        return { fallbackOnly: true, chapChipWrap, statusBar, bridge, endW, endH, gapPx, isDesktop };
    }

    const scrollTop = Math.max(0, feed.scrollTop);
    const sheetRect = sheet.getBoundingClientRect();
    const heroRect = heroEl.getBoundingClientRect();
    const chipRect = chapChipInner.getBoundingClientRect();
    const heroTitleRect = heroTitleEl.getBoundingClientRect();
    const indRect = indEl ? indEl.getBoundingClientRect() : chipRect;

    const startLeft = heroRect.left - sheetRect.left;
    const startTop = (heroRect.top - sheetRect.top) + scrollTop;
    const startW = Math.max(120, Math.round(heroRect.width));
    const startH = Math.max(58, Math.round(heroRect.height));

    const endLeft = chipRect.left - sheetRect.left;
    const endTop = chipRect.top - sheetRect.top;

    const titleStartX = Math.max(12, heroTitleRect.left - heroRect.left);
    const titleStartCY = (heroTitleRect.top - heroRect.top) + heroTitleRect.height / 2;
    const titleStartFont = parseFloat(getComputedStyle(heroTitleEl).fontSize) || 22;

    const titleEndX = Math.max(24, indRect.left - chipRect.left);
    const titleEndCY = endH / 2;
    const titleEndFont = parseFloat(getComputedStyle(indEl || chapChipInner).fontSize) || 12;
    const targetScale = titleEndFont / Math.max(10, titleStartFont);

    // Fix bridge dimensions ONCE (never mutated during scroll -> 100% GPU compositor!)
    bridge.style.width = `${startW}px`;
    bridge.style.height = `${startH}px`;

    const titleWrap = document.getElementById('m3MorphTitleWrap');
    const titleHero = document.getElementById('m3MorphTitleHero');
    const titlePill = document.getElementById('m3MorphTitlePill');
    const eyebrowEl = document.getElementById('m3MorphEyebrow');
    const wmEl = document.getElementById('m3MorphWatermark');
    const bgHero = document.getElementById('m3MorphBgHero');
    const bgPill = document.getElementById('m3MorphBgPill');
    const treeIconEl = document.getElementById('m3MorphTreeIcon');
    const closeGhostEl = document.getElementById('m3MorphCloseGhost');

    if (titleWrap) {
        titleWrap.style.fontSize = `${titleStartFont.toFixed(1)}px`;
        const maxTitlePx = Math.max(60, Math.min(startW - titleStartX - 24, (endW - titleEndX - 30) / Math.max(0.3, targetScale)));
        titleWrap.style.maxWidth = `${maxTitlePx.toFixed(1)}px`;
    }

    const eyebrowText = `${state.subject} • Chapter`;
    const countText = heroEl.querySelector('.font-mono')?.textContent?.trim() || '';
    const wmShape = state.subject === 'Physics'
        ? 'm3-clover-8'
        : (state.subject === 'Chemistry' ? 'm3-cookie-12' : 'm3-gem');
    const contentKey = `${state.subject}|${state.chapter}|${countText}`;
    if (contentKey !== chapterMorphLastContentKey) {
        chapterMorphLastContentKey = contentKey;
        if (titleHero) titleHero.textContent = state.chapter;
        if (titlePill) titlePill.textContent = state.chapter;
        const mEye = document.getElementById('m3MorphEyebrowLabel');
        const mCnt = document.getElementById('m3MorphCountPill');
        if (mEye) mEye.textContent = eyebrowText;
        if (mCnt) mCnt.textContent = countText;
        if (wmEl) wmEl.className = `m3-morph-watermark ${wmShape}`;
    }

    const morphSpan = Math.max(76, Math.min(126, startH + 34));
    const shiftPx = endW + gapPx;

    return {
        fallbackOnly: false,
        isDesktop,
        startLeft, startTop, startW, startH,
        endLeft, endTop, endW, endH,
        titleStartX, titleStartCY,
        titleEndX, titleEndCY, targetScale,
        morphSpan, shiftPx,
        iconEndX: isDesktop ? 12 : 10,
        feed, chapChipWrap, statusBar, bridge,
        heroEl, masteryEl,
        bgHero, bgPill, eyebrowEl, wmEl,
        titleWrap, titleHero, titlePill,
        treeIconEl, closeGhostEl
    };
}

// 100% PURE GPU COMPOSITOR FRAME (transform + opacity + clip-path ONLY — ZERO reflow, ZERO DOM queries!)
function applyChapterMorphFrame() {
    const hasSpecificChapter = Boolean(state.chapter && state.chapter !== 'ALL');
    if (!hasSpecificChapter) {
        if (chapterMorphLastMode !== 'NONE') resetChapterMorphState();
        return;
    }

    if (!chapterMorphGeo || (chapterMorphGeo.heroEl && !chapterMorphGeo.heroEl.isConnected)) {
        chapterMorphGeo = measureChapterMorphGeo();
        chapterMorphLastMode = '';
    }
    const g = chapterMorphGeo;
    if (!g) return;

    if (g.fallbackOnly) {
        g.chapChipWrap.style.opacity = '1';
        g.chapChipWrap.style.pointerEvents = 'auto';
        if (g.statusBar) g.statusBar.style.transform = '';
        g.bridge.style.opacity = '0';
        g.bridge.style.visibility = 'hidden';
        chapterMorphLastMode = 'DOCKED';
        return;
    }

    const scrollTop = Math.max(0, g.feed.scrollTop);
    const p = Math.max(0, Math.min(1, (scrollTop - 2) / g.morphSpan));

    // Companion Mastery card recedes smoothly via GPU transform + opacity
    if (g.masteryEl) {
        if (p <= 0.002) {
            if (chapterMorphLastMode !== 'TOP') {
                g.masteryEl.style.opacity = '';
                g.masteryEl.style.transform = '';
            }
        } else {
            const mp = Math.min(1, p * 1.25);
            const me = mp * mp * (3 - 2 * mp);
            g.masteryEl.style.opacity = (1 - me).toFixed(3);
            g.masteryEl.style.transform = `translate3d(0, ${(-me * 10).toFixed(1)}px, 0) scale(${(1 - me * 0.05).toFixed(4)})`;
        }
    }

    // STATE 1: Fully at top (p = 0) -> real hero visible, top pill hidden, status bar flush left via GPU transform
    if (p <= 0.002) {
        if (chapterMorphLastMode !== 'TOP') {
            g.heroEl.style.opacity = '';
            g.heroEl.style.pointerEvents = '';
            g.chapChipWrap.style.opacity = '0';
            g.chapChipWrap.style.pointerEvents = 'none';
            if (g.statusBar) {
                g.statusBar.style.transform = g.isDesktop ? `translate3d(${(-g.shiftPx).toFixed(1)}px, 0, 0)` : '';
            }
            g.bridge.style.opacity = '0';
            g.bridge.style.visibility = 'hidden';
            chapterMorphLastMode = 'TOP';
        }
        return;
    }

    // STATE 3: Fully docked in Top Bar (p = 1) -> hand off seamlessly to the real interactive pill!
    if (p >= 0.996) {
        if (chapterMorphLastMode !== 'DOCKED') {
            g.heroEl.style.opacity = '0';
            g.heroEl.style.pointerEvents = 'none';
            g.chapChipWrap.style.opacity = '1';
            g.chapChipWrap.style.pointerEvents = 'auto';
            if (g.statusBar) {
                g.statusBar.style.transform = g.isDesktop ? 'translate3d(0, 0, 0)' : `translate3d(${g.shiftPx.toFixed(1)}px, 0, 0)`;
            }
            g.bridge.style.opacity = '0';
            g.bridge.style.visibility = 'hidden';
            chapterMorphLastMode = 'DOCKED';
        }
        return;
    }

    // STATE 2: Mid-Flight Shared-Element Morph (0.002 < p < 0.996) — 120fps Bidirectional GPU Scrub!
    if (chapterMorphLastMode !== 'FLYING') {
        g.heroEl.style.opacity = '0';
        g.heroEl.style.pointerEvents = 'none';
        g.chapChipWrap.style.opacity = '0';
        g.chapChipWrap.style.pointerEvents = 'none';
        g.bridge.style.visibility = 'visible';
        g.bridge.style.opacity = '1';
        chapterMorphLastMode = 'FLYING';
    }

    // Choreographed curves so the banner shrinks to pill width BEFORE entering the top bar (ZERO collision!)
    const eSmooth = p * p * (3 - 2 * p);
    const eW = 1 - Math.pow(1 - p, 2.55);               // compresses width briskly first
    const eH = eSmooth;                                  // smooth height contraction
    const eY = eSmooth;                                  // smooth natural vertical rise
    const slotT = Math.max(0, Math.min(1, (p - 0.14) / 0.78));
    const eSlot = slotT * slotT * (3 - 2 * slotT);       // status bar parts smoothly just ahead of pill

    // Slide [All | Unsolved | Solved | Starred] purely via GPU transform (ZERO flexbox reflow!)
    if (g.statusBar) {
        const statusShift = g.isDesktop
            ? (-g.shiftPx * (1 - eSlot))
            : (g.shiftPx * eSlot);
        g.statusBar.style.transform = `translate3d(${statusShift.toFixed(1)}px, 0, 0)`;
    }

    // Compute bridge transform + GPU clip-path inset (no width/height/border-radius/box-shadow layout!)
    const curX = g.startLeft + (g.endLeft - g.startLeft) * eSmooth;
    const curY = g.startTop + (g.endTop - g.startTop) * eY;
    const curW = g.startW + (g.endW - g.startW) * eW;
    const curH = g.startH + (g.endH - g.startH) * eH;
    const curR = 26 + ((g.endH / 2) - 26) * eSmooth;
    const clipRight = Math.max(0, g.startW - curW);
    const clipBot = Math.max(0, g.startH - curH);

    g.bridge.style.transform = `translate3d(${curX.toFixed(1)}px, ${curY.toFixed(1)}px, 0)`;
    g.bridge.style.clipPath = `inset(0px ${clipRight.toFixed(1)}px ${clipBot.toFixed(1)}px 0px round ${curR.toFixed(1)}px)`;

    // Cross-fade hero surface -> solid M3 primary-container pill surface (pure opacity)
    if (g.bgHero) g.bgHero.style.opacity = (1 - eSmooth).toFixed(3);
    if (g.bgPill) g.bgPill.style.opacity = eSmooth.toFixed(3);

    // Eyebrow & starburst watermark tuck away in first 38% of scroll
    if (g.eyebrowEl) {
        const eyeOp = Math.max(0, 1 - p / 0.34);
        g.eyebrowEl.style.opacity = eyeOp.toFixed(3);
        g.eyebrowEl.style.transform = `translate3d(0, ${(-p * 12).toFixed(1)}px, 0) scale(${(1 - p * 0.12).toFixed(3)})`;
    }
    if (g.wmEl) {
        const wmOp = Math.max(0, 1 - p / 0.38);
        g.wmEl.style.opacity = wmOp.toFixed(3);
        g.wmEl.style.transform = `rotate(${(p * 42).toFixed(1)}deg) scale(${(1 - p * 0.24).toFixed(3)})`;
    }

    // Pill tree icon & close 'x' bloom cleanly inside the morphing clip rect
    if (g.treeIconEl) {
        const icT = Math.max(0, Math.min(1, (p - 0.42) / 0.46));
        const icE = icT * icT * (3 - 2 * icT);
        g.treeIconEl.style.opacity = icE.toFixed(3);
        g.treeIconEl.style.transform = `translate3d(${(g.iconEndX + (icE - 1) * 5).toFixed(1)}px, ${(curH / 2 - 7).toFixed(1)}px, 0) scale(${(0.55 + 0.45 * icE).toFixed(3)})`;
    }
    if (g.closeGhostEl) {
        const clT = Math.max(0, Math.min(1, (p - 0.58) / 0.38));
        const clE = clT * clT * (3 - 2 * clT);
        g.closeGhostEl.style.opacity = clE.toFixed(3);
        g.closeGhostEl.style.transform = `translate3d(${(curW - 30 + (1 - clE) * 5).toFixed(1)}px, ${(curH / 2 - 12).toFixed(1)}px, 0) scale(${(0.55 + 0.45 * clE).toFixed(3)})`;
    }

    // Chapter title glides & scales via GPU transform, cross-fading text color via pure opacity!
    if (g.titleWrap) {
        const curTX = g.titleStartX + (g.titleEndX - g.titleStartX) * eSmooth;
        const curTCY = g.titleStartCY + (g.titleEndCY - g.titleStartCY) * eSmooth;
        const curScale = 1 + (g.targetScale - 1) * eSmooth;
        g.titleWrap.style.transform = `translate3d(${curTX.toFixed(1)}px, ${curTCY.toFixed(1)}px, 0) translateY(-50%) scale(${curScale.toFixed(4)})`;
        if (g.titleHero) g.titleHero.style.opacity = (1 - eSmooth).toFixed(3);
        if (g.titlePill) g.titlePill.style.opacity = eSmooth.toFixed(3);
    }
}

function syncActiveChapterChipVisibility() {
    invalidateChapterMorphGeo();
    applyChapterMorphFrame();
}

function refreshCountsAndDrawerOnly() {
    const all = state.questions;
    const scoped = all.filter(q => (state.subject === 'ALL' || q.subject === state.subject) && (state.chapter === 'ALL' || q.chapter === state.chapter));
    document.getElementById('status-count-UNSOLVED').textContent = scoped.filter(q => !q.solved).length;
    document.getElementById('status-count-SOLVED').textContent = scoped.filter(q => q.solved).length;
    document.getElementById('status-count-STARRED').textContent = scoped.filter(q => q.starred).length;

    document.querySelectorAll('.status-btn').forEach(btn => {
        const st = btn.getAttribute('data-status');
        btn.classList.toggle('active', st === state.status);
    });
    requestAnimationFrame(() => updateAllSegmentedGliders());

    document.querySelectorAll('.drawer-tag-chip').forEach(chip => {
        const t = chip.getAttribute('data-tag-chip');
        chip.classList.toggle('selected', t === state.tagFilter);
    });

    const hasSpecificChapter = state.chapter !== 'ALL';
    const chapIndEl = document.getElementById('activeChapterIndicator');
    if (chapIndEl) {
        chapIndEl.textContent = hasSpecificChapter ? state.chapter : (state.subject !== 'ALL' ? state.subject : 'All');
    }
    syncActiveChapterChipVisibility();

    const papers = Array.from(new Set(all.map(q => q.paperName).filter(Boolean)));
    const paperLbl = document.getElementById('paperDropdownLabel');
    if (paperLbl) {
        paperLbl.textContent = state.paper === 'ALL' ? `All Papers (${papers.length})` : state.paper;
    }
    syncNavRailAndBottomBar();
    renderDrawerChapters();
}

function renderAll() {
    refreshCountsAndDrawerOnly();
    renderFeed();
}

function renderDrawerChapters() {
    const list = document.getElementById('drawerChapterList');
    if (!list) return;
    const qFilter = (document.getElementById('drawerChapterSearch')?.value || '').toLowerCase();
    const all = state.questions;

    const subjectsMeta = [
        { name: 'Physics', shape: 'm3-clover-8', icon: 'ph-atom' },
        { name: 'Chemistry', shape: 'm3-cookie-12', icon: 'ph-flask' },
        { name: 'Mathematics', shape: 'm3-gem', icon: 'ph-function' }
    ];

    let html = '';

    subjectsMeta.forEach(sMeta => {
        const subjQuestions = all.filter(q => q.subject === sMeta.name);
        const chapMap = new Map();
        subjQuestions.forEach(q => {
            const c = q.chapter || 'General';
            if (!chapMap.has(c)) chapMap.set(c, { total: 0, solved: 0, starred: 0 });
            const item = chapMap.get(c);
            item.total++;
            if (q.solved) item.solved++;
            if (q.starred) item.starred++;
        });

        const rows = Array.from(chapMap.entries())
            .filter(([cName]) => cName.toLowerCase().includes(qFilter))
            .sort((a, b) => b[1].total - a[1].total);

        if (qFilter && rows.length === 0) return;
        const isSubjAllActive = state.subject === sMeta.name && state.chapter === 'ALL';

        html += `
            <div class="first:pt-0 pt-1">
                <button type="button" onclick="window.app.selectSubjectChapter('${sMeta.name}', 'ALL')" class="w-full px-3.5 py-2.5 mb-1.5 flex items-center justify-between text-xs font-extrabold uppercase tracking-wider rounded-full m3-interactive cursor-pointer ${isSubjAllActive ? 'm3-secondary-pill' : 'm3-surface-container'}">
                    <div class="flex items-center gap-2.5">
                        <span class="w-6 h-6 ${sMeta.shape} m3-primary-pill flex items-center justify-center"><i class="ph-bold ${sMeta.icon} text-xs"></i></span>
                        <span>${sMeta.name}</span>
                    </div>
                    <span class="px-2 py-0.5 rounded-full font-mono text-[11px] font-bold ${isSubjAllActive ? 'm3-primary-pill' : 'm3-surface-high m3-text-muted'}">${subjQuestions.length}</span>
                </button>
                <div class="m3-group-list">
        `;

        if (rows.length === 0) {
            html += `<div class="px-4 py-2.5 m3-group-item text-[11px] m3-text-muted italic">No questions yet</div>`;
        } else {
            rows.forEach(([cName, st]) => {
                const active = state.subject === sMeta.name && state.chapter === cName;
                const safeName = escapeJsAttr(cName);
                const pct = st.total > 0 ? Math.round((st.solved / st.total) * 100) : 0;
                html += `
                    <button type="button" onclick="window.app.selectSubjectChapter('${sMeta.name}', '${safeName}')" class="w-full px-4 py-2.5 m3-group-item flex flex-col text-left text-xs cursor-pointer ${active ? 'm3-secondary-pill !rounded-[20px] font-extrabold' : 'font-semibold'}">
                        <div class="w-full flex items-center justify-between gap-2">
                            <span class="truncate pr-1">${escapeHtml(cName)}</span>
                            <div class="flex items-center gap-1.5 shrink-0 font-mono text-[10.5px]">
                                ${st.starred > 0 ? `<span class="font-extrabold" style="color: var(${active ? '--md-sys-color-on-secondary-container' : '--md-sys-color-primary'});">★${st.starred}</span>` : ''}
                                <span class="px-2 py-0.5 rounded-full font-bold ${active ? 'm3-primary-pill' : 'm3-surface-container m3-text-muted'}">${st.solved}/${st.total}</span>
                            </div>
                        </div>
                        <div class="m3-chap-progress-track">
                            <div class="m3-chap-progress-fill" style="width: ${pct}%;"></div>
                        </div>
                    </button>
                `;
            });
        }
        html += `</div></div>`;
    });

    list.innerHTML = html;

    const solvedTotal = all.filter(q => q.solved).length;
    const solvedPct = all.length > 0 ? Math.round((solvedTotal / all.length) * 100) : 0;
    const progEl = document.getElementById('drawerProgressText');
    if (progEl) progEl.textContent = `Solved: ${solvedTotal} / ${all.length}`;
    const pctEl = document.getElementById('drawerProgressPct');
    if (pctEl) pctEl.textContent = `${solvedPct}%`;
    const waveEl = document.getElementById('drawerProgressWaveWrap');
    if (waveEl) waveEl.innerHTML = buildM3WavyLinearProgressSvg(solvedPct);
}

function questionHasSavedWork(q) {
    if (!q || !q.whiteboardData) return false;
    if (Array.isArray(q.whiteboardData.pages)) {
        return q.whiteboardData.pages.length > 1 || q.whiteboardData.pages.some(p => Array.isArray(p.items) && p.items.length > 1);
    }
    return Array.isArray(q.whiteboardData.items) && q.whiteboardData.items.length > 1;
}

function buildM3WavyCircularProgressSvg(pct = 0) {
    const frac = Math.max(0, Math.min(1, (Number(pct) || 0) / 100));
    const cx = 28, cy = 28, R = 21.5;
    const strokeW = 4.2;
    const lobes = 9;
    const amp = 1.85;
    const a0 = -Math.PI / 2;
    const smoothstep = (edge, d) => {
        if (edge <= 0) return 1;
        const t = Math.max(0, Math.min(1, d / edge));
        return t * t * (3 - 2 * t);
    };

    let trackMarkup = '';
    let activeMarkup = '';

    if (frac <= 0.004) {
        trackMarkup = `<circle class="m3-mastery-ring-track" cx="${cx}" cy="${cy}" r="${R}" stroke-width="${strokeW}"></circle>`;
    } else if (frac >= 0.996) {
        const steps = 180;
        let d = '';
        for (let i = 0; i <= steps; i++) {
            const a = (i / steps) * Math.PI * 2;
            const r = R + amp * Math.sin(lobes * a);
            const ang = a0 + a;
            const x = (cx + r * Math.cos(ang)).toFixed(2);
            const y = (cy + r * Math.sin(ang)).toFixed(2);
            d += (i === 0 ? `M ${x} ${y}` : ` L ${x} ${y}`);
        }
        activeMarkup = `<path class="m3-mastery-ring-fill" d="${d} Z" stroke-width="${strokeW}"></path>`;
    } else {
        const sweep = frac * Math.PI * 2;
        const gap = 0.24;
        const tStart = a0 + sweep + gap;
        const tEnd = a0 + Math.PI * 2 - gap;
        if (tEnd - tStart > 0.08) {
            const x1 = (cx + R * Math.cos(tStart)).toFixed(2);
            const y1 = (cy + R * Math.sin(tStart)).toFixed(2);
            const x2 = (cx + R * Math.cos(tEnd)).toFixed(2);
            const y2 = (cy + R * Math.sin(tEnd)).toFixed(2);
            const largeArc = (tEnd - tStart) > Math.PI ? 1 : 0;
            trackMarkup = `<path class="m3-mastery-ring-track" d="M ${x1} ${y1} A ${R} ${R} 0 ${largeArc} 1 ${x2} ${y2}" stroke-width="${strokeW}"></path>`;
        }

        const steps = Math.max(24, Math.ceil(sweep * 42));
        const taper = Math.min(0.34, sweep * 0.36);
        let d = '';
        for (let i = 0; i <= steps; i++) {
            const a = (i / steps) * sweep;
            const env = smoothstep(taper, a) * smoothstep(taper, sweep - a);
            const r = R + amp * env * Math.sin(lobes * a);
            const ang = a0 + a;
            const x = (cx + r * Math.cos(ang)).toFixed(2);
            const y = (cy + r * Math.sin(ang)).toFixed(2);
            d += (i === 0 ? `M ${x} ${y}` : ` L ${x} ${y}`);
        }
        activeMarkup = `<path class="m3-mastery-ring-fill" d="${d}" stroke-width="${strokeW}"></path>`;
    }

    return `<svg class="w-[52px] h-[52px] shrink-0" viewBox="0 0 56 56" aria-hidden="true">${trackMarkup}${activeMarkup}</svg>`;
}

function buildM3WavyLinearProgressSvg(pct = 0) {
    const frac = Math.max(0, Math.min(1, (Number(pct) || 0) / 100));
    const W = 260, H = 14, cy = 7, strokeW = 3.8;
    const startX = 4, endX = W - 4, usable = endX - startX;
    const activeEnd = startX + usable * frac;
    const smoothstep = (edge, d) => {
        if (edge <= 0) return 1;
        const t = Math.max(0, Math.min(1, d / edge));
        return t * t * (3 - 2 * t);
    };

    let activeMarkup = '';
    if (frac > 0.004) {
        const wavelength = 24;
        const k = (Math.PI * 2) / wavelength;
        const amp = 2.4;
        const taper = Math.min(12, Math.max(1, (activeEnd - startX) * 0.42));
        let d = '';
        for (let x = startX; x <= activeEnd; x += 1.5) {
            const env = smoothstep(taper, x - startX) * smoothstep(taper, activeEnd - x);
            const y = (cy + amp * env * Math.sin(k * (x - startX))).toFixed(2);
            d += (x === startX ? `M ${x.toFixed(1)} ${y}` : ` L ${x.toFixed(1)} ${y}`);
        }
        d += ` L ${activeEnd.toFixed(1)} ${cy}`;
        activeMarkup = `<path class="m3-mastery-ring-fill" d="${d}" stroke-width="${strokeW}"></path>`;
    }

    let trackMarkup = '';
    const trackStart = frac > 0.004 ? activeEnd + 8 : startX;
    if (endX > trackStart + 2) {
        trackMarkup = `<line class="m3-mastery-ring-track" x1="${trackStart.toFixed(1)}" y1="${cy}" x2="${endX}" y2="${cy}" stroke-width="${strokeW}"></line>` +
            `<circle cx="${endX}" cy="${cy}" r="2.2" fill="var(--md-sys-color-primary)"></circle>`;
    }

    return `<svg class="w-full h-3.5 block" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">${trackMarkup}${activeMarkup}</svg>`;
}

function buildExpressiveBentoHtml(filteredList) {
    const all = state.questions;
    if (all.length === 0) return '';

    const scoped = all.filter(q =>
        (state.subject === 'ALL' || q.subject === state.subject) &&
        (state.chapter === 'ALL' || q.chapter === state.chapter) &&
        (state.paper === 'ALL' || q.paperName === state.paper)
    );
    const total = scoped.length;
    const solved = scoped.filter(q => q.solved).length;
    const pct = total > 0 ? Math.round((solved / total) * 100) : 0;

    const scopeTitle = state.chapter !== 'ALL'
        ? state.chapter
        : (state.subject !== 'ALL' ? state.subject : 'Question Vault');
    const scopeEyebrow = state.chapter !== 'ALL'
        ? `${state.subject} • Chapter`
        : (state.subject !== 'ALL' ? 'Subject Focus' : 'JEE Master Workspace');
    const watermarkShape = state.subject === 'Physics'
        ? 'm3-clover-8'
        : (state.subject === 'Chemistry' ? 'm3-cookie-12' : (state.subject === 'Mathematics' ? 'm3-gem' : 'm3-sunny-16'));

    const wavyRingSvg = buildM3WavyCircularProgressSvg(pct);

    return `
    <section id="m3HeroBento" class="m3-bento-section">
        <div class="m3-bento-grid">
            <!-- Compact Editorial Scope Tile -->
            <div class="m3-bento-hero">
                <span class="m3-bento-watermark ${watermarkShape}" aria-hidden="true"></span>
                <div class="relative z-10 min-w-0 flex-1 space-y-1">
                    <div class="flex items-center gap-2 flex-wrap">
                        <span class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full m3-primary-pill text-[10px] font-extrabold uppercase tracking-wider shrink-0">
                            <i class="ph-fill ph-sparkle text-[10px]"></i>
                            <span>${scopeEyebrow}</span>
                        </span>
                        <span class="px-2 py-0.5 rounded-full m3-surface-container font-mono text-[10.5px] font-bold shrink-0">
                            ${filteredList.length} / ${total}
                        </span>
                        ${state.paper !== 'ALL' ? `<span class="px-2 py-0.5 rounded-full m3-secondary-pill text-[10.5px] font-bold truncate max-w-[160px]">${escapeHtml(state.paper)}</span>` : ''}
                        ${state.tagFilter !== 'ALL' ? `<span class="px-2 py-0.5 rounded-full m3-primary-pill text-[10.5px] font-extrabold">Tag: ${escapeHtml(state.tagFilter)}</span>` : ''}
                    </div>
                    <h1 class="m3-bento-display-title truncate" title="${escapeHtml(scopeTitle)}">${escapeHtml(scopeTitle)}</h1>
                </div>
            </div>

            <!-- Compact Live Mastery Tile (Tap to Open Chapter, Subject, or Vault Analytics) -->
            <div onclick="window.app.openAnalyticsModal()" role="button" tabindex="0" class="m3-bento-mastery is-clickable" title="${state.chapter !== 'ALL' ? `Open ${escapeHtml(state.chapter)} Mastery, Target Pace &amp; Mistake Insights` : (state.subject !== 'ALL' ? `Open ${escapeHtml(state.subject)} Mastery, Weak Chapters &amp; Mistake Insights` : 'Open Mastery &amp; Mistake Analytics Dashboard')}">
                <div class="min-w-0">
                    <div class="text-[10px] font-extrabold uppercase tracking-wider m3-text-muted flex items-center gap-1">
                        <span>${state.chapter !== 'ALL' ? 'Chapter Mastery' : (state.subject !== 'ALL' ? `${escapeHtml(state.subject)} Mastery` : 'Mastery')}</span>
                        <i class="ph-bold ph-arrow-up-right text-[10px] opacity-75"></i>
                    </div>
                    <div class="flex items-baseline gap-2 mt-0.5">
                        <span class="font-mono font-extrabold text-xl leading-none" style="color: var(--md-sys-color-primary);">${pct}%</span>
                        <span class="text-[11px] font-mono m3-text-muted truncate">${solved} / ${total} solved</span>
                    </div>
                </div>
                ${wavyRingSvg}
            </div>
        </div>
    </section>
    `;
}

function buildSearchMatchContextHtml(q) {
    const rawQuery = String(state.search || '').trim();
    if (!rawQuery) return '';
    const tokens = normalizeForSearch(rawQuery).split(' ').filter(t => t.length >= 2);
    if (tokens.length === 0) return '';

    // If all tokens already match the visible header fields (Q.#, subject, chapter, tag), no snippet needed
    const visibleHeader = normalizeForSearch(`q.${q.questionNumber} ${q.questionNumber} ${q.subject || ''} ${q.chapter || ''} ${q.noteTag || ''}`);
    if (tokens.every(tk => visibleHeader.includes(tk))) return '';

    const sources = [
        { label: 'Note', icon: 'ph-note-pencil', text: q.mistakeNote || '' },
        { label: 'Hint', icon: 'ph-lightbulb', text: q.hint || '' },
        { label: 'Paper', icon: 'ph-files', text: q.paperName || '' },
        { label: 'OCR', icon: 'ph-text-T', text: q.ocrText || `${q.firstLineSnippet || ''} ${q.lastLineSnippet || ''}` }
    ];

    let chosen = null;
    let firstIdx = -1;
    for (const src of sources) {
        const cleanText = String(src.text || '').replace(/\s+/g, ' ').trim();
        if (!cleanText) continue;
        const low = cleanText.toLowerCase();
        for (const tk of tokens) {
            const idx = low.indexOf(tk);
            if (idx !== -1) {
                chosen = { ...src, text: cleanText };
                firstIdx = idx;
                break;
            }
        }
        if (chosen) break;
    }
    if (!chosen) return '';

    const start = Math.max(0, firstIdx - 28);
    const end = Math.min(chosen.text.length, firstIdx + 64);
    let snippet = (start > 0 ? '…' : '') + chosen.text.slice(start, end).trim() + (end < chosen.text.length ? '…' : '');
    let safeSnippet = escapeHtml(snippet);

    const sortedTokens = Array.from(new Set(tokens)).sort((a, b) => b.length - a.length);
    for (const tk of sortedTokens) {
        const escRx = tk.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        safeSnippet = safeSnippet.replace(new RegExp(`(${escRx})`, 'gi'), '<mark class="m3-search-mark">$1</mark>');
    }

    return `
        <div class="m3-search-context-bar" onclick="event.stopPropagation()">
            <span class="inline-flex items-center gap-1 font-extrabold shrink-0" style="color: var(--md-sys-color-primary);">
                <i class="ph-bold ${chosen.icon} text-[11px]"></i>
                <span>${chosen.label}:</span>
            </span>
            <span class="truncate">${safeSnippet}</span>
        </div>
    `;
}

function buildCardHtml(q) {
    const isSelMode = Boolean(state.multiSelectMode);
    const isSelected = isSelMode && state.selectedIds.has(q.id);
    const stateCls = `${q.starred ? 'is-starred' : (q.solved ? 'is-solved' : '')} ${isSelMode ? 'is-selectable' : ''} ${isSelected ? 'is-selected' : ''}`;
    const shortSubj = q.subject === 'Mathematics' ? 'Maths' : q.subject;
    const subjShape = q.subject === 'Physics' ? 'm3-clover-8' : (q.subject === 'Mathematics' ? 'm3-gem' : 'm3-cookie-12');
    const hasTime = (Number(q.timeSpent) || 0) > 0;
    const isStem = isStemQuestion(q);
    const stemSubCount = isStem ? q.subQuestions.length : 0;
    const stemSolvedCount = isStem ? q.subQuestions.filter(sq => sq.solved).length : 0;
    const hasRough = questionHasSavedWork(q) || (isStem && q.subQuestions.some(sq => questionHasSavedWork(sq)));
    const hasHint = Boolean(q.hint && String(q.hint).trim().length > 2) ||
        (isStem && q.subQuestions.some(sq => sq.hint && String(sq.hint).trim().length > 2));
    const hasAiKey = Boolean(q.answerKey && q.answerKey !== 'Not solved yet' && String(q.answerKey).trim().length > 0) ||
        (isStem && q.subQuestions.some(sq => sq.answerKey && sq.answerKey !== 'Not solved yet' && String(sq.answerKey).trim().length > 0));
    const hasNote = Boolean(sanitizeMistakeNoteNoKey(q.mistakeNote)) ||
        (isStem && q.subQuestions.some(sq => Boolean(sanitizeMistakeNoteNoKey(sq.mistakeNote))));
    const hasPeek = hasHint || hasAiKey || hasNote;

    const cardClickAttr = isSelMode ? `onclick="window.app.toggleSelectQuestion(${q.id})"` : '';
    const imgClickHandler = isSelMode
        ? `event.stopPropagation(); window.app.toggleSelectQuestion(${q.id});`
        : `event.stopPropagation(); window.app.openImagePopup(${q.id});`;

    const qNumText = `Q.${q.questionNumber}`;
    const isWideQBadge = isStem || String(q.questionNumber || '').length > 2;
    const qBadgeCls = isWideQBadge
        ? 'h-7 px-2.5 rounded-full whitespace-nowrap font-mono font-extrabold text-[10.5px] inline-flex items-center justify-center shrink-0'
        : `w-7 h-7 ${subjShape} font-mono font-extrabold text-[10px] flex items-center justify-center shrink-0`;

    return `
    <article data-card-id="${q.id}" ${cardClickAttr} class="m3-card min-w-0 ${stateCls}">
            <div class="px-2.5 py-2 m3-card-top-segment flex items-center justify-between gap-1.5 flex-nowrap overflow-hidden">
                <div class="flex items-center gap-1.5 min-w-0 flex-1 flex-nowrap overflow-hidden">
                    ${isSelMode ? `<button type="button" onclick="event.stopPropagation(); window.app.toggleSelectQuestion(${q.id})" class="m3-select-check-pill" title="Select Question"><i class="ph-bold ph-check text-xs"></i></button>` : ''}
                    <span class="${qBadgeCls}" style="background: var(--md-sys-color-primary); color: var(--md-sys-color-on-primary);">${escapeHtml(qNumText)}</span>

                    <div class="m3-card-dropdown-group min-w-0" onclick="if(${isSelMode}) event.stopPropagation();">
                        <button type="button" onclick="window.app.openCardSubjMenu(${q.id}, this)" class="m3-card-dropdown-btn ${getSubjectBadgeClass(q.subject)} shrink-0">
                            <span class="card-subj-label">${escapeHtml(shortSubj)}</span>
                            <i class="ph-bold ph-caret-down text-[9px] opacity-75"></i>
                        </button>
                        <button type="button" onclick="window.app.openCardChapMenu(${q.id}, this)" class="m3-card-dropdown-btn min-w-0 max-w-[140px] sm:max-w-[215px]">
                            <span class="card-chap-label truncate">${escapeHtml(q.chapter)}</span>
                            <i class="ph-bold ph-caret-down text-[9px] opacity-75 shrink-0"></i>
                        </button>
                    </div>

                    ${isStem ? `<span class="m3-card-stem-pill shrink-0" title="Packed Question Stem — open preview or whiteboard to select subquestions"><i class="ph-bold ph-stack text-[10px]"></i><span>Stem • ${stemSolvedCount}/${stemSubCount}</span></span>` : ''}
                    ${q.noteTag ? `<button type="button" onclick="event.stopPropagation(); window.app.openQuestionTagMenu(${q.id}, this)" class="card-tag-badge px-2 py-0.5 rounded-full m3-primary-pill text-[9.5px] font-extrabold shrink-0">${escapeHtml(q.noteTag)}</button>` : ''}
                    ${hasTime ? `<span class="px-2 py-0.5 rounded-full m3-surface-low text-[9.5px] font-mono font-bold m3-text-muted shrink-0">${formatTimeSeconds(q.timeSpent)}</span>` : ''}
                    ${hasRough ? `<span class="px-1.5 py-0.5 rounded-full m3-secondary-pill text-[9.5px] font-bold shrink-0" title="Saved whiteboard rough work"><i class="ph-fill ph-pencil-line"></i></span>` : ''}
                </div>

                <div class="m3-icon-group m3-icon-group-card shrink-0" onclick="event.stopPropagation()">
                    <button type="button" onclick="window.app.toggleQBool(${q.id}, 'starred')" class="card-star-btn m3-icon-group-btn ${q.starred ? 'active-state' : ''}" title="Star">
                        <i class="${q.starred ? 'ph-fill ph-star' : 'ph-bold ph-star'}"></i>
                    </button>

                    <button type="button" onclick="window.app.toggleQBool(${q.id}, 'solved')" class="card-solved-btn m3-icon-group-btn ${q.solved ? 'active-state' : ''}" title="${q.solved ? 'Solved' : 'Unsolved'}">
                        <i class="${q.solved ? 'ph-fill ph-check-circle' : 'ph-bold ph-circle'}"></i>
                    </button>

                    <button type="button" onclick="window.app.openQuestionTagMenu(${q.id}, this)" class="m3-icon-group-btn" title="Tag">
                        <i class="ph-bold ph-tag"></i>
                    </button>

                    <button type="button" onclick="window.app.openSplitModal(${q.id})" class="m3-icon-group-btn" title="Split or Trim">
                        <i class="ph-bold ph-scissors"></i>
                    </button>

                    <button type="button" onclick="window.app.deleteQ(${q.id})" class="m3-icon-group-btn hover:!bg-[var(--md-sys-color-error)] hover:!text-[var(--md-sys-color-on-error)]" title="Delete">
                        <i class="ph-bold ph-trash"></i>
                    </button>
                </div>
            </div>

            <div class="m3-card-img-wrap p-3 m3-card-img-segment flex items-center justify-center min-w-0">
                <img src="${q.imageDataUrl}" draggable="false" onclick="${imgClickHandler}" alt="Q.${q.questionNumber}" class="question-slice-img rounded-2xl w-full h-auto object-contain ${isSelMode ? 'cursor-pointer' : 'cursor-zoom-in'}" decoding="async" loading="lazy">
                ${!isSelMode ? `
                <div class="m3-card-quick-overlay">
                    <button type="button" onclick="event.stopPropagation(); window.app.openImagePopup(${q.id})" class="m3-card-quick-pill" title="Inspect Question">
                        <i class="ph-bold ph-magnifying-glass-plus text-xs"></i>
                        <span>Inspect</span>
                    </button>
                    <button type="button" onclick="event.stopPropagation(); window.app.openScratchpad(${q.id})" class="m3-card-quick-pill" title="Solve on Whiteboard">
                        <i class="ph-bold ph-pencil-line text-xs"></i>
                        <span>Board</span>
                    </button>
                </div>` : ''}
            </div>

            ${buildSearchMatchContextHtml(q)}

            ${hasPeek ? `
            <div class="m3-card-peek-footer" onclick="event.stopPropagation()">
                <div class="m3-spoiler-trigger-row">
                    ${hasHint ? `<button type="button" onclick="window.app.toggleCardSpoiler(${q.id}, 'hint', this)" class="m3-spoiler-chip"><i class="ph-fill ph-lightbulb text-xs" style="color: var(--md-sys-color-warning);"></i><span>Peek Hint</span></button>` : ''}
                    ${hasAiKey ? `<button type="button" onclick="window.app.toggleCardSpoiler(${q.id}, 'ans', this)" class="m3-spoiler-chip"><i class="ph-fill ph-key text-xs" style="color: var(--md-sys-color-success);"></i><span>Peek Answer</span></button>` : ''}
                    ${hasNote ? `<button type="button" onclick="window.app.toggleCardSpoiler(${q.id}, 'note', this)" class="m3-spoiler-chip"><i class="ph-fill ph-note-pencil text-xs" style="color: var(--md-sys-color-primary);"></i><span>Note</span></button>` : ''}
                </div>
                <div id="cardPeekSlot_${q.id}" class="hidden"></div>
            </div>` : ''}
    </article>
    `;
}

const FEED_BATCH_SIZE = 24;
let feedLoadMoreObserver = null;

function buildSkeletonGridHtml() {
    const isTwoCol = window.innerWidth >= 1080 && !isVerticalScreen();
    const skCard = (hPx) => `
        <div class="m3-skeleton-card">
            <div class="flex items-center justify-between gap-2">
                <div class="flex items-center gap-2">
                    <div class="w-7 h-7 rounded-full m3-shimmer"></div>
                    <div class="w-36 h-6 rounded-full m3-shimmer"></div>
                </div>
                <div class="w-24 h-6 rounded-full m3-shimmer"></div>
            </div>
            <div class="w-full rounded-2xl m3-shimmer" style="height: ${hPx}px;"></div>
        </div>
    `;
    return `
        <div class="w-full pb-20 space-y-4">
            <div class="max-w-lg w-full mx-auto m3-dialog p-6 text-center space-y-3">
                <div class="m3-loading-orb mx-auto">
                    <svg class="w-8 h-8" viewBox="0 0 24 24"><path class="m3-morph-loader-path" fill="currentColor" d=""></path></svg>
                </div>
                <h2 class="m3-headline-small-emp">Syncing Vault from GitHub Cloud...</h2>
                <div id="emptyStateWaveWrap" class="py-1"></div>
                <p class="text-xs m3-text-muted">Pulling your questions, whiteboard notes, and synced chapter memory...</p>
            </div>
            <div class="grid ${isTwoCol ? 'grid-cols-2' : 'grid-cols-1 max-w-3xl mx-auto'} gap-4 opacity-75">
                ${skCard(140)}${skCard(180)}${isTwoCol ? skCard(165) + skCard(135) : ''}
            </div>
        </div>
    `;
}

function appendNextFeedBatch() {
    const list = state.feedFilteredSnapshot || [];
    const total = list.length;
    if (state.feedRenderedCount >= total) return;

    const nextSlice = list.slice(state.feedRenderedCount, state.feedRenderedCount + FEED_BATCH_SIZE);
    state.feedRenderedCount += nextSlice.length;

    const isTwoCol = Boolean(state.lastRenderedIsTwoCol);
    if (!isTwoCol) {
        const singleEl = document.getElementById('feedSingleCol');
        if (singleEl) singleEl.insertAdjacentHTML('beforeend', nextSlice.map(buildCardHtml).join(''));
    } else {
        const leftEl = document.getElementById('feedColLeft');
        const rightEl = document.getElementById('feedColRight');
        if (leftEl && rightEl) {
            let leftBuf = '', rightBuf = '';
            for (const q of nextSlice) {
                const estH = 0.11 + (typeof q.aspectRatio === 'number' ? q.aspectRatio : 0.42);
                if (state.feedColHeights[0] <= state.feedColHeights[1]) {
                    leftBuf += buildCardHtml(q);
                    state.feedColHeights[0] += estH;
                } else {
                    rightBuf += buildCardHtml(q);
                    state.feedColHeights[1] += estH;
                }
            }
            if (leftBuf) leftEl.insertAdjacentHTML('beforeend', leftBuf);
            if (rightBuf) rightEl.insertAdjacentHTML('beforeend', rightBuf);
        }
    }

    const sentinelWrap = document.getElementById('feedLoadMoreWrap');
    const rem = total - state.feedRenderedCount;
    if (sentinelWrap) {
        if (rem <= 0) {
            sentinelWrap.classList.add('hidden');
            if (feedLoadMoreObserver) feedLoadMoreObserver.disconnect();
        } else {
            const btn = sentinelWrap.querySelector('#feedLoadMoreBtn');
            if (btn) btn.textContent = `Load more questions (${rem} remaining)`;
        }
    }
}

function initFeedLoadObserver() {
    if (feedLoadMoreObserver) feedLoadMoreObserver.disconnect();
    const sentinel = document.getElementById('feedLoadMoreWrap');
    const scroller = document.getElementById('mainFeedContainer');
    if (!sentinel || sentinel.classList.contains('hidden') || typeof IntersectionObserver === 'undefined') return;
    feedLoadMoreObserver = new IntersectionObserver((entries) => {
        if (entries.some(en => en.isIntersecting)) {
            appendNextFeedBatch();
        }
    }, { root: scroller, rootMargin: '420px 0px' });
    feedLoadMoreObserver.observe(sentinel);
}

function renderFeed() {
    const container = document.getElementById('mainFeedContainer');
    if (!container) return;
    const list = getFiltered();
    const filterSig = `${state.subject}|${state.chapter}|${state.status}|${state.paper}|${state.tagFilter}|${state.search}|${state.sortBy}|${state.multiSelectMode}`;
    const shouldPreserveScroll = filterSig === state.lastFeedFilterSig && container.scrollTop > 0;
    const savedScrollTop = shouldPreserveScroll ? container.scrollTop : 0;
    state.lastFeedFilterSig = filterSig;

    if (list.length === 0) {
        // Only show the initial Cloud Pull skeleton when the vault truly has 0 loaded questions yet
        if (state.isSyncingCloud && state.questions.length === 0) {
            container.innerHTML = buildSkeletonGridHtml();
            renderM3WavyProgress('emptyStateWaveWrap', 72);
            ensureM3MorphLoopRunning();
            return;
        }
        const bentoHtml = state.questions.length > 0 ? buildExpressiveBentoHtml(list) : '';
        const scopeLabel = state.chapter !== 'ALL'
            ? state.chapter
            : (state.subject !== 'ALL' ? state.subject : 'this view');

        let emptyIcon = 'ph-cards';
        let emptyTitle = 'JEE Questions Vault Ready';
        let emptyDesc = 'Tap "Add Questions" to extract any JEE PDF or photo with chapter sorting, rough-work whiteboard, and AI Answer Keys.';

        if (state.questions.length > 0) {
            if (state.status === 'UNSOLVED' && !state.search.trim() && state.tagFilter === 'ALL') {
                emptyIcon = 'ph-check-circle';
                emptyTitle = 'Nothing in Unsolved';
                emptyDesc = `Every question in ${scopeLabel} is already marked solved. Switch to "All" or pick another chapter to keep going.`;
            } else if (state.status === 'SOLVED' && !state.search.trim() && state.tagFilter === 'ALL') {
                emptyIcon = 'ph-circle';
                emptyTitle = 'Nothing in Solved Yet';
                emptyDesc = `No questions in ${scopeLabel} are marked solved yet. Switch to "All" or "Unsolved" to start practicing.`;
            } else if (state.status === 'STARRED' && !state.search.trim() && state.tagFilter === 'ALL') {
                emptyIcon = 'ph-star';
                emptyTitle = 'Nothing in Starred';
                emptyDesc = `No questions are starred in ${scopeLabel} yet. Star tricky problems to revisit them quickly here.`;
            } else {
                emptyIcon = 'ph-funnel-x';
                emptyTitle = 'Nothing Found Here';
                emptyDesc = 'No questions match the current category, tag, or search filter. Try switching Status to "All" or resetting filters.';
            }
        }

        requestAnimationFrame(() => syncActiveChapterChipVisibility());
        container.innerHTML = `
            <div class="shrink-0 w-full flex flex-col flex-1 pb-24">
                ${bentoHtml}
                <div class="max-w-lg w-full m-auto m3-dialog p-8 text-center space-y-4">
                    <div class="m3-loading-orb mx-auto">
                        <i class="ph-bold ${emptyIcon} text-3xl"></i>
                    </div>
                    <h2 class="m3-headline-small-emp">${emptyTitle}</h2>
                    <p class="text-xs sm:text-sm m3-text-muted leading-relaxed">${emptyDesc}</p>
                    <div class="flex flex-wrap items-center justify-center gap-2.5 pt-2">
                        ${state.status !== 'ALL' ? `
                            <button type="button" onclick="window.app.setStatus('ALL')" class="h-10 px-5 m3-btn-filled text-xs flex items-center gap-2">
                                <i class="ph-bold ph-squares-four"></i> Show All
                            </button>
                        ` : ''}
                        ${state.search || state.tagFilter !== 'ALL' || state.status !== 'ALL' || state.chapter !== 'ALL' || state.paper !== 'ALL' ? `
                            <button type="button" onclick="window.app.resetAllFilters()" class="h-10 px-5 m3-btn-tonal text-xs flex items-center gap-2">
                                <i class="ph-bold ph-arrow-counter-clockwise"></i> Reset Filters
                            </button>
                        ` : ''}
                        ${state.questions.length === 0 ? `
                            <button type="button" onclick="window.app.openUploadModal()" class="h-10 px-5 m3-btn-filled text-xs flex items-center gap-2">
                                <i class="ph-bold ph-file-pdf"></i> Add Questions
                            </button>
                            <button type="button" onclick="window.app.pullFromCloudGist(true)" class="h-10 px-5 m3-btn-tonal text-xs flex items-center gap-2">
                                <i class="ph-bold ph-cloud-arrow-down"></i> Pull Cloud
                            </button>
                        ` : ''}
                    </div>
                </div>
            </div>
        `;
        return;
    }

    const bentoHtml = buildExpressiveBentoHtml(list);
    const isTwoCol = window.innerWidth >= 1080 && !isVerticalScreen();
    state.lastRenderedIsTwoCol = isTwoCol;
    state.feedFilteredSnapshot = list;
    state.feedRenderedCount = 0;
    state.feedColHeights = [0, 0];

    const remAfterFirst = Math.max(0, list.length - FEED_BATCH_SIZE);
    const loadMoreHtml = `
        <div id="feedLoadMoreWrap" class="${remAfterFirst > 0 ? 'flex' : 'hidden'} justify-center pt-6 pb-4">
            <button type="button" id="feedLoadMoreBtn" onclick="window.app.loadMoreFeedQuestions()" class="h-10 px-6 m3-btn-tonal text-xs font-extrabold">
                Load more questions (${remAfterFirst} remaining)
            </button>
        </div>
    `;

    if (!isTwoCol) {
        container.innerHTML = `
            <div class="shrink-0 w-full max-w-4xl mx-auto pb-28">
                ${bentoHtml}
                <div id="feedSingleCol" class="flex flex-col gap-3.5 max-w-3xl mx-auto w-full"></div>
                ${loadMoreHtml}
            </div>
        `;
    } else {
        container.innerHTML = `
            <div class="shrink-0 w-full pb-28">
                ${bentoHtml}
                <div class="grid grid-cols-2 gap-4 items-start w-full">
                    <div id="feedColLeft" class="flex flex-col gap-4 min-w-0"></div>
                    <div id="feedColRight" class="flex flex-col gap-4 min-w-0"></div>
                </div>
                ${loadMoreHtml}
            </div>
        `;
    }

    appendNextFeedBatch();
    initFeedLoadObserver();

    if (shouldPreserveScroll) {
        container.scrollTop = savedScrollTop;
    }
    requestAnimationFrame(() => syncActiveChapterChipVisibility());
}

function capturePadNavigationContext(currentQId) {
    const filtered = getFiltered();
    const list = filtered.some(item => item.id === Number(currentQId)) ? filtered : state.questions;
    state.padContextIds = list.map(item => item.id);
}

function getLockedPadContextList(currentQId) {
    if (Array.isArray(state.padContextIds) && state.padContextIds.includes(Number(currentQId))) {
        const resolved = state.padContextIds
            .map(id => state.questions.find(q => q.id === id))
            .filter(Boolean);
        if (resolved.length > 0) return resolved;
    }
    capturePadNavigationContext(currentQId);
    return state.padContextIds
        .map(id => state.questions.find(q => q.id === id))
        .filter(Boolean);
}

function buildPopupCardHtml(q, idx, total, isCurrSlide = false) {
    if (!q) return '';
    const hasPrev = idx > 0;
    const hasNext = idx < total - 1;
    const isStem = isStemQuestion(q);
    const activeSubIdx = isStem ? (isCurrSlide ? state.popupSubIdx : 0) : -1;
    const activeSub = isStem ? getActiveSubQuestion(q, activeSubIdx) : null;
    const target = activeSub || q;

    const rawSec = state.blindModeActive ? (target.reattemptTime || 0) : (target.timeSpent || 0);
    const timerText = (state.blindModeActive ? 'R ' : '') + formatTimeSeconds(rawSec);
    const timerIconClass = state.timerPaused
        ? 'popup-timer-icon ph-fill ph-play text-xs'
        : 'popup-timer-icon ph-fill ph-pause text-xs';
    const timerIconColor = state.timerPaused ? 'var(--md-sys-color-success)' : 'var(--md-sys-color-warning)';
    const elimList = state.blindModeActive ? [] : (target.eliminatedOptions || []);
    const spoilerKey = getPopupSpoilerKey(q, activeSubIdx);

    const subQCount = isStem ? q.subQuestions.length : 0;
    const subQButtonLabel = activeSub
        ? `Q.${activeSub.questionNumber} (${activeSubIdx + 1}/${subQCount})`
        : (isStem ? `Stem Only (${subQCount} Qs)` : '');

    const stageContentHtml = !isStem || !activeSub
        ? `<img src="${q.imageDataUrl}" draggable="false" alt="Q.${escapeHtml(q.questionNumber)}" class="popup-preview-img rounded-xl select-none">`
        : `
            <div class="popup-stem-stack">
                <div class="popup-stem-section ${state.popupStemCollapsed ? 'is-collapsed' : ''}">
                    <div class="popup-stem-section-hdr">
                        <span class="inline-flex items-center gap-1.5">
                            <i class="ph-bold ph-article text-xs"></i>
                            <span>Question Stem Info</span>
                        </span>
                        <button type="button" onclick="event.stopPropagation(); window.app.togglePopupStemCollapse()" class="popup-stem-toggle-btn">
                            ${state.popupStemCollapsed ? 'Show Stem' : 'Hide Stem'}
                        </button>
                    </div>
                    ${!state.popupStemCollapsed ? `
                        <div class="popup-stem-img-body p-2.5 sm:p-3">
                            <img src="${q.imageDataUrl}" draggable="false" alt="Question Stem" class="popup-preview-img rounded-lg select-none">
                        </div>
                    ` : ''}
                </div>

                <div class="popup-subq-section">
                    <div class="popup-subq-section-hdr">
                        <span class="inline-flex items-center gap-1.5">
                            <i class="ph-bold ph-stack text-xs"></i>
                            <span>Subquestion ${activeSubIdx + 1} of ${q.subQuestions.length} • Q.${escapeHtml(activeSub.questionNumber)}</span>
                        </span>
                        <button type="button" onclick="event.stopPropagation(); window.app.openPopupSubQMenu(this)" class="popup-stem-toggle-btn">
                            Switch Sub-Q ▾
                        </button>
                    </div>
                    <div class="popup-stem-img-body p-2.5 sm:p-3">
                        <img src="${activeSub.imageDataUrl}" draggable="false" alt="Subquestion Q.${escapeHtml(activeSub.questionNumber)}" class="popup-preview-img rounded-lg select-none">
                    </div>
                </div>
            </div>
        `;

    return `
    <div class="popup-carousel-card" onclick="event.stopPropagation()">
        <div class="px-3.5 py-2.5 m3-surface-container flex items-center justify-between gap-1.5 shrink-0 overflow-hidden">
            <div class="flex items-center gap-1.5 min-w-0">
                <div class="m3-icon-group m3-icon-group-wb shrink-0">
                    <button type="button" ${!hasPrev ? 'disabled' : ''} onclick="window.app.navigatePopupQuestion(-1)" class="m3-icon-group-btn" title="Previous (Left Arrow / Swipe Right)">
                        <i class="ph-bold ph-caret-left"></i>
                    </button>
                    <span class="px-2 text-[11px] font-extrabold flex items-center justify-center shrink-0" style="color: var(--md-primary);">Q.${escapeHtml(q.questionNumber)} (${idx + 1}/${total})</span>
                    <button type="button" ${!hasNext ? 'disabled' : ''} onclick="window.app.navigatePopupQuestion(1)" class="m3-icon-group-btn" title="Next (Right Arrow / Swipe Left)">
                        <i class="ph-bold ph-caret-right"></i>
                    </button>
                </div>
                ${isStem ? `
                    <button type="button" onclick="window.app.openPopupSubQMenu(this)" class="m3-subq-trigger shrink-0" title="Select Stem Subquestion">
                        <i class="ph-bold ph-stack text-xs shrink-0"></i>
                        <span class="truncate max-w-[118px]">${escapeHtml(subQButtonLabel)}</span>
                        <i class="ph-bold ph-caret-down text-[9px] opacity-80 shrink-0"></i>
                    </button>
                ` : ''}
                <span class="text-xs font-bold truncate hidden sm:inline">${escapeHtml(q.subject)} • ${escapeHtml(q.chapter)}</span>
            </div>

            <div class="flex items-center gap-1 shrink-0 ml-auto">
                <div class="m3-icon-group m3-icon-group-wb shrink-0 px-1 gap-1" title="Cross out ruled-out options">
                    ${['A', 'B', 'C', 'D'].map(opt => `
                        <button type="button" onclick="window.app.toggleEliminateOption('${opt}', ${q.id})" class="opt-elim-btn ${elimList.includes(opt) ? 'eliminated' : ''}">${opt}</button>
                    `).join('')}
                </div>

                <button type="button" onclick="window.app.toggleQuestionTimer()" ondblclick="window.app.resetQuestionTimer()" class="h-8 px-2.5 rounded-full m3-surface-highest text-[11px] font-mono font-extrabold flex items-center gap-1 shrink-0 m3-interactive" title="Click: Start/Pause (T) • Double-Click: Reset">
                    <i class="${timerIconClass}" style="color: ${timerIconColor};"></i>
                    <span class="popup-timer-text">${timerText}</span>
                </button>

                <div class="m3-icon-group m3-icon-group-wb shrink-0">
                    <button type="button" onclick="window.app.togglePopupQuestionBool('starred', ${q.id})" class="m3-icon-group-btn ${target.starred ? 'active-state' : ''}" title="Star (B)">
                        <i class="${target.starred ? 'ph-fill ph-star' : 'ph-bold ph-star'}"></i>
                    </button>
                    <button type="button" onclick="window.app.togglePopupQuestionBool('solved', ${q.id})" class="m3-icon-group-btn ${target.solved ? 'active-state' : ''}" title="Solved (S)">
                        <i class="${target.solved ? 'ph-fill ph-check-circle' : 'ph-bold ph-circle'}"></i>
                    </button>
                    <button type="button" onclick="window.app.openQuestionTagMenu(${q.id}, this)" class="m3-icon-group-btn ${target.noteTag ? 'active-state' : ''}" title="Tag">
                        <i class="ph-bold ph-tag"></i>
                    </button>
                </div>

                <div class="m3-icon-group m3-icon-group-wb shrink-0">
                    ${!isStem ? `
                        <button type="button" onclick="window.app.closeImagePopup(); window.app.openSplitModal(${q.id});" class="m3-icon-group-btn" title="Split or Trim">
                            <i class="ph-bold ph-scissors"></i>
                        </button>
                    ` : ''}
                    <button type="button" onclick="window.app.openScratchpadFromPopup(${q.id})" class="m3-icon-group-btn gap-1 text-[11px] font-bold" title="Open Whiteboard (Horizontal Screen Only)">
                        <i class="ph-bold ph-pencil-line"></i>
                        <span class="hidden md:inline">Whiteboard</span>
                    </button>
                    <button type="button" onclick="window.app.closeImagePopup()" class="m3-icon-group-btn active-state" title="Close (Esc)">
                        <i class="ph-bold ph-x"></i>
                    </button>
                </div>
            </div>
        </div>

        <div class="popup-preview-stage w-full flex-1 min-h-0 overflow-y-auto bg-white m3-paper-stage p-3 sm:p-5 select-none" data-preview-qid="${q.id}" style="touch-action: pan-y; -webkit-overflow-scrolling: touch; overscroll-behavior-y: contain;">
            ${stageContentHtml}
        </div>

        <div class="m3-popup-spoiler-bar shrink-0">
            <button type="button" onclick="window.app.openQuickEditQuestionModal(${q.id}, ${isStem ? activeSubIdx : 'null'})" class="h-8 px-3 m3-btn-tonal text-[11px] font-extrabold inline-flex items-center gap-1 shrink-0" title="Edit Q.#, Answer Key, Hint &amp; Note">
                <i class="ph-bold ph-pencil-simple text-xs"></i>
                <span>Edit${activeSub ? ` Q.${escapeHtml(activeSub.questionNumber)}` : ''}</span>
            </button>
            ${target.hint && String(target.hint).trim().length > 2 ? `
                <button type="button" onclick="window.app.togglePopupSpoiler('${escapeHtml(spoilerKey)}', 'hint', this)" class="m3-spoiler-glass-pill is-hint ${state.popupRevealedHints.has(spoilerKey) ? 'is-revealed' : ''}" title="Tap to reveal or blur 1-line hint">
                    <span class="m3-spoiler-label">
                        <i class="ph-fill ph-lightbulb text-sm shrink-0" style="color: var(--md-sys-color-warning);"></i>
                        <span>Hint</span>
                    </span>
                    <span class="m3-spoiler-mask">
                        <span class="m3-spoiler-glass-content font-medium">${renderMarkdownAndLatex(target.hint)}</span>
                        <span class="m3-spoiler-tap-hint">Tap to reveal</span>
                    </span>
                </button>
            ` : ''}
            ${target.answerKey && target.answerKey !== 'Not solved yet' ? `
                <button type="button" onclick="window.app.togglePopupSpoiler('${escapeHtml(spoilerKey)}', 'ans', this)" class="m3-spoiler-glass-pill is-ans ${state.popupRevealedAnswers.has(spoilerKey) ? 'is-revealed' : ''}" title="Tap to reveal or blur answer key">
                    <span class="m3-spoiler-label">
                        <i class="ph-fill ph-key text-sm shrink-0" style="color: var(--md-sys-color-success);"></i>
                        <span>Answer</span>
                    </span>
                    <span class="m3-spoiler-mask">
                        <span class="m3-spoiler-glass-content font-mono font-extrabold">${renderMarkdownAndLatex(target.answerKey)}</span>
                        <span class="m3-spoiler-tap-hint">Tap to reveal</span>
                    </span>
                </button>
            ` : `
                <button type="button" onclick="window.app.solvePopupQuestionNow(${q.id}, this)" class="h-8 px-3.5 m3-btn-tonal text-[11px] font-extrabold inline-flex items-center gap-1.5">
                    <i class="ph-bold ph-sparkle text-xs"></i>
                    <span>Generate Hint &amp; Answer</span>
                </button>
            `}
            ${sanitizeMistakeNoteNoKey(target.mistakeNote) ? `
                <button type="button" onclick="window.app.togglePopupSpoiler('${escapeHtml(spoilerKey)}', 'note', this)" class="m3-spoiler-glass-pill is-note ${state.popupRevealedNotes.has(spoilerKey) ? 'is-revealed' : ''}" title="Tap to reveal or blur note">
                    <span class="m3-spoiler-label">
                        <i class="ph-fill ph-note-pencil text-sm shrink-0" style="color: var(--md-sys-color-primary);"></i>
                        <span>Note</span>
                    </span>
                    <span class="m3-spoiler-mask">
                        <span class="m3-spoiler-glass-content font-semibold">${renderMarkdownAndLatex(sanitizeMistakeNoteNoKey(target.mistakeNote))}</span>
                        <span class="m3-spoiler-tap-hint">Tap to reveal</span>
                    </span>
                </button>
            ` : ''}
        </div>
    </div>
    `;
}
function renderPopupCarouselSlots() {
    const q = state.questions.find(i => i.id === Number(state.activePopupId));
    if (!q) return;

    const activeList = getLockedPadContextList(q.id);
    const idx = activeList.findIndex(item => item.id === q.id);
    const total = activeList.length;

    const prevQ = idx > 0 ? activeList[idx - 1] : null;
    const nextQ = idx >= 0 && idx < total - 1 ? activeList[idx + 1] : null;

    const slidePrev = document.getElementById('popupSlidePrev');
    const slideCurr = document.getElementById('popupSlideCurr');
    const slideNext = document.getElementById('popupSlideNext');
    const track = document.getElementById('popupCarouselTrack');

    if (slidePrev) slidePrev.innerHTML = prevQ ? buildPopupCardHtml(prevQ, idx - 1, total, false) : '';
    if (slideCurr) slideCurr.innerHTML = buildPopupCardHtml(q, idx, total, true);
    if (slideNext) slideNext.innerHTML = nextQ ? buildPopupCardHtml(nextQ, idx + 1, total, false) : '';

    if (track) {
        track.style.transition = 'none';
        track.style.transform = 'translate3d(-100vw, 0, 0)';
    }
    state.popupFitHeight = false;
    bindPopupFitToggleHandlers();
}

function isPopupQuestionTooTallToFit(card, stage, img) {
    if (!card || !stage || !img) return false;
    const stStyle = getComputedStyle(stage);
    const padX = (parseFloat(stStyle.paddingLeft) || 0) + (parseFloat(stStyle.paddingRight) || 0);
    const padY = (parseFloat(stStyle.paddingTop) || 0) + (parseFloat(stStyle.paddingBottom) || 0);
    const availW = Math.max(100, stage.clientWidth - padX);

    const headerEl = card.firstElementChild;
    const footerEl = card.lastElementChild;
    const maxCardH = Math.floor(window.innerHeight * 0.90);
    const maxAvailH = Math.max(120, maxCardH - (headerEl?.offsetHeight || 0) - (footerEl?.offsetHeight || 0) - padY);
    const effectiveAvailH = state.popupFitHeight
        ? Math.max(120, stage.clientHeight - padY)
        : Math.min(maxAvailH, stage.clientHeight - padY > 120 ? (stage.clientHeight - padY) : maxAvailH);

    const allImgs = Array.from(stage.querySelectorAll('.popup-preview-img'));
    if (allImgs.length > 1) {
        let totalFillH = 88;
        for (const im of allImgs) {
            if (im.naturalWidth > 0 && im.naturalHeight > 0) {
                totalFillH += (availW - 24) * (im.naturalHeight / im.naturalWidth);
            }
        }
        return totalFillH > effectiveAvailH + 8;
    }
    if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
        const widthFillHeight = availW * (img.naturalHeight / img.naturalWidth);
        return widthFillHeight > effectiveAvailH + 8;
    }
    return stage.scrollHeight > stage.clientHeight + 8;
}

function applyPopupFitMode() {
    const card = document.querySelector('#popupSlideCurr .popup-carousel-card');
    const stage = document.querySelector('#popupSlideCurr .popup-preview-stage');
    if (!card || !stage) return;
    const fitH = Boolean(state.popupFitHeight);
    card.classList.toggle('is-fit-height', fitH);
    stage.classList.toggle('is-fit-height', fitH);
    if (fitH) stage.scrollTop = 0;
}

function bindPopupFitToggleHandlers() {
    const stage = document.querySelector('#popupSlideCurr .popup-preview-stage');
    if (!stage || stage._fitBound) return;
    stage._fitBound = true;

    let lastTapAt = 0;
    let lastToggleAt = 0;

    const triggerToggle = () => {
        const now = Date.now();
        if (now - lastToggleAt < 340) return;
        const card = stage.closest('.popup-carousel-card');
        const img = stage.querySelector('.popup-preview-img');
        if (!isPopupQuestionTooTallToFit(card, stage, img)) return;
        lastToggleAt = now;
        state.popupFitHeight = !state.popupFitHeight;
        applyPopupFitMode();
    };

    stage.addEventListener('pointerdown', (e) => {
        if (e.target.closest('button')) return;
        if (e.pointerType === 'touch') {
            const now = Date.now();
            if (now - lastTapAt < 300) {
                lastTapAt = 0;
                e.preventDefault();
                triggerToggle();
                return;
            }
            lastTapAt = now;
        }
    });

    stage.addEventListener('dblclick', (e) => {
        if (e.target.closest('button')) return;
        triggerToggle();
    });
}

function animatePopupCarouselToNeighbor(dir) {
    if (state.isPopupAnimating) return;
    const q = state.questions.find(i => i.id === Number(state.activePopupId));
    if (!q) return;

    const activeList = getLockedPadContextList(q.id);
    const idx = activeList.findIndex(item => item.id === q.id);
    const targetQ = activeList[idx + dir];
    const track = document.getElementById('popupCarouselTrack');

    if (!targetQ || !track) return;

    state.isPopupAnimating = true;
    initQuestionTimerIdle();
    track.style.transition = 'transform var(--md-sys-motion-dur-spatial-fast) var(--md-sys-motion-spatial-fast)';
    track.style.transform = dir > 0 ? 'translate3d(-200vw, 0, 0)' : 'translate3d(0vw, 0, 0)';

    setTimeout(() => {
        state.activePopupId = targetQ.id;
        state.popupSubIdx = isStemQuestion(targetQ) ? 0 : -1;
        state.popupStemCollapsed = false;
        syncUrlHashWithActiveQuestion(targetQ);
        renderPopupCarouselSlots();
        state.isPopupAnimating = false;
    }, 255);
}

function initPopupSwipeNavigation() {
    const viewport = document.getElementById('popupCarouselViewport');
    const track = document.getElementById('popupCarouselTrack');
    if (!viewport || !track) return;

    let startX = 0, startY = 0, currentDX = 0, isDragging = false, lockAxis = null;

    const getNavBounds = () => {
        const q = state.questions.find(i => i.id === Number(state.activePopupId));
        if (!q) return { canPrev: false, canNext: false };
        const activeList = getLockedPadContextList(q.id);
        const idx = activeList.findIndex(item => item.id === q.id);
        return {
            canPrev: idx > 0,
            canNext: idx >= 0 && idx < activeList.length - 1
        };
    };

    const onDragStart = (clientX, clientY, target) => {
        if (state.isPopupAnimating) return;
        if (target && target.closest && target.closest('button')) return;
        isDragging = true;
        lockAxis = null;
        startX = clientX;
        startY = clientY;
        currentDX = 0;
        track.style.transition = 'none';
    };

    const onDragMove = (clientX, clientY, rawEvent) => {
        if (!isDragging || state.isPopupAnimating) return;
        const dx = clientX - startX;
        const dy = clientY - startY;

        if (!lockAxis) {
            if (Math.abs(dy) > 4 && Math.abs(dy) >= Math.abs(dx)) {
                lockAxis = 'Y';
                isDragging = false;
                return;
            } else if (Math.abs(dx) > 18 && Math.abs(dx) > Math.abs(dy) * 1.5) {
                lockAxis = 'X';
            }
        }

        if (lockAxis === 'X') {
            if (rawEvent && rawEvent.cancelable) rawEvent.preventDefault();
            const { canPrev, canNext } = getNavBounds();
            let effectiveDX = dx;
            if ((dx > 0 && !canPrev) || (dx < 0 && !canNext)) {
                effectiveDX = dx * 0.22;
            }
            currentDX = dx;
            track.style.transform = `translate3d(calc(-100vw + ${effectiveDX.toFixed(1)}px), 0, 0)`;
        }
    };

    const onDragEnd = () => {
        if (!isDragging) return;
        isDragging = false;
        if (lockAxis !== 'X') {
            lockAxis = null;
            return;
        }
        lockAxis = null;

        const { canPrev, canNext } = getNavBounds();
        const threshold = Math.min(80, window.innerWidth * 0.12);

        if (currentDX < -threshold && canNext) {
            animatePopupCarouselToNeighbor(1);
        } else if (currentDX > threshold && canPrev) {
            animatePopupCarouselToNeighbor(-1);
        } else {
            track.style.transition = 'transform var(--md-sys-motion-dur-spatial-fast) var(--md-sys-motion-spatial-fast)';
            track.style.transform = 'translate3d(-100vw, 0, 0)';
        }
        currentDX = 0;
    };

    viewport.addEventListener('touchstart', (e) => {
        if (e.touches.length !== 1) return;
        onDragStart(e.touches[0].clientX, e.touches[0].clientY, e.target);
    }, { passive: true });

    viewport.addEventListener('touchmove', (e) => {
        if (e.touches.length !== 1) return;
        onDragMove(e.touches[0].clientX, e.touches[0].clientY, e);
    }, { passive: false });

    viewport.addEventListener('touchend', onDragEnd);
    viewport.addEventListener('touchcancel', onDragEnd);

    viewport.addEventListener('mousedown', (e) => {
        if (e.button !== 0) return;
        onDragStart(e.clientX, e.clientY, e.target);
    });
    window.addEventListener('mousemove', (e) => {
        if (!isDragging) return;
        onDragMove(e.clientX, e.clientY, e);
    });
    window.addEventListener('mouseup', onDragEnd);
}

function getActiveBoardKey() {
    const q = state.questions.find(i => i.id === Number(state.activePadId));
    if (!q) return state.activePadId || 'default';
    const sq = getActiveSubQuestion(q, state.padSubIdx);
    return sq ? `${q.id}::sub::${sq.id}` : String(q.id);
}

function getActiveBoardContainer() {
    const key = getActiveBoardKey();
    if (!state.wbBoards[key]) {
        state.wbBoards[key] = {
            currentPage: 0,
            pages: [{ items: [], undoStack: [], redoStack: [], scale: 1.0, panX: 0, panY: 0 }],
            blindPage: { items: [], undoStack: [], redoStack: [], scale: 1.0, panX: 0, panY: 0 },
            initialized: false
        };
    }
    return state.wbBoards[key];
}

function getActiveBoard() {
    const container = getActiveBoardContainer();
    if (state.blindModeActive) {
        return container.blindPage;
    }
    const idx = Math.max(0, Math.min(container.pages.length - 1, container.currentPage || 0));
    return container.pages[idx];
}

function refreshWhiteboardPageIndicator() {
    const container = getActiveBoardContainer();
    const ind = document.getElementById('wbPageIndicator');
    const prevBtn = document.getElementById('wbPrevPageBtn');
    const nextIcon = document.getElementById('wbNextOrAddPageIcon');
    if (!ind) return;

    if (state.blindModeActive) {
        ind.textContent = 'Blind';
        if (prevBtn) prevBtn.disabled = true;
        return;
    }

    const total = container.pages.length;
    const curr = (container.currentPage || 0) + 1;
    ind.textContent = `P.${curr}/${total}`;
    if (prevBtn) prevBtn.disabled = curr <= 1;
    if (nextIcon) {
        nextIcon.className = curr < total ? 'ph-bold ph-caret-right text-[10px]' : 'ph-bold ph-plus text-[10px]';
    }
}

function updateWhiteboardUndoRedoUI() {
    const undoBtn = document.getElementById('wbUndoBtn');
    const redoBtn = document.getElementById('wbRedoBtn');
    if (!undoBtn && !redoBtn) return;
    const board = getActiveBoard();
    const canUndo = !state.wbIsLoading && Array.isArray(board?.undoStack) && board.undoStack.length > 0;
    const canRedo = !state.wbIsLoading && Array.isArray(board?.redoStack) && board.redoStack.length > 0;
    if (undoBtn) undoBtn.disabled = !canUndo;
    if (redoBtn) redoBtn.disabled = !canRedo;
}

function setWhiteboardLoadingLock(isLoading) {
    state.wbIsLoading = Boolean(isLoading);
    const badge = document.getElementById('wbLoadingBadge');
    if (badge) {
        badge.classList.toggle('hidden', !state.wbIsLoading);
        badge.classList.toggle('inline-flex', state.wbIsLoading);
    }
    document.querySelectorAll('.wb-mod-btn').forEach(btn => {
        btn.disabled = state.wbIsLoading;
    });
    updateWhiteboardUndoRedoUI();
    if (state.wbIsLoading) ensureM3MorphLoopRunning();
}

function pageHasRoughWork(items) {
    if (!Array.isArray(items)) return false;
    return items.some(it =>
        it.type === 'STROKE' ||
        (it.type === 'IMAGE' && !it.isOriginalQ) ||
        (it.type === 'IMAGE' && it.isOriginalQ && Math.abs(Number(it.rotation) || 0) > 0.1)
    );
}

function serializeBoardItemsList(items) {
    return (items || []).map(it => {
        if (it.type === 'IMAGE') {
            return {
                id: it.id,
                type: 'IMAGE',
                isOriginalQ: Boolean(it.isOriginalQ),
                isOriginalSubQ: Boolean(it.isOriginalSubQ),
                groupId: it.groupId || null,
                x: Math.round(it.x * 10) / 10,
                y: Math.round(it.y * 10) / 10,
                w: Math.round(it.w * 10) / 10,
                h: Math.round(it.h * 10) / 10,
                rotation: Math.round((Number(it.rotation) || 0) * 10) / 10,
                src: (it.isOriginalQ || it.isOriginalSubQ) ? null : it.src
            };
        }
        return {
            id: it.id,
            type: 'STROKE',
            highlighter: Boolean(it.highlighter),
            groupId: it.groupId || null,
            color: it.color,
            width: it.width,
            rotation: Math.round((Number(it.rotation) || 0) * 10) / 10,
            points: (it.points || []).map(p => ({
                x: Math.round(p.x * 10) / 10,
                y: Math.round(p.y * 10) / 10
            }))
        };
    });
}

let wbSaveTimer = null;
function syncActiveBoardToQuestionGist(immediate = false) {
    if (state.blindModeActive) return;
    const q = state.questions.find(i => i.id === Number(state.activePadId));
    if (!q || state.wbIsLoading) return;
    const targetRec = getActiveSubOrParent(q, state.padSubIdx);
    const container = getActiveBoardContainer();
    const currPage = getActiveBoard();
    currPage.scale = state.wbScale;
    currPage.panX = Math.round(state.wbPanX);
    currPage.panY = Math.round(state.wbPanY);

    const anyRoughAcrossPages = container.pages.length > 1 || container.pages.some(p => pageHasRoughWork(p.items));
    if (!anyRoughAcrossPages) {
        if (targetRec.whiteboardData !== null) {
            targetRec.whiteboardData = null;
            scheduleCloudAutoSync(true);
        }
        return;
    }

    const serializedPages = container.pages.map(p => ({
        scale: p.scale || 1.0,
        panX: Math.round(p.panX || 0),
        panY: Math.round(p.panY || 0),
        items: serializeBoardItemsList(p.items)
    }));

    targetRec.whiteboardData = {
        v: 2,
        currentPage: container.currentPage || 0,
        scale: serializedPages[0].scale,
        panX: serializedPages[0].panX,
        panY: serializedPages[0].panY,
        items: serializedPages[0].items,
        pages: serializedPages
    };

    clearTimeout(wbSaveTimer);
    if (immediate) {
        scheduleCloudAutoSync(true);
    } else {
        wbSaveTimer = setTimeout(() => scheduleCloudAutoSync(true), 800);
    }
}

function createDefaultQuestionImageItem(q, imgEl) {
    const targetW = Math.min(680, Math.max(400, Math.round(window.innerWidth * 0.45)));
    const ratio = imgEl.height / (imgEl.width || 1);
    const targetH = Math.round(targetW * ratio);
    return {
        id: generateUniqueId(),
        type: 'IMAGE',
        isOriginalQ: true,
        groupId: null,
        x: 36,
        y: 44,
        w: targetW,
        h: targetH,
        rotation: 0,
        src: q.imageDataUrl,
        imgEl
    };
}

const loadImageElementAsync = (src) => new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
});

async function hydrateSerializedItems(rawItems, q, baseQImg, defaultQItem, token, ensureBaseImage = false, subQ = null, baseSubImg = null, defaultSubItem = null) {
    const hydrated = [];
    for (const rawIt of (rawItems || [])) {
        if (rawIt.type === 'IMAGE') {
            const isSubOrig = Boolean(rawIt.isOriginalSubQ && subQ && baseSubImg);
            const srcToLoad = isSubOrig ? subQ.imageDataUrl : (rawIt.isOriginalQ ? q.imageDataUrl : (rawIt.src || q.imageDataUrl));
            const loadedImg = isSubOrig ? baseSubImg : (rawIt.isOriginalQ ? baseQImg : await loadImageElementAsync(srcToLoad));
            if (token !== state.wbLoadToken) return null;
            if (loadedImg) {
                hydrated.push({
                    id: rawIt.id || generateUniqueId(),
                    type: 'IMAGE',
                    isOriginalQ: Boolean(rawIt.isOriginalQ),
                    isOriginalSubQ: isSubOrig,
                    groupId: rawIt.groupId || null,
                    x: Number(rawIt.x) ?? 36,
                    y: Number(rawIt.y) ?? 44,
                    w: Number(rawIt.w) || (isSubOrig && defaultSubItem ? defaultSubItem.w : (defaultQItem ? defaultQItem.w : 500)),
                    h: Number(rawIt.h) || (isSubOrig && defaultSubItem ? defaultSubItem.h : (defaultQItem ? defaultQItem.h : 250)),
                    rotation: Number(rawIt.rotation) || 0,
                    src: srcToLoad,
                    imgEl: loadedImg
                });
            }
        } else if (rawIt.type === 'STROKE' && Array.isArray(rawIt.points) && rawIt.points.length > 0) {
            hydrated.push({
                id: rawIt.id || generateUniqueId(),
                type: 'STROKE',
                highlighter: Boolean(rawIt.highlighter),
                groupId: rawIt.groupId || null,
                color: rawIt.color || '#0f172a',
                width: Number(rawIt.width) || 3.5,
                rotation: Number(rawIt.rotation) || 0,
                points: rawIt.points.map(p => ({ x: Number(p.x) || 0, y: Number(p.y) || 0 }))
            });
        }
    }
    if (ensureBaseImage && !hydrated.some(it => it.isOriginalQ) && defaultQItem) {
        hydrated.unshift({ ...defaultQItem, id: generateUniqueId() });
    }
    if (ensureBaseImage && defaultSubItem && !hydrated.some(it => it.isOriginalSubQ)) {
        hydrated.splice(1, 0, { ...defaultSubItem, id: generateUniqueId() });
    }
    return hydrated;
}

async function loadQuestionBoardInBackground(q) {
    const token = ++state.wbLoadToken;
    const activeSub = getActiveSubQuestion(q, state.padSubIdx);
    const targetRec = activeSub || q;
    const container = getActiveBoardContainer();

    setWhiteboardLoadingLock(true);

    const [baseQImg, baseSubImg] = await Promise.all([
        loadImageElementAsync(q.imageDataUrl),
        activeSub ? loadImageElementAsync(activeSub.imageDataUrl) : Promise.resolve(null)
    ]);
    if (token !== state.wbLoadToken) return;

    const defaultQItem = baseQImg ? createDefaultQuestionImageItem(q, baseQImg) : null;
    let defaultSubItem = null;
    if (activeSub && baseSubImg) {
        const subW = defaultQItem ? defaultQItem.w : Math.min(680, Math.max(400, Math.round(window.innerWidth * 0.45)));
        const subRatio = baseSubImg.height / (baseSubImg.width || 1);
        const subH = Math.round(subW * subRatio);
        defaultSubItem = {
            id: generateUniqueId(),
            type: 'IMAGE',
            isOriginalQ: true,
            isOriginalSubQ: true,
            groupId: null,
            x: defaultQItem ? defaultQItem.x : 36,
            y: defaultQItem ? (defaultQItem.y + defaultQItem.h + 16) : 44,
            w: subW,
            h: subH,
            rotation: 0,
            src: activeSub.imageDataUrl,
            imgEl: baseSubImg
        };
    }

    const defaultBaseItems = [];
    if (defaultQItem) defaultBaseItems.push(defaultQItem);
    if (defaultSubItem) defaultBaseItems.push(defaultSubItem);

    container.blindPage = {
        items: defaultBaseItems.map(it => ({ ...it, id: generateUniqueId() })),
        undoStack: [],
        redoStack: [],
        scale: 1.0,
        panX: 0,
        panY: 0
    };

    const saved = targetRec.whiteboardData;
    const rawPages = saved?.pages && Array.isArray(saved.pages) && saved.pages.length > 0
        ? saved.pages
        : (saved && Array.isArray(saved.items) ? [{ scale: saved.scale, panX: saved.panX, panY: saved.panY, items: saved.items }] : []);

    const hasSavedRoughWork = rawPages.length > 1 || rawPages.some(p => pageHasRoughWork(p.items));

    if (!hasSavedRoughWork) {
        targetRec.whiteboardData = null;
        container.currentPage = 0;
        container.pages = [{
            items: defaultBaseItems.map(it => ({ ...it, id: generateUniqueId() })),
            undoStack: [],
            redoStack: [],
            scale: 1.0,
            panX: 0,
            panY: 0
        }];
        container.initialized = true;
        state.wbScale = 1.0;
        state.wbPanX = 0;
        state.wbPanY = 0;
        setWhiteboardLoadingLock(false);
        refreshWhiteboardPageIndicator();
        initStylusCanvas();
        return;
    }

    if (!container.initialized && defaultBaseItems.length > 0) {
        container.pages = [{
            items: defaultBaseItems.map(it => ({ ...it, id: generateUniqueId() })),
            undoStack: [],
            redoStack: [],
            scale: Number(rawPages[0]?.scale) || 1.0,
            panX: Number(rawPages[0]?.panX) || 0,
            panY: Number(rawPages[0]?.panY) || 0
        }];
    }
    state.wbScale = Number(rawPages[0]?.scale) || 1.0;
    state.wbPanX = Number(rawPages[0]?.panX) || 0;
    state.wbPanY = Number(rawPages[0]?.panY) || 0;
    initStylusCanvas();

    await new Promise(r => setTimeout(r, 35));
    if (token !== state.wbLoadToken) return;

    const hydratedPages = [];
    for (let pIdx = 0; pIdx < rawPages.length; pIdx++) {
        const rawP = rawPages[pIdx];
        const items = await hydrateSerializedItems(
            rawP.items, q, baseQImg, defaultQItem, token, pIdx === 0,
            activeSub, baseSubImg, defaultSubItem
        );
        if (token !== state.wbLoadToken || !items) return;
        hydratedPages.push({
            items,
            undoStack: [],
            redoStack: [],
            scale: Number(rawP.scale) || 1.0,
            panX: Number(rawP.panX) || 0,
            panY: Number(rawP.panY) || 0
        });
    }

    container.pages = hydratedPages;
    container.currentPage = Math.max(0, Math.min(hydratedPages.length - 1, Number(saved?.currentPage) || 0));
    container.initialized = true;

    const activePage = getActiveBoard();
    state.wbScale = activePage.scale || 1.0;
    state.wbPanX = activePage.panX || 0;
    state.wbPanY = activePage.panY || 0;

    setWhiteboardLoadingLock(false);
    refreshWhiteboardPageIndicator();
    renderWhiteboardCanvas();
}
function cloneBoardItems(items) {
    return items.map(it => {
        if (it.type === 'IMAGE') return { ...it, rotation: Number(it.rotation) || 0 };
        return {
            ...it,
            rotation: Number(it.rotation) || 0,
            points: (it.points || []).map(p => ({ x: p.x, y: p.y }))
        };
    });
}

function pushBoardUndoState() {
    const board = getActiveBoard();
    board.undoStack.push(cloneBoardItems(board.items));
    if (board.undoStack.length > 40) board.undoStack.shift();
    board.redoStack = [];
}

function rotatePointAround(px, py, cx, cy, angleDeg) {
    const rad = (Number(angleDeg) * Math.PI) / 180;
    const cosA = Math.cos(rad), sinA = Math.sin(rad);
    const dx = px - cx, dy = py - cy;
    return {
        x: cx + dx * cosA - dy * sinA,
        y: cy + dx * sinA + dy * cosA
    };
}

function applyRotationDeltaToItems(itemsToRotate, pivotX, pivotY, deltaDeg) {
    if (!itemsToRotate || itemsToRotate.length === 0 || Math.abs(deltaDeg) < 0.001) return;
    for (const it of itemsToRotate) {
        if (it.type === 'IMAGE') {
            const icx = it.x + it.w / 2;
            const icy = it.y + it.h / 2;
            const newCenter = rotatePointAround(icx, icy, pivotX, pivotY, deltaDeg);
            it.x = newCenter.x - it.w / 2;
            it.y = newCenter.y - it.h / 2;
            it.rotation = ((Number(it.rotation) || 0) + deltaDeg) % 360;
        } else if (it.type === 'STROKE' && Array.isArray(it.points)) {
            it.points = it.points.map(p => rotatePointAround(p.x, p.y, pivotX, pivotY, deltaDeg));
            it.rotation = ((Number(it.rotation) || 0) + deltaDeg) % 360;
        }
    }
}

function getItemBounds(item) {
    if (!item) return null;
    if (item.type === 'IMAGE') {
        const rot = Number(item.rotation) || 0;
        if (Math.abs(rot) < 0.1) {
            return { minX: item.x, minY: item.y, maxX: item.x + item.w, maxY: item.y + item.h };
        }
        const cx = item.x + item.w / 2, cy = item.y + item.h / 2;
        const corners = [
            rotatePointAround(item.x, item.y, cx, cy, rot),
            rotatePointAround(item.x + item.w, item.y, cx, cy, rot),
            rotatePointAround(item.x + item.w, item.y + item.h, cx, cy, rot),
            rotatePointAround(item.x, item.y + item.h, cx, cy, rot)
        ];
        return {
            minX: Math.min(...corners.map(c => c.x)),
            minY: Math.min(...corners.map(c => c.y)),
            maxX: Math.max(...corners.map(c => c.x)),
            maxY: Math.max(...corners.map(c => c.y))
        };
    }
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of (item.points || [])) {
        if (p.x < minX) minX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.x > maxX) maxX = p.x;
        if (p.y > maxY) maxY = p.y;
    }
    const pad = Math.max(6, (item.width || 3.5));
    return { minX: minX - pad, minY: minY - pad, maxX: maxX + pad, maxY: maxY + pad };
}

function getCombinedSelectedBounds() {
    const board = getActiveBoard();
    if (!state.wbSelectedIds || state.wbSelectedIds.length === 0) return null;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    let found = false;

    for (const id of state.wbSelectedIds) {
        const it = board.items.find(i => i.id === id);
        if (!it) continue;
        const b = getItemBounds(it);
        if (!b) continue;
        found = true;
        if (b.minX < minX) minX = b.minX;
        if (b.minY < minY) minY = b.minY;
        if (b.maxX > maxX) maxX = b.maxX;
        if (b.maxY > maxY) maxY = b.maxY;
    }
    return found ? { minX, minY, maxX, maxY } : null;
}

function expandSelectionWithGroups(ids) {
    const board = getActiveBoard();
    const groupSet = new Set();
    for (const id of ids) {
        const it = board.items.find(i => i.id === id);
        if (it && it.groupId) groupSet.add(it.groupId);
    }
    if (groupSet.size === 0) return Array.from(new Set(ids));
    const finalIds = new Set(ids);
    for (const it of board.items) {
        if (it.groupId && groupSet.has(it.groupId)) finalIds.add(it.id);
    }
    return Array.from(finalIds);
}

function updateSelectionHudVisibility() {
    const hud = document.getElementById('wbSelectionHud');
    const grpBtn = document.getElementById('wbGroupBtn');
    const ungrpBtn = document.getElementById('wbUngroupBtn');
    if (!hud) return;

    const board = getActiveBoard();
    const selectedItems = board.items.filter(it => state.wbSelectedIds.includes(it.id));
    const hasSel = selectedItems.length > 0 && !state.wbIsLoading;

    hud.classList.toggle('hidden', !hasSel);
    hud.classList.toggle('inline-flex', hasSel);

    if (grpBtn) {
        const canGroup = selectedItems.length >= 2;
        grpBtn.classList.toggle('hidden', !canGroup);
        grpBtn.classList.toggle('inline-flex', canGroup);
    }
    if (ungrpBtn) {
        const hasGrouped = selectedItems.some(it => Boolean(it.groupId));
        ungrpBtn.classList.toggle('hidden', !hasGrouped);
        ungrpBtn.classList.toggle('inline-flex', hasGrouped);
    }
}
function renderMarkdownAndLatex(rawStr) {
    if (!rawStr) return '';
    let text = String(rawStr);

    // 1. Extract and render LaTeX math blocks first so Marked.js doesn't mangle underscores (e.g. $B_1$)
    const mathPlaceholders = [];
    const storeMath = (mathExpr, displayMode) => {
        const token = `@@MATH_TOKEN_${mathPlaceholders.length}@@`;
        let rendered = mathExpr;
        try {
            if (typeof window.katex !== 'undefined') {
                rendered = window.katex.renderToString(mathExpr.trim(), {
                    displayMode,
                    throwOnError: false
                });
            }
        } catch (_) {}
        mathPlaceholders.push({ token, html: rendered });
        return token;
    };

    // Match $$...$$ and \[...\] (Block Math)
    text = text.replace(/\$\$([\s\S]+?)\$\$/g, (_, m) => storeMath(m, true));
    text = text.replace(/\\\[([\s\S]+?)\\\]/g, (_, m) => storeMath(m, true));

    // Match $...$ and \(...\) (Inline Math)
    text = text.replace(/\$([^\$\n]+?)\$/g, (_, m) => storeMath(m, false));
    text = text.replace(/\\\(([\s\S]+?)\\\)/g, (_, m) => storeMath(m, false));

    // 2. Render Markdown inline (bold, italics, code) via Marked.js if loaded
    let html = text;
    try {
        if (typeof window.marked !== 'undefined') {
            html = typeof window.marked.parseInline === 'function'
                ? window.marked.parseInline(text)
                : window.marked.parse(text).replace(/^<p>|<\/p>\n?$/g, '');
        }
    } catch (_) {}

    // 3. Sanitize Markdown HTML BEFORE restoring trusted KaTeX spans (#1 XSS guard)
    html = sanitizeRenderedHtml(html);
    for (const item of mathPlaceholders) {
        html = html.split(item.token).join(item.html);
    }
    return sanitizeRenderedHtml(html);
}

function refreshScratchpadTopBarAndHints() {
    const q = state.questions.find(i => i.id === Number(state.activePadId));
    if (!q) return;

    const isStem = isStemQuestion(q);
    const activeSub = isStem ? getActiveSubQuestion(q, state.padSubIdx) : null;
    const target = activeSub || q;

    const activeList = getLockedPadContextList(q.id);
    const idx = activeList.findIndex(item => item.id === q.id);

    const titleEl = document.getElementById('padQTitle');
    if (titleEl) {
        const shortSubj = q.subject === 'Mathematics' ? 'Maths' : q.subject;
        titleEl.textContent = `Q.${q.questionNumber} (${idx + 1}/${activeList.length}) • ${shortSubj}`;
    }

    const subBtn = document.getElementById('padSubQMenuBtn');
    const subLbl = document.getElementById('padSubQLabel');
    if (subBtn) {
        subBtn.classList.toggle('hidden', !isStem);
        subBtn.classList.toggle('inline-flex', isStem);
    }
    if (subLbl && isStem) {
        subLbl.textContent = activeSub
            ? `Q.${activeSub.questionNumber} (${state.padSubIdx + 1}/${q.subQuestions.length})`
            : `Stem Only`;
    }

    const prevBtn = document.getElementById('padPrevBtn');
    const nextBtn = document.getElementById('padNextBtn');
    if (prevBtn) prevBtn.disabled = idx <= 0;
    if (nextBtn) nextBtn.disabled = idx < 0 || idx >= activeList.length - 1;

    const starBtn = document.getElementById('padStarBtn');
    const starIcon = document.getElementById('padStarIcon');
    const solvedBtn = document.getElementById('padSolvedBtn');
    const solvedIcon = document.getElementById('padSolvedIcon');
    const tagBtn = document.getElementById('padTagBtn');

    if (starBtn && starIcon) {
        starBtn.classList.toggle('active-state', Boolean(target.starred));
        starIcon.className = target.starred ? 'ph-fill ph-star' : 'ph-bold ph-star';
    }
    if (solvedBtn && solvedIcon) {
        solvedBtn.classList.toggle('active-state', Boolean(target.solved));
        solvedIcon.className = target.solved ? 'ph-fill ph-check-circle' : 'ph-bold ph-circle';
    }
    if (tagBtn) {
        tagBtn.classList.toggle('active-state', Boolean(target.noteTag));
    }

    const elimList = state.blindModeActive ? [] : (target.eliminatedOptions || []);
    document.querySelectorAll('.wb-opt-elim').forEach(btn => {
        const opt = btn.getAttribute('data-opt-btn');
        btn.classList.toggle('eliminated', elimList.includes(opt));
    });

    document.getElementById('wbStylusOnlyBtn')?.classList.toggle('active-state', state.wbStylusOnly);
    document.getElementById('wbDarkCanvasBtn')?.classList.toggle('active-state', state.wbDarkCanvas);
    document.getElementById('padBlindModeBtn')?.classList.toggle('active-state', state.blindModeActive);

    updateTimerUI();
    refreshWhiteboardPageIndicator();

    const drawer = document.getElementById('padHintAnswerDrawer');
    const blindBanner = document.getElementById('padBlindBanner');
    const hintBox = document.getElementById('padHintBox');
    const ansBox = document.getElementById('padAnsBox');
    const hintTxt = document.getElementById('padHintText');
    const ansTxt = document.getElementById('padAnsText');
    const hintBtn = document.getElementById('padHintToggleBtn');
    const ansBtn = document.getElementById('padAnsToggleBtn');
    const solveBtn = document.getElementById('padSolveNowBtn');

    hintBtn?.classList.toggle('active-state', state.padShowHint);
    ansBtn?.classList.toggle('active-state', state.padShowAns);

    const showAny = state.padShowHint || state.padShowAns || state.blindModeActive;
    if (drawer) {
        drawer.classList.toggle('hidden', !showAny);
        drawer.classList.toggle('flex', showAny);
    }
    if (blindBanner) {
        blindBanner.classList.toggle('hidden', !state.blindModeActive);
        blindBanner.classList.toggle('inline-flex', state.blindModeActive);
    }
    if (hintBox) {
        hintBox.classList.toggle('hidden', !state.padShowHint);
        hintBox.classList.toggle('inline-flex', state.padShowHint);
    }
    if (ansBox) {
        ansBox.classList.toggle('hidden', !state.padShowAns);
        ansBox.classList.toggle('inline-flex', state.padShowAns);
    }

    if (hintTxt) {
        hintTxt.innerHTML = renderMarkdownAndLatex(
            target.hint || 'Click "Generate with Gemini 3.8" to get a 1-line hint →'
        );
    }
    if (ansTxt) {
        ansTxt.innerHTML = renderMarkdownAndLatex(
            target.answerKey || 'Not solved yet'
        );
    }

    if (solveBtn) {
        const hasKeyNow = hasValidAnswerKey(target);
        const hasHintNow = hasValidHint(target);
        solveBtn.classList.toggle('hidden', Boolean(hasKeyNow && hasHintNow));
        const btnLbl = document.getElementById('padSolveNowBtnLabel');
        if (btnLbl && !btnLbl.textContent.startsWith('Solving')) {
            btnLbl.textContent = hasKeyNow ? 'Generate 1-Line Hint' : 'Generate with Gemini 3.8';
        }
    }

    // Sync Whiteboard Pinned Question Strip (Stem + active SubQ if packed!) & Mistake Note
    const pinBtn = document.getElementById('wbPinQuestionBtn');
    const pinStrip = document.getElementById('wbPinnedQuestionStrip');
    const pinImg = document.getElementById('wbPinnedImg');
    const pinSubWrap = document.getElementById('wbPinnedSubWrap');
    const pinSubImg = document.getElementById('wbPinnedSubImg');
    const pinSubBadge = document.getElementById('wbPinnedSubBadge');
    const pinTitle = document.getElementById('wbPinnedTitle');

    if (pinBtn) pinBtn.classList.toggle('active-state', Boolean(state.wbPinQuestion));
    if (pinStrip) {
        pinStrip.classList.toggle('hidden', !state.wbPinQuestion);
        pinStrip.classList.toggle('is-expanded', Boolean(state.wbPinExpanded));
    }
    if (pinImg && q.imageDataUrl) pinImg.src = q.imageDataUrl;
    if (pinSubWrap && pinSubImg) {
        if (activeSub && activeSub.imageDataUrl) {
            pinSubWrap.classList.remove('hidden');
            pinSubImg.src = activeSub.imageDataUrl;
            if (pinSubBadge) pinSubBadge.textContent = `Subquestion Q.${activeSub.questionNumber}`;
        } else {
            pinSubWrap.classList.add('hidden');
        }
    }
    if (pinTitle) {
        pinTitle.textContent = activeSub
            ? `Pinned: Stem + Q.${activeSub.questionNumber} • ${q.chapter}`
            : `Pinned: Q.${q.questionNumber} • ${q.chapter}`;
    }

    const noteBtn = document.getElementById('wbMistakeNoteBtn');
    const noteBar = document.getElementById('padMistakeNoteBar');
    const noteInp = document.getElementById('padMistakeNoteInput');
    if (noteBtn) noteBtn.classList.toggle('active-state', Boolean(state.wbShowMistakeNote || (target.mistakeNote && target.mistakeNote.trim())));
    if (noteBar) {
        noteBar.classList.toggle('hidden', !state.wbShowMistakeNote);
        noteBar.classList.toggle('flex', Boolean(state.wbShowMistakeNote));
    }
    if (noteInp && document.activeElement !== noteInp) {
        noteInp.value = sanitizeMistakeNoteNoKey(target.mistakeNote || '');
    }
}
function rdpSimplify(points, epsilon) {
    if (points.length < 3) return points;
    let dmax = 0, index = 0;
    const end = points.length - 1;
    const p1 = points[0], p2 = points[end];
    const dx = p2.x - p1.x, dy = p2.y - p1.y;
    const lenSq = dx * dx + dy * dy;

    for (let i = 1; i < end; i++) {
        let d = 0;
        if (lenSq === 0) {
            d = Math.hypot(points[i].x - p1.x, points[i].y - p1.y);
        } else {
            const t = Math.max(0, Math.min(1, ((points[i].x - p1.x) * dx + (points[i].y - p1.y) * dy) / lenSq));
            d = Math.hypot(points[i].x - (p1.x + t * dx), points[i].y - (p1.y + t * dy));
        }
        if (d > dmax) { index = i; dmax = d; }
    }

    if (dmax > epsilon) {
        const rec1 = rdpSimplify(points.slice(0, index + 1), epsilon);
        const rec2 = rdpSimplify(points.slice(index), epsilon);
        return rec1.slice(0, rec1.length - 1).concat(rec2);
    }
    return [p1, p2];
}
// ===================================================================
// UPGRADED SHAPE DETECTOR (ShortStraw Corner Finder + PaleoSketch Geometry)
// Supports: Snapped Lines, Arrows, Circles, Ellipses, Rectangles, Squares,
// Right/Equilateral/General Triangles, Parallelograms & L-Axes
// ===================================================================
function resamplePointsByArcLength(pts, numTarget = 64) {
    if (!pts || pts.length < 2) return pts || [];
    let totalLen = 0;
    for (let i = 1; i < pts.length; i++) {
        totalLen += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    }
    if (totalLen < 1e-3) return [pts[0]];

    const step = totalLen / (numTarget - 1);
    const resampled = [{ x: pts[0].x, y: pts[0].y }];
    let accDist = 0;
    let prev = { x: pts[0].x, y: pts[0].y };

    for (let i = 1; i < pts.length; i++) {
        const curr = pts[i];
        let segLen = Math.hypot(curr.x - prev.x, curr.y - prev.y);
        while (accDist + segLen >= step && resampled.length < numTarget) {
            const remain = step - accDist;
            const t = segLen > 0 ? remain / segLen : 0;
            const nx = prev.x + t * (curr.x - prev.x);
            const ny = prev.y + t * (curr.y - prev.y);
            resampled.push({ x: nx, y: ny });
            prev = { x: nx, y: ny };
            segLen = Math.hypot(curr.x - prev.x, curr.y - prev.y);
            accDist = 0;
        }
        accDist += segLen;
        prev = curr;
    }
    if (resampled.length < numTarget) {
        resampled.push({ x: pts[pts.length - 1].x, y: pts[pts.length - 1].y });
    }
    return resampled;
}

function shortStrawFindCorners(resampled, isClosedShape = false) {
    const n = resampled.length;
    if (n < 7) return [0, n - 1];
    const W = 3;
    const straws = new Float32Array(n);

    for (let i = 0; i < n; i++) {
        if (!isClosedShape && (i < W || i >= n - W)) {
            straws[i] = 1e6;
        } else {
            const idxA = (i - W + n) % n;
            const idxB = (i + W) % n;
            straws[i] = Math.hypot(
                resampled[idxB].x - resampled[idxA].x,
                resampled[idxB].y - resampled[idxA].y
            );
        }
    }

    const validStraws = Array.from(straws).filter(v => v < 1e5).sort((a, b) => a - b);
    const medianStraw = validStraws[Math.floor(validStraws.length / 2)] || 1;
    const threshold = medianStraw * 0.93;

    const cornerIndices = isClosedShape ? [] : [0];
    const startIdx = isClosedShape ? 0 : W;
    const endIdx = isClosedShape ? n - 1 : n - W - 1;

    for (let i = startIdx; i <= endIdx; i++) {
        if (straws[i] < threshold) {
            let localMin = straws[i];
            let localMinIdx = i;
            while (i < endIdx && straws[i + 1] < threshold) {
                i++;
                if (straws[i] < localMin) {
                    localMin = straws[i];
                    localMinIdx = i;
                }
            }
            cornerIndices.push(localMinIdx);
        }
    }
    if (!isClosedShape) cornerIndices.push(n - 1);

    // Post-process: remove false corners where segments between c[i-1] and c[i+1] are nearly straight
    const isLineBetween = (idx1, idx2) => {
        const pA = resampled[idx1], pB = resampled[idx2];
        const directDist = Math.hypot(pB.x - pA.x, pB.y - pA.y);
        let pathDist = 0;
        let k = idx1;
        while (k !== idx2) {
            const nextK = (k + 1) % n;
            pathDist += Math.hypot(resampled[nextK].x - resampled[k].x, resampled[nextK].y - resampled[k].y);
            k = nextK;
            if (!isClosedShape && k >= idx2) break;
        }
        return pathDist > 0 && (directDist / pathDist) > 0.955;
    };

    let changed = true;
    while (changed && cornerIndices.length > (isClosedShape ? 3 : 2)) {
        changed = false;
        for (let i = 1; i < cornerIndices.length - 1; i++) {
            if (isLineBetween(cornerIndices[i - 1], cornerIndices[i + 1])) {
                cornerIndices.splice(i, 1);
                changed = true;
                break;
            }
        }
    }
    return cornerIndices;
}

function snapSegmentEndpointAngle(p1, p2, snapTolDeg = 5.5) {
    const dx = p2.x - p1.x, dy = p2.y - p1.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-3) return { x: p2.x, y: p2.y };
    const deg = Math.atan2(dy, dx) * (180 / Math.PI);
    const snapTargets = [-180, -150, -135, -120, -90, -60, -45, -30, 0, 30, 45, 60, 90, 120, 135, 150, 180];
    for (const target of snapTargets) {
        if (Math.abs(deg - target) <= snapTolDeg) {
            const rad = (target * Math.PI) / 180;
            return {
                x: p1.x + len * Math.cos(rad),
                y: p1.y + len * Math.sin(rad)
            };
        }
    }
    return { x: p2.x, y: p2.y };
}

let wbSnapPillTimer = null;
function showWhiteboardShapeSnapFeedback(label = 'Shape snapped') {
    const pill = document.getElementById('wbShapeSnapPill');
    const txt = document.getElementById('wbShapeSnapText');
    if (!pill || !txt) return;
    txt.textContent = label;
    pill.classList.remove('hidden');
    pill.classList.add('inline-flex');
    clearTimeout(wbSnapPillTimer);
    wbSnapPillTimer = setTimeout(() => {
        pill.classList.add('hidden');
        pill.classList.remove('inline-flex');
    }, 1100);
}

/**
 * Smart Handwriting-Safe Shape Recognizer (v5.0):
 * - Normal handwriting (words, digits 0/1/6/7/8/9, letters o/l/L/V/D/c/u/a/d,
 *   equations, slashes, minus signs) NEVER falsely converts to shapes on quick lift!
 * - Hold pen/mouse steady for ~320ms at the end of ANY stroke (`isHeld === true`)
 *   to intentionally snap lines, L-axes, circles, ellipses, rectangles, squares,
 *   parallelograms, or triangles of ANY size right under the stylus tip!
 * - On quick lift (`isHeld === false`), only large, deliberate geometric diagrams
 *   (screen diagonal >= 120px, straight lines >= 150px, zero cursive jitter) snap.
 */
function recognizeAndConvertStrokeToShape(rawPts, opts = {}) {
    if (!state.wbAutoShape || !rawPts || rawPts.length < 8) return null;
    const isHeld = Boolean(opts.isHeld);

    let pathLen = 0;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let i = 0; i < rawPts.length; i++) {
        const p = rawPts[i];
        if (p.x < minX) minX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.x > maxX) maxX = p.x;
        if (p.y > maxY) maxY = p.y;
        if (i > 0) pathLen += Math.hypot(p.x - rawPts[i - 1].x, p.y - rawPts[i - 1].y);
    }

    const w = maxX - minX, h = maxY - minY;
    const diag = Math.hypot(w, h);
    const scale = state.wbScale || 1.0;

    // Screen-pixel dimensions (independent of canvas zoom!)
    const screenW = w * scale;
    const screenH = h * scale;
    const screenDiag = diag * scale;
    const screenPathLen = pathLen * scale;

    // Handwriting guard: tiny strokes are ALWAYS handwriting unless explicitly held
    const minDiagScreen = isHeld ? 26 : 122;
    if (screenDiag < minDiagScreen || screenPathLen < minDiagScreen) return null;

    const startPt = rawPts[0];
    const endPt = rawPts[rawPts.length - 1];
    const endDist = Math.hypot(endPt.x - startPt.x, endPt.y - startPt.y);
    const screenEndDist = endDist * scale;

    // 1. STRAIGHT LINE DETECTION
    // On quick lift, require >= 155px screen length (so 1, l, -, /, =, fraction bars NEVER snap!)
    const minLineScreen = isHeld ? 28 : 155;
    if (screenEndDist >= minLineScreen && (pathLen / Math.max(1e-3, endDist)) < (isHeld ? 1.08 : 1.045)) {
        const vx = (endPt.x - startPt.x) / endDist;
        const vy = (endPt.y - startPt.y) / endDist;
        let maxPerpDev = 0;
        for (const p of rawPts) {
            const perp = Math.abs((p.x - startPt.x) * (-vy) + (p.y - startPt.y) * vx);
            if (perp > maxPerpDev) maxPerpDev = perp;
        }
        const maxAllowedPerp = Math.max((isHeld ? 11 : 8) / scale, endDist * (isHeld ? 0.062 : 0.038));
        if (maxPerpDev < maxAllowedPerp) {
            const snappedEnd = snapSegmentEndpointAngle(startPt, endPt, 6.0);
            return { points: [{ x: startPt.x, y: startPt.y }, snappedEnd], label: 'Straight Line' };
        }
    }

    // Check total angular winding / direction reversals — cursive writing has sharp cusps & multi-turn squiggles!
    const resampledAll = resamplePointsByArcLength(rawPts, 48);
    let sharpTurnCount = 0;
    let totalAbsTurnDeg = 0;
    for (let i = 1; i < resampledAll.length - 1; i++) {
        const a1 = Math.atan2(resampledAll[i].y - resampledAll[i - 1].y, resampledAll[i].x - resampledAll[i - 1].x);
        const a2 = Math.atan2(resampledAll[i + 1].y - resampledAll[i].y, resampledAll[i + 1].x - resampledAll[i].x);
        let dAng = Math.abs(a2 - a1) * (180 / Math.PI);
        if (dAng > 180) dAng = 360 - dAng;
        totalAbsTurnDeg += dAng;
        if (dAng > 105) sharpTurnCount++;
    }
    // Cursive words/letters have excessive total curvature (> 500 deg) or many hairpin turns
    if (!isHeld && (totalAbsTurnDeg > 470 || sharpTurnCount >= 4)) {
        return null;
    }

    // Trim slight loop closure overshoot
    let workingPts = rawPts;
    let minCloseDist = endDist;
    if (rawPts.length > 16) {
        const startSearch = Math.floor(rawPts.length * 0.72);
        let bestIdx = rawPts.length - 1;
        for (let i = startSearch; i < rawPts.length; i++) {
            const d = Math.hypot(rawPts[i].x - startPt.x, rawPts[i].y - startPt.y);
            if (d < minCloseDist) {
                minCloseDist = d;
                bestIdx = i;
            }
        }
        const closeTol = Math.max((isHeld ? 38 : 26) / scale, pathLen * (isHeld ? 0.20 : 0.14));
        if (minCloseDist < closeTol) {
            workingPts = rawPts.slice(0, bestIdx + 1);
        }
    }

    const closeThreshold = Math.max((isHeld ? 40 : 28) / scale, pathLen * (isHeld ? 0.22 : 0.14));
    const minClosedDimScreen = isHeld ? 20 : 76;
    const isClosed = minCloseDist < closeThreshold && screenW >= minClosedDimScreen && screenH >= minClosedDimScreen;

    const resampled = resamplePointsByArcLength(workingPts, 64);

    // 2. OPEN L-AXIS / RIGHT-ANGLE CORNER — ONLY when intentionally HELD (never steals L, V, 7, <, >, √!)
    if (!isClosed) {
        if (!isHeld) return null;
        const openCorners = shortStrawFindCorners(resampled, false);
        if (openCorners.length === 3) {
            const p0 = resampled[openCorners[0]];
            const p1 = resampled[openCorners[1]];
            const p2 = resampled[openCorners[2]];
            const seg1 = Math.hypot(p1.x - p0.x, p1.y - p0.y);
            const seg2 = Math.hypot(p2.x - p1.x, p2.y - p1.y);
            if (seg1 * scale > 22 && seg2 * scale > 22 && (seg1 + seg2) / pathLen > 0.92) {
                const s0 = snapSegmentEndpointAngle(p1, p0, 6);
                const s2 = snapSegmentEndpointAngle(p1, p2, 6);
                return { points: [s0, { x: p1.x, y: p1.y }, s2], label: 'Angle / Axes' };
            }
        }
        return null;
    }

    // Reject skinny handwriting loops on quick lift (like cursive 'e', 'l', '0', '8')
    const aspectRatio = Math.max(w, h) / Math.max(1, Math.min(w, h));
    if (!isHeld && aspectRatio > 2.6) return null;

    // 3. CLOSED SHAPE CLASSIFICATION
    const closedSample = [...resampled, resampled[0]];
    let area2 = 0, perim = 0;
    for (let i = 0; i < closedSample.length - 1; i++) {
        area2 += (closedSample[i].x * closedSample[i + 1].y - closedSample[i + 1].x * closedSample[i].y);
        perim += Math.hypot(closedSample[i + 1].x - closedSample[i].x, closedSample[i + 1].y - closedSample[i].y);
    }
    const polyArea = Math.abs(area2) / 2;
    const bboxArea = Math.max(1, w * h);
    const areaFillRatio = polyArea / bboxArea;
    const circularity = (4 * Math.PI * polyArea) / Math.max(1, perim * perim);

    const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
    let rx = w / 2, ry = h / 2;
    let radialErrSum = 0;
    for (const p of resampled) {
        const normDist = Math.hypot((p.x - cx) / Math.max(1, rx), (p.y - cy) / Math.max(1, ry));
        radialErrSum += Math.abs(normDist - 1);
    }
    const meanRadialErr = radialErrSum / resampled.length;

    const rdpCorners = rdpSimplify(closedSample, diag * 0.065);
    const filteredVerts = [rdpCorners[0]];
    for (let i = 1; i < rdpCorners.length - 1; i++) {
        const prev = filteredVerts[filteredVerts.length - 1];
        const curr = rdpCorners[i];
        const next = rdpCorners[i + 1];
        if (Math.hypot(curr.x - prev.x, curr.y - prev.y) < diag * 0.13) continue;
        const a1 = Math.atan2(curr.y - prev.y, curr.x - prev.x);
        const a2 = Math.atan2(next.y - curr.y, next.x - curr.x);
        let diff = Math.abs(a2 - a1) * (180 / Math.PI);
        if (diff > 180) diff = 360 - diff;
        if (diff > 28) filteredVerts.push({ x: curr.x, y: curr.y });
    }
    if (filteredVerts.length > 2 &&
        Math.hypot(filteredVerts[filteredVerts.length - 1].x - filteredVerts[0].x,
                   filteredVerts[filteredVerts.length - 1].y - filteredVerts[0].y) < diag * 0.15) {
        filteredVerts.pop();
    }

    // A. TRIANGLE
    if (filteredVerts.length === 3 && areaFillRatio > 0.34 && areaFillRatio < 0.64) {
        const tri = filteredVerts.slice(0, 3).map(v => ({ x: v.x, y: v.y }));
        for (let i = 0; i < 3; i++) {
            const pA = tri[i], pB = tri[(i + 1) % 3];
            const deg = Math.abs(Math.atan2(pB.y - pA.y, pB.x - pA.x) * (180 / Math.PI));
            if (deg < 5.5 || deg > 174.5) {
                const avgY = (pA.y + pB.y) / 2;
                pA.y = avgY; pB.y = avgY;
            } else if (Math.abs(deg - 90) < 5.5) {
                const avgX = (pA.x + pB.x) / 2;
                pA.x = avgX; pB.x = avgX;
            }
        }
        return { points: [{ ...tri[0] }, { ...tri[1] }, { ...tri[2] }, { ...tri[0] }], label: 'Triangle' };
    }

    // B. CIRCLE / ELLIPSE (tighter tolerance on quick lift so '0'/'o'/'O' never false-snap)
    const maxCircRadialErr = isHeld ? 0.125 : 0.092;
    const minCircQuotient = isHeld ? 0.78 : 0.84;
    if (meanRadialErr < maxCircRadialErr && circularity > minCircQuotient && filteredVerts.length !== 4) {
        const isCircle = Math.abs(rx - ry) / Math.max(rx, ry) < 0.22;
        if (isCircle) rx = ry = (rx + ry) / 2;
        const circlePts = [];
        for (let i = 0; i <= 64; i++) {
            const a = (i / 64) * Math.PI * 2;
            circlePts.push({ x: cx + rx * Math.cos(a), y: cy + ry * Math.sin(a) });
        }
        return { points: circlePts, label: isCircle ? 'Circle' : 'Ellipse' };
    }

    // C. RECTANGLE / SQUARE / PARALLELOGRAM
    if (filteredVerts.length === 4 && areaFillRatio >= (isHeld ? 0.68 : 0.78)) {
        const v = filteredVerts;
        const edgeAngles = [0, 1, 2, 3].map(i => {
            const next = v[(i + 1) % 4];
            return Math.atan2(next.y - v[i].y, next.x - v[i].x) * (180 / Math.PI);
        });
        const isAxisAligned = edgeAngles.every(ang => {
            const a = Math.abs(ang);
            return a < 12 || a > 168 || Math.abs(a - 90) < 12;
        });
        if (!isAxisAligned && isHeld) {
            const p0 = v[0], p1 = v[1], p2 = v[2];
            const p3 = { x: p0.x + (p2.x - p1.x), y: p0.y + (p2.y - p1.y) };
            return { points: [{ ...p0 }, { ...p1 }, { ...p2 }, p3, { ...p0 }], label: 'Parallelogram' };
        }
        let halfW = w / 2, halfH = h / 2;
        const isSquare = Math.abs(w - h) / Math.max(w, h) < 0.17;
        if (isSquare) halfW = halfH = (halfW + halfH) / 2;
        return {
            points: [
                { x: cx - halfW, y: cy - halfH },
                { x: cx + halfW, y: cy - halfH },
                { x: cx + halfW, y: cy + halfH },
                { x: cx - halfW, y: cy + halfH },
                { x: cx - halfW, y: cy - halfH }
            ],
            label: isSquare ? 'Square' : 'Rectangle'
        };
    }

    return null;
}

function createPresetShapePoints(shapeType, cx, cy) {
    const r = 85 / state.wbScale;
    if (shapeType === 'RECT') {
        return [
            { x: cx - r * 1.2, y: cy - r * 0.85 },
            { x: cx + r * 1.2, y: cy - r * 0.85 },
            { x: cx + r * 1.2, y: cy + r * 0.85 },
            { x: cx - r * 1.2, y: cy + r * 0.85 },
            { x: cx - r * 1.2, y: cy - r * 0.85 }
        ];
    }
    if (shapeType === 'CIRCLE') {
        const pts = [];
        for (let i = 0; i <= 64; i++) {
            const a = (i / 64) * Math.PI * 2;
            pts.push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) });
        }
        return pts;
    }
    if (shapeType === 'TRIANGLE') {
        return [
            { x: cx, y: cy - r },
            { x: cx + r * 0.95, y: cy + r * 0.8 },
            { x: cx - r * 0.95, y: cy + r * 0.8 },
            { x: cx, y: cy - r }
        ];
    }
    if (shapeType === 'RIGHT_TRIANGLE') {
        return [
            { x: cx - r, y: cy - r },
            { x: cx - r, y: cy + r },
            { x: cx + r * 1.1, y: cy + r },
            { x: cx - r, y: cy - r }
        ];
    }
    if (shapeType === 'LINE') {
        return [
            { x: cx - r * 1.3, y: cy },
            { x: cx + r * 1.3, y: cy }
        ];
    }
    if (shapeType === 'AXES') {
        return [
            { x: cx - r * 1.3, y: cy },
            { x: cx + r * 1.3, y: cy },
            { x: cx, y: cy },
            { x: cx, y: cy - r * 1.3 },
            { x: cx, y: cy + r * 1.3 }
        ];
    }
    return null;
}

function drawBoardItemsToContext(ctx, items) {
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const item of items) {
        if (item.type === 'IMAGE' && item.imgEl) {
            ctx.save();
            const cx = item.x + item.w / 2;
            const cy = item.y + item.h / 2;
            const rotRad = ((Number(item.rotation) || 0) * Math.PI) / 180;
            ctx.translate(cx, cy);
            if (rotRad !== 0) ctx.rotate(rotRad);
            ctx.shadowColor = 'rgba(15, 23, 42, 0.1)';
            ctx.shadowBlur = 14 / state.wbScale;
            ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
            ctx.lineWidth = 1.2 / state.wbScale;
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(-item.w / 2, -item.h / 2, item.w, item.h);
            ctx.strokeRect(-item.w / 2, -item.h / 2, item.w, item.h);
            ctx.drawImage(item.imgEl, -item.w / 2, -item.h / 2, item.w, item.h);
            ctx.restore();
        } else if (item.type === 'STROKE' && item.points && item.points.length > 0) {
            ctx.save();
            ctx.beginPath();
            if (item.highlighter) {
                ctx.globalAlpha = 0.34;
                ctx.globalCompositeOperation = 'multiply';
                ctx.strokeStyle = item.color || '#facc15';
            } else {
                ctx.strokeStyle = item.color === '#f8fafc' ? '#0f172a' : item.color;
            }
            ctx.lineWidth = item.width;
            ctx.moveTo(item.points[0].x, item.points[0].y);
            for (let i = 1; i < item.points.length; i++) {
                ctx.lineTo(item.points[i].x, item.points[i].y);
            }
            ctx.stroke();
            ctx.restore();
        }
    }
}

let activeOverlayRect = null;
let laserAnimId = null;

function stepLaserFade() {
    const now = performance.now();
    state.laserPoints = state.laserPoints.filter(p => now - p.t < 550);
    renderWhiteboardCanvas();
    if (state.laserPoints.length > 0) {
        laserAnimId = requestAnimationFrame(stepLaserFade);
    } else {
        laserAnimId = null;
    }
}

function renderWhiteboardCanvas() {
    const wrap = document.getElementById('padCanvasWrap');
    const canvas = document.getElementById('stylusCanvas');
    if (!wrap || !canvas) return;

    canvas.style.filter = state.wbDarkCanvas ? 'invert(0.92) hue-rotate(180deg)' : 'none';
    wrap.style.backgroundColor = state.wbDarkCanvas ? '#11131a' : '#ffffff';

    const dpr = window.devicePixelRatio || 1;
    const cw = wrap.clientWidth || 800;
    const ch = wrap.clientHeight || 600;
    if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) {
        canvas.width = Math.round(cw * dpr);
        canvas.height = Math.round(ch * dpr);
    }

    const ctx = canvas.getContext('2d');
    ctx.save();
    ctx.scale(dpr, dpr);

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, cw, ch);

    const baseStep = 34;
    const screenStep = baseStep * state.wbScale;
    if (screenStep >= 11 && state.wbGridMode !== 'BLANK') {
        const offsetX = ((state.wbPanX % screenStep) + screenStep) % screenStep;
        const offsetY = ((state.wbPanY % screenStep) + screenStep) % screenStep;
        if (state.wbGridMode === 'DOTS') {
            ctx.fillStyle = 'rgba(15, 23, 42, 0.14)';
            const dotR = Math.max(0.9, Math.min(1.8, 1.15 * state.wbScale));
            for (let x = offsetX; x < cw; x += screenStep) {
                for (let y = offsetY; y < ch; y += screenStep) {
                    ctx.beginPath();
                    ctx.arc(x, y, dotR, 0, Math.PI * 2);
                    ctx.fill();
                }
            }
        } else if (state.wbGridMode === 'GRID') {
            ctx.strokeStyle = 'rgba(15, 23, 42, 0.075)';
            ctx.lineWidth = 1;
            ctx.beginPath();
            for (let x = offsetX; x < cw; x += screenStep) {
                ctx.moveTo(x, 0);
                ctx.lineTo(x, ch);
            }
            for (let y = offsetY; y < ch; y += screenStep) {
                ctx.moveTo(0, y);
                ctx.lineTo(cw, y);
            }
            ctx.stroke();
        }
    }

    ctx.translate(state.wbPanX, state.wbPanY);
    ctx.scale(state.wbScale, state.wbScale);

    const board = getActiveBoard();
    drawBoardItemsToContext(ctx, board.items);

    if (state.laserPoints.length > 1) {
        const now = performance.now();
        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        for (let i = 1; i < state.laserPoints.length; i++) {
            const p0 = state.laserPoints[i - 1], p1 = state.laserPoints[i];
            const age = (now - p1.t) / 550;
            const alpha = Math.max(0, 1 - age);
            ctx.beginPath();
            ctx.strokeStyle = `rgba(244, 63, 94, ${alpha.toFixed(2)})`;
            ctx.lineWidth = (5.5 * (1 - age * 0.5)) / state.wbScale;
            ctx.moveTo(p0.x, p0.y);
            ctx.lineTo(p1.x, p1.y);
            ctx.stroke();
        }
        ctx.restore();
    }

    const selBounds = getCombinedSelectedBounds();
    if (selBounds && !state.wbIsLoading) {
        const bw = selBounds.maxX - selBounds.minX;
        const bh = selBounds.maxY - selBounds.minY;
        const handleSize = 9 / state.wbScale;
        const rotStalkLen = 26 / state.wbScale;
        const topMidX = (selBounds.minX + selBounds.maxX) / 2;
        const rotHandleY = selBounds.minY - rotStalkLen;

        ctx.save();
        ctx.strokeStyle = '#2563eb';
        ctx.lineWidth = 1.8 / state.wbScale;
        ctx.setLineDash([6 / state.wbScale, 4 / state.wbScale]);
        ctx.strokeRect(selBounds.minX, selBounds.minY, bw, bh);
        ctx.setLineDash([]);

        ctx.beginPath();
        ctx.moveTo(topMidX, selBounds.minY);
        ctx.lineTo(topMidX, rotHandleY);
        ctx.stroke();

        ctx.fillStyle = '#dbeafe';
        ctx.strokeStyle = '#2563eb';
        ctx.lineWidth = 2 / state.wbScale;
        ctx.beginPath();
        ctx.arc(topMidX, rotHandleY, handleSize * 0.78, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        const corners = [
            { x: selBounds.minX, y: selBounds.minY },
            { x: selBounds.maxX, y: selBounds.minY },
            { x: selBounds.maxX, y: selBounds.maxY },
            { x: selBounds.minX, y: selBounds.maxY }
        ];
        ctx.fillStyle = '#ffffff';
        for (const c of corners) {
            ctx.beginPath();
            ctx.arc(c.x, c.y, handleSize * 0.65, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
        }
        ctx.restore();
    }

    if (activeOverlayRect) {
        const rw = activeOverlayRect.maxX - activeOverlayRect.minX;
        const rh = activeOverlayRect.maxY - activeOverlayRect.minY;
        ctx.save();
        const isCrop = activeOverlayRect.mode === 'CROP_DUP';
        ctx.fillStyle = isCrop ? 'rgba(16, 185, 129, 0.12)' : 'rgba(37, 99, 235, 0.08)';
        ctx.strokeStyle = isCrop ? '#059669' : '#2563eb';
        ctx.lineWidth = 2 / state.wbScale;
        ctx.setLineDash([5 / state.wbScale, 4 / state.wbScale]);
        ctx.fillRect(activeOverlayRect.minX, activeOverlayRect.minY, rw, rh);
        ctx.strokeRect(activeOverlayRect.minX, activeOverlayRect.minY, rw, rh);
        ctx.restore();
    }

    ctx.restore();

    const zoomBadge = document.getElementById('wbZoomBadge');
    if (zoomBadge) zoomBadge.textContent = `${Math.round(state.wbScale * 100)}%`;
    updateSelectionHudVisibility();
    updateWhiteboardUndoRedoUI();
}

let isSpacePressedGlobal = false;

function initStylusCanvas() {
    const wrap = document.getElementById('padCanvasWrap');
    const canvas = document.getElementById('stylusCanvas');
    if (!wrap || !canvas) return;

    renderWhiteboardCanvas();
    if (canvas._listenersBound) return;
    canvas._listenersBound = true;

    const activePointers = new Map();
    let currentStroke = null;
    let strokeHoldTimer = null;
    let strokeHoldAnchor = null;
    let strokeLastMoveTime = 0;
    let strokeSnappedLive = false;
    let lastPanMid = null;
    let lastPinchDist = null;
    let dragAction = null;

    const screenToWorld = (sx, sy) => ({
        x: (sx - state.wbPanX) / state.wbScale,
        y: (sy - state.wbPanY) / state.wbScale
    });

    const distToSegment = (p, v, wPt) => {
        const l2 = (wPt.x - v.x) ** 2 + (wPt.y - v.y) ** 2;
        if (l2 === 0) return Math.hypot(p.x - v.x, p.y - v.y);
        const t = Math.max(0, Math.min(1, ((p.x - v.x) * (wPt.x - v.x) + (p.y - v.y) * (wPt.y - v.y)) / l2));
        return Math.hypot(p.x - (v.x + t * (wPt.x - v.x)), p.y - (v.y + t * (wPt.y - v.y)));
    };

    const hitTestCornerOrRotateHandle = (wx, wy, bounds) => {
        if (!bounds) return null;
        const tol = 15 / state.wbScale;
        const topMidX = (bounds.minX + bounds.maxX) / 2;
        const rotHandleY = bounds.minY - (26 / state.wbScale);
        if (Math.hypot(wx - topMidX, wy - rotHandleY) <= tol * 1.15) return 'ROTATE';

        const handles = {
            NW: { x: bounds.minX, y: bounds.minY },
            NE: { x: bounds.maxX, y: bounds.minY },
            SE: { x: bounds.maxX, y: bounds.maxY },
            SW: { x: bounds.minX, y: bounds.maxY }
        };
        for (const [k, pt] of Object.entries(handles)) {
            if (Math.hypot(wx - pt.x, wy - pt.y) <= tol) return k;
        }
        return null;
    };

    const hitTestWhiteboardItem = (wx, wy) => {
        const board = getActiveBoard();
        const hitTol = 12 / state.wbScale;

        for (let i = board.items.length - 1; i >= 0; i--) {
            const it = board.items[i];
            if (it.type === 'STROKE') {
                const pts = it.points || [];
                for (let j = 0; j < pts.length; j++) {
                    if (j > 0 && distToSegment({ x: wx, y: wy }, pts[j - 1], pts[j]) <= hitTol + it.width / 2) {
                        return it;
                    } else if (Math.hypot(wx - pts[j].x, wy - pts[j].y) <= hitTol) {
                        return it;
                    }
                }
                const b = getItemBounds(it);
                if (pts.length >= 4 && wx >= b.minX && wx <= b.maxX && wy >= b.minY && wy <= b.maxY) {
                    return it;
                }
            } else if (it.type === 'IMAGE') {
                const icx = it.x + it.w / 2, icy = it.y + it.h / 2;
                const localPt = rotatePointAround(wx, wy, icx, icy, -(Number(it.rotation) || 0));
                if (localPt.x >= it.x && localPt.x <= it.x + it.w && localPt.y >= it.y && localPt.y <= it.y + it.h) {
                    return it;
                }
            }
        }
        return null;
    };

    const eraseStrokesNearWorldPt = (wx, wy) => {
        const board = getActiveBoard();
        const hitRadius = 15 / state.wbScale;
        const hitStroke = board.items.find(it => {
            if (it.type !== 'STROKE') return false;
            return it.points.some((p, idx) => {
                if (idx > 0) return distToSegment({ x: wx, y: wy }, it.points[idx - 1], p) <= hitRadius;
                return Math.hypot(p.x - wx, p.y - wy) <= hitRadius;
            });
        });
        if (hitStroke) {
            pushBoardUndoState();
            board.items = board.items.filter(it => it.id !== hitStroke.id);
            state.wbSelectedIds = [];
            renderWhiteboardCanvas();
            syncActiveBoardToQuestionGist();
        }
    };

    canvas.onpointerdown = (e) => {
        closeCustomDropdown();
        e.preventDefault();
        canvas.setPointerCapture(e.pointerId);
        const r = canvas.getBoundingClientRect();
        const sx = e.clientX - r.left, sy = e.clientY - r.top;
        activePointers.set(e.pointerId, { x: sx, y: sy, pointerType: e.pointerType });

        if (activePointers.size === 2) {
            currentStroke = null;
            dragAction = null;
            activeOverlayRect = null;
            const pts = Array.from(activePointers.values());
            lastPanMid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
            lastPinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
            return;
        }

        const isRejectedTouch = state.wbStylusOnly && e.pointerType === 'touch';
        if (state.wbIsLoading || state.wbTool === 'PAN' || isSpacePressedGlobal || e.button === 1 || isRejectedTouch) {
            lastPanMid = { x: sx, y: sy };
            return;
        }

        const wPt = screenToWorld(sx, sy);

        if (state.wbTool === 'LASER') {
            state.laserPoints.push({ x: wPt.x, y: wPt.y, t: performance.now() });
            if (!laserAnimId) laserAnimId = requestAnimationFrame(stepLaserFade);
            return;
        }

        if (state.wbTool === 'CROP_DUP') {
            state.wbSelectedIds = [];
            dragAction = { mode: 'CROP_DUP', startWorld: wPt };
            activeOverlayRect = { minX: wPt.x, minY: wPt.y, maxX: wPt.x, maxY: wPt.y, mode: 'CROP_DUP' };
            renderWhiteboardCanvas();
            return;
        }

        if (state.wbTool === 'SELECT') {
            const board = getActiveBoard();
            const currBounds = getCombinedSelectedBounds();
            const handle = hitTestCornerOrRotateHandle(wPt.x, wPt.y, currBounds);

            if (handle === 'ROTATE' && state.wbSelectedIds.length > 0) {
                pushBoardUndoState();
                const pivotX = (currBounds.minX + currBounds.maxX) / 2;
                const pivotY = (currBounds.minY + currBounds.maxY) / 2;
                const startAngleDeg = Math.atan2(wPt.y - pivotY, wPt.x - pivotX) * (180 / Math.PI);
                dragAction = {
                    mode: 'ROTATE',
                    pivotX,
                    pivotY,
                    startAngleDeg,
                    origItems: cloneBoardItems(board.items.filter(it => state.wbSelectedIds.includes(it.id)))
                };
                return;
            }

            if (handle && state.wbSelectedIds.length > 0) {
                pushBoardUndoState();
                dragAction = {
                    mode: 'RESIZE',
                    handle,
                    origBounds: { ...currBounds },
                    origItems: cloneBoardItems(board.items.filter(it => state.wbSelectedIds.includes(it.id)))
                };
                return;
            }

            const clickedInsideExistingSelection = currBounds &&
                wPt.x >= currBounds.minX && wPt.x <= currBounds.maxX &&
                wPt.y >= currBounds.minY && wPt.y <= currBounds.maxY &&
                state.wbSelectedIds.length > 1;

            if (!clickedInsideExistingSelection) {
                const hit = hitTestWhiteboardItem(wPt.x, wPt.y);
                if (hit) {
                    if (e.shiftKey) {
                        const exists = state.wbSelectedIds.includes(hit.id);
                        const rawIds = exists
                            ? state.wbSelectedIds.filter(id => id !== hit.id)
                            : [...state.wbSelectedIds, hit.id];
                        state.wbSelectedIds = expandSelectionWithGroups(rawIds);
                    } else if (!state.wbSelectedIds.includes(hit.id)) {
                        state.wbSelectedIds = expandSelectionWithGroups([hit.id]);
                    }
                } else {
                    state.wbSelectedIds = [];
                    dragAction = { mode: 'MARQUEE', startWorld: wPt };
                    activeOverlayRect = { minX: wPt.x, minY: wPt.y, maxX: wPt.x, maxY: wPt.y, mode: 'MARQUEE' };
                    renderWhiteboardCanvas();
                    return;
                }
            }

            renderWhiteboardCanvas();
            if (state.wbSelectedIds.length > 0) {
                pushBoardUndoState();
                const newBounds = getCombinedSelectedBounds();
                dragAction = {
                    mode: 'MOVE',
                    startWorld: wPt,
                    origBounds: { ...newBounds },
                    origItems: cloneBoardItems(board.items.filter(it => state.wbSelectedIds.includes(it.id)))
                };
            }
            return;
        }

        state.wbSelectedIds = [];

        if (state.wbTool === 'ERASER') {
            eraseStrokesNearWorldPt(wPt.x, wPt.y);
            return;
        }

        pushBoardUndoState();
        const board = getActiveBoard();
        clearTimeout(strokeHoldTimer);
        strokeHoldTimer = null;
        strokeHoldAnchor = { x: sx, y: sy };
        strokeLastMoveTime = performance.now();
        strokeSnappedLive = false;
        const isHighlighter = state.wbTool === 'HIGHLIGHTER';
        currentStroke = {
            id: generateUniqueId(),
            type: 'STROKE',
            highlighter: isHighlighter,
            groupId: null,
            color: isHighlighter ? state.highlighterColor : state.inkColor,
            width: isHighlighter ? 20 : state.strokeWidth,
            rotation: 0,
            points: [wPt]
        };
        board.items.push(currentStroke);
        renderWhiteboardCanvas();
    };

    canvas.onpointermove = (e) => {
        if (!activePointers.has(e.pointerId)) return;
        e.preventDefault();
        const r = canvas.getBoundingClientRect();
        const sx = e.clientX - r.left, sy = e.clientY - r.top;
        activePointers.set(e.pointerId, { x: sx, y: sy, pointerType: e.pointerType });

        if (activePointers.size === 2) {
            const pts = Array.from(activePointers.values());
            const mid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
            const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);

            if (lastPanMid && lastPinchDist > 10) {
                const zoomFactor = dist / lastPinchDist;
                const newScale = Math.max(0.2, Math.min(5.0, state.wbScale * zoomFactor));
                const worldMid = screenToWorld(lastPanMid.x, lastPanMid.y);
                state.wbScale = newScale;
                state.wbPanX = mid.x - worldMid.x * state.wbScale;
                state.wbPanY = mid.y - worldMid.y * state.wbScale;
            }
            lastPanMid = mid;
            lastPinchDist = dist;
            renderWhiteboardCanvas();
            return;
        }

        const isRejectedTouch = state.wbStylusOnly && e.pointerType === 'touch';
        if (state.wbIsLoading || state.wbTool === 'PAN' || isSpacePressedGlobal || (e.buttons & 4) || isRejectedTouch) {
            if (lastPanMid) {
                state.wbPanX += sx - lastPanMid.x;
                state.wbPanY += sy - lastPanMid.y;
                renderWhiteboardCanvas();
            }
            lastPanMid = { x: sx, y: sy };
            return;
        }

        const wPt = screenToWorld(sx, sy);

        if (state.wbTool === 'LASER') {
            state.laserPoints.push({ x: wPt.x, y: wPt.y, t: performance.now() });
            if (!laserAnimId) laserAnimId = requestAnimationFrame(stepLaserFade);
            return;
        }

        if (dragAction && (dragAction.mode === 'MARQUEE' || dragAction.mode === 'CROP_DUP')) {
            activeOverlayRect = {
                minX: Math.min(dragAction.startWorld.x, wPt.x),
                minY: Math.min(dragAction.startWorld.y, wPt.y),
                maxX: Math.max(dragAction.startWorld.x, wPt.x),
                maxY: Math.max(dragAction.startWorld.y, wPt.y),
                mode: dragAction.mode
            };
            renderWhiteboardCanvas();
            return;
        }

        if (state.wbTool === 'SELECT' && dragAction && state.wbSelectedIds.length > 0) {
            const board = getActiveBoard();

            if (dragAction.mode === 'ROTATE') {
                const currAngleDeg = Math.atan2(wPt.y - dragAction.pivotY, wPt.x - dragAction.pivotX) * (180 / Math.PI);
                let deltaDeg = currAngleDeg - dragAction.startAngleDeg;
                if (e.shiftKey) deltaDeg = Math.round(deltaDeg / 15) * 15;

                for (const orig of dragAction.origItems) {
                    const live = board.items.find(it => it.id === orig.id);
                    if (!live) continue;
                    if (live.type === 'IMAGE') {
                        const icx = orig.x + orig.w / 2;
                        const icy = orig.y + orig.h / 2;
                        const rotC = rotatePointAround(icx, icy, dragAction.pivotX, dragAction.pivotY, deltaDeg);
                        live.x = rotC.x - orig.w / 2;
                        live.y = rotC.y - orig.h / 2;
                        live.rotation = ((Number(orig.rotation) || 0) + deltaDeg) % 360;
                    } else if (live.type === 'STROKE') {
                        live.points = orig.points.map(p => rotatePointAround(p.x, p.y, dragAction.pivotX, dragAction.pivotY, deltaDeg));
                        live.rotation = ((Number(orig.rotation) || 0) + deltaDeg) % 360;
                    }
                }
                renderWhiteboardCanvas();
                return;
            }

            if (dragAction.mode === 'MOVE') {
                const dx = wPt.x - dragAction.startWorld.x;
                const dy = wPt.y - dragAction.startWorld.y;
                for (const orig of dragAction.origItems) {
                    const live = board.items.find(it => it.id === orig.id);
                    if (!live) continue;
                    if (live.type === 'IMAGE') {
                        live.x = orig.x + dx;
                        live.y = orig.y + dy;
                    } else if (live.type === 'STROKE') {
                        live.points = orig.points.map(p => ({ x: p.x + dx, y: p.y + dy }));
                    }
                }
                renderWhiteboardCanvas();
                return;
            }

            if (dragAction.mode === 'RESIZE') {
                const ob = dragAction.origBounds;
                const oldW = Math.max(1, ob.maxX - ob.minX);
                const oldH = Math.max(1, ob.maxY - ob.minY);

                let newMinX = ob.minX, newMinY = ob.minY, newMaxX = ob.maxX, newMaxY = ob.maxY;
                if (dragAction.handle.includes('W')) newMinX = Math.min(wPt.x, ob.maxX - 24);
                if (dragAction.handle.includes('E')) newMaxX = Math.max(wPt.x, ob.minX + 24);
                if (dragAction.handle.includes('N')) newMinY = Math.min(wPt.y, ob.maxY - 24);
                if (dragAction.handle.includes('S')) newMaxY = Math.max(wPt.y, ob.minY + 24);

                let newW = Math.max(24, newMaxX - newMinX);
                let newH = Math.max(24, newMaxY - newMinY);

                const hasAnyImage = dragAction.origItems.some(it => it.type === 'IMAGE');
                if (hasAnyImage) {
                    const scaleX = newW / oldW;
                    const scaleY = newH / oldH;
                    const lockedScale = Math.max(24 / Math.min(oldW, oldH), (scaleX + scaleY) / 2);
                    newW = oldW * lockedScale;
                    newH = oldH * lockedScale;

                    if (dragAction.handle.includes('W')) newMinX = ob.maxX - newW;
                    else newMaxX = ob.minX + newW;

                    if (dragAction.handle.includes('N')) newMinY = ob.maxY - newH;
                    else newMaxY = ob.minY + newH;
                }

                for (const orig of dragAction.origItems) {
                    const live = board.items.find(it => it.id === orig.id);
                    if (!live) continue;
                    if (live.type === 'IMAGE') {
                        live.x = newMinX + ((orig.x - ob.minX) / oldW) * newW;
                        live.y = newMinY + ((orig.y - ob.minY) / oldH) * newH;
                        live.w = (orig.w / oldW) * newW;
                        live.h = (orig.h / oldH) * newH;
                    } else if (live.type === 'STROKE') {
                        live.points = orig.points.map(p => ({
                            x: newMinX + ((p.x - ob.minX) / oldW) * newW,
                            y: newMinY + ((p.y - ob.minY) / oldH) * newH
                        }));
                    }
                }
                renderWhiteboardCanvas();
                return;
            }
        }

        if (state.wbTool === 'ERASER') {
            eraseStrokesNearWorldPt(wPt.x, wPt.y);
            return;
        }

        if (currentStroke) {
            if (strokeSnappedLive) {
                // Once snapped live on hold, keep crisp shape intact while pointer rests
                return;
            }
            currentStroke.points.push(wPt);
            const movedPx = strokeHoldAnchor ? Math.hypot(sx - strokeHoldAnchor.x, sy - strokeHoldAnchor.y) : 99;
            if (movedPx > 7) {
                strokeHoldAnchor = { x: sx, y: sy };
                strokeLastMoveTime = performance.now();
                clearTimeout(strokeHoldTimer);
                if (state.wbAutoShape && !currentStroke.highlighter && currentStroke.points.length >= 10) {
                    const targetStroke = currentStroke;
                    strokeHoldTimer = setTimeout(() => {
                        if (currentStroke !== targetStroke || strokeSnappedLive || !state.wbAutoShape) return;
                        const snapped = recognizeAndConvertStrokeToShape(currentStroke.points, { isHeld: true });
                        if (snapped && snapped.points) {
                            currentStroke.points = snapped.points;
                            strokeSnappedLive = true;
                            renderWhiteboardCanvas();
                            showWhiteboardShapeSnapFeedback(`${snapped.label} snapped`);
                        }
                    }, 320);
                }
            }
            renderWhiteboardCanvas();
        }
    };

    const stopPointer = (e) => {
        activePointers.delete(e.pointerId);
        try { canvas.releasePointerCapture(e.pointerId); } catch (_) {}

        if (activePointers.size < 2) {
            lastPinchDist = null;
            lastPanMid = null;
        }

        if (dragAction && dragAction.mode === 'MARQUEE' && activeOverlayRect) {
            const box = activeOverlayRect;
            activeOverlayRect = null;
            dragAction = null;
            const board = getActiveBoard();
            const hitIds = [];
            for (const it of board.items) {
                if (it.isOriginalQ) continue;
                const b = getItemBounds(it);
                if (b && b.maxX >= box.minX && b.minX <= box.maxX && b.maxY >= box.minY && b.minY <= box.maxY) {
                    hitIds.push(it.id);
                }
            }
            state.wbSelectedIds = expandSelectionWithGroups(hitIds);
            renderWhiteboardCanvas();
            return;
        }

        if (dragAction && dragAction.mode === 'CROP_DUP' && activeOverlayRect) {
            const box = activeOverlayRect;
            activeOverlayRect = null;
            dragAction = null;
            const cw = box.maxX - box.minX, ch = box.maxY - box.minY;
            if (cw > 18 && ch > 18) {
                const board = getActiveBoard();
                const offScale = 2;
                const offCanvas = document.createElement('canvas');
                offCanvas.width = Math.round(cw * offScale);
                offCanvas.height = Math.round(ch * offScale);
                const oCtx = offCanvas.getContext('2d');
                oCtx.fillStyle = '#ffffff';
                oCtx.fillRect(0, 0, offCanvas.width, offCanvas.height);
                oCtx.scale(offScale, offScale);
                oCtx.translate(-box.minX, -box.minY);
                drawBoardItemsToContext(oCtx, board.items);

                const dataUrl = offCanvas.toDataURL('image/png');
                const croppedImg = new Image();
                croppedImg.onload = () => {
                    pushBoardUndoState();
                    const newItem = {
                        id: generateUniqueId(),
                        type: 'IMAGE',
                        isOriginalQ: false,
                        groupId: null,
                        x: box.minX + 28,
                        y: box.minY + 28,
                        w: cw,
                        h: ch,
                        rotation: 0,
                        src: dataUrl,
                        imgEl: croppedImg
                    };
                    board.items.push(newItem);
                    state.wbSelectedIds = [newItem.id];
                    window.app.setWhiteboardTool('SELECT');
                    syncActiveBoardToQuestionGist();
                    toast('Cropped & duplicated region! Drag to move or resize.', 'success');
                };
                croppedImg.src = dataUrl;
            } else {
                renderWhiteboardCanvas();
            }
            return;
        }

        if (dragAction && (dragAction.mode === 'MOVE' || dragAction.mode === 'RESIZE' || dragAction.mode === 'ROTATE')) {
            dragAction = null;
            syncActiveBoardToQuestionGist();
            return;
        }

        dragAction = null;

        clearTimeout(strokeHoldTimer);
        strokeHoldTimer = null;
        if (currentStroke) {
            if (!strokeSnappedLive && !currentStroke.highlighter) {
                const holdDuration = performance.now() - strokeLastMoveTime;
                const snapped = recognizeAndConvertStrokeToShape(currentStroke.points, { isHeld: holdDuration >= 280 });
                if (snapped && snapped.points) {
                    currentStroke.points = snapped.points;
                    showWhiteboardShapeSnapFeedback(`${snapped.label} snapped`);
                }
            }
            currentStroke = null;
            strokeSnappedLive = false;
            strokeHoldAnchor = null;
            renderWhiteboardCanvas();
            syncActiveBoardToQuestionGist();
        }
    };

    canvas.onpointerup = stopPointer;
    canvas.onpointercancel = stopPointer;

    canvas.onwheel = (e) => {
        e.preventDefault();
        const r = canvas.getBoundingClientRect();
        const sx = e.clientX - r.left, sy = e.clientY - r.top;
        const worldBefore = screenToWorld(sx, sy);
        const factor = e.deltaY < 0 ? 1.12 : 0.89;
        state.wbScale = Math.max(0.2, Math.min(5.0, state.wbScale * factor));
        state.wbPanX = sx - worldBefore.x * state.wbScale;
        state.wbPanY = sy - worldBefore.y * state.wbScale;
        renderWhiteboardCanvas();
    };
}

// ===================================================================
// UI ANIMATION HELPERS: DIALOGS, SLIDING PILLS & 3-FINGER WB SWIPE
// ===================================================================
function animateModalOpen(modalId, urlOverride = null) {
    const el = document.getElementById(modalId);
    if (!el) return;
    BackNav.push(`modal:${modalId}`, getModalBackCloseHandler(modalId), urlOverride);
    if (el._closeTimer) {
        clearTimeout(el._closeTimer);
        el._closeTimer = null;
    }
    if (el._openTimer) {
        clearTimeout(el._openTimer);
        el._openTimer = null;
    }
    el.classList.remove('hidden', 'modal-anim-out');
    el.classList.add('modal-anim-in');
    el._openTimer = setTimeout(() => {
        el.classList.remove('modal-anim-in');
        el._openTimer = null;
    }, 250);
    requestAnimationFrame(() => updateAllSegmentedGliders());
}


function animateModalClose(modalId, onAfterClose = null) {
    if (modalId === 'settingsModal') BackNav.pop('settingsSubpage');
    BackNav.pop(`modal:${modalId}`);
    const el = document.getElementById(modalId);
    if (!el || el.classList.contains('hidden')) {
        return;
    }
    el.classList.remove('modal-anim-in');
    el.classList.add('modal-anim-out');
    if (el._closeTimer) clearTimeout(el._closeTimer);
    el._closeTimer = setTimeout(() => {
        el.classList.add('hidden');
        el.classList.remove('modal-anim-out');
        el._closeTimer = null;
        if (onAfterClose) onAfterClose();
    }, 195);
}

// Updates the sliding pill glider on every .m3-segmented-group (All/Unsolved/Solved/Starred, Dark/Light, Split/Trim)
function updateSegmentedGlider(groupEl) {
    if (!groupEl) return;
    const activeBtn = groupEl.querySelector('.m3-seg-btn.active');
    if (!activeBtn) return;

    let glider = groupEl.querySelector('.m3-seg-glider');
    if (!glider) {
        glider = document.createElement('span');
        glider.className = 'm3-seg-glider';
        groupEl.prepend(glider);
        groupEl.classList.add('has-glider');
    }

    if (activeBtn.offsetWidth > 0) {
        glider.style.width = `${activeBtn.offsetWidth}px`;
        glider.style.transform = `translate3d(${activeBtn.offsetLeft}px, 0, 0)`;
    }
}

function updateAllSegmentedGliders() {
    document.querySelectorAll('.m3-segmented-group').forEach(updateSegmentedGlider);
}

// 3-Finger Horizontal Swipe Gesture ONLY inside the Whiteboard (Respects locked filter context)
function initWhiteboardThreeFingerSwipe() {
    const wbModal = document.getElementById('scratchpadModal');
    if (!wbModal || wbModal._has3FingerSwipe) return;
    wbModal._has3FingerSwipe = true;

    let tracking3F = false;
    let startAvgX = 0;
    let startAvgY = 0;
    let lastTriggeredAt = 0;

    wbModal.addEventListener('touchstart', (e) => {
        if (e.touches.length === 3) {
            tracking3F = true;
            startAvgX = (e.touches[0].clientX + e.touches[1].clientX + e.touches[2].clientX) / 3;
            startAvgY = (e.touches[0].clientY + e.touches[1].clientY + e.touches[2].clientY) / 3;
        } else if (e.touches.length > 3) {
            tracking3F = false;
        }
    }, { passive: true });

    wbModal.addEventListener('touchmove', (e) => {
        if (!tracking3F || e.touches.length !== 3) return;
        const now = performance.now();
        if (now - lastTriggeredAt < 420) return;

        const currAvgX = (e.touches[0].clientX + e.touches[1].clientX + e.touches[2].clientX) / 3;
        const currAvgY = (e.touches[0].clientY + e.touches[1].clientY + e.touches[2].clientY) / 3;
        const dx = currAvgX - startAvgX;
        const dy = currAvgY - startAvgY;

        if (Math.abs(dx) > 68 && Math.abs(dx) > Math.abs(dy) * 1.35) {
            tracking3F = false;
            lastTriggeredAt = now;
            if (dx < 0) {
                // 3-Finger Swipe Left -> Next Question in Locked Filter Context
                window.app.navigatePadQuestion(1);
            } else {
                // 3-Finger Swipe Right -> Previous Question in Locked Filter Context
                window.app.navigatePadQuestion(-1);
            }
        }
    }, { passive: true });

    wbModal.addEventListener('touchend', (e) => {
        if (e.touches.length < 3) tracking3F = false;
    }, { passive: true });
}

        // ===================================================================
// UNIFIED WORKSPACE PLANE & GITHUB PORTAL REVEAL ORCHESTRATOR
// ===================================================================
const STATUS_ORDER_INDEX = { 'ALL': 0, 'UNSOLVED': 1, 'SOLVED': 2, 'STARRED': 3 };
let feedPlaneAnimTimer = null;
function triggerWorkspacePlaneTransition(mode = 'ELEVATE') {
    const container = document.getElementById('mainFeedContainer');
    const plane = container?.firstElementChild;
    if (!container || !plane) return;

    container.scrollTop = 0;
    plane.classList.remove('m3-plane-glide-right', 'm3-plane-glide-left', 'm3-plane-elevate', 'm3-feed-portal-reveal');
    void plane.offsetWidth;

    const cls = mode === 'RIGHT'
        ? 'm3-plane-glide-right'
        : mode === 'LEFT'
        ? 'm3-plane-glide-left'
        : mode === 'PORTAL'
        ? 'm3-feed-portal-reveal'
        : 'm3-plane-elevate';

    plane.classList.add(cls);
    clearTimeout(feedPlaneAnimTimer);
    feedPlaneAnimTimer = setTimeout(() => {
        plane.classList.remove(cls);
    }, 720);
}
async function runSynchronizedCloudPortalReveal() {
    const container = document.getElementById('mainFeedContainer');
    const oldLoadingDialog = container?.querySelector('.m3-dialog');

    let floatingOverlay = null;
    if (oldLoadingDialog && state.questions.length > 0) {
        const rect = oldLoadingDialog.getBoundingClientRect();
        floatingOverlay = oldLoadingDialog.cloneNode(true);
        floatingOverlay.style.position = 'fixed';
        floatingOverlay.style.top = `${rect.top}px`;
        floatingOverlay.style.left = `${rect.left}px`;
        floatingOverlay.style.width = `${rect.width}px`;
        floatingOverlay.style.height = `${rect.height}px`;
        floatingOverlay.style.margin = '0';
        floatingOverlay.style.zIndex = '45';
        floatingOverlay.style.overflow = 'visible';
        document.body.appendChild(floatingOverlay);
    }

    // 1. Build the question DOM underneath the still-visible loading overlay
    state.isSyncingCloud = false;
    sortAndRefreshQuestions(true);
    clearTimeout(aspectUpdateTimer);
    refreshCountsAndDrawerOnly();
    renderFeed();

    if (!floatingOverlay) return;

    const plane = container?.firstElementChild;
    if (plane) plane.style.opacity = '0';

    // 2. Force-decode the top 8 visible question images into GPU textures BEFORE starting the animation
    const visibleImgs = Array.from(container.querySelectorAll('img.question-slice-img')).slice(0, 8);
    await Promise.allSettled(
        visibleImgs.map(img => (typeof img.decode === 'function' ? img.decode() : Promise.resolve()))
    );

    // 3. Now that all visible question bitmaps are decoded in GPU memory, fire Star Burst + Portal Reveal on the exact same frame!
    requestAnimationFrame(() => {
        if (plane) {
            plane.style.opacity = '';
            triggerWorkspacePlaneTransition('PORTAL');
        }
        const starBox = floatingOverlay.querySelector('.m3-cookie-12');
        if (starBox) starBox.classList.add('m3-portal-star-burst');
        floatingOverlay.classList.add('m3-portal-card-dissolve');

        setTimeout(() => {
            floatingOverlay.remove();
        }, 580);
    });
}

        // ===================================================================
// INTERACTIVE MANUAL CROP, SEPARATOR LINES & STITCHER ENGINE
// Pre-populated by Local Intelligence (1-Col & 2-Col + Chapter Picker)
// ===================================================================
const mcState = {
    resolver: null,
    sourceCanvas: null,
    isTwoCol: false,
    gutterNormX: 500,
    // Each column holds sorted boundary Y values (0..1000): [top0, sep1, sep2, ..., bottom]
    colBounds: [[40, 950], [40, 950]],
    // Metadata keyed by `${colIdx}_${segIdx}`: { qNum, subject, chapter, stitchPrev, excluded }
    regionMeta: {},
    defaultSubj: 'Mathematics',
    defaultChap: 'Straight Lines',
    hasPrevQuestion: false,
    baseQStartNum: 1
};

function mcInitFromLocalCandidates(canvas, localCandidates, defaultSubj, paperTitle, hasPrevQuestion, baseQStartNum) {
    mcState.sourceCanvas = canvas;
    mcState.hasPrevQuestion = hasPrevQuestion;
    mcState.baseQStartNum = baseQStartNum;

    const inferred = inferSubjectAndChapterFromText(paperTitle, defaultSubj);
    mcState.defaultSubj = inferred.subject;
    mcState.defaultChap = inferred.chapter;

    const cands = Array.isArray(localCandidates) ? localCandidates : [];
    const hasRightCol = cands.some(c => Number(c.xmin) >= 420);
    mcState.isTwoCol = hasRightCol;
    mcState.gutterNormX = 500;
    mcState.regionMeta = {};

    const buildColBounds = (colCands) => {
        if (!colCands.length) return [50, 940];
        const sorted = [...colCands].sort((a, b) => a.ymin - b.ymin);
        const ys = [Math.max(10, Math.round(sorted[0].ymin))];
        for (let i = 0; i < sorted.length - 1; i++) {
            const mid = Math.round((sorted[i].ymax + sorted[i + 1].ymin) / 2);
            ys.push(Math.max(ys[ys.length - 1] + 25, Math.min(975, mid)));
        }
        ys.push(Math.min(990, Math.max(ys[ys.length - 1] + 30, Math.round(sorted[sorted.length - 1].ymax))));
        return ys;
    };

            if (mcState.isTwoCol) {
        const leftC = cands.filter(c => Number(c.xmin) < 420);
        const rightC = cands.filter(c => Number(c.xmin) >= 420);
        if (leftC.length && rightC.length) {
            const maxL = Math.max(...leftC.map(c => Number(c.xmax) || 496));
            const minR = Math.min(...rightC.map(c => Number(c.xmin) || 504));
            mcState.gutterNormX = Math.max(300, Math.min(700, Math.round((maxL + minR) / 2)));
        }
        mcState.colBounds = [buildColBounds(leftC), buildColBounds(rightC)];
        leftC.forEach((c, idx) => {
            mcState.regionMeta[`0_${idx}`] = {
                qNum: String(c.questionNumber || (baseQStartNum + idx)),
                subject: c.subject || mcState.defaultSubj,
                chapter: c.chapter || mcState.defaultChap,
                stitchPrev: Boolean(c.isContinuationFromPrevPage || c.isContinuationFromPrev || c.stitchWithPrev),
                excluded: false
            };
        });
        rightC.forEach((c, idx) => {
            mcState.regionMeta[`1_${idx}`] = {
                qNum: String(c.questionNumber || (baseQStartNum + leftC.length + idx)),
                subject: c.subject || mcState.defaultSubj,
                chapter: c.chapter || mcState.defaultChap,
                stitchPrev: Boolean(c.isContinuationFromPrevPage || c.isContinuationFromPrev || c.stitchWithPrev),
                excluded: false
            };
        });
    } else {
        mcState.colBounds = [buildColBounds(cands), [50, 940]];
        cands.forEach((c, idx) => {
            mcState.regionMeta[`0_${idx}`] = {
                qNum: String(c.questionNumber || (baseQStartNum + idx)),
                subject: c.subject || mcState.defaultSubj,
                chapter: c.chapter || mcState.defaultChap,
                stitchPrev: Boolean(c.isContinuationFromPrevPage || c.isContinuationFromPrev || c.stitchWithPrev),
                excluded: false
            };
        });
    }


    // Update themed Bulk Subject & Chapter dropdown labels
    mcSyncBulkDropdownLabels();
}

function mcSyncBulkDropdownLabels() {
    const subjLbl = document.getElementById('mcBulkSubjectLabel');
    const chapLbl = document.getElementById('mcBulkChapterLabel');
    if (subjLbl) subjLbl.textContent = mcState.defaultSubj;
    if (chapLbl) chapLbl.textContent = mcState.defaultChap;
}

function mcGetAllRegions() {
    const cols = mcState.isTwoCol ? [0, 1] : [0];
    const regions = [];
    let runningNum = mcState.baseQStartNum;

    for (const colIdx of cols) {
        const ys = mcState.colBounds[colIdx];
        const xmin = mcState.isTwoCol ? (colIdx === 0 ? 10 : mcState.gutterNormX + 4) : 10;
        const xmax = mcState.isTwoCol ? (colIdx === 0 ? mcState.gutterNormX - 4 : 990) : 990;

        for (let segIdx = 0; segIdx < ys.length - 1; segIdx++) {
            const key = `${colIdx}_${segIdx}`;
            if (!mcState.regionMeta[key]) {
                mcState.regionMeta[key] = {
                    qNum: String(runningNum),
                    subject: mcState.defaultSubj,
                    chapter: mcState.defaultChap,
                    stitchPrev: false,
                    excluded: false
                };
            }
            runningNum++;
            regions.push({
                key,
                colIdx,
                segIdx,
                xmin,
                xmax,
                ymin: ys[segIdx],
                ymax: ys[segIdx + 1],
                meta: mcState.regionMeta[key]
            });
        }
    }
    return regions;
}

function mcRenderOverlayAndSidebar() {
    const overlay = document.getElementById('mcOverlayLayer');
    const listEl = document.getElementById('mcRegionsList');
    const colsLbl = document.getElementById('mcColsLabel');
    const addCol0Lbl = document.getElementById('mcAddLineCol0Lbl');
    const addCol1Btn = document.getElementById('mcAddLineCol1Btn');
    if (!overlay || !listEl) return;

    if (colsLbl) colsLbl.textContent = mcState.isTwoCol ? '2-Columns' : '1-Column';
    if (addCol0Lbl) addCol0Lbl.textContent = mcState.isTwoCol ? 'Add Left-Col Line' : 'Add Separator Line';
    if (addCol1Btn) {
        addCol1Btn.classList.toggle('hidden', !mcState.isTwoCol);
        addCol1Btn.classList.toggle('inline-flex', mcState.isTwoCol);
    }

    const regions = mcGetAllRegions();
    overlay.innerHTML = '';

    // 1. Draw tinted region boxes
    regions.forEach((reg, idx) => {
        const box = document.createElement('div');
        box.className = `mc-region-tint ${reg.meta.excluded ? 'excluded' : ''}`;
        box.style.left = `${reg.xmin / 10}%`;
        box.style.width = `${(reg.xmax - reg.xmin) / 10}%`;
        box.style.top = `${reg.ymin / 10}%`;
        box.style.height = `${Math.max(1, (reg.ymax - reg.ymin) / 10)}%`;
        box.style.background = idx % 2 === 0 ? 'rgba(99, 102, 241, 0.08)' : 'rgba(16, 185, 129, 0.08)';
        const badgeText = reg.meta.excluded ? 'SKIPPED' : (reg.meta.stitchPrev ? `🔗 Stitch ←` : `Q.${reg.meta.qNum}`);
        box.innerHTML = `<span class="mc-region-badge">${badgeText}</span>`;
        overlay.appendChild(box);
    });

    // 2. Draw draggable center gutter if 2-column
    if (mcState.isTwoCol) {
        const gutter = document.createElement('div');
        gutter.className = 'mc-gutter-line';
        gutter.style.left = `${mcState.gutterNormX / 10}%`;
        gutter.title = 'Drag to adjust center column divider';
        gutter.onpointerdown = (e) => {
            e.preventDefault();
            gutter.setPointerCapture(e.pointerId);
            const rect = overlay.getBoundingClientRect();
            const onMove = (ev) => {
                const pct = Math.max(25, Math.min(75, ((ev.clientX - rect.left) / rect.width) * 100));
                mcState.gutterNormX = Math.round(pct * 10);
                mcRenderOverlayAndSidebar();
            };
            const onUp = () => {
                window.removeEventListener('pointermove', onMove);
                window.removeEventListener('pointerup', onUp);
            };
            window.addEventListener('pointermove', onMove);
            window.addEventListener('pointerup', onUp);
        };
        overlay.appendChild(gutter);
    }

    // 3. Draw draggable horizontal separator lines per column
    const cols = mcState.isTwoCol ? [0, 1] : [0];
    cols.forEach(colIdx => {
        const ys = mcState.colBounds[colIdx];
        const leftPct = mcState.isTwoCol ? (colIdx === 0 ? 1 : (mcState.gutterNormX / 10) + 0.5) : 1;
        const widthPct = mcState.isTwoCol ? (colIdx === 0 ? (mcState.gutterNormX / 10) - 1.5 : 98.5 - (mcState.gutterNormX / 10)) : 98;

        ys.forEach((yVal, lineIdx) => {
            const isEdge = lineIdx === 0 || lineIdx === ys.length - 1;
            const lineEl = document.createElement('div');
            lineEl.className = `mc-sep-line ${isEdge ? 'mc-top-edge' : ''}`;
            lineEl.style.top = `${yVal / 10}%`;
            lineEl.style.left = `${leftPct}%`;
            lineEl.style.width = `${widthPct}%`;

            const labelText = lineIdx === 0 ? 'TOP' : (lineIdx === ys.length - 1 ? 'BOTTOM' : `CUT #${lineIdx}`);
            const delBtnHtml = !isEdge
                ? `<button type="button" data-del-col="${colIdx}" data-del-idx="${lineIdx}" class="ml-1 px-1 rounded-full bg-black/25 hover:bg-[var(--md-sys-color-error)] hover:text-[var(--md-sys-color-on-error)] text-[9px] leading-tight">✕</button>`
                : '';
            lineEl.innerHTML = `<span class="mc-sep-pill">☰ ${labelText}${delBtnHtml}</span>`;

            lineEl.onpointerdown = (e) => {
                const delBtn = e.target.closest('button[data-del-idx]');
                if (delBtn) {
                    e.stopPropagation();
                    const cI = Number(delBtn.getAttribute('data-del-col'));
                    const lI = Number(delBtn.getAttribute('data-del-idx'));
                    mcState.colBounds[cI].splice(lI, 1);
                    mcRenderOverlayAndSidebar();
                    return;
                }
                e.preventDefault();
                const rect = overlay.getBoundingClientRect();
                const minY = lineIdx === 0 ? 5 : ys[lineIdx - 1] + 22;
                const maxY = lineIdx === ys.length - 1 ? 995 : ys[lineIdx + 1] - 22;

                const onMove = (ev) => {
                    const normY = Math.round(Math.max(minY, Math.min(maxY, ((ev.clientY - rect.top) / rect.height) * 1000)));
                    mcState.colBounds[colIdx][lineIdx] = normY;
                    mcRenderOverlayAndSidebar();
                };
                const onUp = () => {
                    window.removeEventListener('pointermove', onMove);
                    window.removeEventListener('pointerup', onUp);
                };
                window.addEventListener('pointermove', onMove);
                window.addEventListener('pointerup', onUp);
            };

            overlay.appendChild(lineEl);
        });
    });

    // 4. Render right-hand sidebar controls for each question region
    const activeCount = regions.filter(r => !r.meta.excluded).length;
    const confirmLbl = document.getElementById('mcConfirmBtnLabel');
    if (confirmLbl) confirmLbl.textContent = `Crop ${activeCount} Question${activeCount === 1 ? '' : 's'} & Continue`;

    listEl.innerHTML = regions.map((reg, idx) => {
        const m = reg.meta;
        const chaps = JEE_CHAPTERS[m.subject] || JEE_CHAPTERS.Physics;
        const canStitch = idx > 0 || mcState.hasPrevQuestion;
        return `
        <div class="p-3 rounded-[20px] m3-surface-container space-y-2 ${m.excluded ? 'opacity-50' : ''}">
            <div class="flex items-center justify-between gap-2">
                <div class="flex items-center gap-1.5">
                    <span class="text-[10px] font-extrabold px-2 py-0.5 rounded-full m3-primary-pill">${mcState.isTwoCol ? (reg.colIdx === 0 ? 'L' : 'R') : '#'}${reg.segIdx + 1}</span>
                    <input type="text" value="${m.qNum}" onchange="window.app.mcUpdateRegion('${reg.key}', 'qNum', this.value)" class="w-16 h-7 m3-input m3-surface-low px-2 text-[11px] font-extrabold text-center" placeholder="Q.#">
                </div>
                <div class="flex items-center gap-2">
                    ${canStitch ? `
                    <label class="flex items-center gap-1.5 text-[10.5px] font-bold cursor-pointer" style="color: var(--md-sys-color-warning);" title="Stitch this slice onto the bottom of the previous question">
                        <input type="checkbox" ${m.stitchPrev ? 'checked' : ''} onchange="window.app.mcUpdateRegion('${reg.key}', 'stitchPrev', this.checked)" class="m3-switch m3-switch-sm m3-switch-warn">
                        <span>Stitch</span>
                    </label>` : ''}
                    <label class="flex items-center gap-1.5 text-[10.5px] font-bold cursor-pointer" style="color: var(--md-sys-color-error);">
                        <input type="checkbox" ${m.excluded ? 'checked' : ''} onchange="window.app.mcUpdateRegion('${reg.key}', 'excluded', this.checked)" class="m3-switch m3-switch-sm m3-switch-danger">
                        <span>Skip</span>
                    </label>
                </div>
            </div>

            ${!m.excluded && !m.stitchPrev ? `
            <div class="grid grid-cols-2 gap-1.5">
                <button type="button" onclick="window.app.openMcRegionSubjMenu('${reg.key}', this)" class="h-8 m3-dropdown-field text-[10.5px] !px-2.5">
                    <span class="truncate">${m.subject === 'Mathematics' ? 'Maths' : m.subject}</span>
                    <i class="ph-bold ph-caret-down text-[9px] m3-text-muted shrink-0"></i>
                </button>
                <button type="button" onclick="window.app.openMcRegionChapMenu('${reg.key}', this)" class="h-8 m3-dropdown-field text-[10.5px] !px-2.5">
                    <span class="truncate">${m.chapter}</span>
                    <i class="ph-bold ph-caret-down text-[9px] m3-text-muted shrink-0"></i>
                </button>
            </div>` : ''}
        </div>
        `;
    }).join('');
}

function openManualPageCropper(sourceCanvas, pageNum, totalPages, localCandidates, defaultSubj, paperTitle, hasPrevQuestion, baseQStartNum, options = {}) {
    return new Promise((resolve) => {
        mcState.resolver = resolve;
        mcInitFromLocalCandidates(sourceCanvas, localCandidates, defaultSubj, paperTitle, hasPrevQuestion, baseQStartNum);

        const previewCanvas = document.getElementById('mcPageCanvas');
        const scale = Math.min(1, 760 / Math.max(1, sourceCanvas.width));
        previewCanvas.width = Math.round(sourceCanvas.width * scale);
        previewCanvas.height = Math.round(sourceCanvas.height * scale);
        previewCanvas.getContext('2d').drawImage(sourceCanvas, 0, 0, previewCanvas.width, previewCanvas.height);

        document.getElementById('mcModalTitle').textContent = `Manual Separator Lines & Stitcher — Page ${pageNum}/${totalPages}`;
        document.getElementById('mcReasonBanner').textContent = options.reasonText || 'Drag orange lines to adjust boundaries. Local intelligence pre-placed initial lines.';

        const retryBtn = document.getElementById('mcRetryGeminiBtn');
        if (retryBtn) {
            const showRetry = Boolean(options.allowRetryGemini);
            retryBtn.classList.toggle('hidden', !showRetry);
            retryBtn.classList.toggle('inline-flex', showRetry);
        }
        const switchAllChk = document.getElementById('mcSwitchManualAllChk');
        if (switchAllChk) switchAllChk.checked = Boolean(options.manualAllChecked);

        mcRenderOverlayAndSidebar();
        animateModalOpen('manualCropModal');
    });
}


// ===================================================================
// GLOBAL APP CONTROLLER
// ===================================================================
// ===================================================================
// POST-EXTRACTION BORDER & CHAPTER REVIEW STUDIO ENGINE
// ===================================================================
const brState = {
    resolver: null,
    questions: [],
    pageCanvasMap: new Map(),
    aiSummary: null,
    filter: 'ALL',
    editMode: 'BOUNDS', // 'BOUNDS' | 'SPLIT' | 'TRIM'
    currentIdx: 0,
    isReClassifying: false,
    isReCheckingBorders: false
};

function initBrSplitLineDragging() {
    const line = document.getElementById('brSplitDividerLine');
    const stage = document.getElementById('brImgStage');
    const slider = document.getElementById('brSplitCutSlider');
    if (!line || !stage || !slider || line._dragBound) return;
    line._dragBound = true;

    line.onpointerdown = (e) => {
        e.preventDefault();
        line.setPointerCapture(e.pointerId);
        const rect = stage.getBoundingClientRect();
        const updateFromY = (clientY) => {
            if (!rect.height) return;
            const pct = Math.round(Math.max(10, Math.min(90, ((clientY - rect.top) / rect.height) * 100)));
            slider.value = pct;
            window.app.brUpdateSplitTrimPreview();
        };
        const onMove = (ev) => updateFromY(ev.clientY);
        const onUp = () => {
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
            window.removeEventListener('pointercancel', onUp);
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
        window.addEventListener('pointercancel', onUp);
    };
}

function brGetVisibleIndices() {
    const out = [];
    for (let i = 0; i < brState.questions.length; i++) {
        const q = brState.questions[i];
        if (brState.filter === 'FLAGGED' && !q._reviewMeta?.needsReview) continue;
        out.push(i);
    }
    return out;
}

function openBatchReviewModal(batchQuestions, pageCanvasMap, aiSummary = null) {
    return new Promise((resolve) => {
        brState.resolver = resolve;
        brState.questions = batchQuestions.map(q => ({
            ...q,
            _skipInReview: false,
            _origSubject: q.subject,
            _origChapter: q.chapter,
            _origSourceSlices: (q._sourceSlices || []).map(s => ({ ...s }))
        }));
        brState.pageCanvasMap = pageCanvasMap || new Map();
        brState.aiSummary = aiSummary;
        brState.filter = 'ALL';
        brState.editMode = 'BOUNDS';
        brState.currentIdx = 0;
        brState.isReClassifying = false;
        brState.isReCheckingBorders = false;
        initBrSplitLineDragging();

        const subBanner = document.getElementById('brSubBanner');
        if (subBanner && aiSummary) {
            if (aiSummary.customBannerText) {
                subBanner.className = 'text-[11px] font-bold truncate'; subBanner.style.color = 'var(--md-sys-color-warning)';
                subBanner.textContent = aiSummary.customBannerText;
            } else if (aiSummary.connected && aiSummary.pagesChecked > 0) {
                subBanner.className = 'text-[11px] font-bold truncate'; subBanner.style.color = 'var(--md-sys-color-success)';
                subBanner.textContent = `Local AI (${aiSummary.backend}: ${aiSummary.modelName}): verified ${aiSummary.pagesChecked} pages (${aiSummary.pagesRefined} refined • ${(aiSummary.totalMs / 1000).toFixed(1)}s)`;
            } else if (aiSummary.requested && aiSummary.offlineReason) {
                subBanner.className = 'text-[11px] font-bold truncate'; subBanner.style.color = 'var(--md-sys-color-error)';
                subBanner.textContent = `⚠ Local AI was OFFLINE — used Local v3.0 borders only (${aiSummary.offlineReason.slice(0, 75)})`;
            } else if (aiSummary.connected && aiSummary.pagesChecked === 0) {
                subBanner.className = 'text-[11px] font-bold truncate'; subBanner.style.color = 'var(--md-sys-color-warning)';
                subBanner.textContent = `⚠ Local AI connected (${aiSummary.modelName}) but failed to verify ${aiSummary.pagesFailed} pages — kept Local v3.0 borders`;
            } else {
                subBanner.className = 'text-[11px] m3-text-muted truncate';
                subBanner.textContent = 'Extracted with Local v3.0 geometry & chapters. Fine-tune any border or chapter before saving.';
            }
        }

        brRenderCurrent();
        animateModalOpen('batchReviewModal');
    });
}

async function brRecropQuestionFromSlices(q) {
    if (!q || !Array.isArray(q._sourceSlices) || q._sourceSlices.length === 0) return;
    const croppedUrls = [];
    let lastAspect = q.aspectRatio;

    for (const sl of q._sourceSlices) {
        const srcCanvas = brState.pageCanvasMap.get(sl.pageNum);
        if (!srcCanvas) continue;
        const res = crop2DSliceFromPage(
            srcCanvas,
            sl.xmin,
            sl.xmax,
            sl.ymin,
            sl.ymax,
            sl.padTop ?? 8,
            sl.padBottom ?? 8
        );
        croppedUrls.push(res.dataUrl);
        lastAspect = res.aspectRatio;
    }

    if (croppedUrls.length === 1) {
        q.imageDataUrl = croppedUrls[0];
        q.aspectRatio = lastAspect;
    } else if (croppedUrls.length > 1) {
        let acc = croppedUrls[0];
        let ratio = lastAspect;
        for (let i = 1; i < croppedUrls.length; i++) {
            const st = await stitchCanvasesVertically(acc, croppedUrls[i]);
            acc = st.dataUrl;
            ratio = st.aspectRatio;
        }
        q.imageDataUrl = acc;
        q.aspectRatio = ratio;
    }
}

function brRenderCurrent() {
    const allCount = brState.questions.length;
    const flaggedCount = brState.questions.filter(q => q._reviewMeta?.needsReview && !q._skipInReview).length;
    const keptCount = brState.questions.filter(q => !q._skipInReview).length;

    document.getElementById('brCountAll').textContent = allCount;
    document.getElementById('brCountFlagged').textContent = flaggedCount;
    document.getElementById('brFilterAllBtn')?.classList.toggle('active', brState.filter === 'ALL');
    document.getElementById('brFilterFlagBtn')?.classList.toggle('active', brState.filter === 'FLAGGED');
    document.getElementById('brSaveBtnLabel').textContent = `Save ${keptCount} Question${keptCount === 1 ? '' : 's'} to Vault & Sync`;
    requestAnimationFrame(() => updateAllSegmentedGliders());

    let visible = brGetVisibleIndices();
    if (visible.length === 0 && brState.filter === 'FLAGGED') {
        brState.filter = 'ALL';
        visible = brGetVisibleIndices();
    }
    if (visible.length === 0) return;

    if (!visible.includes(brState.currentIdx)) {
        brState.currentIdx = visible[0];
    }
    const posInVis = visible.indexOf(brState.currentIdx);
    const q = brState.questions[brState.currentIdx];
    const meta = q._reviewMeta || {};

    document.getElementById('brModalTitle').textContent = `Review Question ${posInVis + 1} / ${visible.length} (Q.${q.questionNumber})`;
    document.getElementById('brPrevBtn').disabled = posInVis <= 0;
    document.getElementById('brNextBtn').disabled = posInVis >= visible.length - 1;

    document.getElementById('brQuestionImg').src = q.imageDataUrl;
    document.getElementById('brPagePill').textContent = isStemQuestion(q)
        ? `Page ${q.page} • Stem (${q.subQuestions.length} Sub-Qs)`
        : (q.isStitched ? `Page ${q.page} (Stitched)` : `Page ${q.page}`);

    const confPct = Math.round((Number(meta.confidence) || 0.78) * 100);
    const confBadge = document.getElementById('brConfBadge');
    confBadge.textContent = meta.needsReview ? `Check Chapter • ${confPct}%` : `Local Match • ${confPct}%`;
    confBadge.className = `px-2.5 py-0.5 rounded-full text-[10.5px] font-extrabold ${
        meta.needsReview ? 'm3-badge-warn' : 'm3-badge-success'
    }`;

    const aiBorderBadge = document.getElementById('brBorderAiBadge');
    if (aiBorderBadge) aiBorderBadge.classList.toggle('hidden', !meta.aiBorderVerified);

    document.getElementById('brSkipChk').checked = Boolean(q._skipInReview);
    document.getElementById('brQNumInput').value = q.questionNumber;
    const brSubjLbl = document.getElementById('brSubjectLabel');
    const brChapLbl = document.getElementById('brChapterLabel');
    if (brSubjLbl) brSubjLbl.textContent = q.subject;
    if (brChapLbl) brChapLbl.textContent = q.chapter;

    document.getElementById('brBorderNoteText').textContent = meta.borderNote || 'Local v3.0 geometry & stitch engine';
    document.getElementById('brChapterNoteText').textContent = meta.chapterReasoning ? `${meta.chapterReasoning} • ${confPct}% confidence (manual edits train local memory).` : `Local v5.0 chapter engine (${confPct}% confidence). Manual edits automatically train local memory.`;

    // Sync Edit Mode toolbars & overlays (Borders / Split / Trim)
    const mode = brState.editMode || 'BOUNDS';
    document.getElementById('brModeBoundsBtn')?.classList.toggle('active-state', mode === 'BOUNDS');
    document.getElementById('brModeSplitBtn')?.classList.toggle('active-state', mode === 'SPLIT');
    document.getElementById('brModeTrimBtn')?.classList.toggle('active-state', mode === 'TRIM');

    const boundsBar = document.getElementById('brBoundsToolbar');
    const splitBar = document.getElementById('brSplitToolbar');
    const trimBar = document.getElementById('brTrimToolbar');
    if (boundsBar) { boundsBar.classList.toggle('hidden', mode !== 'BOUNDS'); boundsBar.classList.toggle('flex', mode === 'BOUNDS'); }
    if (splitBar) { splitBar.classList.toggle('hidden', mode !== 'SPLIT'); splitBar.classList.toggle('flex', mode === 'SPLIT'); }
    if (trimBar) { trimBar.classList.toggle('hidden', mode !== 'TRIM'); trimBar.classList.toggle('flex', mode === 'TRIM'); }

    document.getElementById('brSplitDividerLine')?.classList.toggle('hidden', mode !== 'SPLIT');
    document.getElementById('brTrimTopMask')?.classList.toggle('hidden', mode !== 'TRIM');
    document.getElementById('brTrimBotMask')?.classList.toggle('hidden', mode !== 'TRIM');

    // Sync Merge Prev / Merge Next availability
    const mergePrevBtn = document.getElementById('brMergePrevBtn');
    const mergeNextBtn = document.getElementById('brMergeNextBtn');
    if (mergePrevBtn) mergePrevBtn.disabled = brState.currentIdx <= 0;
    if (mergeNextBtn) mergeNextBtn.disabled = brState.currentIdx >= brState.questions.length - 1;

    if (mode !== 'BOUNDS') {
        window.app.brUpdateSplitTrimPreview();
    }

    const palette = document.getElementById('brPaletteStrip');
    palette.innerHTML = visible.map((origIdx) => {
        const item = brState.questions[origIdx];
        const isCurr = origIdx === brState.currentIdx;
        let stateCls = 'is-ok';
        if (item._skipInReview) stateCls = 'is-skipped';
        else if (item._reviewMeta?.needsReview) stateCls = 'is-review';
        return `<button type="button" onclick="window.app.brJumpTo(${origIdx})" class="br-palette-pill ${stateCls} ${isCurr ? 'is-current' : ''}">Q.${item.questionNumber}</button>`;
    }).join('');
    requestAnimationFrame(() => {
        palette.querySelector('.br-palette-pill.is-current')?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
    });
}

window.app = {
    isExtracting: () => state.isExtracting,
    closeCustomDropdown,
    brSetFilter(mode) {
        brState.filter = mode;
        brRenderCurrent();
    },
    onToggleLocalAiBorderChk(isChecked) {
        const pill = document.getElementById('localAiBorderStatusPill');
        const dot = document.getElementById('localAiBorderStatusDot');
        const txt = document.getElementById('localAiBorderStatusText');
        if (isChecked) {
            this.refreshLocalAiBorderStatus(false);
        } else if (pill && dot && txt) {
            pill.className = 'm3-ai-status-pill';
            dot.className = 'w-2 h-2 rounded-full'; dot.style.background = 'var(--md-sys-color-outline)';
            txt.textContent = 'Off (Using Local v3.0 Engine)';
        }
    },
    brSetEditMode(mode) {
        brState.editMode = mode || 'BOUNDS';
        if (mode === 'SPLIT') {
            const s = document.getElementById('brSplitCutSlider');
            if (s) { s.value = 50; updateM3SliderTrack(s); }
        } else if (mode === 'TRIM') {
            const t = document.getElementById('brTrimTopSlider');
            const b = document.getElementById('brTrimBotSlider');
            if (t) t.value = 0;
            if (b) { b.value = 100; updateM3SliderTrack(t); updateM3SliderTrack(b); }
        }
        brRenderCurrent();
    },
    brUpdateSplitTrimPreview() {
        if (brState.editMode === 'SPLIT') {
            const v = Number(document.getElementById('brSplitCutSlider')?.value || 50);
            const valEl = document.getElementById('brSplitCutVal');
            const lineEl = document.getElementById('brSplitDividerLine');
            if (valEl) valEl.textContent = `${v}%`;
            if (lineEl) lineEl.style.top = `${v}%`; updateM3SliderTrack(document.getElementById('brSplitCutSlider'));
        } else if (brState.editMode === 'TRIM') {
            const t = Number(document.getElementById('brTrimTopSlider')?.value || 0);
            const b = Number(document.getElementById('brTrimBotSlider')?.value || 100);
            const tVal = document.getElementById('brTrimTopVal');
            const bVal = document.getElementById('brTrimBotVal');
            const tMask = document.getElementById('brTrimTopMask');
            const bMask = document.getElementById('brTrimBotMask');
            if (tVal) tVal.textContent = `${t}%`;
            if (bVal) bVal.textContent = `${b}%`;
            if (tMask) tMask.style.height = `${t}%`;
            if (bMask) bMask.style.height = `${100 - b}%`;
        }
    },
    brJumpTo(origIdx) {
        brState.currentIdx = origIdx;
        brState.editMode = 'BOUNDS';
        brRenderCurrent();
    },
    brNavigate(dir) {
        const visible = brGetVisibleIndices();
        const pos = visible.indexOf(brState.currentIdx);
        const nextPos = pos + dir;
        if (nextPos >= 0 && nextPos < visible.length) {
            brState.currentIdx = visible[nextPos];
            brState.editMode = 'BOUNDS';
            brRenderCurrent();
        }
    },
    brToggleSkipCurrent(checked) {
        const q = brState.questions[brState.currentIdx];
        if (!q) return;
        q._skipInReview = Boolean(checked);
        brRenderCurrent();
    },
    brUpdateField(field, val) {
        const q = brState.questions[brState.currentIdx];
        if (!q) return;
        q[field] = val;
        if (field === 'subject') {
            q.chapter = (JEE_CHAPTERS[val] || JEE_CHAPTERS.Physics)[0];
        }
        if (field === 'chapter' || field === 'subject') {
            if (q._reviewMeta) q._reviewMeta.needsReview = false;
        }
        brRenderCurrent();
    },
    async brNudgeBorder(edge, deltaNorm) {
        const q = brState.questions[brState.currentIdx];
        if (!q || !Array.isArray(q._sourceSlices) || q._sourceSlices.length === 0) {
            return toast('Original PDF slice bounds unavailable — use Trim mode instead.', 'info');
        }
        if (edge === 'top') {
            const firstSl = q._sourceSlices[0];
            firstSl.ymin = Math.max(0, Math.min(firstSl.ymax - 24, firstSl.ymin + deltaNorm));
        } else if (edge === 'bottom') {
            const lastSl = q._sourceSlices[q._sourceSlices.length - 1];
            lastSl.ymax = Math.min(1000, Math.max(lastSl.ymin + 24, lastSl.ymax + deltaNorm));
        } else if (edge === 'left') {
            for (const sl of q._sourceSlices) {
                sl.xmin = Math.max(0, Math.min(sl.xmax - 80, sl.xmin + deltaNorm));
            }
        } else if (edge === 'right') {
            for (const sl of q._sourceSlices) {
                sl.xmax = Math.min(1000, Math.max(sl.xmin + 80, sl.xmax + deltaNorm));
            }
        }
        await brRecropQuestionFromSlices(q);
        brRenderCurrent();
    },
    async brConfirmSplitCurrent() {
        const idx = brState.currentIdx;
        const q = brState.questions[idx];
        if (!q || !q.imageDataUrl) return;

        const pct = Math.max(10, Math.min(90, Number(document.getElementById('brSplitCutSlider')?.value || 50)));
        const ratio = pct / 100;

        let topDataUrl, topAspect, botDataUrl, botAspect;
        let topSlices = null, botSlices = null;

        // If single PDF slice exists & page canvas is available, split directly in PDF coordinates (lossless & still nudgeable!)
        const canSplitNative = Array.isArray(q._sourceSlices) && q._sourceSlices.length === 1 && brState.pageCanvasMap.has(q._sourceSlices[0].pageNum);
        if (canSplitNative) {
            const sl = q._sourceSlices[0];
            const srcCanvas = brState.pageCanvasMap.get(sl.pageNum);
            const cutNormY = Math.round(sl.ymin + (sl.ymax - sl.ymin) * ratio);
            const topSl = { ...sl, ymax: Math.max(sl.ymin + 20, cutNormY) };
            const botSl = { ...sl, ymin: Math.min(sl.ymax - 20, cutNormY) };

            const topCrop = crop2DSliceFromPage(srcCanvas, topSl.xmin, topSl.xmax, topSl.ymin, topSl.ymax, topSl.padTop ?? 8, 4);
            const botCrop = crop2DSliceFromPage(srcCanvas, botSl.xmin, botSl.xmax, botSl.ymin, botSl.ymax, 4, botSl.padBottom ?? 8);

            topDataUrl = topCrop.dataUrl; topAspect = topCrop.aspectRatio;
            botDataUrl = botCrop.dataUrl; botAspect = botCrop.aspectRatio;
            topSlices = [topSl];
            botSlices = [botSl];
        } else {
            // Direct image split (supports already-stitched multi-page cards too!)
            const img = new Image();
            await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = q.imageDataUrl; });
            const cutY = Math.floor(img.height * ratio);

            const c1Raw = document.createElement('canvas');
            c1Raw.width = img.width; c1Raw.height = Math.max(20, cutY);
            c1Raw.getContext('2d').drawImage(img, 0, 0, img.width, c1Raw.height, 0, 0, img.width, c1Raw.height);
            const c1 = autoTrim2DWhitespace(c1Raw);

            const c2Raw = document.createElement('canvas');
            c2Raw.width = img.width; c2Raw.height = Math.max(20, img.height - cutY);
            c2Raw.getContext('2d').drawImage(img, 0, cutY, img.width, c2Raw.height, 0, 0, img.width, c2Raw.height);
            const c2 = autoTrim2DWhitespace(c2Raw);

            topDataUrl = c1.toDataURL('image/jpeg', 0.89); topAspect = c1.height / (c1.width || 1);
            botDataUrl = c2.toDataURL('image/jpeg', 0.89); botAspect = c2.height / (c2.width || 1);
        }

        const baseNum = String(q.questionNumber || '1').replace(/[ab]$/i, '');
        q.questionNumber = `${baseNum}a`;
        q.imageDataUrl = topDataUrl;
        q.aspectRatio = topAspect;
        q.isStitched = false;
        if (topSlices) {
            q._sourceSlices = topSlices;
            q._origSourceSlices = topSlices.map(s => ({ ...s }));
        } else {
            q._sourceSlices = [];
        }
        if (q._reviewMeta) {
            q._reviewMeta.borderNote = `Split manually into Q.${baseNum}a & Q.${baseNum}b`;
        }

        const newQ2 = {
            ...q,
            id: generateUniqueId(),
            uid: generateQuestionUid(),
            questionNumber: `${baseNum}b`,
            imageDataUrl: botDataUrl,
            aspectRatio: botAspect,
            ocrText: '',
            firstLineSnippet: '',
            lastLineSnippet: '',
            isStitched: false,
            createdAt: (q.createdAt || Date.now()) + 1,
            _skipInReview: false,
            _origChapter: q.chapter,
            _sourceSlices: botSlices ? botSlices : [],
            _origSourceSlices: botSlices ? botSlices.map(s => ({ ...s })) : [],
            _reviewMeta: {
                ...(q._reviewMeta || {}),
                borderNote: `Split manually from Q.${baseNum}`
            }
        };

        brState.questions.splice(idx + 1, 0, newQ2);
        brState.editMode = 'BOUNDS';
        brRenderCurrent();
        toast(`Split into Q.${baseNum}a & Q.${baseNum}b!`, 'success');

        // Re-index OCR & local chapter for the newly split halves in background
        const engine = window.JEELocalVisionEngine;
        if (engine?.classifyQuestion) {
            try {
                const [t1, t2] = await Promise.all([
                    recognizeImageTextWithTesseract(q.imageDataUrl),
                    recognizeImageTextWithTesseract(newQ2.imageDataUrl)
                ]);
                if (t1) {
                    q.ocrText = cleanQuestionTextOnly(t1);
                    const r1 = engine.classifyQuestion(q.ocrText, {
                        paperName: q.paperName || '',
                        subjectOverride: q._subjectOverride || q.subject,
                        documentPrior: q._reviewMeta?.subjectPrior || null
                    });
                    q.subject = r1.subject; q.chapter = r1.chapter;
                    if (q._reviewMeta) { q._reviewMeta.confidence = r1.confidence; q._reviewMeta.needsReview = r1.confidence < 0.75; }
                }
                if (t2) {
                    newQ2.ocrText = cleanQuestionTextOnly(t2);
                    const r2 = engine.classifyQuestion(newQ2.ocrText, {
                        paperName: newQ2.paperName || '',
                        subjectOverride: newQ2._subjectOverride || newQ2.subject,
                        documentPrior: newQ2._reviewMeta?.subjectPrior || null
                    });
                    newQ2.subject = r2.subject; newQ2.chapter = r2.chapter;
                    if (newQ2._reviewMeta) { newQ2._reviewMeta.confidence = r2.confidence; newQ2._reviewMeta.needsReview = r2.confidence < 0.75; }
                }
                brRenderCurrent();
            } catch (_) {}
        }
    },
    async brConfirmTrimCurrent() {
        const q = brState.questions[brState.currentIdx];
        if (!q || !q.imageDataUrl) return;

        const tFrac = Math.max(0, Math.min(0.45, Number(document.getElementById('brTrimTopSlider')?.value || 0) / 100));
        const bFrac = Math.max(0.55, Math.min(1.0, Number(document.getElementById('brTrimBotSlider')?.value || 100) / 100));
        if (tFrac <= 0.001 && bFrac >= 0.999) {
            brState.editMode = 'BOUNDS';
            brRenderCurrent();
            return;
        }

        const canTrimNative = Array.isArray(q._sourceSlices) && q._sourceSlices.length === 1 && brState.pageCanvasMap.has(q._sourceSlices[0].pageNum);
        if (canTrimNative) {
            const sl = q._sourceSlices[0];
            const hSpan = sl.ymax - sl.ymin;
            const newYMin = Math.round(sl.ymin + hSpan * tFrac);
            const newYMax = Math.round(sl.ymin + hSpan * bFrac);
            sl.ymin = Math.max(0, Math.min(newYMax - 20, newYMin));
            sl.ymax = Math.min(1000, Math.max(sl.ymin + 20, newYMax));
            await brRecropQuestionFromSlices(q);
        } else {
            const img = new Image();
            await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = q.imageDataUrl; });
            const sy = Math.floor(img.height * tFrac);
            const sh = Math.max(30, Math.floor(img.height * (bFrac - tFrac)));
            const c = document.createElement('canvas');
            c.width = img.width; c.height = sh;
            c.getContext('2d').drawImage(img, 0, sy, img.width, sh, 0, 0, img.width, sh);
            q.imageDataUrl = c.toDataURL('image/jpeg', 0.89);
            q.aspectRatio = c.height / (c.width || 1);
            q._sourceSlices = [];
        }

        if (q._reviewMeta) q._reviewMeta.borderNote = 'Trimmed manually in Review Studio';
        brState.editMode = 'BOUNDS';
        brRenderCurrent();
        toast('Applied vertical trim!', 'success');
    },
    async brMergeWithNeighbor(dir) {
        const currIdx = brState.currentIdx;
        const targetIdx = currIdx + dir;
        if (targetIdx < 0 || targetIdx >= brState.questions.length) return;

        const topIdx = dir < 0 ? targetIdx : currIdx;
        const botIdx = dir < 0 ? currIdx : targetIdx;
        const topQ = brState.questions[topIdx];
        const botQ = brState.questions[botIdx];
        if (!topQ || !botQ) return;

        const stitched = await stitchCanvasesVertically(topQ.imageDataUrl, botQ.imageDataUrl);
        topQ.imageDataUrl = stitched.dataUrl;
        topQ.aspectRatio = stitched.aspectRatio;
        topQ.isStitched = true;
        topQ.ocrText = cleanQuestionTextOnly(`${topQ.ocrText || ''} ${botQ.ocrText || ''}`);
        topQ._sourceSlices = [...(topQ._sourceSlices || []), ...(botQ._sourceSlices || [])];
        topQ._origSourceSlices = [...(topQ._origSourceSlices || []), ...(botQ._origSourceSlices || [])];
        if (topQ._reviewMeta) {
            topQ._reviewMeta.borderNote = `Merged Q.${topQ.questionNumber} + Q.${botQ.questionNumber} manually`;
        }

        // Re-classify merged question locally
        const engine = window.JEELocalVisionEngine;
        if (engine?.classifyQuestion && topQ.ocrText) {
            const r = engine.classifyQuestion(topQ.ocrText, {
                paperName: topQ.paperName || '',
                subjectOverride: topQ._subjectOverride || topQ.subject,
                documentPrior: topQ._reviewMeta?.subjectPrior || null
            });
            topQ.subject = r.subject;
            topQ.chapter = r.chapter;
            if (topQ._reviewMeta) {
                topQ._reviewMeta.confidence = r.confidence;
                topQ._reviewMeta.needsReview = r.confidence < 0.75;
            }
        }

        brState.questions.splice(botIdx, 1);
        brState.currentIdx = Math.min(topIdx, brState.questions.length - 1);
        brState.editMode = 'BOUNDS';
        brRenderCurrent();
        toast(`Merged into Q.${topQ.questionNumber}!`, 'success');
    },
    async brResetCurrentBorder() {
        const q = brState.questions[brState.currentIdx];
        if (!q || !Array.isArray(q._origSourceSlices)) return;
        q._sourceSlices = q._origSourceSlices.map(s => ({ ...s }));
        await brRecropQuestionFromSlices(q);
        brRenderCurrent();
        toast('Reset crop border to detected bounds', 'info');
    },
    async brReClassifyLocalCurrent() {
        if (brState.isReClassifying) return;
        const q = brState.questions[brState.currentIdx];
        const engine = window.JEELocalVisionEngine;
        if (!q || !engine) return;

        const btn = document.getElementById('brReClassifyLocalBtn');
        brState.isReClassifying = true;
        if (btn) { btn.disabled = true; btn.innerHTML = '<i class="ph-bold ph-spinner animate-spin"></i><span>Re-Classifying Locally...</span>'; }

        try {
            const tessText = await recognizeImageTextWithTesseract(q.imageDataUrl);
            const combined = cleanQuestionTextOnly(`${tessText} ${q.ocrText || ''}`);
            if (combined.length > (q.ocrText || '').length) q.ocrText = combined;

            const userChangedSubj = Boolean(q._origSubject && q._origSubject !== q.subject);
            const res = engine.classifyQuestion(q.ocrText || '', {
                paperName: q.paperName || '',
                subjectOverride: userChangedSubj ? q.subject : null,
                hardLockSubject: userChangedSubj,
                documentPrior: q._reviewMeta?.subjectPrior || null,
                allowedChapters: q._reviewMeta?.allowedChapters || null
            });
            q.subject = res.subject;
            q.chapter = res.chapter;
            if (q._reviewMeta) {
                q._reviewMeta.confidence = res.confidence;
                q._reviewMeta.needsReview = res.confidence < 0.75;
                if (res.reasoning) q._reviewMeta.chapterReasoning = res.reasoning;
            }
            brRenderCurrent();
            toast(`Local match: ${res.subject} • ${res.chapter} (${Math.round(res.confidence * 100)}%)`, 'success');
        } finally {
            brState.isReClassifying = false;
            if (btn) { btn.disabled = false; btn.innerHTML = '<i class="ph-bold ph-arrows-clockwise"></i><span>Re-Run Local Chapter Match on Crop</span>'; }
        }
    },
    brResolve(action) {
        const resolver = brState.resolver;
        brState.resolver = null;
        const kept = brState.questions.filter(q => !q._skipInReview);

        if (action === 'CONFIRM' && window.JEELocalVisionEngine?.learnCorrection) {
            let learnedCount = 0;
            for (const q of kept) {
                const changedChap = q._origChapter && q._origChapter !== q.chapter;
                const changedSubj = q._origSubject && q._origSubject !== q.subject;
                if (changedChap || changedSubj) {
                    const txt = `${q.ocrText || ''} ${q.firstLineSnippet || ''} ${q.lastLineSnippet || ''}`.trim();
                    if (txt && window.JEELocalVisionEngine.learnCorrection(txt, q.subject, q.chapter, q._origSubject, q._origChapter)) {
                        learnedCount++;
                    }
                }
            }
            if (learnedCount > 0) {
                toast(`Learned ${learnedCount} chapter correction${learnedCount === 1 ? '' : 's'} into local memory ✓`, 'info');
            }
        }

        animateModalClose('batchReviewModal', () => {
            if (resolver) resolver({ action, questions: kept });
        });
    },
                mcToggleColumns() {
        mcState.isTwoCol = !mcState.isTwoCol;
        mcRenderOverlayAndSidebar();
    },
    mcAddSeparatorLine(colIdx = 0) {
        const ys = mcState.colBounds[colIdx];
        // Split the tallest existing gap in this column
        let bestIdx = 0, maxGap = -1;
        for (let i = 0; i < ys.length - 1; i++) {
            const gap = ys[i + 1] - ys[i];
            if (gap > maxGap) { maxGap = gap; bestIdx = i; }
        }
        if (maxGap < 44) return toast('No room left to add another separator line.', 'warn');
        const mid = Math.round((ys[bestIdx] + ys[bestIdx + 1]) / 2);
        ys.splice(bestIdx + 1, 0, mid);
        mcRenderOverlayAndSidebar();
    },
    togglePdfSyllabusPicker() {
        state.pdfSyllabusOpen = !state.pdfSyllabusOpen;
        const body = document.getElementById('pdfSyllabusBody');
        const caret = document.getElementById('pdfSyllabusCaretIcon');
        if (body) body.classList.toggle('hidden', !state.pdfSyllabusOpen);
        if (caret) caret.style.transform = state.pdfSyllabusOpen ? 'rotate(180deg)' : '';
        if (state.pdfSyllabusOpen) renderPdfSyllabusPickerUI();
    },
    setPdfSyllabusTab(subj) {
        if (!['Physics', 'Chemistry', 'Mathematics'].includes(subj)) return;
        state.pdfSyllabusActiveTab = subj;
        const inp = document.getElementById('pdfSyllabusSearchInput');
        if (inp) inp.value = '';
        renderPdfSyllabusPickerUI();
    },
    togglePdfSyllabusChapter(subj, chap) {
        if (!state.pdfSyllabusScope[subj]) state.pdfSyllabusScope[subj] = [];
        const arr = state.pdfSyllabusScope[subj];
        const idx = arr.indexOf(chap);
        if (idx >= 0) arr.splice(idx, 1);
        else arr.push(chap);
        renderPdfSyllabusPickerUI();
    },
    clearPdfSyllabusSubject() {
        const subj = state.pdfSyllabusActiveTab || 'Physics';
        state.pdfSyllabusScope[subj] = [];
        renderPdfSyllabusPickerUI();
    },
    clearPdfSyllabusAll() {
        state.pdfSyllabusScope = { Physics: [], Chemistry: [], Mathematics: [] };
        renderPdfSyllabusPickerUI();
    },
    renderPdfSyllabusPicker() {
        renderPdfSyllabusPickerUI();
    },
    openPdfDefaultSubjectMenu(anchorEl) {
        const opts = [
            { value: 'AUTO', label: 'Auto-Detect Subject' },
            { value: 'Mathematics', label: 'Mathematics' },
            { value: 'Physics', label: 'Physics' },
            { value: 'Chemistry', label: 'Chemistry' }
        ];
        openCustomDropdown(anchorEl, opts, state.pdfDefaultSubject || 'AUTO', (val, lbl) => {
            state.pdfDefaultSubject = val;
            const el = document.getElementById('pdfDefaultSubjectLabel');
            if (el) el.textContent = lbl;
        });
    },
    async refreshLocalAiBorderStatus(notify = false) {
        const pill = document.getElementById('localAiBorderStatusPill');
        const dot = document.getElementById('localAiBorderStatusDot');
        const txt = document.getElementById('localAiBorderStatusText');
        const aiBorders = window.JEELocalAIBorders;
        if (!pill || !dot || !txt || !aiBorders) return;

        pill.className = 'm3-ai-status-pill is-checking';
        dot.className = 'w-2 h-2 rounded-full animate-pulse'; dot.style.background = 'var(--md-sys-color-warning)';
        txt.textContent = 'Checking Termux AI server...';

        const res = await aiBorders.testConnection();
        if (res.ok) {
            pill.className = 'm3-ai-status-pill is-online';
            dot.className = 'w-2 h-2 rounded-full'; dot.style.background = 'var(--md-sys-color-success)';
            txt.textContent = `Connected: ${res.kind === 'ollama' ? 'Ollama' : 'llama-server'} (${res.modelName})`;
            if (notify) toast(`Connected to Local AI at ${res.url} (${res.modelName}) ✓`, 'success');
        } else {
            pill.className = 'm3-ai-status-pill is-offline';
            dot.className = 'w-2 h-2 rounded-full'; dot.style.background = 'var(--md-sys-color-error)';
            txt.textContent = 'Offline — Start llama-server in Termux';
            if (notify) toast(res.error || 'Local AI server offline', 'warn');
        }
    },
    async testLocalAiServerFromSettings() {
        const aiBorders = window.JEELocalAIBorders;
        const inp = document.getElementById('localAiServerUrlInput');
        const info = document.getElementById('settingsLocalAiStatusText');
        if (!aiBorders) return;
        if (inp) aiBorders.setServerUrl(inp.value.trim());
        if (info) info.textContent = 'Testing connection...';
        const res = await aiBorders.testConnection();
        if (res.ok) {
            if (info) info.textContent = `✓ Connected to ${res.kind} (${res.modelName}) at ${res.url}`;
            toast(`Local AI Connected (${res.modelName}) ✓`, 'success');
        } else {
            if (info) info.textContent = `⚠ Offline: ${res.error}`;
            toast(res.error || 'Could not reach Local AI server', 'warn');
        }
    },
    openMcBulkSubjectMenu(anchorEl) {
        const opts = [
            { value: 'Physics', label: 'Physics' },
            { value: 'Chemistry', label: 'Chemistry' },
            { value: 'Mathematics', label: 'Mathematics' }
        ];
        openCustomDropdown(anchorEl, opts, mcState.defaultSubj, (subj) => {
            mcState.defaultSubj = subj;
            mcState.defaultChap = (JEE_CHAPTERS[subj] || JEE_CHAPTERS.Physics)[0];
            mcSyncBulkDropdownLabels();
            this.mcApplyBulkChapterToAll();
        });
    },
    openMcBulkChapterMenu(anchorEl) {
        const list = JEE_CHAPTERS[mcState.defaultSubj] || JEE_CHAPTERS.Physics;
        const opts = list.map(c => ({ value: c, label: c }));
        openCustomDropdown(anchorEl, opts, mcState.defaultChap, (chap) => {
            mcState.defaultChap = chap;
            mcSyncBulkDropdownLabels();
            this.mcApplyBulkChapterToAll();
        });
    },
    openMcRegionSubjMenu(key, anchorEl) {
        const m = mcState.regionMeta[key];
        if (!m) return;
        const opts = [
            { value: 'Physics', label: 'Physics' },
            { value: 'Chemistry', label: 'Chemistry' },
            { value: 'Mathematics', label: 'Mathematics' }
        ];
        openCustomDropdown(anchorEl, opts, m.subject, (val) => this.mcUpdateRegion(key, 'subject', val));
    },
    openMcRegionChapMenu(key, anchorEl) {
        const m = mcState.regionMeta[key];
        if (!m) return;
        const list = JEE_CHAPTERS[m.subject] || JEE_CHAPTERS.Physics;
        const opts = list.map(c => ({ value: c, label: c }));
        openCustomDropdown(anchorEl, opts, m.chapter, (val) => this.mcUpdateRegion(key, 'chapter', val));
    },
    openBrSubjectMenu(anchorEl) {
        const q = brState.questions[brState.currentIdx];
        if (!q) return;
        const opts = [
            { value: 'Physics', label: 'Physics' },
            { value: 'Chemistry', label: 'Chemistry' },
            { value: 'Mathematics', label: 'Mathematics' }
        ];
        openCustomDropdown(anchorEl, opts, q.subject, (val) => this.brUpdateField('subject', val));
    },
    openBrChapterMenu(anchorEl) {
        const q = brState.questions[brState.currentIdx];
        if (!q) return;
        const list = JEE_CHAPTERS[q.subject] || JEE_CHAPTERS.Physics;
        const opts = list.map(c => ({ value: c, label: c }));
        openCustomDropdown(anchorEl, opts, q.chapter, (val) => this.brUpdateField('chapter', val));
    },
    async brReCheckCurrentPageBordersAI() {
        if (brState.isReCheckingBorders) return;
        const q = brState.questions[brState.currentIdx];
        const aiBorders = window.JEELocalAIBorders;
        if (!q || !aiBorders) return toast('local-ai-borders.js not loaded', 'warn');

        const srcCanvas = brState.pageCanvasMap.get(q.page);
        if (!srcCanvas) return toast('Original page canvas unavailable for this question', 'warn');

        const btn = document.getElementById('brReCheckAiBorderBtn');
        brState.isReCheckingBorders = true;
        if (btn) { btn.disabled = true; btn.innerHTML = '<i class="ph-bold ph-spinner animate-spin"></i><span>Testing Local AI...</span>'; }

        try {
            const pageBlocks = brState.questions
                .filter(item => item.page === q.page && Array.isArray(item._sourceSlices) && item._sourceSlices[0])
                .map(item => ({
                    ...item._sourceSlices[0],
                    questionNumber: item.questionNumber
                }));
            const res = await aiBorders.verifyPageBorders(srcCanvas, q.page, pageBlocks, { retryAfterFatal: true });
            if (q._reviewMeta) {
                q._reviewMeta.aiBorderVerified = Boolean(res.verified);
                q._reviewMeta.borderNote = `${res.note} (${(res.elapsedMs / 1000).toFixed(1)}s • ${res.modelName || res.backend})`;
            }
            brRenderCurrent();
            toast(`Page ${q.page} Local AI: ${res.note} (${(res.elapsedMs / 1000).toFixed(1)}s)`, res.verified ? 'success' : 'warn');
        } catch (err) {
            if (q._reviewMeta) q._reviewMeta.borderNote = `Local AI offline/error: ${err.message}`;
            brRenderCurrent();
            toast(`Local AI check failed: ${err.message}`, 'warn');
        } finally {
            brState.isReCheckingBorders = false;
            if (btn) { btn.disabled = false; btn.innerHTML = '<i class="ph-bold ph-bounding-box"></i><span>Test Local AI on This Page</span>'; }
        }
    },
    mcApplyBulkChapterToAll() {
        const subj = mcState.defaultSubj;
        const chap = mcState.defaultChap;
        Object.values(mcState.regionMeta).forEach(m => {
            m.subject = subj;
            m.chapter = chap;
        });
        mcRenderOverlayAndSidebar();
    },
    mcUpdateRegion(key, field, val) {
        const m = mcState.regionMeta[key];
        if (!m) return;
        m[field] = val;
        if (field === 'subject') {
            m.chapter = (JEE_CHAPTERS[val] || JEE_CHAPTERS.Physics)[0];
        }
        mcRenderOverlayAndSidebar();
    },
    mcResolve(action) {
        const resolver = mcState.resolver;
        mcState.resolver = null;
        const switchToManualAll = Boolean(document.getElementById('mcSwitchManualAllChk')?.checked);
        const blocks = action === 'CONFIRM'
            ? mcGetAllRegions()
                .filter(r => !r.meta.excluded)
                .map(r => ({
                    questionNumber: r.meta.qNum,
                    subject: r.meta.subject,
                    chapter: r.meta.chapter,
                    xmin: r.xmin,
                    xmax: r.xmax,
                    ymin: r.ymin,
                    ymax: r.ymax,
                    ocrText: '',
                    firstLineSnippet: '',
                    lastLineSnippet: '',
                    isContinuationFromPrevPage: Boolean(r.meta.stitchPrev),
                    manualStitchWithPrev: Boolean(r.meta.stitchPrev),
                    continuesToNextPage: false,
                    colLines: []
                }))
            : [];

        animateModalClose('manualCropModal', () => {
            if (resolver) resolver({ action, switchToManualAll, blocks });
        });
    },
                // --- Animated Solver Modal ---
    openSolverModal() {
        closeCustomDropdown();
        state.isSolverMinimized = false;
        state.isSolverDockedToRail = false;
        syncMinimizedBarsAndRailUI();
        const subHdr = document.getElementById('solverModalSubHeader');
        if (subHdr) {
            subHdr.textContent = `Model: ${getSelectedModel()} • Rate Limit Guard: Max ${MAX_DAILY_REQ_IST}/day (IST), Max ${MAX_RPM_REQ}/min`;
        }
        const stats = getVaultAnswerUnitStats();
        if (!state.isRunningBackgroundSolver) {
            const badgeEl = document.getElementById('solverModalCountBadge');
            if (badgeEl) badgeEl.textContent = `Keys ${stats.withAnswer}/${stats.total}`;
            renderM3WavyProgress('solverModalWavyBarWrap', stats.total ? Math.round((stats.withAnswer / stats.total) * 100) : 6);
            const subTxt = document.getElementById('solverModalSubText');
            if (subTxt) {
                if (stats.missingAnswer === 0) {
                    subTxt.textContent = stats.missingHintOnly > 0
                        ? `✓ All ${stats.total} questions already have Answer Keys! (${stats.missingHintOnly} can generate Hints Only)`
                        : `✓ All ${stats.total} questions have verified Answer Keys & 1-Line Hints!`;
                } else {
                    subTxt.textContent = `${stats.missingAnswer} question${stats.missingAnswer === 1 ? '' : 's'} missing Answer Keys • ${stats.withAnswer} existing keys protected.`;
                }
            }
        }
        updateQuotaBadgesEverywhere();
        animateModalOpen('solverModal');
        if (!waveAnimFrame) waveAnimFrame = requestAnimationFrame(stepAllWavyBars);
        ensureM3MorphLoopRunning();
    },
    minimizeSolverModal() {
        closeCustomDropdown();
        animateModalClose('solverModal', () => {
            if (state.isRunningBackgroundSolver) {
                state.isSolverMinimized = true;
                state.isSolverDockedToRail = false;
                syncMinimizedBarsAndRailUI();
                if (!waveAnimFrame) waveAnimFrame = requestAnimationFrame(stepAllWavyBars);
                ensureM3MorphLoopRunning();
            }
        });
    },
    dockMinimizedBarToRail(kind) {
        closeCustomDropdown();
        if (kind === 'solver' && state.isRunningBackgroundSolver) {
            state.isSolverMinimized = true;
            state.isSolverDockedToRail = true;
            updateRailVerticalProgress('solver', state.lastSolverPct, state.lastSolverCount);
        } else if (kind === 'upload' && state.isExtracting) {
            state.isUploadMinimized = true;
            state.isUploadDockedToRail = true;
            updateRailVerticalProgress('upload', state.lastUploadPct, state.lastUploadCount);
        }
        syncMinimizedBarsAndRailUI();
        ensureM3MorphLoopRunning();
    },
    undockMinimizedBarFromRail(kind) {
        closeCustomDropdown();
        if (kind === 'solver') {
            if (!state.isRunningBackgroundSolver) {
                state.isSolverDockedToRail = false;
                syncMinimizedBarsAndRailUI();
                return;
            }
            state.isSolverDockedToRail = false;
            state.isSolverMinimized = true;
            syncMinimizedBarsAndRailUI();
            if (!waveAnimFrame) waveAnimFrame = requestAnimationFrame(stepAllWavyBars);
            ensureM3MorphLoopRunning();
        } else if (kind === 'upload') {
            if (!state.isExtracting) {
                state.isUploadDockedToRail = false;
                syncMinimizedBarsAndRailUI();
                return;
            }
            state.isUploadDockedToRail = false;
            state.isUploadMinimized = true;
            syncMinimizedBarsAndRailUI();
            if (!waveAnimFrame) waveAnimFrame = requestAnimationFrame(stepAllWavyBars);
            ensureM3MorphLoopRunning();
        }
    },
    closeSolverModal() {
        if (state.isRunningBackgroundSolver) {
            this.minimizeSolverModal();
            return;
        }
        closeCustomDropdown();
        animateModalClose('solverModal');
    },



    // --- Animated Upload Modal ---
    openUploadModal(initialImageBlob = null) {
        closeCustomDropdown();
        if (state.isExtracting && state.isUploadMinimized) {
            this.restoreUploadModal();
            return;
        }
        setUploadButtonsLock(false);
        setUploadStudioExpanded(false);

        if (initialImageBlob) {
            animateModalOpen('uploadModal');
            loadSingleImageForImport(initialImageBlob, initialImageBlob.name || 'Pasted Image');
            return;
        }

        state.importMode = null;
        state.pdfDoc = null;
        state.importRawImg = null;
        document.getElementById('selectedFileLabel').textContent = 'Tap to Select Any 1-Column / 2-Column JEE PDF or Photo (or press Ctrl+V)';
        document.getElementById('selectedFileTypeBadge').textContent = 'Computes local 2D candidate borders & verifies them with Gemini 3.8 Flash';
        document.getElementById('unifiedFileIcon').className = 'ph-duotone ph-cloud-arrow-up text-2xl';
        document.getElementById('pdfSetupSubView').classList.add('hidden');
        document.getElementById('pdfSetupSubView').classList.remove('grid');
        document.getElementById('imageSetupSubView').classList.add('hidden');
        document.getElementById('startExtractBtn').disabled = true;
        document.getElementById('startExtractBtnLbl').textContent = 'Extract Questions';
        animateModalOpen('uploadModal');
    },
    minimizeUploadModal() {
        if (!state.isExtracting) return;
        closeCustomDropdown();
        state.isUploadMinimized = true;
        state.isUploadDockedToRail = false;
        animateModalClose('uploadModal', () => {
            syncMinimizedBarsAndRailUI();
            if (!waveAnimFrame) waveAnimFrame = requestAnimationFrame(stepAllWavyBars);
            ensureM3MorphLoopRunning();
        });
    },
    restoreUploadModal() {
        closeCustomDropdown();
        state.isUploadMinimized = false;
        state.isUploadDockedToRail = false;
        syncMinimizedBarsAndRailUI();
        setUploadStudioExpanded(true);
        animateModalOpen('uploadModal');
        requestAnimationFrame(() => fitExtractPageFrame());
        if (!waveAnimFrame) waveAnimFrame = requestAnimationFrame(stepAllWavyBars);
        ensureM3MorphLoopRunning();
    },
    closeUploadModal() {
        closeCustomDropdown();
        if (!state.isExtracting && !state.isImportingImage) {
            animateModalClose('uploadModal', () => {
                setUploadStudioExpanded(false);
                state.importRawImg = null;
            });
        }
    },

    // --- Animated Image Preview & Smooth Morph into Whiteboard ---
    getActivePopupId: () => state.activePopupId,
    openImagePopup(id, keepContext = false) {
        closeCustomDropdown();
        const q = state.questions.find(i => i.id === Number(id));
        if (!q) return;
        if (!keepContext || !Array.isArray(state.padContextIds) || !state.padContextIds.includes(q.id)) {
            capturePadNavigationContext(q.id);
        }
        state.activePopupId = q.id;
        state.popupSubIdx = isStemQuestion(q) ? 0 : -1;
        state.popupStemCollapsed = false;
        state.isPopupAnimating = false;
        initQuestionTimerIdle();
        renderPopupCarouselSlots();
        animateModalOpen('imagePopupModal', buildQuestionSubLinkHash(q));
        syncUrlHashWithActiveQuestion(q);
    },
    openScratchpadFromPopup(id) {
        if (isVerticalScreen()) {
            toast('Whiteboard is only allowed on horizontal screens.', 'warn');
            return;
        }
        const carrySubIdx = state.popupSubIdx;
        // Smoothly animate the preview card out while morphing the Whiteboard in (skip redundant feed rebuild)
        this.closeImagePopup(true, true);
        setTimeout(() => {
            this.openScratchpad(id, true, 0, carrySubIdx);
        }, 110);
    },
    togglePopupStemCollapse() {
        state.popupStemCollapsed = !state.popupStemCollapsed;
        renderPopupCarouselSlots();
    },
    buildSubQuestionPopupOptions(q, currentSubIdx) {
        return [
            {
                value: '-1',
                label: 'Stem Info Only',
                icon: 'ph-article'
            },
            ...q.subQuestions.map((sq, i) => {
                const marks = [
                    sq.solved ? '✓' : '',
                    sq.starred ? '★' : '',
                    (sq.answerKey && sq.answerKey !== 'Not solved yet') ? 'Key' : ''
                ].filter(Boolean).join(' ');
                return {
                    value: String(i),
                    label: `Sub-Q ${i + 1} • Q.${sq.questionNumber}${marks ? ` (${marks})` : ''}`,
                    icon: sq.solved ? 'ph-check-circle' : 'ph-file-text',
                    dividerTop: i === 0
                };
            }),
            {
                value: '__UNPACK__',
                label: 'Unpack Stem into Separate Questions',
                icon: 'ph-arrows-split',
                dividerTop: true,
                danger: true
            }
        ];
    },
    openPopupSubQMenu(anchorEl) {
        const q = state.questions.find(i => i.id === Number(state.activePopupId));
        if (!q || !isStemQuestion(q)) return;
        const opts = this.buildSubQuestionPopupOptions(q, state.popupSubIdx);
        openCustomDropdown(anchorEl, opts, String(state.popupSubIdx), async (val) => {
            if (val === '__UNPACK__') {
                await this.unpackStemQuestionById(q.id, 'POPUP');
                return;
            }
            const nextIdx = Number(val);
            if (Number.isFinite(nextIdx) && nextIdx !== state.popupSubIdx) {
                initQuestionTimerIdle();
                state.popupSubIdx = nextIdx;
                state.popupStemCollapsed = false;
                renderPopupCarouselSlots();
            }
        });
    },
    openPadSubQMenu(anchorEl) {
        const q = state.questions.find(i => i.id === Number(state.activePadId));
        if (!q || !isStemQuestion(q)) return;
        const opts = this.buildSubQuestionPopupOptions(q, state.padSubIdx);
        openCustomDropdown(anchorEl, opts, String(state.padSubIdx), async (val) => {
            if (val === '__UNPACK__') {
                await this.unpackStemQuestionById(q.id, 'PAD');
                return;
            }
            const nextIdx = Number(val);
            if (Number.isFinite(nextIdx) && nextIdx !== state.padSubIdx) {
                if (!state.wbIsLoading) syncActiveBoardToQuestionGist(true);
                initQuestionTimerIdle();
                state.padSubIdx = nextIdx;
                state.padShowHint = false;
                state.padShowAns = false;
                state.wbSelectedIds = [];
                refreshScratchpadTopBarAndHints();
                loadQuestionBoardInBackground(q);
            }
        });
    },
    async unpackStemQuestionById(qId, origin = 'FEED') {
        const qIdx = state.questions.findIndex(i => i.id === Number(qId));
        if (qIdx === -1) return;
        const stemQ = state.questions[qIdx];
        if (!isStemQuestion(stemQ)) return;
        const ok = await openM3ConfirmDialog({
            title: 'Unpack Question Stem?',
            message: `This separates the Stem info and its ${stemQ.subQuestions.length} subquestions back into individual cards (keeping all answer keys, notes & rough work).`,
            icon: 'ph-arrows-split',
            confirmLabel: 'Unpack'
        });
        if (!ok) return;

        const unpacked = unpackStemIntoQuestions(stemQ);
        state.questions.splice(qIdx, 1, ...unpacked);
        state.wbBoards = {};
        if (origin === 'POPUP') this.closeImagePopup();
        if (origin === 'PAD') this.closeScratchpad();
        scheduleCloudAutoSync();
        toast(`Unpacked stem into ${unpacked.length} individual questions.`, 'success');
    },
    openBulkPackStemMenu(anchorEl) {
        if (state.selectedIds.size < 2) {
            return toast('Select the Question Stem + at least 1 follow-up question first.', 'warn');
        }
        const selectedList = state.questions.filter(q => state.selectedIds.has(q.id));
        const opts = selectedList.map((q, idx) => ({
            value: String(q.id),
            label: `Use Q.${q.questionNumber} as Stem Info (${idx === 0 ? 'First Selected • Recommended' : q.chapter})`,
            icon: idx === 0 ? 'ph-article' : 'ph-file-text'
        }));
        openCustomDropdown(anchorEl, opts, String(selectedList[0].id), (stemIdStr) => {
            const stemId = Number(stemIdStr);
            const stemQ = state.questions.find(q => q.id === stemId);
            if (!stemQ) return;
            const childQs = selectedList.filter(q => q.id !== stemId);
            const childIdSet = new Set(childQs.map(c => c.id));
            packQuestionsIntoStem(stemQ, childQs);
            state.questions = state.questions.filter(q => !childIdSet.has(q.id));
            state.wbBoards = {};
            this.exitMultiSelectMode();
            scheduleCloudAutoSync();
            toast(`Packed Stem + ${stemQ.subQuestions.length} subquestions (Q.${stemQ.questionNumber}) ✓`, 'success');
        });
    },
    openBrPackStemMenu(anchorEl) {
        const idx = brState.currentIdx;
        const cur = brState.questions[idx];
        if (!cur) return;
        const remAfter = brState.questions.length - 1 - idx;
        const opts = [];
        if (remAfter >= 1) opts.push({ value: 'NEXT_1', label: `Pack Current (Stem) + Next 1 Q`, icon: 'ph-stack' });
        if (remAfter >= 2) opts.push({ value: 'NEXT_2', label: `Pack Current (Stem) + Next 2 Qs`, icon: 'ph-stack' });
        if (remAfter >= 3) opts.push({ value: 'NEXT_3', label: `Pack Current (Stem) + Next 3 Qs`, icon: 'ph-stack' });
        if (idx > 0) {
            const prev = brState.questions[idx - 1];
            opts.push({
                value: 'ATTACH_PREV',
                label: `Attach Current Q as Sub-Q to Prev (Q.${prev.questionNumber})`,
                icon: 'ph-arrow-elbow-left-up',
                dividerTop: opts.length > 0
            });
        }
        if (isStemQuestion(cur)) {
            opts.push({
                value: 'UNPACK',
                label: `Unpack Current Stem (${cur.subQuestions.length} Sub-Qs)`,
                icon: 'ph-arrows-split',
                dividerTop: true,
                danger: true
            });
        }
        if (opts.length === 0) return toast('Need at least 2 questions to pack a Stem.', 'info');

        openCustomDropdown(anchorEl, opts, '', (action) => {
            if (action.startsWith('NEXT_')) {
                const cnt = parseInt(action.replace('NEXT_', ''), 10) || 1;
                const children = brState.questions.splice(idx + 1, cnt);
                packQuestionsIntoStem(cur, children);
                if (cur._reviewMeta) cur._reviewMeta.borderNote = `Packed Stem + ${cur.subQuestions.length} Subquestions`;
                brRenderCurrent();
                toast(`Packed Stem + ${cur.subQuestions.length} subquestions ✓`, 'success');
            } else if (action === 'ATTACH_PREV' && idx > 0) {
                const prev = brState.questions[idx - 1];
                const [removed] = brState.questions.splice(idx, 1);
                packQuestionsIntoStem(prev, [removed]);
                if (prev._reviewMeta) prev._reviewMeta.borderNote = `Packed Stem + ${prev.subQuestions.length} Subquestions`;
                brState.currentIdx = idx - 1;
                brRenderCurrent();
                toast(`Attached Q.${removed.questionNumber} to Stem (Q.${prev.questionNumber}) ✓`, 'success');
            } else if (action === 'UNPACK' && isStemQuestion(cur)) {
                const unpacked = unpackStemIntoQuestions(cur).map(u => ({
                    ...u,
                    _skipInReview: false,
                    _origSubject: u.subject,
                    _origChapter: u.chapter,
                    _reviewMeta: { confidence: 0.9, needsReview: false, borderNote: 'Unpacked from Stem' }
                }));
                brState.questions.splice(idx, 1, ...unpacked);
                brRenderCurrent();
                toast(`Unpacked into ${unpacked.length} items.`, 'info');
            }
        });
    },
    closeImagePopup(keepHash = false, skipFeedRefresh = false) {
        closeCustomDropdown();
        stopQuestionTimer();
        state.isPopupAnimating = false;
        const wasOpen = Boolean(state.activePopupId) || !document.getElementById('imagePopupModal')?.classList.contains('hidden');
        animateModalClose('imagePopupModal', () => {
            state.activePopupId = null;
            if (!keepHash) clearQuestionUrlHash();
            if (wasOpen && !skipFeedRefresh) {
                renderAll();
                if (state.hasUnsyncedLocalChanges) scheduleCloudAutoSync(true);
            }
        });
    },
    openSettingsModal(showMissingAlert = false, initialPage = 'HOME') {
        closeCustomDropdown();
        document.getElementById('apiKeyInput').value = getApiKey();
        const currentMod = GEMINI_MODELS.find(m => m.value === getSelectedModel()) || GEMINI_MODELS[0];
        const modLbl = document.getElementById('geminiModelDropdownLabel');
        if (modLbl) modLbl.textContent = currentMod.label;

        const pads = getVerticalPads();
        document.getElementById('padTopInput').value = pads.padTop;
        document.getElementById('padBottomInput').value = pads.padBottom;
        const localUrlInp = document.getElementById('localAiServerUrlInput');
        if (localUrlInp) localUrlInp.value = localStorage.getItem('jee_local_ai_borders_url_v3') || '';
        document.getElementById('githubTokenInput').value = getGithubToken();
        document.getElementById('cloudAutoSyncCheckbox').checked = isCloudAutoSyncEnabled();
        const darkPaperChk = document.getElementById('darkPaperModeChk');
        if (darkPaperChk) darkPaperChk.checked = localStorage.getItem('jee_dark_paper_mode') === 'true';
        const autoSolveChk = document.getElementById('autoSolveHintsCheckbox');
        if (autoSolveChk) autoSolveChk.checked = isAutoSolveHintsEnabled();

        updateQuotaBadgesEverywhere();

        document.getElementById('apiKeyMissingAlert').classList.toggle('hidden', !showMissingAlert);
        updateCloudStatusUI(state.isSyncingCloud ? 'syncing' : 'idle');
        animateModalOpen('settingsModal');
        this.openSettingsPage(showMissingAlert ? 'KEYS' : initialPage, true);
    },
    closeSettingsModal() {
        closeCustomDropdown();
        animateModalClose('settingsModal');
    },

    // --- Animated Clear Vault & Split Modals ---
    confirmClearVault() {
        closeCustomDropdown();
        if (state.questions.length === 0) return toast('Question vault is already empty!', 'info');
        document.getElementById('clearConfirmCount').textContent = state.questions.length;
        const chk = document.getElementById('clearVaultDoubleCheck');
        const btn = document.getElementById('finalClearVaultBtn');
        if (chk) chk.checked = false;
        if (btn) btn.disabled = true;
        animateModalOpen('clearConfirmModal');
    },
    closeClearConfirmModal() {
        animateModalClose('clearConfirmModal');
    },
    openSplitModal(id) {
        closeCustomDropdown();
        const q = state.questions.find(i => i.id === Number(id));
        if (!q) return;
        state.activeSplitId = Number(id);
        document.getElementById('splitPreviewImg').src = q.imageDataUrl;
        document.getElementById('splitCutSlider').value = 50;
        ['splitCutSlider','trimTopSlider','trimBotSlider'].forEach(id => updateM3SliderTrack(document.getElementById(id)));
        document.getElementById('trimTopSlider').value = 0;
        document.getElementById('trimBotSlider').value = 100;
        this.setSplitMode('SPLIT');
        animateModalOpen('splitModal');
    },
    closeSplitModal() {
        closeCustomDropdown();
        animateModalClose('splitModal', () => {
            state.activeSplitId = null;
        });
    },
    openSettingsPage(pageKey = 'HOME', skipAnim = false) {
        closeCustomDropdown();
        const prevKey = state.activeSettingsPage || 'HOME';
        state.activeSettingsPage = pageKey;
        if (pageKey !== 'HOME') {
            BackNav.push('settingsSubpage', () => window.app.openSettingsPage('HOME'));
        } else {
            BackNav.pop('settingsSubpage');
        }
        const allKeys = ['HOME', 'KEYS', 'THEME', 'BACKUP', 'SCANNER'];

        const modalEl = document.getElementById('settingsModal');
        const dialogEl = modalEl?.querySelector('.m3-dialog');
        const stageEl = modalEl?.querySelector('.settings-pages-stage');

        if (this._settingsAnimTimer) {
            clearTimeout(this._settingsAnimTimer);
            this._settingsAnimTimer = null;
        }
        if (this._dialogHeightAnim) {
            this._dialogHeightAnim.cancel();
            this._dialogHeightAnim = null;
        }
        if (stageEl) stageEl.scrollTop = 0;

        // Update header first so its height is consistent
        const backBtn = document.getElementById('settingsBackBtn');
        const headerIcon = document.getElementById('settingsHeaderIcon');
        const titleEl = document.getElementById('settingsHeaderTitle');
        if (pageKey === 'HOME') {
            backBtn.classList.add('hidden'); backBtn.classList.remove('flex');
            headerIcon.classList.remove('hidden');
            titleEl.textContent = 'Settings';
        } else {
            backBtn.classList.remove('hidden'); backBtn.classList.add('flex');
            headerIcon.classList.add('hidden');
            const titles = {
                KEYS: 'API Keys & Cloud Credentials',
                THEME: 'Appearance & Material You Theme',
                BACKUP: 'Cloud Sync, Export & Vault Tools',
                SCANNER: 'Gemini 3.8 Flash Solver & Scanner'
            };
            titleEl.textContent = titles[pageKey] || 'Settings';
        }

        if (skipAnim || prevKey === pageKey || !dialogEl || !stageEl) {
            if (dialogEl) dialogEl.style.height = '';
            allKeys.forEach(p => {
                const el = document.getElementById(`settingsPage_${p}`);
                if (!el) return;
                el.classList.remove('tg-page-push-in', 'tg-page-push-out', 'tg-page-pop-in', 'tg-page-pop-out', 'tg-outgoing-abs');
                el.classList.toggle('hidden', p !== pageKey);
            });
            requestAnimationFrame(() => updateAllSegmentedGliders());
            return;
        }

        const isPushingSubpage = prevKey === 'HOME' && pageKey !== 'HOME';
        const outEl = document.getElementById(`settingsPage_${prevKey}`);
        const inEl = document.getElementById(`settingsPage_${pageKey}`);

        allKeys.forEach(p => {
            if (p !== prevKey && p !== pageKey) {
                const other = document.getElementById(`settingsPage_${p}`);
                if (other) {
                    other.classList.add('hidden');
                    other.classList.remove('tg-page-push-in', 'tg-page-push-out', 'tg-page-pop-in', 'tg-page-pop-out', 'tg-outgoing-abs');
                }
            }
        });

        if (outEl && inEl) {
            // 1. Measure current outer dialog height with outgoing page active
            dialogEl.style.height = '';
            outEl.classList.remove('hidden', 'tg-outgoing-abs', 'tg-page-push-in', 'tg-page-push-out', 'tg-page-pop-in', 'tg-page-pop-out');
            inEl.classList.add('hidden');
            const startDialogH = dialogEl.getBoundingClientRect().height;

            // 2. Detach outgoing page (position: absolute) and unhide incoming page to measure target outer dialog height
            outEl.classList.add('tg-outgoing-abs');
            inEl.classList.remove('hidden', 'tg-outgoing-abs', 'tg-page-push-in', 'tg-page-push-out', 'tg-page-pop-in', 'tg-page-pop-out');
            const endDialogH = dialogEl.getBoundingClientRect().height;

            // 3. Animate outer dialog height + horizontal page slide simultaneously on the GPU
            if (Math.abs(startDialogH - endDialogH) > 1) {
                this._dialogHeightAnim = dialogEl.animate(
                    [
                        { height: `${startDialogH}px` },
                        { height: `${endDialogH}px` }
                    ],
                    {
                        duration: 240,
                        easing: getComputedStyle(document.documentElement).getPropertyValue('--md-sys-motion-spatial-fast').trim() || 'ease-out',
                        fill: 'forwards'
                    }
                );
            }

            outEl.classList.add(isPushingSubpage ? 'tg-page-push-out' : 'tg-page-pop-out');
            inEl.classList.add(isPushingSubpage ? 'tg-page-push-in' : 'tg-page-pop-in');
            requestAnimationFrame(() => updateAllSegmentedGliders());

            this._settingsAnimTimer = setTimeout(() => {
                outEl.classList.add('hidden');
                outEl.classList.remove('tg-page-push-out', 'tg-page-pop-out', 'tg-outgoing-abs');
                inEl.classList.remove('tg-page-push-in', 'tg-page-pop-in');
                if (this._dialogHeightAnim) {
                    this._dialogHeightAnim.cancel();
                    this._dialogHeightAnim = null;
                }
                dialogEl.style.height = '';
                this._settingsAnimTimer = null;
                updateAllSegmentedGliders();
            }, 245);
        }
    },
    getActivePadId: () => state.activePadId,
    openScratchpad(id, keepContext = false, slideDir = 0, initialSubIdx = null) {
        closeCustomDropdown();
        if (isVerticalScreen()) {
            toast('Whiteboard is only allowed on horizontal screens.', 'warn');
            return;
        }
        if (state.activePadId && !state.wbIsLoading) {
            syncActiveBoardToQuestionGist(true);
        }
        const q = state.questions.find(i => i.id === Number(id));
        if (!q) return;
        if (!keepContext || !Array.isArray(state.padContextIds) || !state.padContextIds.includes(q.id)) {
            capturePadNavigationContext(q.id);
        }
        state.activePadId = Number(id);
        state.padSubIdx = isStemQuestion(q)
            ? (typeof initialSubIdx === 'number' && initialSubIdx >= -1 && initialSubIdx < q.subQuestions.length ? initialSubIdx : 0)
            : -1;
        state.padShowHint = false;
        state.padShowAns = false;
        state.blindModeActive = false;
        state.wbSelectedIds = [];
        state.wbScale = 1.0;
        state.wbPanX = 0;
        state.wbPanY = 0;

        initQuestionTimerIdle();
        BackNav.push('scratchpadModal', () => window.app.closeScratchpad(), buildQuestionSubLinkHash(q));
        syncUrlHashWithActiveQuestion(q);
        refreshScratchpadTopBarAndHints();

        const wbModal = document.getElementById('scratchpadModal');
        const wrap = document.getElementById('padCanvasWrap');
        const wasHidden = wbModal.classList.contains('hidden');

        if (wbModal._closeTimer) {
            clearTimeout(wbModal._closeTimer);
            wbModal._closeTimer = null;
        }

        wbModal.classList.remove('hidden', 'wb-exit-anim');
        checkWhiteboardOrientationLock();

        if (wasHidden) {
            wbModal.classList.remove('wb-enter-anim');
            void wbModal.offsetWidth;
            wbModal.classList.add('wb-enter-anim');
            // Let the GPU start the 60fps open animation first before heavy canvas allocation
            setTimeout(() => {
                wbModal.classList.remove('wb-enter-anim');
            }, 250);
            requestAnimationFrame(() => {
                requestAnimationFrame(() => {
                    loadQuestionBoardInBackground(q);
                });
            });
        } else {
            if (slideDir !== 0 && wrap) {
                wrap.classList.remove('wb-question-slide-next', 'wb-question-slide-prev');
                void wrap.offsetWidth;
                wrap.classList.add(slideDir > 0 ? 'wb-question-slide-next' : 'wb-question-slide-prev');
            }
            loadQuestionBoardInBackground(q);
        }
    },
    closeScratchpad() {
        closeCustomDropdown();
        this.toggleFormulaDrawer(false);
        BackNav.pop('scratchpadModal');
        stopQuestionTimer();
        if (state.activePadId && !state.wbIsLoading && !state.blindModeActive) {
            syncActiveBoardToQuestionGist(true);
        }
        state.wbLoadToken++;
        setWhiteboardLoadingLock(false);
        state.wbSelectedIds = [];
        state.activePadId = null;
        state.blindModeActive = false;
        clearQuestionUrlHash();

        // Update lightweight counters only; individual cards are already updated in-place via toggleQBool!
        refreshCountsAndDrawerOnly();

        const wbModal = document.getElementById('scratchpadModal');
        if (wbModal && !wbModal.classList.contains('hidden')) {
            wbModal.classList.remove('wb-enter-anim');
            wbModal.classList.add('wb-exit-anim');
            if (wbModal._closeTimer) clearTimeout(wbModal._closeTimer);
            wbModal._closeTimer = setTimeout(() => {
                wbModal.classList.add('hidden');
                wbModal.classList.remove('wb-exit-anim');
                wbModal._closeTimer = null;
                // Only rebuild feed if status/tag filter requires hiding solved/unsolved cards
                if (state.status !== 'ALL' || state.tagFilter !== 'ALL') {
                    requestAnimationFrame(() => renderFeed());
                }
            }, 185);
        }
    },

    // --- Animated Whiteboard Open, Close & 3-Finger Slide Navigation ---
    navigatePadQuestion(dir) {
        closeCustomDropdown();
        const q = state.questions.find(i => i.id === Number(state.activePadId));
        if (!q) return;
        const activeList = getLockedPadContextList(q.id);
        const idx = activeList.findIndex(item => item.id === q.id);
        const nextQ = activeList[idx + dir];
        if (!nextQ) {
            return toast(dir > 0 ? 'Reached last question in current filter' : 'At first question in current filter', 'info');
        }
        this.openScratchpad(nextQ.id, true, dir);
    },

    stopBackgroundSolver() {
        if (!state.isRunningBackgroundSolver) return;
        state.stopSolverRequested = true;
        try { state.solverAbortController?.abort(); } catch (_) {}
        appendSolverLog('🛑 Solver stopped by user.', 'error');
        toast('Stopped AI Solver.', 'warn');
    },

    openPaperMenu(anchorEl) {
        const paperMap = new Map();
        let totalSolved = 0;
        state.questions.forEach(q => {
            const p = q.paperName || 'Default Paper';
            if (!paperMap.has(p)) paperMap.set(p, { total: 0, solved: 0 });
            const st = paperMap.get(p);
            st.total++;
            if (q.solved) {
                st.solved++;
                totalSolved++;
            }
        });
        const totalAll = state.questions.length;
        const sortedPapers = Array.from(paperMap.entries()).sort((a, b) =>
            a[0].localeCompare(b[0], undefined, { numeric: true, sensitivity: 'base' })
        );
        const opts = [
            {
                value: 'ALL',
                label: 'All Papers',
                icon: 'ph-folders',
                badge: `${totalSolved}/${totalAll}`,
                progressPct: totalAll > 0 ? (totalSolved / totalAll) * 100 : 0,
                pinnedTop: true
            },
            ...sortedPapers.map(([p, st]) => ({
                value: p,
                label: p,
                badge: `${st.solved}/${st.total}`,
                progressPct: st.total > 0 ? (st.solved / st.total) * 100 : 0
            })),
            {
                value: '__MANAGE__',
                label: 'Manage Papers & Answer Keys',
                icon: 'ph-sliders-horizontal',
                pinnedFooter: true
            }
        ];
        openCustomDropdown(anchorEl, opts, state.paper, (val) => {
            if (val === '__MANAGE__') this.openPaperManagerModal();
            else this.setPaper(val);
        });
    },
    openSortMenu(anchorEl) {
        openCustomDropdown(anchorEl, SORT_MODES, state.sortBy, (val, _lbl, picked) => {
            state.sortBy = val;
            const el = document.getElementById('sortDropdownLabel');
            if (el && picked) el.textContent = picked.short;
            sortAndRefreshQuestions(false);
        });
    },
    openCardSubjMenu(id, anchorEl) {
        const q = state.questions.find(i => i.id === Number(id));
        if (!q) return;
        const opts = [
            { value: 'Physics', label: 'Physics' },
            { value: 'Chemistry', label: 'Chemistry' },
            { value: 'Mathematics', label: 'Mathematics' }
        ];
        openCustomDropdown(anchorEl, opts, q.subject, (val) => this.updateQField(id, 'subject', val));
    },
    openCardChapMenu(id, anchorEl) {
        const q = state.questions.find(i => i.id === Number(id));
        if (!q) return;
        const chaps = JEE_CHAPTERS[q.subject] || JEE_CHAPTERS.Physics;
        const opts = chaps.map(c => ({ value: c, label: c }));
        openCustomDropdown(anchorEl, opts, q.chapter, (val) => this.updateQField(id, 'chapter', val));
    },
    openQuestionTagMenu(id, anchorEl) {
        const q = state.questions.find(i => i.id === Number(id));
        if (!q) return;
        const isPadOpen = !document.getElementById('scratchpadModal')?.classList.contains('hidden');
        const isPopupOpen = !document.getElementById('imagePopupModal')?.classList.contains('hidden');
        const activeSub = isPadOpen
            ? getActiveSubQuestion(q, state.padSubIdx)
            : (isPopupOpen ? getActiveSubQuestion(q, state.popupSubIdx) : null);
        const target = activeSub || q;

        openCustomDropdown(anchorEl, QUESTION_TAGS, target.noteTag || '', (val) => {
            const cleanTag = val || '';
            target.noteTag = cleanTag;
            // Keep parent noteTag synced with first tagged subquestion so feed tag filters also surface tagged stems
            if (activeSub) {
                q.noteTag = q.subQuestions.find(sq => sq.noteTag)?.noteTag || '';
            }
            if (isPadOpen) refreshScratchpadTopBarAndHints();
            if (isPopupOpen) renderPopupCarouselSlots();

            if (state.tagFilter === 'ALL' || state.tagFilter === q.noteTag) {
                const cardEl = document.querySelector(`article[data-card-id="${q.id}"]`);
                if (cardEl) {
                    const existingBadge = cardEl.querySelector('.card-tag-badge');
                    if (q.noteTag) {
                        if (existingBadge) {
                            existingBadge.textContent = q.noteTag;
                        } else {
                            const dropGroup = cardEl.querySelector('.m3-card-dropdown-group');
                            if (dropGroup) {
                                dropGroup.insertAdjacentHTML(
                                    'afterend',
                                    `<button type="button" onclick="event.stopPropagation(); window.app.openQuestionTagMenu(${q.id}, this)" class="card-tag-badge px-2 py-0.5 rounded-full m3-primary-pill text-[9.5px] font-extrabold shrink-0">${escapeHtml(q.noteTag)}</button>`
                                );
                            }
                        }
                    } else if (existingBadge) {
                        existingBadge.remove();
                    }
                }
            } else {
                renderFeed();
            }
            scheduleCloudAutoSync(true);
        });
    },
    openGeminiModelMenu(anchorEl) {
        openCustomDropdown(anchorEl, GEMINI_MODELS, getSelectedModel(), (val, lbl) => {
            state.selectedModel = val;
            localStorage.setItem('jee_gemini_model', val);
            const labelEl = document.getElementById('geminiModelDropdownLabel');
            if (labelEl) labelEl.textContent = lbl;
            const subHdr = document.getElementById('solverModalSubHeader');
            if (subHdr) subHdr.textContent = `Model: ${val} • Rate Limit Guard: Max ${MAX_DAILY_REQ_IST}/day (IST), Max ${MAX_RPM_REQ}/min`;
            toast(`Switched active model to ${val}`, 'success');
        });
    },
    openInsertShapeMenu(anchorEl) {
        if (state.wbIsLoading) return;
        openCustomDropdown(anchorEl, PRESET_SHAPES, '', (shapeType) => {
            this.insertPresetShape(shapeType);
        });
    },
    openInkStyleMenu(anchorEl) {
        if (state.wbIsLoading || !anchorEl) return;
        const menu = document.getElementById('customDropdownMenu');
        const backdrop = document.getElementById('customDropdownBackdrop');
        if (!menu || !backdrop) return;

        if (activeDropdownAnchorEl === anchorEl && !menu.classList.contains('hidden')) {
            closeCustomDropdown();
            return;
        }
        if (activeDropdownAnchorEl) activeDropdownAnchorEl.classList.remove('is-dropdown-open');
        activeDropdownAnchorEl = anchorEl;
        anchorEl.classList.add('is-dropdown-open');

        const isHighlighter = state.wbTool === 'HIGHLIGHTER';
        const palette = isHighlighter ? HIGHLIGHTER_COLORS : WHITEBOARD_COLORS;
        const activeCol = isHighlighter ? state.highlighterColor : state.inkColor;

        const renderInkPopoverBody = () => {
            const curCol = isHighlighter ? state.highlighterColor : state.inkColor;
            menu.classList.remove('has-rich-rows');
            menu.classList.add('is-ink-popover');
            menu.innerHTML = `
                <div class="space-y-1.5">
                    <div class="text-[10px] font-extrabold uppercase tracking-wider m3-text-muted px-0.5">${isHighlighter ? 'Highlighter Color' : 'Pen Ink Color'}</div>
                    <div class="m3-ink-swatch-grid ${isHighlighter ? 'is-five' : ''}">
                        ${palette.map(c => {
                            const sel = String(c.value).toLowerCase() === String(curCol).toLowerCase();
                            const checkColor = isHighlighter ? '#0f172a' : '#ffffff';
                            return `
                                <button type="button" data-ink-col="${c.value}" title="${escapeHtml(c.label)}" class="m3-ink-swatch-btn ${sel ? 'is-selected' : ''}" style="background:${c.value};">
                                    ${sel ? `<i class="ph-bold ph-check text-xs" style="color:${checkColor};"></i>` : ''}
                                </button>
                            `;
                        }).join('')}
                    </div>
                </div>
                ${!isHighlighter ? `
                <div class="space-y-1.5">
                    <div class="text-[10px] font-extrabold uppercase tracking-wider m3-text-muted px-0.5">Stroke Thickness</div>
                    <div class="m3-ink-width-row">
                        ${STROKE_WIDTHS.map(w => {
                            const sel = Math.abs(Number(state.strokeWidth) - Number(w.value)) < 0.15;
                            const dotPx = w.value <= 2.5 ? 4 : (w.value <= 4 ? 6 : 9);
                            return `
                                <button type="button" data-ink-w="${w.value}" class="m3-ink-width-pill ${sel ? 'is-selected' : ''}" title="${escapeHtml(w.label)}">
                                    <span class="m3-ink-width-dot" style="width:${dotPx}px; height:${dotPx}px;"></span>
                                    <span>${escapeHtml(w.short)}</span>
                                </button>
                            `;
                        }).join('')}
                    </div>
                </div>` : ''}
            `;

            menu.querySelectorAll('[data-ink-col]').forEach(btn => {
                btn.onclick = (e) => {
                    e.stopPropagation();
                    const col = btn.getAttribute('data-ink-col');
                    if (isHighlighter) {
                        state.highlighterColor = col;
                        const dot = document.getElementById('activeInkColorDot');
                        if (dot) dot.style.background = col;
                    } else {
                        this.setInk(col);
                    }
                    renderInkPopoverBody();
                };
            });
            menu.querySelectorAll('[data-ink-w]').forEach(btn => {
                btn.onclick = (e) => {
                    e.stopPropagation();
                    this.setStrokeWidth(Number(btn.getAttribute('data-ink-w')));
                    renderInkPopoverBody();
                };
            });
        };

        renderInkPopoverBody();
        backdrop.classList.remove('hidden');
        menu.classList.remove('hidden');

        const rect = anchorEl.getBoundingClientRect();
        const targetW = isHighlighter ? 220 : 244;
        menu.style.width = `${targetW}px`;
        const menuW = menu.offsetWidth || targetW;
        const menuH = menu.offsetHeight || 130;
        let left = rect.left + (rect.width - menuW) / 2;
        left = Math.max(10, Math.min(window.innerWidth - menuW - 10, left));
        let top = rect.top - menuH - 10;
        if (top < 12) top = Math.min(window.innerHeight - menuH - 12, rect.bottom + 8);
        menu.style.left = `${Math.round(left)}px`;
        menu.style.top = `${Math.round(top)}px`;
    },
    openWhiteboardMoreMenu(anchorEl) {
        const container = getActiveBoardContainer();
        const opts = [
            { value: 'GRID', label: `Switch Grid (${state.wbGridMode})`, icon: 'ph-grid-four' },
            { value: 'ADD_PAGE', label: `Add Blank Page (${container.pages.length})`, icon: 'ph-file-plus' },
            { value: 'EXPORT_FULL_PDF', label: `Export Solution PDF (${container.pages.length}p)`, icon: 'ph-file-pdf', dividerTop: true },
            { value: 'EXPORT_FULL_PNG', label: 'Export Full Solution PNG', icon: 'ph-images' },
            { value: 'EXPORT_PNG', label: 'Current View PNG', icon: 'ph-image' },
            ...(container.pages.length > 1 ? [{ value: 'DEL_PAGE', label: `Delete Page ${container.currentPage + 1}`, icon: 'ph-trash', danger: true, dividerTop: true }] : []),
            { value: 'CLEAR_PAGE', label: 'Clear Page Ink', icon: 'ph-eraser', danger: true, dividerTop: container.pages.length <= 1 }
        ];
        openCustomDropdown(anchorEl, opts, '', (action) => {
            if (action === 'GRID') this.cycleWhiteboardGrid();
            else if (action === 'EXPORT_FULL_PDF') this.exportWhiteboardFullSolution('PDF');
            else if (action === 'EXPORT_FULL_PNG') this.exportWhiteboardFullSolution('PNG');
            else if (action === 'EXPORT_PNG') this.exportWhiteboardPng();
            else if (action === 'ADD_PAGE') this.addWhiteboardPage();
            else if (action === 'DEL_PAGE') this.deleteCurrentWhiteboardPage();
            else if (action === 'CLEAR_PAGE') this.clearInk();
        });
    },

    toggleEliminateOption(optLetter, explicitQId = null) {
        const isPad = !document.getElementById('scratchpadModal')?.classList.contains('hidden');
        const targetId = explicitQId || state.activePadId || state.activePopupId;
        const q = state.questions.find(i => i.id === Number(targetId));
        if (!q) return;
        const target = getActiveSubOrParent(q, isPad ? state.padSubIdx : state.popupSubIdx);
        if (!Array.isArray(target.eliminatedOptions)) target.eliminatedOptions = [];
        if (target.eliminatedOptions.includes(optLetter)) {
            target.eliminatedOptions = target.eliminatedOptions.filter(o => o !== optLetter);
        } else {
            target.eliminatedOptions.push(optLetter);
        }
        if (!document.getElementById('scratchpadModal')?.classList.contains('hidden')) {
            refreshScratchpadTopBarAndHints();
        }
        if (!document.getElementById('imagePopupModal')?.classList.contains('hidden')) {
            renderPopupCarouselSlots();
        }
        scheduleCloudAutoSync(true);
    },
    pickRandomQuestion() {
        const list = getFiltered();
        if (list.length === 0) return toast('No questions in the current filter.', 'warn');
        const pick = list[Math.floor(Math.random() * list.length)];
        this.openImagePopup(pick.id);
    },

    toggleQuestionTimer() {
        state.timerPaused = !state.timerPaused;
        if (!state.timerPaused && !state.timerInterval) {
            ensureTimerTicking();
        }
        updateTimerUI();
    },
    resetQuestionTimer() {
        const isPad = Boolean(state.activePadId);
        const activeId = state.activePadId || state.activePopupId;
        const q = state.questions.find(i => i.id === Number(activeId));
        if (!q) return;
        const target = getActiveSubOrParent(q, isPad ? state.padSubIdx : state.popupSubIdx);
        if (state.blindModeActive) target.reattemptTime = 0;
        else {
            target.timeSpent = 0;
            if (target !== q) syncStemAggregateStatus(q);
        }
        state.timerPaused = true;
        clearInterval(state.timerInterval);
        state.timerInterval = null;
        updateTimerUI();
        scheduleCloudAutoSync(true);
    },

    stepNumericInput(inputId, delta) {
        const el = document.getElementById(inputId);
        if (!el) return;
        const min = el.min !== '' ? Number(el.min) : -Infinity;
        const max = el.max !== '' ? Number(el.max) : Infinity;
        const curr = Number(el.value) || 0;
        const next = Math.max(min, Math.min(max, curr + Number(delta)));
        el.value = String(next);
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
    },
    handleFeedScroll(el) {
        if (activeDropdownAnchorEl) closeCustomDropdown();
        if (!el) return;
        const st = el.scrollTop;
        const nowScrolled = st > 8;
        if (nowScrolled !== feedLastScrolledFlag) {
            feedLastScrolledFlag = nowScrolled;
            document.getElementById('mainTopAppBar')?.classList.toggle('is-scrolled', nowScrolled);
        }
        invalidateChapterMorphGeo();
    scheduleChapterMorphSync();
        if (!state.fabMenuOpen) {
            const wantCollapse = st > state.lastScrollTop + 10 && st > 45;
            const wantExpand = st < state.lastScrollTop - 6 || st < 35;
            if (wantCollapse && !feedLastFabCollapsed) {
                feedLastFabCollapsed = true;
                document.getElementById('extendedAddPdfFab')?.classList.add('fab-collapsed');
            } else if (wantExpand && feedLastFabCollapsed) {
                feedLastFabCollapsed = false;
                document.getElementById('extendedAddPdfFab')?.classList.remove('fab-collapsed');
            }
        }
        state.lastScrollTop = Math.max(0, st);
    },
    toggleFabMenu(force) {
        closeCustomDropdown();
        const next = typeof force === 'boolean' ? force : !state.fabMenuOpen;
        state.fabMenuOpen = next;
        document.getElementById('m3FabHost')?.classList.toggle('is-menu-open', next);
        document.getElementById('mobileDockFabBtn')?.classList.toggle('is-open', next);
        document.getElementById('fabMenuBackdrop')?.classList.toggle('hidden', !next);
        if (next) BackNav.push('fabMenu', () => window.app.toggleFabMenu(false));
        else BackNav.pop('fabMenu');
    },
    toggleDarkPaperQuick() {
        const next = !document.documentElement.classList.contains('m3-dark-paper');
        applyDarkPaperMode(next, true);
        renderFeed();
        toast(`Soft Dark Paper ${next ? 'ON' : 'OFF'}`, 'info');
    },
    resetAllFilters() {
        state.subject = 'ALL';
        state.chapter = 'ALL';
        state.paper = 'ALL';
        state.tagFilter = 'ALL';
        state.status = 'ALL';
        state.search = '';
        const inp = document.getElementById('searchBox');
        if (inp) inp.value = '';
        document.getElementById('clearSearchBtn')?.classList.add('hidden');
        renderAll();
        triggerWorkspacePlaneTransition('ELEVATE');
    },
    toggleQuickThemeMode() {
        const nextMode = getThemeMode() === 'dark' ? 'light' : 'dark';
        this.setThemeMode(nextMode);
    },
    openCloudSplitMenu(anchorEl) {
        const opts = [
            { value: 'PUSH', label: 'Push to Cloud', icon: 'ph-cloud-arrow-up' },
            { value: 'PULL', label: 'Pull from Cloud', icon: 'ph-cloud-arrow-down' },
            { value: 'BULK_AK', label: 'Bulk Answer Key Importer', icon: 'ph-key', dividerTop: true },
            { value: 'PAPERS', label: 'Manage Papers', icon: 'ph-files' },
            { value: 'SELECT', label: state.multiSelectMode ? 'Exit Multi-Select' : 'Select Questions', icon: state.multiSelectMode ? 'ph-x-circle' : 'ph-checks' },
            { value: 'PDF', label: 'Export Revision PDF', icon: 'ph-file-pdf', dividerTop: true },
            { value: 'EXPORT', label: 'Export JSON Backup', icon: 'ph-download-simple' },
            { value: 'DEDUP', label: 'Remove Duplicates', icon: 'ph-stack', dividerTop: true },
            { value: 'OCR', label: 'Re-Index OCR', icon: 'ph-text-T' },
            { value: 'SHORTCUTS', label: 'Keyboard Shortcuts (?)', icon: 'ph-keyboard', dividerTop: true }
        ];
        openCustomDropdown(anchorEl, opts, '', (act) => {
            if (act === 'PUSH') this.pushToCloudGist(true);
            else if (act === 'PULL') this.pullFromCloudGist(true);
            else if (act === 'BULK_AK') this.openBulkAnswerKeyModal();
            else if (act === 'SELECT') this.toggleMultiSelectMode();
            else if (act === 'PAPERS') this.openPaperManagerModal();
            else if (act === 'PDF') this.openPdfExportModal('FILTERED');
            else if (act === 'EXPORT') this.exportBackupJson();
            else if (act === 'DEDUP') this.runDeduplication(true);
            else if (act === 'OCR') this.runBackgroundLocalOcrForExistingQuestions(true);
            else if (act === 'SHORTCUTS') this.openShortcutsModal();
        });
    },

    toggleDrawer(force) {
        closeCustomDropdown();
        const d = document.getElementById('chaptersDrawer');
        const b = document.getElementById('drawerBackdrop');
        if (!d || !b) return;
        const isClosed = d.classList.contains('-translate-x-[112%]') || d.classList.contains('-translate-x-full');
        const open = typeof force === 'boolean' ? force : isClosed;
        d.classList.remove('-translate-x-full');
        d.classList.toggle('-translate-x-[112%]', !open);
        b.classList.toggle('hidden', !open);
        if (open) BackNav.push('chaptersDrawer', () => window.app.toggleDrawer(false));
        else BackNav.pop('chaptersDrawer');
    },
    selectSubjectChapter(subj, chap) {
        const changed = state.subject !== subj || state.chapter !== chap;
        state.subject = subj;
        state.chapter = chap;
        this.toggleDrawer(false);
        renderAll();
        if (changed) triggerWorkspacePlaneTransition('ELEVATE');
    },
    clearActiveChapterFilter() {
        if (state.chapter === 'ALL') return;
        state.chapter = 'ALL';
        renderAll();
        triggerWorkspacePlaneTransition('ELEVATE');
    },
    setTagFilter(tag) {
        const nextTag = tag || 'ALL';
        const changed = state.tagFilter !== nextTag;
        state.tagFilter = nextTag;
        renderAll();
        if (changed) triggerWorkspacePlaneTransition('ELEVATE');
    },
    setStatus(st) {
        if (state.status === st) return;
        const oldIdx = STATUS_ORDER_INDEX[state.status] ?? 0;
        const newIdx = STATUS_ORDER_INDEX[st] ?? 0;
        const dirMode = newIdx >= oldIdx ? 'RIGHT' : 'LEFT';
        state.status = st;
        renderAll();
        triggerWorkspacePlaneTransition(dirMode);
    },
    setPaper(p) {
        const changed = state.paper !== p;
        state.paper = p;
        renderAll();
        if (changed) triggerWorkspacePlaneTransition('ELEVATE');
    },
    setSearch(v) {
        state.search = v || '';
        const hasText = Boolean(state.search.trim());
        document.getElementById('clearSearchBtn')?.classList.toggle('hidden', !hasText);
        const cmdBtn = document.getElementById('cmdPaletteTriggerBtn');
        if (cmdBtn) {
            cmdBtn.classList.toggle('hidden', hasText);
            cmdBtn.classList.toggle('sm:inline-flex', !hasText);
        }
        clearTimeout(this._searchDebounceTimer);
        this._searchDebounceTimer = setTimeout(() => renderFeed(), 160);
    },
    clearSearch() {
        clearTimeout(this._searchDebounceTimer);
        state.search = '';
        const inp = document.getElementById('searchBox');
        if (inp) inp.value = '';
        document.getElementById('clearSearchBtn')?.classList.add('hidden');
        const cmdBtn = document.getElementById('cmdPaletteTriggerBtn');
        if (cmdBtn) {
            cmdBtn.classList.add('hidden', 'sm:inline-flex');
        }
        renderFeed();
    },
    renderDrawerChapters,
    runBackgroundLocalOcrForExistingQuestions,
    runBackgroundAnswerAndHintGenerator,

    setMaterialTheme(hexColor) {
        applyMaterialThemeFromSeed(hexColor, getThemeMode(), true);
        toast(`Applied Material 3 Expressive Theme (${hexColor.toUpperCase()})`, 'success');
    },
    openCustomColorPicker() {
        closeCustomDropdown();
        initCustomColorPickerEvents();
        const currHex = localStorage.getItem('jee_m3_seed_color') || '#4f46e5';
        cpState.origHex = currHex;
        cpState.hex = currHex;
        const rgb = hexToRgbObj(currHex);
        const hsv = rgbToHsv(rgb.r, rgb.g, rgb.b);
        cpState.h = hsv.h;
        cpState.s = hsv.s;
        cpState.v = Math.max(0.15, hsv.v);
        animateModalOpen('customColorPickerModal');
        requestAnimationFrame(() => cpDrawCanvasesAndUI(false));
    },
    cpPickPreset(hex) {
        const rgb = hexToRgbObj(hex);
        const hsv = rgbToHsv(rgb.r, rgb.g, rgb.b);
        cpState.h = hsv.h;
        cpState.s = hsv.s;
        cpState.v = hsv.v;
        cpDrawCanvasesAndUI(true);
    },
    cpOnHexInput(rawVal) {
        let v = String(rawVal || '').trim();
        if (v && !v.startsWith('#')) v = '#' + v;
        if (/^#[0-9A-Fa-f]{6}$/.test(v)) {
            const rgb = hexToRgbObj(v);
            const hsv = rgbToHsv(rgb.r, rgb.g, rgb.b);
            cpState.h = hsv.h;
            cpState.s = hsv.s;
            cpState.v = hsv.v;
            cpDrawCanvasesAndUI(true);
        }
    },
    closeCustomColorPicker(apply = false) {
        const modal = document.getElementById('customColorPickerModal');
        if (!modal || modal.classList.contains('hidden')) return;
        if (apply) {
            applyMaterialThemeFromSeed(cpState.hex, getThemeMode(), true);
            toast(`Applied Custom Theme (${cpState.hex.toUpperCase()})`, 'success');
        } else {
            applyMaterialThemeFromSeed(cpState.origHex, getThemeMode(), false);
        }
        animateModalClose('customColorPickerModal');
    },
    setThemeMode(mode) {
        applyMaterialThemeFromSeed(localStorage.getItem('jee_m3_seed_color') || '#4f46e5', mode);
        toast(`Switched to Material 3 Expressive ${mode === 'light' ? 'Light' : 'Dark'} Mode`, 'success');
    },
    toggleDarkPaperMode(enabled) {
        applyDarkPaperMode(enabled, true);
        toast(`Soft Dark Paper ${enabled ? 'ON' : 'OFF'}`, 'info');
    },

    syncFullscreenIcons() {
        const isFs = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
        const icon1 = document.getElementById('fullscreenIcon');
        const icon2 = document.getElementById('wbFullscreenIcon');
        if (icon1) icon1.className = isFs ? 'ph-bold ph-corners-in text-sm' : 'ph-bold ph-corners-out text-sm';
        if (icon2) icon2.className = isFs ? 'ph-bold ph-corners-in' : 'ph-bold ph-corners-out';
    },
    toggleFullscreen() {
        const docEl = document.documentElement;
        const isFs = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
        if (!isFs) {
            const req = docEl.requestFullscreen || docEl.webkitRequestFullscreen;
            if (req) {
                Promise.resolve(req.call(docEl)).then(() => this.syncFullscreenIcons()).catch(err => toast(`Fullscreen error: ${err.message}`, 'warn'));
            }
        } else {
            const exit = document.exitFullscreen || document.webkitExitFullscreen;
            if (exit) {
                Promise.resolve(exit.call(document)).then(() => this.syncFullscreenIcons()).catch(() => {});
            }
        }
    },

    pushToCloudGist,
    pullFromCloudGist,
    handleCloudBadgeClick() {
        if (!getGithubToken()) pullFromCloudGist(true);
        else pushToCloudGist(true);
    },
    toggleVisibility(inputId, iconId) {
        const inp = document.getElementById(inputId);
        const icon = document.getElementById(iconId);
        if (!inp || !icon) return;
        const isPwd = inp.type === 'password';
        inp.type = isPwd ? 'text' : 'password';
        icon.className = isPwd ? 'ph-bold ph-eye-slash text-base' : 'ph-bold ph-eye text-base';
    },

    onUnifiedFileSelected,
    startUnifiedImportAction() {
        if (state.importMode === 'PDF') {
            startPdfExtraction();
        } else if (state.importMode === 'IMAGE') {
            this.saveImportedImageQuestion();
        }
    },
    cancelPdfExtraction,
    autoDetectImageAngle() {
        if (!state.importRawImg) return;
        const angle = estimateImageSkewAngle(state.importRawImg);
        state.importDeskewAngle = angle;
        document.getElementById('imageDeskewSlider').value = angle;
        updateM3SliderTrack(document.getElementById('imageDeskewSlider'));
        document.getElementById('imageDeskewVal').textContent = `${angle}°`;
        renderDeskewedAndCleanedImage(state.importRawImg, angle, document.getElementById('imageCleanContrastChk').checked);
    },
    updateImageDeskewPreview(val) {
        if (!state.importRawImg) return;
        const angle = val !== undefined ? Number(val) : Number(document.getElementById('imageDeskewSlider').value);
        state.importDeskewAngle = angle;
        document.getElementById('imageDeskewVal').textContent = `${angle.toFixed(1)}°`;
        renderDeskewedAndCleanedImage(state.importRawImg, angle, document.getElementById('imageCleanContrastChk').checked);
    },
    async saveImportedImageQuestion() {
        if (!state.importRawImg || state.isImportingImage) return;
        state.isImportingImage = true;
        const btn = document.getElementById('startExtractBtn');
        const lbl = document.getElementById('startExtractBtnLbl');
        if (btn) btn.disabled = true;
        if (lbl) lbl.textContent = 'Processing...';

        try {
            const workCanvas = renderDeskewedAndCleanedImage(
                state.importRawImg,
                state.importDeskewAngle,
                document.getElementById('imageCleanContrastChk').checked
            );
            const trimmed = autoTrim2DWhitespace(workCanvas);
            const dataUrl = trimmed.toDataURL('image/jpeg', 0.88);
            const base64Jpeg = dataUrl.split(',')[1];

            const paperName = document.getElementById('imgImportPaperInput').value.trim() || 'Imported Images';
            let qNum = document.getElementById('imgImportQNumInput').value.trim();
            let subj = state.subject !== 'ALL' ? state.subject : 'Physics';
            let chap = state.chapter !== 'ALL' ? state.chapter : (JEE_CHAPTERS[subj]?.[0] || 'General');
            let ansKey = '', hintTxt = '';

            if (document.getElementById('imgImportAiClassifyChk').checked && getApiKey()) {
                const aiInfo = await classifyAndSolveImportedImageWithGemini(base64Jpeg);
                if (aiInfo) {
                    if (!qNum && aiInfo.questionNumber) qNum = String(aiInfo.questionNumber).replace(/[^0-9a-zA-Z]/g, '');
                    if (['Physics', 'Chemistry', 'Mathematics'].includes(aiInfo.subject)) subj = aiInfo.subject;
                    if (aiInfo.chapter) chap = aiInfo.chapter;
                    ansKey = aiInfo.answerKey || '';
                    hintTxt = aiInfo.hint || '';
                }
            }

            const ocrTxt = await recognizeImageTextWithTesseract(trimmed);
            const finalQNum = qNum || `${state.questions.length + 1}`;

            state.questions.push({
                id: generateUniqueId(),
                uid: generateQuestionUid(),
                questionNumber: finalQNum,
                subject: subj,
                chapter: chap,
                paperName,
                page: 1,
                imageDataUrl: dataUrl,
                aspectRatio: trimmed.height / (trimmed.width || 1),
                ocrText: ocrTxt || `Q.${finalQNum}`,
                firstLineSnippet: '',
                lastLineSnippet: '',
                hint: hintTxt,
                answerKey: ansKey,
                whiteboardData: null,
                timeSpent: 0,
                reattemptTime: 0,
                noteTag: '',
                eliminatedOptions: [],
                solved: false,
                starred: false,
                isStitched: false,
                continuesToNextPage: false,
                createdAt: Date.now()
            });

            state.isImportingImage = false;
            this.closeUploadModal();
            scheduleCloudAutoSync(false);
            toast(`Added Q.${finalQNum} (${subj} • ${chap})!`, 'success');
        } catch (err) {
            toast('Failed to import image: ' + err.message, 'warn');
        } finally {
            state.isImportingImage = false;
            if (btn) btn.disabled = false;
            if (lbl) lbl.textContent = 'Add Question Image';
        }
    },

    navigatePopupQuestion(dir) {
        closeCustomDropdown();
        animatePopupCarouselToNeighbor(dir);
    },
    togglePopupQuestionBool(field, qId = null) {
        const targetId = qId || state.activePopupId;
        const q = state.questions.find(i => i.id === Number(targetId));
        if (!q) return;
        const sub = getActiveSubQuestion(q, state.popupSubIdx);
        if (sub) {
            sub[field] = !sub[field];
            syncStemAggregateStatus(q);
            scheduleCloudAutoSync(true);
            refreshCountsAndDrawerOnly();
        } else {
            this.toggleQBool(q.id, field);
        }
        renderPopupCarouselSlots();
    },
    async saveSettings(closeModalAfter = true) {
        closeCustomDropdown();
        const key = document.getElementById('apiKeyInput').value.trim();
        const model = getSelectedModel();
        const padTop = Math.max(0, Number(document.getElementById('padTopInput').value) ?? 10);
        const padBottom = Math.max(0, Number(document.getElementById('padBottomInput').value) ?? 10);
        const ghToken = document.getElementById('githubTokenInput').value.trim();
        const autoSync = document.getElementById('cloudAutoSyncCheckbox').checked;
        const autoSolve = document.getElementById('autoSolveHintsCheckbox')?.checked ?? true;

        localStorage.setItem('jee_gemini_api_key', key);
        localStorage.setItem('jee_gemini_model', model);
        localStorage.setItem('jee_pad_top', String(padTop));
        localStorage.setItem('jee_pad_bottom', String(padBottom));
        const localUrlVal = document.getElementById('localAiServerUrlInput')?.value.trim() || '';
        if (window.JEELocalAIBorders?.setServerUrl) window.JEELocalAIBorders.setServerUrl(localUrlVal);
        localStorage.setItem('jee_github_pat', ghToken);
        localStorage.setItem('jee_cloud_autosync', String(autoSync));
        localStorage.setItem('jee_auto_solve_hints', String(autoSolve));

        updateApiKeyIndicator();
        updateCloudStatusUI('idle');
        if (closeModalAfter) this.closeSettingsModal();
        toast('Settings Saved!', 'success');

        if (ghToken) {
            if (state.questions.length === 0) await pullFromCloudGist(true);
            else if (autoSync) scheduleCloudAutoSync();
        }
    },

    toggleQBool(id, field) {
        const q = state.questions.find(i => i.id === Number(id));
        if (!q) return;
        q[field] = !q[field];

        const isOverlayOpen = !document.getElementById('scratchpadModal')?.classList.contains('hidden') ||
                              !document.getElementById('imagePopupModal')?.classList.contains('hidden');
        const stillMatches = getFiltered().some(item => item.id === q.id);
        const cardEl = document.querySelector(`article[data-card-id="${q.id}"]`);

        if ((stillMatches || isOverlayOpen) && cardEl) {
            cardEl.classList.toggle('is-starred', Boolean(q.starred)); cardEl.classList.toggle('is-solved', !q.starred && Boolean(q.solved));
            const starBtn = cardEl.querySelector('.card-star-btn');
            const solvedBtn = cardEl.querySelector('.card-solved-btn');
            if (starBtn) {
                starBtn.classList.toggle('active-state', Boolean(q.starred));
                starBtn.innerHTML = `<i class="${q.starred ? 'ph-fill ph-star' : 'ph-bold ph-star'}"></i>`;
            }
            if (solvedBtn) {
                solvedBtn.classList.toggle('active-state', Boolean(q.solved));
                solvedBtn.innerHTML = `<i class="${q.solved ? 'ph-fill ph-check-circle' : 'ph-bold ph-circle'}"></i>`;
            }
            scheduleCloudAutoSync(true);
        } else {
            scheduleCloudAutoSync(false);
        }
    },
    updateQField(id, field, val) {
        const q = state.questions.find(i => i.id === Number(id));
        if (!q) return;
        const prevSubj = q.subject;
        const prevChap = q.chapter;
        q[field] = val;
        if (field === 'subject') q.chapter = JEE_CHAPTERS[val]?.[0] || 'General';
        if ((field === 'chapter' || field === 'subject') && window.JEELocalVisionEngine?.learnCorrection) {
            const sampleText = `${q.ocrText || ''} ${q.firstLineSnippet || ''} ${q.lastLineSnippet || ''}`.trim();
            if (sampleText && (prevSubj !== q.subject || prevChap !== q.chapter)) {
                window.JEELocalVisionEngine.learnCorrection(sampleText, q.subject, q.chapter, prevSubj, prevChap);
            }
        }

        const stillMatches = getFiltered().some(item => item.id === q.id);
        const cardEl = document.querySelector(`article[data-card-id="${q.id}"]`);
        if (stillMatches && cardEl) {
            const subjLbl = cardEl.querySelector('.card-subj-label');
            const chapLbl = cardEl.querySelector('.card-chap-label');
            if (subjLbl) subjLbl.textContent = q.subject === 'Mathematics' ? 'Maths' : q.subject;
            if (chapLbl) chapLbl.textContent = q.chapter;
            scheduleCloudAutoSync(true);
        } else {
            scheduleCloudAutoSync(false);
        }
    },
    deleteQ(id) {
        const numId = Number(id);
        const idx = state.questions.findIndex(i => i.id === numId);
        if (idx === -1) return;
        const removedQ = state.questions[idx];
        const removedBoard = state.wbBoards[numId];
        state.lastDeletedUndo = { q: removedQ, idx, board: removedBoard };

        state.questions.splice(idx, 1);
        state.padContextIds = (state.padContextIds || []).filter(cid => cid !== numId);
        delete state.wbBoards[numId];
        scheduleCloudAutoSync();

        showUndoSnackbar(`Question Q.${removedQ.questionNumber} deleted`, 'Undo', () => {
            if (!state.lastDeletedUndo || state.lastDeletedUndo.q.id !== numId) return;
            const restoreIdx = Math.min(state.lastDeletedUndo.idx, state.questions.length);
            state.questions.splice(restoreIdx, 0, state.lastDeletedUndo.q);
            if (state.lastDeletedUndo.board) state.wbBoards[numId] = state.lastDeletedUndo.board;
            state.lastDeletedUndo = null;
            scheduleCloudAutoSync();
            toast(`Restored Q.${removedQ.questionNumber}`, 'success');
        });
    },
    executeClearVault() {
        const chk = document.getElementById('clearVaultDoubleCheck');
        if (!chk || !chk.checked) return;
        state.questions = [];
        state.wbBoards = {};
        state.padContextIds = [];
        this.closeClearConfirmModal();
        this.toggleDrawer(false);
        scheduleCloudAutoSync(false, true);
        toast('Permanently deleted all questions & synced to Cloud', 'warn');
    },

    runDeduplication(notify = false) {
        const byKey = new Map();
        const removedList = [];
        const richness = (q) =>
            (q.solved ? 4 : 0) +
            (q.starred ? 2 : 0) +
            (q.whiteboardData ? 5 : 0) +
            (q.answerKey && q.answerKey !== 'Not solved yet' ? 3 : 0) +
            (q.hint ? 2 : 0) +
            (isStemQuestion(q) ? q.subQuestions.length * 3 : 0);

        for (const q of state.questions) {
            // Section + OCR/Image-aware key so multi-section JEE papers (repeating Q.1..Q.8) are NEVER falsely deleted!
            const normOcr = normalizeForSearch(q.ocrText || q.firstLineSnippet || '').slice(0, 72);
            const imgSig = String(q.imageDataUrl || '').slice(-48);
            const subSig = isStemQuestion(q) ? `stem:${q.subQuestions.map(s => s.questionNumber).join(',')}` : 'single';
            const contentFingerprint = normOcr.length >= 18 ? `ocr:${normOcr}` : `img:${imgSig}`;
            const secPart = String(q.section || '').trim().toUpperCase();
            const key = `${(q.paperName || '').trim().toLowerCase()}::${q.subject}::${secPart}::${String(q.questionNumber).trim()}::${subSig}::${contentFingerprint}`;

            if (byKey.has(key)) {
                const existing = byKey.get(key);
                if (richness(q) > richness(existing)) {
                    removedList.push(existing);
                    byKey.set(key, q);
                } else {
                    removedList.push(q);
                }
            } else {
                byKey.set(key, q);
            }
        }

        if (removedList.length > 0) {
            const removedIdSet = new Set(removedList.map(r => r.id));
            state.questions = state.questions.filter(q => !removedIdSet.has(q.id));
            scheduleCloudAutoSync();
            showUndoSnackbar(`Removed ${removedList.length} exact duplicate${removedList.length === 1 ? '' : 's'}`, 'Undo', () => {
                state.questions.push(...removedList);
                scheduleCloudAutoSync();
                toast(`Restored ${removedList.length} questions ✓`, 'success');
            }, 6500);
        } else if (notify) {
            toast('No duplicate questions found ✓', 'success');
        }
    },

    exportBackupJson,
    importBackupJson,
    
    setSplitMode(m) {
        state.splitMode = m;
        const isSplit = m === 'SPLIT';
        document.getElementById('modeSplitBtn').classList.toggle('active', isSplit);
        document.getElementById('modeTrimBtn').classList.toggle('active', !isSplit);
        document.getElementById('splitRangeWrap').classList.toggle('hidden', !isSplit);
        document.getElementById('trimRangeWrap').classList.toggle('hidden', isSplit);
        document.getElementById('trimRangeWrap').classList.toggle('flex', !isSplit);
        document.getElementById('splitDividerLine').classList.toggle('hidden', !isSplit);
        document.getElementById('trimTopMask').classList.toggle('hidden', isSplit);
        document.getElementById('trimBotMask').classList.toggle('hidden', isSplit);
        document.getElementById('splitConfirmLabel').textContent = isSplit ? 'Split into 2 Questions Now' : 'Save Trimmed Crop';
        this.updateSplitPreview();
        requestAnimationFrame(() => updateAllSegmentedGliders());
    },
    updateSplitPreview() {
        if (state.splitMode === 'SPLIT') {
            const v = document.getElementById('splitCutSlider').value;
            document.getElementById('splitCutVal').textContent = `${v}%`;
            document.getElementById('splitDividerLine').style.top = `${v}%`;
        } else {
            const t = document.getElementById('trimTopSlider').value;
            const b = document.getElementById('trimBotSlider').value;
            document.getElementById('trimTopMask').style.height = `${t}%`;
            document.getElementById('trimBotMask').style.height = `${100 - b}%`;
        }
    },
    async confirmSplitOrTrim() {
        const q = state.questions.find(i => i.id === state.activeSplitId);
        if (!q) return;
        const img = new Image();
        const loadedOk = await new Promise(r => { img.onload = () => r(true); img.onerror = () => r(false); img.src = q.imageDataUrl; });
        if (!loadedOk || !img.width || !img.height) return toast('Could not load question image to split.', 'warn');

        if (state.splitMode === 'SPLIT') {
            const cutY = Math.floor(img.height * (Number(document.getElementById('splitCutSlider').value) / 100));

            const c1Raw = document.createElement('canvas');
            c1Raw.width = img.width; c1Raw.height = cutY;
            c1Raw.getContext('2d').drawImage(img, 0, 0, img.width, cutY, 0, 0, img.width, cutY);
            const c1 = autoTrim2DWhitespace(c1Raw);

            const c2Raw = document.createElement('canvas');
            c2Raw.width = img.width; c2Raw.height = Math.max(20, img.height - cutY);
            c2Raw.getContext('2d').drawImage(img, 0, cutY, img.width, img.height - cutY, 0, 0, img.width, img.height - cutY);
            const c2 = autoTrim2DWhitespace(c2Raw);

            const baseNum = String(q.questionNumber).replace(/[ab]$/i, '');
            q.questionNumber = `${baseNum}a`;
            q.imageDataUrl = c1.toDataURL('image/jpeg', 0.88);
            q.aspectRatio = c1.height / c1.width;
            q.ocrText = '';
            q.hint = '';
            q.answerKey = '';
            q.whiteboardData = null;
            delete state.wbBoards[q.id];

            state.questions.push({
                ...q,
                id: generateUniqueId(),
                uid: generateQuestionUid(),
                questionNumber: `${baseNum}b`,
                imageDataUrl: c2.toDataURL('image/jpeg', 0.88),
                aspectRatio: c2.height / c2.width,
                ocrText: '',
                hint: '',
                answerKey: '',
                whiteboardData: null,
                timeSpent: 0,
                reattemptTime: 0,
                noteTag: '',
                eliminatedOptions: [],
                subQuestions: [],
                solved: false,
                createdAt: (q.createdAt || Date.now()) + 1
            });
            scheduleCloudAutoSync();
            toast(`Split into Q.${baseNum}a & Q.${baseNum}b!`, 'success');
            runBackgroundLocalOcrForExistingQuestions(false);
            if (isAutoSolveHintsEnabled() && getApiKey()) runBackgroundAnswerAndHintGenerator(false, false);
        } else {
            const t = Number(document.getElementById('trimTopSlider').value) / 100;
            const b = Number(document.getElementById('trimBotSlider').value) / 100;
            const sy = Math.floor(img.height * t);
            const sh = Math.max(30, Math.floor(img.height * (b - t)));
            const c = document.createElement('canvas');
            c.width = img.width; c.height = sh;
            c.getContext('2d').drawImage(img, 0, sy, img.width, sh, 0, 0, img.width, sh);
            q.imageDataUrl = c.toDataURL('image/jpeg', 0.88);
            q.aspectRatio = c.height / c.width;
            delete state.wbBoards[q.id];
            scheduleCloudAutoSync();
            toast('Saved trimmed vertical crop!', 'success');
        }
        this.closeSplitModal();
    },

    
    togglePadQuestionBool(field) {
        const q = state.questions.find(i => i.id === Number(state.activePadId));
        if (!q) return;
        const sub = getActiveSubQuestion(q, state.padSubIdx);
        if (sub) {
            sub[field] = !sub[field];
            syncStemAggregateStatus(q);
            scheduleCloudAutoSync(true);
            refreshCountsAndDrawerOnly();
        } else {
            this.toggleQBool(q.id, field);
        }
        refreshScratchpadTopBarAndHints();
    },
    togglePadHint() {
        state.padShowHint = !state.padShowHint;
        refreshScratchpadTopBarAndHints();
    },
    togglePadAnswer() {
        state.padShowAns = !state.padShowAns;
        refreshScratchpadTopBarAndHints();
    },

    toggleStylusOnlyMode() {
        state.wbStylusOnly = !state.wbStylusOnly;
        localStorage.setItem('jee_wb_stylus_only', String(state.wbStylusOnly));
        document.getElementById('wbStylusOnlyBtn')?.classList.toggle('active-state', state.wbStylusOnly);
        toast(`Stylus-Only Palm Rejection ${state.wbStylusOnly ? 'ON (Finger touches pan only)' : 'OFF'}`, 'info');
    },

    switchWhiteboardPage(delta) {
        if (state.wbIsLoading || state.blindModeActive) return;
        const container = getActiveBoardContainer();
        const currPage = getActiveBoard();
        currPage.scale = state.wbScale;
        currPage.panX = Math.round(state.wbPanX);
        currPage.panY = Math.round(state.wbPanY);

        const targetIdx = (container.currentPage || 0) + delta;
        if (targetIdx < 0 || targetIdx >= container.pages.length) return;
        container.currentPage = targetIdx;
        const nextPage = getActiveBoard();
        state.wbSelectedIds = [];
        state.wbScale = nextPage.scale || 1.0;
        state.wbPanX = nextPage.panX || 0;
        state.wbPanY = nextPage.panY || 0;
        refreshWhiteboardPageIndicator();
        renderWhiteboardCanvas();
        syncActiveBoardToQuestionGist();
    },
    addWhiteboardPage() {
        if (state.wbIsLoading || state.blindModeActive) return;
        const container = getActiveBoardContainer();
        const currPage = getActiveBoard();
        currPage.scale = state.wbScale;
        currPage.panX = Math.round(state.wbPanX);
        currPage.panY = Math.round(state.wbPanY);

        container.pages.push({
            items: [],
            undoStack: [],
            redoStack: [],
            scale: 1.0,
            panX: 0,
            panY: 0
        });
        container.currentPage = container.pages.length - 1;
        state.wbSelectedIds = [];
        state.wbScale = 1.0;
        state.wbPanX = 0;
        state.wbPanY = 0;
        refreshWhiteboardPageIndicator();
        renderWhiteboardCanvas();
        syncActiveBoardToQuestionGist();
        toast(`Added Whiteboard Page ${container.currentPage + 1}!`, 'success');
    },
    nextOrAddWhiteboardPage() {
        if (state.wbIsLoading || state.blindModeActive) return;
        const container = getActiveBoardContainer();
        if ((container.currentPage || 0) < container.pages.length - 1) {
            this.switchWhiteboardPage(1);
        } else {
            this.addWhiteboardPage();
        }
    },
    deleteCurrentWhiteboardPage() {
        if (state.wbIsLoading || state.blindModeActive) return;
        const container = getActiveBoardContainer();
        if (container.pages.length <= 1) return;
        const delIdx = container.currentPage || 0;
        if (delIdx === 0) {
            return toast('Page 1 holds the base question (use Clear Ink instead).', 'warn');
        }
        container.pages.splice(delIdx, 1);
        container.currentPage = Math.max(0, delIdx - 1);
        const activePage = getActiveBoard();
        state.wbSelectedIds = [];
        state.wbScale = activePage.scale || 1.0;
        state.wbPanX = activePage.panX || 0;
        state.wbPanY = activePage.panY || 0;
        refreshWhiteboardPageIndicator();
        renderWhiteboardCanvas();
        syncActiveBoardToQuestionGist();
        toast('Deleted Whiteboard page.', 'info');
    },

    toggleWhiteboardDarkCanvas() {
        state.wbDarkCanvas = !state.wbDarkCanvas;
        localStorage.setItem('jee_wb_dark_canvas', String(state.wbDarkCanvas));
        document.getElementById('wbDarkCanvasBtn')?.classList.toggle('active-state', state.wbDarkCanvas);
        renderWhiteboardCanvas();
        toast(`Whiteboard Night Mode ${state.wbDarkCanvas ? 'ON' : 'OFF'}`, 'info');
    },

    toggleFormulaDrawer(force) {
        const drawer = document.getElementById('wbFormulaDrawer');
        const backdrop = document.getElementById('wbFormulaBackdrop');
        const btn = document.getElementById('wbFormulaDrawerBtn');
        if (!drawer) return;
        const open = typeof force === 'boolean' ? force : drawer.classList.contains('hidden');
        drawer.style.transform = '';
        drawer.classList.toggle('hidden', !open);
        drawer.classList.toggle('flex', open);
        drawer.classList.toggle('is-sheet-open', open);
        backdrop?.classList.toggle('hidden', !open);
        btn?.classList.toggle('active-state', open);
        if (open) BackNav.push('wbFormulaDrawer', () => window.app.toggleFormulaDrawer(false));
        else BackNav.pop('wbFormulaDrawer');

        // Bind swipe-down-to-dismiss on the pill handle once
        const handleZone = document.getElementById('wbFormulaHandleZone');
        if (open && handleZone && !handleZone._swipeBound) {
            handleZone._swipeBound = true;
            handleZone.onpointerdown = (e) => {
                e.preventDefault();
                handleZone.setPointerCapture(e.pointerId);
                const startY = e.clientY;
                let lastDy = 0;
                drawer.classList.remove('is-sheet-open');
                drawer.style.transition = 'none';
                const onMove = (ev) => {
                    lastDy = Math.max(0, ev.clientY - startY);
                    drawer.style.transform = `translate3d(0, ${lastDy}px, 0)`;
                };
                const onUp = () => {
                    window.removeEventListener('pointermove', onMove);
                    window.removeEventListener('pointerup', onUp);
                    window.removeEventListener('pointercancel', onUp);
                    drawer.style.transition = '';
                    if (lastDy > 68) {
                        window.app.toggleFormulaDrawer(false);
                    } else {
                        drawer.style.transform = '';
                    }
                };
                window.addEventListener('pointermove', onMove);
                window.addEventListener('pointerup', onUp);
                window.addEventListener('pointercancel', onUp);
            };
        }
    },

    toggleBlindReattemptMode() {
        if (state.wbIsLoading) return;
        if (!state.blindModeActive) {
            syncActiveBoardToQuestionGist(true);
            state.blindModeActive = true;
            state.padShowHint = false;
            state.padShowAns = false;
            state.wbSelectedIds = [];
            state.wbScale = 1.0;
            state.wbPanX = 0;
            state.wbPanY = 0;
            initQuestionTimerIdle();
            toast('Blind Re-Attempt Mode ON: Previous work hidden & fresh timer ready!', 'info');
        } else {
            state.blindModeActive = false;
            const activePage = getActiveBoard();
            state.wbSelectedIds = [];
            state.wbScale = activePage.scale || 1.0;
            state.wbPanX = activePage.panX || 0;
            state.wbPanY = activePage.panY || 0;
            initQuestionTimerIdle();
            toast('Exited Blind Mode: Original rough work restored.', 'info');
        }
        refreshScratchpadTopBarAndHints();
        renderWhiteboardCanvas();
    },
    commitBlindWorkToMainBoard() {
        if (!state.blindModeActive) return;
        const container = getActiveBoardContainer();
        container.pages = [{
            items: cloneBoardItems(container.blindPage.items),
            undoStack: [],
            redoStack: [],
            scale: state.wbScale,
            panX: Math.round(state.wbPanX),
            panY: Math.round(state.wbPanY)
        }];
        container.currentPage = 0;
        state.blindModeActive = false;
        refreshScratchpadTopBarAndHints();
        renderWhiteboardCanvas();
        syncActiveBoardToQuestionGist(true);
        toast('Saved re-attempt rough work as your main board!', 'success');
    },

    async solveActivePadQuestionNow() {
        const q = state.questions.find(i => i.id === Number(state.activePadId));
        if (!q) return;
        if (!getApiKey()) {
            this.openSettingsModal(true, 'KEYS');
            return toast('Please save your Gemini API Key first!', 'warn');
        }
        const btnLbl = document.getElementById('padSolveNowBtnLabel');
        if (btnLbl) btnLbl.textContent = `Solving with ${getSelectedModel()}...`;
        try {
            const activeSub = getActiveSubQuestion(q, state.padSubIdx);
            const targetRec = activeSub || q;
            let solvePayloadQ = q;
            if (activeSub) {
                const combined = await stitchCanvasesVertically(q.imageDataUrl, activeSub.imageDataUrl);
                solvePayloadQ = { ...q, questionNumber: activeSub.questionNumber, imageDataUrl: combined.dataUrl };
            }
            const existingKey = hasValidAnswerKey(targetRec) ? targetRec.answerKey : '';
            const res = await fetchSingleQuestionAnswerAndHint(
                solvePayloadQ,
                null,
                (m, t) => appendSolverLog(m, t),
                { existingAnswerKey: existingKey }
            );
            if (res && (res.answerKey || res.hint)) {
                if (!existingKey && res.answerKey) {
                    targetRec.answerKey = res.answerKey;
                    targetRec.answerKeySource = 'GEMINI';
                }
                targetRec.hint = res.hint || targetRec.hint || 'Use core conservation laws.';
                state.padShowHint = true;
                state.padShowAns = true;
                refreshScratchpadTopBarAndHints();
                scheduleCloudAutoSync(true);
                toast(existingKey ? `Generated 1-Line Hint (Kept Key: ${targetRec.answerKey})` : `Solved Q.${targetRec.questionNumber}: Ans = ${targetRec.answerKey}`, 'success');
            }
        } catch (err) {
            toast(`Failed to generate hint: ${err.message}`, 'warn');
        } finally {
            if (btnLbl) btnLbl.textContent = 'Generate with Gemini 3.8';
        }
    },
        exportWhiteboardPng() {
        const q = state.questions.find(i => i.id === Number(state.activePadId));
        const canvas = document.getElementById('stylusCanvas');
        if (!canvas || !q) return;

        const outCanvas = document.createElement('canvas');
        outCanvas.width = canvas.width;
        outCanvas.height = canvas.height;
        const oCtx = outCanvas.getContext('2d');
        if (state.wbDarkCanvas) {
            oCtx.filter = 'invert(0.92) hue-rotate(180deg)';
        }
        oCtx.drawImage(canvas, 0, 0);

        const a = document.createElement('a');
        a.href = outCanvas.toDataURL('image/png');
        a.download = `Q${q.questionNumber}-${slugifyRoutePart(q.subject)}-solution.png`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        toast('Exported Whiteboard PNG!', 'success');
    },
    setWhiteboardTool(tool) {
        if (state.wbIsLoading && tool !== 'PAN') return;
        state.wbTool = tool;
        if (tool !== 'SELECT') state.wbSelectedIds = [];
        document.getElementById('wbToolSelectBtn')?.classList.toggle('active-state', tool === 'SELECT');
        document.getElementById('wbToolCropDupBtn')?.classList.toggle('active-state', tool === 'CROP_DUP');
        document.getElementById('wbToolPenBtn')?.classList.toggle('active-state', tool === 'PEN');
        document.getElementById('wbToolHighlighterBtn')?.classList.toggle('active-state', tool === 'HIGHLIGHTER');
        document.getElementById('wbToolLaserBtn')?.classList.toggle('active-state', tool === 'LASER');
        const dot = document.getElementById('activeInkColorDot');
        if (dot) dot.style.background = tool === 'HIGHLIGHTER' ? state.highlighterColor : state.inkColor;
        document.getElementById('wbToolPanBtn')?.classList.toggle('active-state', tool === 'PAN');
        document.getElementById('eraserBtn')?.classList.toggle('active-state', tool === 'ERASER');
        const canvas = document.getElementById('stylusCanvas');
        if (canvas) {
            canvas.style.cursor = tool === 'PAN' ? 'grab' : (tool === 'ERASER' ? 'cell' : (tool === 'SELECT' ? 'default' : 'crosshair'));
        }
        renderWhiteboardCanvas();
    },
    cycleWhiteboardGrid() {
        const modes = ['DOTS', 'GRID', 'BLANK'];
        const nextIdx = (modes.indexOf(state.wbGridMode) + 1) % modes.length;
        state.wbGridMode = modes[nextIdx];
        renderWhiteboardCanvas();
    },
    insertPresetShape(shapeType) {
        if (state.wbIsLoading) return;
        const wrap = document.getElementById('padCanvasWrap');
        if (!wrap) return;
        const cx = (wrap.clientWidth * 0.65 - state.wbPanX) / state.wbScale;
        const cy = (wrap.clientHeight * 0.45 - state.wbPanY) / state.wbScale;
        const pts = createPresetShapePoints(shapeType, cx, cy);
        if (!pts) return;

        pushBoardUndoState();
        const board = getActiveBoard();
        const newItem = {
            id: generateUniqueId(),
            type: 'STROKE',
            groupId: null,
            color: state.inkColor,
            width: state.strokeWidth,
            rotation: 0,
            points: pts
        };
        board.items.push(newItem);
        state.wbSelectedIds = [newItem.id];
        this.setWhiteboardTool('SELECT');
        renderWhiteboardCanvas();
        syncActiveBoardToQuestionGist();
    },
    rotateSelectedWhiteboardItems(deltaDeg) {
        if (state.wbIsLoading || state.wbSelectedIds.length === 0) return;
        const bounds = getCombinedSelectedBounds();
        if (!bounds) return;
        pushBoardUndoState();
        const board = getActiveBoard();
        const selectedItems = board.items.filter(it => state.wbSelectedIds.includes(it.id));
        const pivotX = (bounds.minX + bounds.maxX) / 2;
        const pivotY = (bounds.minY + bounds.maxY) / 2;
        applyRotationDeltaToItems(selectedItems, pivotX, pivotY, Number(deltaDeg) || 0);
        renderWhiteboardCanvas();
        syncActiveBoardToQuestionGist();
    },
    resetSelectedWhiteboardRotation() {
        if (state.wbIsLoading || state.wbSelectedIds.length === 0) return;
        const board = getActiveBoard();
        const selectedItems = board.items.filter(it => state.wbSelectedIds.includes(it.id));
        if (!selectedItems.some(it => Math.abs(Number(it.rotation) || 0) > 0.05)) return;

        pushBoardUndoState();
        const bounds = getCombinedSelectedBounds();
        const pivotX = bounds ? (bounds.minX + bounds.maxX) / 2 : 0;
        const pivotY = bounds ? (bounds.minY + bounds.maxY) / 2 : 0;

        for (const it of selectedItems) {
            const currRot = Number(it.rotation) || 0;
            if (Math.abs(currRot) <= 0.05) continue;
            if (it.type === 'IMAGE') {
                if (selectedItems.length > 1 && bounds) {
                    const icx = it.x + it.w / 2, icy = it.y + it.h / 2;
                    const unrotC = rotatePointAround(icx, icy, pivotX, pivotY, -currRot);
                    it.x = unrotC.x - it.w / 2;
                    it.y = unrotC.y - it.h / 2;
                }
                it.rotation = 0;
            } else if (it.type === 'STROKE' && Array.isArray(it.points)) {
                const b = getItemBounds(it);
                const scx = selectedItems.length > 1 && bounds ? pivotX : ((b.minX + b.maxX) / 2);
                const scy = selectedItems.length > 1 && bounds ? pivotY : ((b.minY + b.maxY) / 2);
                it.points = it.points.map(p => rotatePointAround(p.x, p.y, scx, scy, -currRot));
                it.rotation = 0;
            }
        }
        renderWhiteboardCanvas();
        syncActiveBoardToQuestionGist();
    },
    groupSelectedWhiteboardItems() {
        if (state.wbIsLoading) return;
        const board = getActiveBoard();
        if (state.wbSelectedIds.length < 2) return;
        pushBoardUndoState();
        const newGroupId = 'grp_' + generateUniqueId();
        for (const it of board.items) {
            if (state.wbSelectedIds.includes(it.id)) {
                it.groupId = newGroupId;
            }
        }
        renderWhiteboardCanvas();
        syncActiveBoardToQuestionGist();
        toast(`Grouped ${state.wbSelectedIds.length} objects together!`, 'success');
    },
    ungroupSelectedWhiteboardItems() {
        if (state.wbIsLoading) return;
        const board = getActiveBoard();
        pushBoardUndoState();
        for (const it of board.items) {
            if (state.wbSelectedIds.includes(it.id)) {
                it.groupId = null;
            }
        }
        renderWhiteboardCanvas();
        syncActiveBoardToQuestionGist();
        toast('Ungrouped selected objects', 'info');
    },
    duplicateSelectedWhiteboardItem() {
        if (state.wbIsLoading) return;
        const board = getActiveBoard();
        if (state.wbSelectedIds.length === 0) return;
        pushBoardUndoState();
        const offset = 28 / state.wbScale;
        const newGroupMap = new Map();
        const newSelectedIds = [];

        for (const id of state.wbSelectedIds) {
            const orig = board.items.find(it => it.id === id);
            if (!orig) continue;
            let newGroupId = null;
            if (orig.groupId) {
                if (!newGroupMap.has(orig.groupId)) newGroupMap.set(orig.groupId, 'grp_' + generateUniqueId());
                newGroupId = newGroupMap.get(orig.groupId);
            }
            const newId = generateUniqueId();
            newSelectedIds.push(newId);

            if (orig.type === 'IMAGE') {
                board.items.push({
                    ...orig,
                    id: newId,
                    isOriginalQ: false,
                    groupId: newGroupId,
                    rotation: Number(orig.rotation) || 0,
                    x: orig.x + offset,
                    y: orig.y + offset
                });
            } else if (orig.type === 'STROKE') {
                board.items.push({
                    ...orig,
                    id: newId,
                    groupId: newGroupId,
                    rotation: Number(orig.rotation) || 0,
                    points: orig.points.map(p => ({ x: p.x + offset, y: p.y + offset }))
                });
            }
        }
        state.wbSelectedIds = newSelectedIds;
        renderWhiteboardCanvas();
        syncActiveBoardToQuestionGist();
        toast('Duplicated selection!', 'success');
    },
    deleteSelectedWhiteboardItem() {
        if (state.wbIsLoading) return;
        const board = getActiveBoard();
        if (state.wbSelectedIds.length === 0) return;
        const deletableIds = state.wbSelectedIds.filter(id => {
            const it = board.items.find(i => i.id === id);
            if (it && it.isOriginalQ && board.items.filter(x => x.type === 'IMAGE').length <= 1) {
                toast('Original question stays on board (duplicate it first if you want copies!)', 'info');
                return false;
            }
            return true;
        });
        if (deletableIds.length === 0) return;
        pushBoardUndoState();
        board.items = board.items.filter(it => !deletableIds.includes(it.id));
        state.wbSelectedIds = [];
        renderWhiteboardCanvas();
        syncActiveBoardToQuestionGist();
    },
    toggleAutoShape() {
        if (state.wbIsLoading) return;
        state.wbAutoShape = !state.wbAutoShape;
        document.getElementById('wbAutoShapeBtn')?.classList.toggle('active-state', state.wbAutoShape);
        toast(state.wbAutoShape ? 'Smart Shape Snap ON (hold pen 0.3s to snap)' : 'Smart Shape Snap OFF', 'info');
    },
    setInk(color) {
        if (state.wbIsLoading) return;
        state.inkColor = color;
        const dot = document.getElementById('activeInkColorDot');
        if (dot) dot.style.background = color;
        if (state.wbSelectedIds.length > 0) {
            const board = getActiveBoard();
            let changed = false;
            for (const id of state.wbSelectedIds) {
                const st = board.items.find(i => i.id === id && i.type === 'STROKE');
                if (st) { st.color = color; changed = true; }
            }
            if (changed) {
                renderWhiteboardCanvas();
                syncActiveBoardToQuestionGist();
                return;
            }
        }
        if (state.wbTool === 'ERASER' || state.wbTool === 'PAN' || state.wbTool === 'LASER') {
            this.setWhiteboardTool('PEN');
        }
    },
    setStrokeWidth(w) {
        if (state.wbIsLoading) return;
        state.strokeWidth = Number(w) || 3.5;
        if (state.wbSelectedIds.length > 0) {
            const board = getActiveBoard();
            for (const id of state.wbSelectedIds) {
                const st = board.items.find(i => i.id === id && i.type === 'STROKE');
                if (st) st.width = state.strokeWidth;
            }
            renderWhiteboardCanvas();
            syncActiveBoardToQuestionGist();
        }
    },
    whiteboardUndo() {
        if (state.wbIsLoading) return;
        const board = getActiveBoard();
        if (board.undoStack.length === 0) return;
        board.redoStack.push(cloneBoardItems(board.items));
        board.items = board.undoStack.pop();
        state.wbSelectedIds = [];
        renderWhiteboardCanvas();
        syncActiveBoardToQuestionGist();
    },
    whiteboardRedo() {
        if (state.wbIsLoading) return;
        const board = getActiveBoard();
        if (board.redoStack.length === 0) return;
        board.undoStack.push(cloneBoardItems(board.items));
        board.items = board.redoStack.pop();
        state.wbSelectedIds = [];
        renderWhiteboardCanvas();
        syncActiveBoardToQuestionGist();
    },
    clearInk() {
        if (state.wbIsLoading) return;
        const q = state.questions.find(i => i.id === Number(state.activePadId));
        const board = getActiveBoard();
        pushBoardUndoState();
        const origQ = board.items.find(it => it.isOriginalQ);
        if (origQ && origQ.imgEl && q) {
            const defItem = createDefaultQuestionImageItem(q, origQ.imgEl);
            origQ.x = defItem.x;
            origQ.y = defItem.y;
            origQ.w = defItem.w;
            origQ.h = defItem.h;
            origQ.rotation = 0;
        }
        board.items = origQ ? [origQ] : [];
        state.wbSelectedIds = [];
        state.wbScale = 1.0;
        state.wbPanX = 0;
        state.wbPanY = 0;
        renderWhiteboardCanvas();
        syncActiveBoardToQuestionGist(true);
    },
    zoomWhiteboard(delta) {
        const wrap = document.getElementById('padCanvasWrap');
        if (!wrap) return;
        const cx = wrap.clientWidth / 2, cy = wrap.clientHeight / 2;
        const wx = (cx - state.wbPanX) / state.wbScale;
        const wy = (cy - state.wbPanY) / state.wbScale;
        state.wbScale = Math.max(0.2, Math.min(5.0, +(state.wbScale + delta).toFixed(2)));
        state.wbPanX = cx - wx * state.wbScale;
        state.wbPanY = cy - wy * state.wbScale;
        renderWhiteboardCanvas();
    },
    resetWhiteboardView() {
        state.wbScale = 1.0;
        state.wbPanX = 0;
        state.wbPanY = 0;
        renderWhiteboardCanvas();
    },

    // =========================================================================
    // v7.0 FEATURE #6: PROGRESSIVE FEED BATCHING
    // =========================================================================
    loadMoreFeedQuestions() {
        appendNextFeedBatch();
        initFeedLoadObserver();
    },

    // =========================================================================
    // v7.0 FEATURE #2: MULTI-SELECT MODE & FLOATING BULK ACTION BAR
    // =========================================================================
    syncBulkBarUI() {
        const bar = document.getElementById('bulkActionBar');
        const cntEl = document.getElementById('bulkSelectedCountText');
        const allBtn = document.getElementById('bulkSelectAllBtn');
        const active = Boolean(state.multiSelectMode);
        if (bar) bar.classList.toggle('hidden', !active);
        if (cntEl) cntEl.textContent = String(state.selectedIds.size);
        if (allBtn) {
            const visible = getFiltered();
            const allSel = visible.length > 0 && visible.every(q => state.selectedIds.has(q.id));
            allBtn.textContent = allSel ? 'None' : 'All';
        }
    },
    toggleMultiSelectMode(force = null) {
        closeCustomDropdown();
        const next = typeof force === 'boolean' ? force : !state.multiSelectMode;
        state.multiSelectMode = next;
        if (!next) state.selectedIds.clear();
        if (next) BackNav.push('multiSelect', () => window.app.exitMultiSelectMode());
        else BackNav.pop('multiSelect');
        this.syncBulkBarUI();
        renderFeed();
    },
    exitMultiSelectMode() {
        if (!state.multiSelectMode) return;
        this.toggleMultiSelectMode(false);
    },
    toggleSelectQuestion(id) {
        const numId = Number(id);
        if (!state.multiSelectMode) {
            state.multiSelectMode = true;
            state.selectedIds.clear();
            state.selectedIds.add(numId);
            BackNav.push('multiSelect', () => window.app.exitMultiSelectMode());
            this.syncBulkBarUI();
            renderFeed();
            return;
        }
        if (state.selectedIds.has(numId)) state.selectedIds.delete(numId);
        else state.selectedIds.add(numId);

        const cardEl = document.querySelector(`article[data-card-id="${numId}"]`);
        if (cardEl) cardEl.classList.toggle('is-selected', state.selectedIds.has(numId));
        this.syncBulkBarUI();
        const heroBtn = document.querySelector('#m3HeroBento button[onclick*="toggleMultiSelectMode"] span');
        if (heroBtn) heroBtn.textContent = `Selecting (${state.selectedIds.size})`;
    },
    bulkToggleSelectAllVisible() {
        const visible = getFiltered();
        if (visible.length === 0) return;
        const allSel = visible.every(q => state.selectedIds.has(q.id));
        if (allSel) {
            visible.forEach(q => state.selectedIds.delete(q.id));
        } else {
            visible.forEach(q => state.selectedIds.add(q.id));
        }
        this.syncBulkBarUI();
        renderFeed();
    },
    openBulkMoveMenu(anchorEl) {
        if (state.selectedIds.size === 0) return toast('Select at least 1 question first.', 'warn');
        const subjOpts = ['Physics', 'Chemistry', 'Mathematics'].map(s => ({ value: s, label: `Move to ${s} →` }));
        openCustomDropdown(anchorEl, subjOpts, '', (pickedSubj) => {
            const chaps = JEE_CHAPTERS[pickedSubj] || [];
            const chapOpts = chaps.map(c => ({ value: c, label: c }));
            setTimeout(() => {
                openCustomDropdown(anchorEl, chapOpts, '', (pickedChap) => {
                    let count = 0;
                    state.questions.forEach(q => {
                        if (!state.selectedIds.has(q.id)) return;
                        const prevS = q.subject, prevC = q.chapter;
                        q.subject = pickedSubj;
                        q.chapter = pickedChap;
                        if (window.JEELocalVisionEngine?.learnCorrection) {
                            const txt = `${q.ocrText || ''} ${q.firstLineSnippet || ''}`.trim();
                            if (txt && (prevS !== pickedSubj || prevC !== pickedChap)) {
                                window.JEELocalVisionEngine.learnCorrection(txt, pickedSubj, pickedChap, prevS, prevC);
                            }
                        }
                        count++;
                    });
                    scheduleCloudAutoSync();
                    toast(`Moved ${count} questions to ${pickedSubj} • ${pickedChap}`, 'success');
                    this.exitMultiSelectMode();
                });
            }, 30);
        });
    },
    openBulkTagMenu(anchorEl) {
        if (state.selectedIds.size === 0) return toast('Select at least 1 question first.', 'warn');
        openCustomDropdown(anchorEl, QUESTION_TAGS, '', (tagVal) => {
            let count = 0;
            state.questions.forEach(q => {
                if (state.selectedIds.has(q.id)) {
                    q.noteTag = tagVal || '';
                    count++;
                }
            });
            scheduleCloudAutoSync();
            toast(tagVal ? `Tagged ${count} questions as "${tagVal}"` : `Cleared tags on ${count} questions`, 'success');
            this.exitMultiSelectMode();
        });
    },
    bulkToggleSolved() {
        if (state.selectedIds.size === 0) return toast('Select at least 1 question first.', 'warn');
        const targets = state.questions.filter(q => state.selectedIds.has(q.id));
        const markSolved = targets.some(q => !q.solved);
        targets.forEach(q => { q.solved = markSolved; });
        scheduleCloudAutoSync();
        toast(`Marked ${targets.length} questions as ${markSolved ? 'Solved ✓' : 'Unsolved'}`, 'success');
        this.exitMultiSelectMode();
    },
    bulkExportSelectedJson() {
        const picked = state.questions.filter(q => state.selectedIds.has(q.id));
        if (picked.length === 0) return toast('Select at least 1 question first.', 'warn');
        const blob = new Blob([JSON.stringify({
            app: 'Material 3 Question Vault (Selection)',
            exportedAt: new Date().toISOString(),
            count: picked.length,
            questions: picked
        }, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `jee-selection-${picked.length}q-${new Date().toISOString().slice(0, 10)}.json`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
        toast(`Exported ${picked.length} selected questions to JSON!`, 'success');
    },
    bulkDeleteSelected() {
        const ids = Array.from(state.selectedIds);
        if (ids.length === 0) return toast('Select at least 1 question first.', 'warn');
        const idSet = new Set(ids);
        const removedItems = [];
        const removedBoards = {};
        state.questions.forEach((q, idx) => {
            if (idSet.has(q.id)) {
                removedItems.push({ q, idx });
                if (state.wbBoards[q.id]) {
                    removedBoards[q.id] = state.wbBoards[q.id];
                    delete state.wbBoards[q.id];
                }
            }
        });
        state.questions = state.questions.filter(q => !idSet.has(q.id));
        state.padContextIds = (state.padContextIds || []).filter(cid => !idSet.has(cid));
        this.exitMultiSelectMode();
        scheduleCloudAutoSync(false, state.questions.length === 0);

        showUndoSnackbar(`Deleted ${removedItems.length} questions`, 'Undo', () => {
            removedItems.sort((a, b) => a.idx - b.idx).forEach(entry => {
                const pos = Math.min(entry.idx, state.questions.length);
                state.questions.splice(pos, 0, entry.q);
                if (removedBoards[entry.q.id]) state.wbBoards[entry.q.id] = removedBoards[entry.q.id];
            });
            scheduleCloudAutoSync();
            toast(`Restored ${removedItems.length} questions ✓`, 'success');
        }, 6500);
    },

    // =========================================================================
    // v7.0 FEATURE #3: INLINE SPOILER-GLASS HINT, ANSWER & NOTE PEEK
    // =========================================================================
    toggleCardSpoiler(id, kind, btnEl) {
        const q = state.questions.find(i => i.id === Number(id));
        const slot = document.getElementById(`cardPeekSlot_${id}`);
        if (!q || !slot) return;

        const currentKind = slot.getAttribute('data-open-kind');
        const footer = btnEl?.closest('.m3-card-peek-footer');
        footer?.querySelectorAll('.m3-spoiler-chip').forEach(c => c.classList.remove('is-open'));

        if (currentKind === kind && !slot.classList.contains('hidden')) {
            slot.classList.add('hidden');
            slot.setAttribute('data-open-kind', '');
            return;
        }

        let iconHtml = '', label = '', contentHtml = '';
        const isStem = isStemQuestion(q);
        if (kind === 'hint') {
            iconHtml = '<i class="ph-fill ph-lightbulb text-sm shrink-0 mt-0.5" style="color: var(--md-sys-color-warning);"></i>';
            label = isStem ? 'Hints' : 'Hint';
            if (isStem) {
                const parts = q.subQuestions
                    .filter(sq => sq.hint && String(sq.hint).trim().length > 2)
                    .map(sq => `<div><strong class="font-mono">Q.${escapeHtml(sq.questionNumber)}:</strong> ${renderMarkdownAndLatex(sq.hint)}</div>`);
                contentHtml = parts.length ? `<div class="space-y-1 mt-0.5">${parts.join('')}</div>` : renderMarkdownAndLatex(q.hint || '');
            } else {
                contentHtml = renderMarkdownAndLatex(q.hint || '');
            }
        } else if (kind === 'ans') {
            iconHtml = '<i class="ph-fill ph-key text-sm shrink-0 mt-0.5" style="color: var(--md-sys-color-success);"></i>';
            label = isStem ? 'Answers' : 'Answer';
            if (isStem) {
                const parts = q.subQuestions
                    .filter(sq => sq.answerKey && sq.answerKey !== 'Not solved yet' && String(sq.answerKey).trim())
                    .map(sq => `<span class="inline-flex items-center gap-1 mr-2.5"><span class="opacity-70">Q.${escapeHtml(sq.questionNumber)}:</span> <strong>${renderMarkdownAndLatex(sq.answerKey)}</strong></span>`);
                contentHtml = `<span class="font-mono font-extrabold">${parts.length ? parts.join('') : renderMarkdownAndLatex(q.answerKey || '')}</span>`;
            } else {
                contentHtml = `<span class="font-mono font-extrabold">${renderMarkdownAndLatex(q.answerKey || '')}</span>`;
            }
        } else {
            iconHtml = '<i class="ph-fill ph-note-pencil text-sm shrink-0 mt-0.5" style="color: var(--md-sys-color-primary);"></i>';
            label = isStem ? 'Notes' : 'Personal Note';
            if (isStem) {
                const parts = [];
                if (sanitizeMistakeNoteNoKey(q.mistakeNote)) parts.push(`<div><strong>Stem:</strong> ${renderMarkdownAndLatex(sanitizeMistakeNoteNoKey(q.mistakeNote))}</div>`);
                q.subQuestions.forEach(sq => {
                    const sn = sanitizeMistakeNoteNoKey(sq.mistakeNote);
                    if (sn) parts.push(`<div><strong class="font-mono">Q.${escapeHtml(sq.questionNumber)}:</strong> ${renderMarkdownAndLatex(sn)}</div>`);
                });
                contentHtml = `<div class="space-y-1 mt-0.5">${parts.join('')}</div>`;
            } else {
                contentHtml = renderMarkdownAndLatex(sanitizeMistakeNoteNoKey(q.mistakeNote || ''));
            }
        }

        slot.innerHTML = `<div class="m3-spoiler-reveal-box">${iconHtml}<div class="min-w-0"><strong class="font-extrabold mr-1.5">${label}:</strong>${contentHtml}</div></div>`;
        slot.classList.remove('hidden');
        slot.setAttribute('data-open-kind', kind);
        btnEl?.classList.add('is-open');
    },
    togglePopupSpoiler(spoilerKey, kind, el) {
        const key = String(spoilerKey);
        const setRef = kind === 'hint'
            ? state.popupRevealedHints
            : (kind === 'note' ? state.popupRevealedNotes : state.popupRevealedAnswers);
        if (setRef.has(key)) {
            setRef.delete(key);
            el?.classList.remove('is-revealed');
        } else {
            setRef.add(key);
            el?.classList.add('is-revealed');
        }
    },
    async solvePopupQuestionNow(id, btnEl) {
        const q = state.questions.find(i => i.id === Number(id));
        if (!q) return;
        if (!getApiKey()) {
            this.openSettingsModal(true, 'KEYS');
            return toast('Save your Gemini API Key first!', 'warn');
        }
        if (btnEl) {
            btnEl.disabled = true;
            btnEl.innerHTML = '<i class="ph-bold ph-spinner animate-spin text-xs"></i><span>Solving...</span>';
        }
        try {
            const activeSub = getActiveSubQuestion(q, state.popupSubIdx);
            const targetRec = activeSub || q;
            let solvePayloadQ = q;
            if (activeSub) {
                const combined = await stitchCanvasesVertically(q.imageDataUrl, activeSub.imageDataUrl);
                solvePayloadQ = { ...q, questionNumber: activeSub.questionNumber, imageDataUrl: combined.dataUrl };
            }
            const existingKey = hasValidAnswerKey(targetRec) ? targetRec.answerKey : '';
            const res = await fetchSingleQuestionAnswerAndHint(solvePayloadQ, null, null, { existingAnswerKey: existingKey });
            if (res && (res.answerKey || res.hint)) {
                if (!existingKey && res.answerKey) {
                    targetRec.answerKey = res.answerKey;
                    targetRec.answerKeySource = 'GEMINI';
                }
                targetRec.hint = res.hint || targetRec.hint || '';
                const sKey = getPopupSpoilerKey(q, state.popupSubIdx);
                state.popupRevealedHints.add(sKey);
                state.popupRevealedAnswers.add(sKey);
                renderPopupCarouselSlots();
                scheduleCloudAutoSync(true);
                toast(existingKey ? `Generated Hint (Kept Key: ${targetRec.answerKey}) ✓` : `Generated Hint & Answer (${targetRec.answerKey}) ✓`, 'success');
            }
        } catch (err) {
            toast(`Solver error: ${err.message}`, 'warn');
            if (btnEl) {
                btnEl.disabled = false;
                btnEl.innerHTML = '<i class="ph-bold ph-sparkle text-xs"></i><span>Generate Hint &amp; Answer</span>';
            }
        }
    },

    // =========================================================================
    // v7.2 FEATURE #4: INTERACTIVE MASTERY & MISTAKE ANALYTICS MODAL
    // - Global Vault Overview when no chapter is selected (with AIR <100 Target Avg Times)
    // - Chapter Deep-Dive Insights when inside a specific chapter (+ toggle to All Vault)
    // =========================================================================
    openAnalyticsModal(forceScope = null) {
        closeCustomDropdown();
        const hasActiveChapter = Boolean(state.chapter && state.chapter !== 'ALL');
        const hasActiveSubject = Boolean(state.subject && state.subject !== 'ALL');

        if (forceScope === 'GLOBAL') {
            state.analyticsScope = 'GLOBAL';
        } else if (forceScope === 'SUBJECT' && hasActiveSubject) {
            state.analyticsScope = 'SUBJECT';
        } else if (forceScope === 'CHAPTER' && hasActiveChapter) {
            state.analyticsScope = 'CHAPTER';
        } else {
            state.analyticsScope = hasActiveChapter ? 'CHAPTER' : (hasActiveSubject ? 'SUBJECT' : 'GLOBAL');
        }
        this.renderAnalyticsModalContent();
        animateModalOpen('analyticsModal');
    },
    toggleAnalyticsScope() {
        const hasActiveChapter = Boolean(state.chapter && state.chapter !== 'ALL');
        const hasActiveSubject = Boolean(state.subject && state.subject !== 'ALL');
        if (!hasActiveChapter && !hasActiveSubject) return;

        if (state.analyticsScope === 'CHAPTER') {
            state.analyticsScope = hasActiveSubject ? 'SUBJECT' : 'GLOBAL';
        } else if (state.analyticsScope === 'SUBJECT') {
            state.analyticsScope = 'GLOBAL';
        } else {
            state.analyticsScope = hasActiveChapter ? 'CHAPTER' : 'SUBJECT';
        }
        this.renderAnalyticsModalContent();
    },
    computeWeakestChaptersList(questionsList, limit = 15) {
        const chapMap = new Map();
        (questionsList || []).forEach(q => {
            const subj = q.subject || 'Physics';
            const chap = q.chapter || 'General';
            const key = `${subj}|||${chap}`;
            if (!chapMap.has(key)) {
                chapMap.set(key, {
                    subject: subj,
                    chapter: chap,
                    total: 0,
                    solved: 0,
                    unsolved: 0,
                    attempted: 0,
                    starred: 0,
                    tagged: 0,
                    highSeverityTags: 0,
                    notes: 0,
                    overTarget: 0,
                    timeSum: 0,
                    timed: 0,
                    targetSec: getChapterTargetAvgSeconds(subj, chap)
                });
            }
            const st = chapMap.get(key);
            st.total++;
            if (q.solved) st.solved++;
            else st.unsolved++;

            const tSec = Number(q.timeSpent) || 0;
            const hasNote = Boolean(q.mistakeNote && String(q.mistakeNote).trim().length > 0);
            const hasTag = Boolean(q.noteTag && String(q.noteTag).trim().length > 0);
            const hasElim = Array.isArray(q.eliminatedOptions) && q.eliminatedOptions.length > 0;
            const hasRough = questionHasSavedWork(q);

            if (q.solved || tSec > 0 || q.starred || hasTag || hasNote || hasRough || hasElim) {
                st.attempted++;
            }
            if (q.starred) st.starred++;
            if (hasTag) {
                st.tagged++;
                if (q.noteTag === 'Trap' || q.noteTag === 'Redo' || q.noteTag === 'Concept') {
                    st.highSeverityTags++;
                }
            }
            if (hasNote) st.notes++;
            if (tSec > 0) {
                st.timeSum += tSec;
                st.timed++;
                if (tSec > st.targetSec) st.overTarget++;
            }
        });

        const allChaps = Array.from(chapMap.values()).map(c => {
            const avgSec = c.timed > 0 ? Math.round(c.timeSum / c.timed) : 0;
            const isSlowAvg = c.timed > 0 && avgSec > c.targetSec;
            const signalCount = c.starred + c.tagged + c.notes + c.overTarget;
            const weaknessScore =
                (c.starred * 4) +
                (c.tagged * 4) +
                (c.highSeverityTags * 2) +
                (c.notes * 3.5) +
                (c.overTarget * 2.5) +
                (isSlowAvg ? 3 : 0);
            return { ...c, avgSec, isSlowAvg, signalCount, weaknessScore };
        });

        // Primary: ONLY chapters with real struggle signals (stars, mistake tags, notes, or slow over-target solves)
        const struggled = allChaps
            .filter(c => c.signalCount > 0)
            .sort((a, b) => {
                if (b.weaknessScore !== a.weaknessScore) return b.weaknessScore - a.weaknessScore;
                if (b.signalCount !== a.signalCount) return b.signalCount - a.signalCount;
                const paceA = a.timed ? (a.avgSec / a.targetSec) : 0;
                const paceB = b.timed ? (b.avgSec / b.targetSec) : 0;
                if (paceB !== paceA) return paceB - paceA;
                return b.unsolved - a.unsolved;
            });

        if (struggled.length > 0) {
            return { items: struggled.slice(0, limit), mode: 'SIGNALS' };
        }

        // Secondary fallback: attempted chapters that still have unsolved work (still never untouched 0% chapters)
        const inProgress = allChaps
            .filter(c => c.attempted > 0 && c.unsolved > 0)
            .sort((a, b) => {
                const rA = a.solved / a.total, rB = b.solved / b.total;
                if (rA !== rB) return rA - rB;
                return b.attempted - a.attempted;
            });

        if (inProgress.length > 0) {
            return { items: inProgress.slice(0, limit), mode: 'IN_PROGRESS' };
        }

        return { items: [], mode: 'NONE' };
    },
    buildWeakestChaptersHtml(weakResult, showSubjectBadge = true) {
        const items = weakResult?.items || [];
        if (items.length === 0) {
            return `<div class="p-4 rounded-[20px] m3-surface-container text-xs m3-text-muted text-center leading-relaxed">No weak chapters flagged yet. Star tricky questions, add mistake tags (<strong class="font-bold">Trap / Concept / Redo</strong>), or log timed attempts — untouched chapters are never flagged here.</div>`;
        }
        return `<div class="m3-group-list">${items.map(c => {
            const pct = Math.round((c.solved / Math.max(1, c.total)) * 100);
            const paceColor = !c.timed ? '' : (c.avgSec <= c.targetSec ? 'style="color: var(--md-sys-color-success);"' : 'style="color: var(--md-sys-color-warning);"');
            const avgPart = c.timed ? `<span ${paceColor}>Avg ${formatTimeSeconds(c.avgSec)}</span> • ` : '';
            const safeChap = c.chapter.replace(/\\/g, '\\\\').replace(/'/g, "\\'");

            const signalPills = [];
            if (c.starred > 0) signalPills.push(`<span class="px-1.5 py-0.5 rounded-full m3-primary-pill text-[9.5px] font-extrabold">★${c.starred}</span>`);
            if (c.tagged > 0) signalPills.push(`<span class="px-1.5 py-0.5 rounded-full m3-badge-warn text-[9.5px] font-extrabold">${c.tagged} tag${c.tagged === 1 ? '' : 's'}</span>`);
            if (c.notes > 0) signalPills.push(`<span class="px-1.5 py-0.5 rounded-full m3-secondary-pill text-[9.5px] font-extrabold">${c.notes} note${c.notes === 1 ? '' : 's'}</span>`);
            if (c.overTarget > 0) signalPills.push(`<span class="px-1.5 py-0.5 rounded-full m3-badge-error text-[9.5px] font-extrabold">${c.overTarget} slow</span>`);
            if (signalPills.length === 0) signalPills.push(`<span class="px-1.5 py-0.5 rounded-full m3-surface-highest text-[9.5px] font-bold m3-text-muted">${c.attempted} tried</span>`);

            return `
                <button type="button" onclick="window.app.jumpToAnalyticsFilter('WEAK_CHAPTER', '${escapeHtml(c.subject)}', '${safeChap}')" class="w-full p-3.5 m3-group-item flex items-center justify-between gap-3 text-left cursor-pointer">
                    <div class="min-w-0 flex-1 space-y-1.5">
                        <div class="flex items-center gap-2 min-w-0">
                            ${showSubjectBadge ? `<span class="px-2 py-0.5 rounded-full ${getSubjectBadgeClass(c.subject)} text-[9.5px] font-extrabold shrink-0">${c.subject === 'Mathematics' ? 'Maths' : escapeHtml(c.subject)}</span>` : ''}
                            <span class="text-xs font-extrabold truncate">${escapeHtml(c.chapter)}</span>
                        </div>
                        <div class="flex flex-wrap items-center gap-1">${signalPills.join('')}</div>
                        <div class="m3-analytics-bar-track"><div class="m3-analytics-bar-fill" style="width: ${pct}%;"></div></div>
                    </div>
                    <div class="text-right shrink-0 font-mono text-[10px] space-y-0.5">
                        <div class="font-extrabold text-[10.5px]" style="color: var(--md-sys-color-primary);">${c.solved}/${c.total} • ${pct}%</div>
                        <div class="m3-text-muted">${avgPart}Target ${formatTimeSeconds(c.targetSec)}</div>
                    </div>
                </button>
            `;
        }).join('')}</div>`;
    },
    renderAnalyticsModalContent() {
        const body = document.getElementById('analyticsModalBody');
        const titleEl = document.getElementById('analyticsModalTitle');
        const sub = document.getElementById('analyticsSubtitle');
        const scopeBtn = document.getElementById('analyticsScopeToggleBtn');
        const scopeLbl = document.getElementById('analyticsScopeToggleLabel');
        const drillBtn = document.getElementById('analyticsDrillWeakestBtn');
        if (!body) return;

        const hasActiveChapter = Boolean(state.chapter && state.chapter !== 'ALL');
        const hasActiveSubject = Boolean(state.subject && state.subject !== 'ALL');
        const isChapterMode = hasActiveChapter && state.analyticsScope === 'CHAPTER';
        const isSubjectMode = hasActiveSubject && state.analyticsScope === 'SUBJECT';

        if (scopeBtn && scopeLbl) {
            const showToggle = hasActiveChapter || hasActiveSubject;
            scopeBtn.classList.toggle('hidden', !showToggle);
            scopeBtn.classList.toggle('inline-flex', showToggle);
            if (isChapterMode) {
                scopeLbl.textContent = hasActiveSubject ? state.subject : 'All Vault';
            } else if (isSubjectMode) {
                scopeLbl.textContent = 'All Vault';
            } else {
                scopeLbl.textContent = hasActiveChapter ? 'This Chapter' : (hasActiveSubject ? state.subject : 'All Vault');
            }
        }

        if (isChapterMode) {
            // =================================================================
            // CHAPTER-SPECIFIC MASTERY, SPEED & ORDERED QUESTION LIST
            // Order: 1. Attempted (Timed) -> 2. Attempted (No Timer) -> 3. Unattempted
            // =================================================================
            const chapName = state.chapter;
            const chapQs = state.questions.filter(q =>
                q.chapter === chapName &&
                (state.subject === 'ALL' || q.subject === state.subject)
            );
            const activeSubj = state.subject !== 'ALL' ? state.subject : (chapQs[0]?.subject || 'Physics');
            const total = chapQs.length;
            const solved = chapQs.filter(q => q.solved).length;
            const unsolved = total - solved;
            const starred = chapQs.filter(q => q.starred).length;
            const pct = total > 0 ? Math.round((solved / total) * 100) : 0;

            const timedQs = chapQs.filter(q => (Number(q.timeSpent) || 0) > 0);
            const totalTime = timedQs.reduce((a, q) => a + (Number(q.timeSpent) || 0), 0);
            const avgSec = timedQs.length > 0 ? Math.round(totalTime / timedQs.length) : 0;
            const targetSec = getChapterTargetAvgSeconds(activeSubj, chapName);

            let paceBadgeCls = 'm3-surface-highest m3-text-muted';
            let paceBadgeText = 'Untimed';
            let paceNote = `Target ${formatTimeSeconds(targetSec)} / Q (AIR <100)`;
            if (timedQs.length > 0) {
                if (avgSec <= Math.round(targetSec * 0.88)) {
                    paceBadgeCls = 'm3-badge-success';
                    paceBadgeText = 'Fast Pace';
                    paceNote = `-${formatTimeSeconds(targetSec - avgSec)} faster than target`;
                } else if (avgSec <= targetSec) {
                    paceBadgeCls = 'm3-badge-success';
                    paceBadgeText = 'On Target';
                    paceNote = `Within AIR <100 target (${formatTimeSeconds(targetSec)})`;
                } else {
                    const overSec = avgSec - targetSec;
                    paceBadgeCls = overSec <= Math.round(targetSec * 0.35) ? 'm3-badge-warn' : 'm3-badge-error';
                    paceBadgeText = `+${formatTimeSeconds(overSec)} over`;
                    paceNote = `AIR <100 Target: ${formatTimeSeconds(targetSec)} / Q`;
                }
            }

            const paperMap = new Map();
            chapQs.forEach(q => {
                const p = q.paperName || 'General';
                if (!paperMap.has(p)) paperMap.set(p, { total: 0, solved: 0 });
                const entry = paperMap.get(p);
                entry.total++;
                if (q.solved) entry.solved++;
            });
            const paperEntries = Array.from(paperMap.entries()).sort((a, b) => b[1].total - a[1].total);
            const roughCount = chapQs.filter(questionHasSavedWork).length;
            const notesCount = chapQs.filter(q => q.mistakeNote && String(q.mistakeNote).trim()).length;

            if (titleEl) titleEl.textContent = `${chapName} • Mastery`;
            if (sub) {
                sub.textContent = `${activeSubj} • ${solved}/${total} solved • Study Time: ${formatTimeSeconds(totalTime)} • Target Avg: ${formatTimeSeconds(targetSec)}`;
            }

            const topCardsHtml = `
                <div class="p-4 rounded-[24px] m3-surface-container flex items-center justify-between gap-3">
                    <div class="min-w-0">
                        <div class="text-[10px] font-extrabold uppercase tracking-wider m3-text-muted">Chapter Mastery</div>
                        <div class="font-mono font-extrabold text-xl mt-0.5" style="color: var(--md-sys-color-primary);">${pct}%</div>
                        <div class="text-[11px] font-mono m3-text-muted truncate">${solved}/${total} • ${unsolved} left • ★${starred}</div>
                    </div>
                    ${buildM3WavyCircularProgressSvg(pct)}
                </div>

                <div class="p-4 rounded-[24px] m3-surface-container flex flex-col justify-between gap-1.5">
                    <div class="flex items-center justify-between gap-1.5">
                        <span class="text-[10px] font-extrabold uppercase tracking-wider m3-text-muted">Avg Speed vs Target</span>
                        <span class="m3-analytics-pace-pill ${paceBadgeCls}">${paceBadgeText}</span>
                    </div>
                    <div class="flex items-baseline gap-2">
                        <span class="font-mono font-extrabold text-xl leading-none" style="color: var(--md-sys-color-primary);">${timedQs.length > 0 ? formatTimeSeconds(avgSec) : '—'}</span>
                        <span class="text-[11px] font-mono font-bold m3-text-muted">/ ${formatTimeSeconds(targetSec)}</span>
                    </div>
                    <div class="text-[10.5px] m3-text-muted truncate">${paceNote}</div>
                </div>

                <div class="p-4 rounded-[24px] m3-surface-container flex flex-col justify-between gap-1.5">
                    <div class="text-[10px] font-extrabold uppercase tracking-wider m3-text-muted">Practice Coverage</div>
                    <div class="flex items-baseline gap-2">
                        <span class="font-mono font-extrabold text-xl leading-none" style="color: var(--md-sys-color-primary);">${paperEntries.length}</span>
                        <span class="text-[11px] font-bold m3-text-muted">Paper${paperEntries.length === 1 ? '' : 's'}</span>
                    </div>
                    <div class="text-[10.5px] font-mono m3-text-muted truncate">Boards: ${roughCount} • Notes: ${notesCount} • Timed: ${timedQs.length}</div>
                </div>
            `;

            // Left: Chapter Mistake Tags Breakdown
            const tags = ['Trap', 'Concept', 'Formula', 'Calc', 'Redo'];
            const maxTagCount = Math.max(1, ...tags.map(t => chapQs.filter(q => q.noteTag === t).length));
            const tagRowsHtml = tags.map(t => {
                const cnt = chapQs.filter(q => q.noteTag === t).length;
                const wPct = Math.round((cnt / maxTagCount) * 100);
                return `
                    <button type="button" onclick="window.app.jumpToAnalyticsFilter('TAG', '${t}')" class="w-full p-3 m3-group-item flex flex-col gap-1.5 text-left cursor-pointer">
                        <div class="flex items-center justify-between text-xs">
                            <span class="font-extrabold">${t}</span>
                            <span class="font-mono text-[11px] font-bold m3-text-muted">${cnt} question${cnt === 1 ? '' : 's'}</span>
                        </div>
                        <div class="m3-analytics-bar-track"><div class="m3-analytics-bar-fill" style="width: ${wPct}%;"></div></div>
                    </button>
                `;
            }).join('');

            // Right: All Chapter Questions in Strict Order:
            // 1) Attempted with Timer -> 2) Attempted without Timer -> 3) Unattempted
            const qNumVal = (q) => parseFloat(String(q.questionNumber || '').replace(/[^\d.]/g, '')) || 9999;
            const timedAttempted = [];
            const untimedAttempted = [];
            const unattempted = [];

            chapQs.forEach(q => {
                const tSec = Number(q.timeSpent) || 0;
                const hasNote = Boolean(q.mistakeNote && String(q.mistakeNote).trim().length > 0);
                const hasTag = Boolean(q.noteTag && String(q.noteTag).trim().length > 0);
                const hasElim = Array.isArray(q.eliminatedOptions) && q.eliminatedOptions.length > 0;
                const hasRough = questionHasSavedWork(q);

                if (tSec > 0) {
                    timedAttempted.push(q);
                } else if (q.solved || hasRough || q.starred || hasTag || hasNote || hasElim) {
                    untimedAttempted.push(q);
                } else {
                    unattempted.push(q);
                }
            });

            // Sort Timed Attempts: slowest/highest time first, tie-break by Q.#
            timedAttempted.sort((a, b) => {
                const td = (Number(b.timeSpent) || 0) - (Number(a.timeSpent) || 0);
                return td !== 0 ? td : qNumVal(a) - qNumVal(b);
            });
            // Sort Untimed Attempts: starred/tagged/noted first, then solved, then Q.#
            untimedAttempted.sort((a, b) => {
                const rank = (q) => (q.starred ? 4 : 0) + (q.noteTag ? 3 : 0) + (q.mistakeNote?.trim() ? 2 : 0) + (q.solved ? 1 : 0);
                const rd = rank(b) - rank(a);
                return rd !== 0 ? rd : qNumVal(a) - qNumVal(b);
            });
            // Sort Unattempted: natural Q.# order
            unattempted.sort((a, b) => qNumVal(a) - qNumVal(b));

            const renderChapterQuestionRow = (q, bucketKind) => {
                const tSec = Number(q.timeSpent) || 0;
                const isOver = tSec > targetSec;
                const hasRough = questionHasSavedWork(q);
                const statusBadge = bucketKind === 'UNATTEMPTED'
                    ? `<span class="px-2 py-0.5 rounded-full m3-surface-highest text-[9.5px] font-bold m3-text-muted shrink-0">Unattempted</span>`
                    : (q.solved
                        ? `<span class="px-2 py-0.5 rounded-full m3-badge-success text-[9.5px] font-extrabold shrink-0">Solved</span>`
                        : `<span class="px-2 py-0.5 rounded-full m3-badge-warn text-[9.5px] font-extrabold shrink-0">Tried</span>`);
                const starBadge = q.starred
                    ? `<span class="px-1.5 py-0.5 rounded-full m3-primary-pill text-[9.5px] font-extrabold shrink-0">★</span>`
                    : '';
                const tagBadge = q.noteTag
                    ? `<span class="px-2 py-0.5 rounded-full m3-secondary-pill text-[9.5px] font-extrabold shrink-0">${escapeHtml(q.noteTag)}</span>`
                    : '';
                const roughIcon = hasRough
                    ? `<i class="ph-fill ph-pencil-line text-[11px] shrink-0" style="color: var(--md-sys-color-primary);" title="Saved whiteboard work"></i>`
                    : '';

                let rightLabel = `<span class="font-mono m3-text-muted">—</span>`;
                if (bucketKind === 'TIMED') {
                    rightLabel = `<span class="font-mono font-extrabold" style="color: var(${isOver ? '--md-sys-color-warning' : '--md-sys-color-success'});">${formatTimeSeconds(tSec)}</span>`;
                } else if (bucketKind === 'UNTIMED') {
                    rightLabel = `<span class="font-mono m3-text-muted">No timer</span>`;
                }

                return `
                    <button type="button" onclick="window.app.openQuestionFromAnalytics(${q.id})" class="w-full px-3.5 py-2.5 m3-group-item flex items-center justify-between gap-2 text-left cursor-pointer">
                        <div class="flex items-center gap-1.5 min-w-0 flex-1">
                            <span class="px-2 py-0.5 rounded-full ${getSubjectBadgeClass(q.subject)} font-mono text-[10.5px] font-extrabold shrink-0">Q.${escapeHtml(q.questionNumber)}</span>
                            ${statusBadge}
                            ${starBadge}
                            ${tagBadge}
                            ${roughIcon}
                            <span class="text-[11px] m3-text-muted truncate">${escapeHtml(q.paperName || 'Vault')}</span>
                        </div>
                        <div class="flex items-center gap-2 shrink-0 text-[10.5px]">
                            ${rightLabel}
                            <i class="ph-bold ph-arrow-right text-xs m3-text-muted"></i>
                        </div>
                    </button>
                `;
            };

            const buckets = [
                { key: 'TIMED', title: 'Attempted with Timer', icon: 'ph-timer', color: 'var(--md-sys-color-success)', list: timedAttempted },
                { key: 'UNTIMED', title: 'Attempted without Timer', icon: 'ph-check-circle', color: 'var(--md-sys-color-primary)', list: untimedAttempted },
                { key: 'UNATTEMPTED', title: 'Unattempted', icon: 'ph-circle', color: 'var(--md-sys-color-on-surface-variant)', list: unattempted }
            ].filter(b => b.list.length > 0);

            const focusHtml = buckets.length === 0
                ? `<div class="p-4 rounded-[20px] m3-surface-container text-xs m3-text-muted text-center">No questions in this chapter yet.</div>`
                : `<div class="md:flex-1 md:min-h-0 max-h-[46vh] md:max-h-none overflow-y-auto pr-1 space-y-3" style="overscroll-behavior: contain; -webkit-overflow-scrolling: touch; touch-action: pan-y;">${buckets.map(b => `
                    <div class="space-y-1.5">
                        <div class="flex items-center justify-between px-1 text-[10px] font-extrabold uppercase tracking-wider" style="color: ${b.color};">
                            <span class="inline-flex items-center gap-1"><i class="ph-bold ${b.icon} text-xs"></i><span>${b.title}</span></span>
                            <span class="font-mono">${b.list.length}</span>
                        </div>
                        <div class="m3-group-list">${b.list.map(q => renderChapterQuestionRow(q, b.key)).join('')}</div>
                    </div>
                `).join('')}</div>`;

            const paperChipsHtml = paperEntries.length > 0 ? `
                <div class="space-y-1.5 shrink-0">
                    <div class="text-[11px] font-extrabold uppercase tracking-wider m3-text-muted px-1">Sources in This Chapter</div>
                    <div class="flex flex-wrap gap-1.5">
                        ${paperEntries.slice(0, 6).map(([pName, st]) => {
                            const safeP = pName.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
                            return `<button type="button" onclick="window.app.jumpToAnalyticsFilter('PAPER', '${safeP}')" class="px-3 py-1.5 rounded-full m3-surface-container m3-interactive text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer"><i class="ph-bold ph-files text-xs" style="color: var(--md-sys-color-primary);"></i><span class="max-w-[180px] truncate">${escapeHtml(pName)}</span><span class="font-mono text-[10px] m3-text-muted">${st.solved}/${st.total}</span></button>`;
                        }).join('')}
                    </div>
                </div>
            ` : '';

            this._chapterDrillAction = unsolved > 0 ? 'UNSOLVED' : (starred > 0 ? 'STARRED' : 'CBT');
            this._weakestChapterTarget = null;
            if (drillBtn) {
                drillBtn.disabled = total === 0;
                const btnSpan = drillBtn.querySelector('span');
                if (btnSpan) {
                    if (unsolved > 0) btnSpan.textContent = `Drill ${unsolved} Unsolved in ${chapName}`;
                    else if (starred > 0) btnSpan.textContent = `Review ${starred} Starred in ${chapName}`;
                    else btnSpan.textContent = `Run Timed CBT on ${chapName}`;
                }
            }

            body.innerHTML = `
                <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 shrink-0">${topCardsHtml}</div>
                <div class="flex flex-col md:flex-row gap-4 md:flex-1 md:min-h-0">
                    <div class="w-full md:w-[41%] flex flex-col gap-2 md:min-h-0 shrink-0">
                        <div class="text-[11px] font-extrabold uppercase tracking-wider m3-text-muted px-1 shrink-0">Chapter Mistake Tags</div>
                        <div class="m3-group-list md:flex-1 md:min-h-0 md:overflow-y-auto md:pr-0.5" style="overscroll-behavior: contain;">${tagRowsHtml}</div>
                    </div>
                    <div class="w-full md:w-[59%] flex flex-col gap-2 md:min-h-0 flex-1">
                        <div class="text-[11px] font-extrabold uppercase tracking-wider m3-text-muted px-1 flex items-center justify-between shrink-0">
                            <span>Chapter Questions (${total})</span>
                            <span class="font-mono text-[10px] normal-case font-bold">Target: ${formatTimeSeconds(targetSec)} / Q</span>
                        </div>
                        ${focusHtml}
                    </div>
                </div>
                ${paperChipsHtml}
            `;
            return;
        }

        if (isSubjectMode) {
            // =================================================================
            // INDIVIDUAL SUBJECT ANALYTICS (Physics / Chemistry / Mathematics)
            // =================================================================
            const subjName = state.subject;
            const subjQs = state.questions.filter(q => q.subject === subjName);
            const total = subjQs.length;
            const solved = subjQs.filter(q => q.solved).length;
            const unsolved = total - solved;
            const starred = subjQs.filter(q => q.starred).length;
            const pct = total > 0 ? Math.round((solved / total) * 100) : 0;

            const timedQs = subjQs.filter(q => (Number(q.timeSpent) || 0) > 0);
            const totalTime = timedQs.reduce((a, q) => a + (Number(q.timeSpent) || 0), 0);
            const avgSec = timedQs.length > 0 ? Math.round(totalTime / timedQs.length) : 0;

            // Weighted AIR <100 target pace across this subject's timed (or all) questions
            const targetBasis = timedQs.length > 0 ? timedQs : subjQs;
            const subjTargetSec = targetBasis.length > 0
                ? Math.round(targetBasis.reduce((acc, q) => acc + getChapterTargetAvgSeconds(subjName, q.chapter), 0) / targetBasis.length)
                : getChapterTargetAvgSeconds(subjName, '');

            let paceBadgeCls = 'm3-surface-highest m3-text-muted';
            let paceBadgeText = 'Untimed';
            let paceNote = `Target ${formatTimeSeconds(subjTargetSec)} / Q (AIR <100)`;
            if (timedQs.length > 0) {
                if (avgSec <= Math.round(subjTargetSec * 0.88)) {
                    paceBadgeCls = 'm3-badge-success';
                    paceBadgeText = 'Fast Pace';
                    paceNote = `-${formatTimeSeconds(subjTargetSec - avgSec)} faster than target`;
                } else if (avgSec <= subjTargetSec) {
                    paceBadgeCls = 'm3-badge-success';
                    paceBadgeText = 'On Target';
                    paceNote = `Within AIR <100 target (${formatTimeSeconds(subjTargetSec)})`;
                } else {
                    const overSec = avgSec - subjTargetSec;
                    paceBadgeCls = overSec <= Math.round(subjTargetSec * 0.35) ? 'm3-badge-warn' : 'm3-badge-error';
                    paceBadgeText = `+${formatTimeSeconds(overSec)} over`;
                    paceNote = `AIR <100 Target: ${formatTimeSeconds(subjTargetSec)} / Q`;
                }
            }

            const taggedCount = subjQs.filter(q => q.noteTag && String(q.noteTag).trim()).length;
            const notesCount = subjQs.filter(q => q.mistakeNote && String(q.mistakeNote).trim()).length;
            const roughCount = subjQs.filter(questionHasSavedWork).length;
            const totalFlagged = subjQs.filter(q => q.starred || (q.noteTag && q.noteTag.trim()) || (q.mistakeNote && q.mistakeNote.trim())).length;

            if (titleEl) titleEl.textContent = `${subjName} • Mastery & Mistakes`;
            if (sub) {
                sub.textContent = `${solved}/${total} solved • Study Time: ${formatTimeSeconds(totalTime)} • Avg/Timed Q: ${timedQs.length ? formatTimeSeconds(avgSec) : '—'}`;
            }

            const topCardsHtml = `
                <div class="p-4 rounded-[24px] m3-surface-container flex items-center justify-between gap-3">
                    <div class="min-w-0">
                        <div class="text-[10px] font-extrabold uppercase tracking-wider m3-text-muted">${escapeHtml(subjName)} Mastery</div>
                        <div class="font-mono font-extrabold text-xl mt-0.5" style="color: var(--md-sys-color-primary);">${pct}%</div>
                        <div class="text-[11px] font-mono m3-text-muted truncate">${solved}/${total} • ${unsolved} left • ★${starred}</div>
                    </div>
                    ${buildM3WavyCircularProgressSvg(pct)}
                </div>

                <div class="p-4 rounded-[24px] m3-surface-container flex flex-col justify-between gap-1.5">
                    <div class="flex items-center justify-between gap-1.5">
                        <span class="text-[10px] font-extrabold uppercase tracking-wider m3-text-muted">Avg Speed vs Target</span>
                        <span class="m3-analytics-pace-pill ${paceBadgeCls}">${paceBadgeText}</span>
                    </div>
                    <div class="flex items-baseline gap-2">
                        <span class="font-mono font-extrabold text-xl leading-none" style="color: var(--md-sys-color-primary);">${timedQs.length > 0 ? formatTimeSeconds(avgSec) : '—'}</span>
                        <span class="text-[11px] font-mono font-bold m3-text-muted">/ ${formatTimeSeconds(subjTargetSec)}</span>
                    </div>
                    <div class="text-[10.5px] m3-text-muted truncate">${paceNote}</div>
                </div>

                <div class="p-4 rounded-[24px] m3-surface-container flex flex-col justify-between gap-1.5">
                    <div class="text-[10px] font-extrabold uppercase tracking-wider m3-text-muted">Mistakes &amp; Review Signals</div>
                    <div class="flex items-baseline gap-2">
                        <span class="font-mono font-extrabold text-xl leading-none" style="color: var(--md-sys-color-primary);">${totalFlagged}</span>
                        <span class="text-[11px] font-bold m3-text-muted">Flagged Qs</span>
                    </div>
                    <div class="text-[10.5px] font-mono m3-text-muted truncate">★${starred} • Tags: ${taggedCount} • Notes: ${notesCount} • Boards: ${roughCount}</div>
                </div>
            `;

            const tags = ['Trap', 'Concept', 'Formula', 'Calc', 'Redo'];
            const maxTagCount = Math.max(1, ...tags.map(t => subjQs.filter(q => q.noteTag === t).length));
            const tagRowsHtml = tags.map(t => {
                const cnt = subjQs.filter(q => q.noteTag === t).length;
                const wPct = Math.round((cnt / maxTagCount) * 100);
                return `
                    <button type="button" onclick="window.app.jumpToAnalyticsFilter('TAG', '${t}')" class="w-full p-3 m3-group-item flex flex-col gap-1.5 text-left cursor-pointer">
                        <div class="flex items-center justify-between text-xs">
                            <span class="font-extrabold">${t}</span>
                            <span class="font-mono text-[11px] font-bold m3-text-muted">${cnt} question${cnt === 1 ? '' : 's'}</span>
                        </div>
                        <div class="m3-analytics-bar-track"><div class="m3-analytics-bar-fill" style="width: ${wPct}%;"></div></div>
                    </button>
                `;
            }).join('');

            const weakResult = this.computeWeakestChaptersList(subjQs, 15);
            this._weakestChapterTarget = weakResult.items[0] || null;
            this._chapterDrillAction = null;
            if (drillBtn) {
                drillBtn.disabled = total === 0 || (!this._weakestChapterTarget && unsolved === 0);
                const btnSpan = drillBtn.querySelector('span');
                if (btnSpan) {
                    if (this._weakestChapterTarget) btnSpan.textContent = `Drill: ${this._weakestChapterTarget.chapter}`;
                    else if (unsolved > 0) btnSpan.textContent = `Practice ${unsolved} Unsolved in ${subjName}`;
                    else btnSpan.textContent = `${subjName} Mastered!`;
                }
            }

            const weakHeading = weakResult.mode === 'SIGNALS'
                ? `Weakest ${subjName} Chapters (Stars & Mistakes)`
                : `Active ${subjName} Chapters`;

            body.innerHTML = `
                <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 shrink-0">${topCardsHtml}</div>
                <div class="flex flex-col md:flex-row gap-4 md:flex-1 md:min-h-0">
                    <div class="w-full md:w-[41%] flex flex-col gap-2 md:min-h-0 shrink-0">
                        <div class="text-[11px] font-extrabold uppercase tracking-wider m3-text-muted px-1 shrink-0">${escapeHtml(subjName)} Mistake Tags</div>
                        <div class="m3-group-list md:flex-1 md:min-h-0 md:overflow-y-auto md:pr-0.5" style="overscroll-behavior: contain;">${tagRowsHtml}</div>
                    </div>
                    <div class="w-full md:w-[59%] flex flex-col gap-2 md:min-h-0 flex-1">
                        <div class="text-[11px] font-extrabold uppercase tracking-wider m3-text-muted px-1 flex items-center justify-between shrink-0">
                            <span>${escapeHtml(weakHeading)}</span>
                            <span class="font-mono text-[10px] normal-case font-bold">AIR &lt;100 Pace</span>
                        </div>
                        <div class="md:flex-1 md:min-h-0 max-h-[46vh] md:max-h-none overflow-y-auto pr-1" style="overscroll-behavior: contain; -webkit-overflow-scrolling: touch; touch-action: pan-y;">
                            ${this.buildWeakestChaptersHtml(weakResult, false)}
                        </div>
                    </div>
                </div>
            `;
            return;
        }

        // =====================================================================
        // GLOBAL VAULT OVERVIEW (All Subjects + Weakest Ranked by Stars/Mistakes)
        // =====================================================================
        const all = state.questions;
        const totalSolved = all.filter(q => q.solved).length;
        const totalTime = all.reduce((acc, q) => acc + (Number(q.timeSpent) || 0), 0);
        const timedCount = all.filter(q => (Number(q.timeSpent) || 0) > 0).length;
        const avgTimeSec = timedCount > 0 ? Math.round(totalTime / timedCount) : 0;

        if (titleEl) titleEl.textContent = 'Mastery & Mistake Analytics';
        if (sub) {
            sub.textContent = `${totalSolved}/${all.length} solved • Total Study Time: ${formatTimeSeconds(totalTime)} • Avg/Timed Q: ${formatTimeSeconds(avgTimeSec)}`;
        }

        const subjects = ['Physics', 'Chemistry', 'Mathematics'];
        const subjCardsHtml = subjects.map(subj => {
            const list = all.filter(q => q.subject === subj);
            const sol = list.filter(q => q.solved).length;
            const pct = list.length ? Math.round((sol / list.length) * 100) : 0;
            const tSum = list.reduce((a, q) => a + (Number(q.timeSpent) || 0), 0);
            const tCnt = list.filter(q => (Number(q.timeSpent) || 0) > 0).length;
            const avg = tCnt ? formatTimeSeconds(Math.round(tSum / tCnt)) : '—';
            return `
                <button type="button" onclick="window.app.jumpToAnalyticsFilter('SUBJECT', '${subj}')" class="p-4 rounded-[24px] m3-surface-container m3-interactive flex items-center justify-between gap-3 text-left cursor-pointer">
                    <div class="min-w-0">
                        <div class="text-[10.5px] font-extrabold uppercase tracking-wider m3-text-muted">${subj}</div>
                        <div class="font-mono font-extrabold text-xl mt-0.5" style="color: var(--md-sys-color-primary);">${pct}%</div>
                        <div class="text-[11px] font-mono m3-text-muted">${sol}/${list.length} • Avg ${avg}</div>
                    </div>
                    ${buildM3WavyCircularProgressSvg(pct)}
                </button>
            `;
        }).join('');

        const tags = ['Trap', 'Concept', 'Formula', 'Calc', 'Redo'];
        const maxTagCount = Math.max(1, ...tags.map(t => all.filter(q => q.noteTag === t).length));
        const tagRowsHtml = tags.map(t => {
            const cnt = all.filter(q => q.noteTag === t).length;
            const wPct = Math.round((cnt / maxTagCount) * 100);
            return `
                <button type="button" onclick="window.app.jumpToAnalyticsFilter('TAG', '${t}')" class="w-full p-3 m3-group-item flex flex-col gap-1.5 text-left cursor-pointer">
                    <div class="flex items-center justify-between text-xs">
                        <span class="font-extrabold">${t}</span>
                        <span class="font-mono text-[11px] font-bold m3-text-muted">${cnt} question${cnt === 1 ? '' : 's'}</span>
                    </div>
                    <div class="m3-analytics-bar-track"><div class="m3-analytics-bar-fill" style="width: ${wPct}%;"></div></div>
                </button>
            `;
        }).join('');

        const weakResult = this.computeWeakestChaptersList(all, 15);
        this._weakestChapterTarget = weakResult.items[0] || null;
        this._chapterDrillAction = null;
        if (drillBtn) {
            drillBtn.disabled = !this._weakestChapterTarget;
            drillBtn.querySelector('span').textContent = this._weakestChapterTarget
                ? `Drill: ${this._weakestChapterTarget.chapter}`
                : 'No Weak Chapters Flagged';
        }

        const weakHeading = weakResult.mode === 'SIGNALS'
            ? 'Weakest Chapters (Stars & Mistakes)'
            : 'In-Progress Chapters';

        body.innerHTML = `
            <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 shrink-0">${subjCardsHtml}</div>
            <div class="flex flex-col md:flex-row gap-4 md:flex-1 md:min-h-0">
                <div class="w-full md:w-[41%] flex flex-col gap-2 md:min-h-0 shrink-0">
                    <div class="text-[11px] font-extrabold uppercase tracking-wider m3-text-muted px-1 shrink-0">Mistake Tag Breakdown</div>
                    <div class="m3-group-list md:flex-1 md:min-h-0 md:overflow-y-auto md:pr-0.5" style="overscroll-behavior: contain;">${tagRowsHtml}</div>
                </div>
                <div class="w-full md:w-[59%] flex flex-col gap-2 md:min-h-0 flex-1">
                    <div class="text-[11px] font-extrabold uppercase tracking-wider m3-text-muted px-1 flex items-center justify-between shrink-0">
                        <span>${weakHeading}</span>
                        <span class="font-mono text-[10px] normal-case font-bold">AIR &lt;100 Pace</span>
                    </div>
                    <div class="md:flex-1 md:min-h-0 max-h-[46vh] md:max-h-none overflow-y-auto pr-1" style="overscroll-behavior: contain; -webkit-overflow-scrolling: touch; touch-action: pan-y;">
                        ${this.buildWeakestChaptersHtml(weakResult, true)}
                    </div>
                </div>
            </div>
        `;
    },
    closeAnalyticsModal() {
        animateModalClose('analyticsModal');
    },
    openQuestionFromAnalytics(id) {
        this.closeAnalyticsModal();
        setTimeout(() => {
            if (isVerticalScreen()) this.openImagePopup(id);
            else this.openScratchpad(id);
        }, 140);
    },
    jumpToAnalyticsFilter(mode, arg1, arg2 = 'ALL') {
        this.closeAnalyticsModal();
        if (mode === 'SUBJECT') {
            this.selectSubjectChapter(arg1, 'ALL');
        } else if (mode === 'WEAK_CHAPTER') {
            state.status = 'ALL';
            state.tagFilter = 'ALL';
            this.selectSubjectChapter(arg1, arg2);
        } else if (mode === 'CHAPTER') {
            state.status = 'UNSOLVED';
            this.selectSubjectChapter(arg1, arg2);
        } else if (mode === 'TAG') {
            this.setTagFilter(arg1);
        } else if (mode === 'PAPER') {
            this.setPaper(arg1);
        }
    },
    drillWeakestChapter() {
        const hasActiveChapter = Boolean(state.chapter && state.chapter !== 'ALL');
        if (hasActiveChapter && state.analyticsScope === 'CHAPTER' && this._chapterDrillAction) {
            const act = this._chapterDrillAction;
            this.closeAnalyticsModal();
            if (act === 'UNSOLVED') this.setStatus('UNSOLVED');
            else if (act === 'STARRED') this.setStatus('STARRED');
            else if (act === 'CBT') setTimeout(() => this.openCbtSetupModal(), 120);
            return;
        }
        if (this._weakestChapterTarget) {
            this.jumpToAnalyticsFilter('WEAK_CHAPTER', this._weakestChapterTarget.subject, this._weakestChapterTarget.chapter);
            return;
        }
        if (state.analyticsScope === 'SUBJECT' && state.subject !== 'ALL') {
            this.closeAnalyticsModal();
            this.setStatus('UNSOLVED');
        }
    },

    // =========================================================================
    // v7.0 FEATURE #5: QUICK COMMAND PALETTE (Ctrl+K)
    // =========================================================================
    openCommandPalette() {
        closeCustomDropdown();
        const inp = document.getElementById('cmdPaletteInput');
        if (inp) inp.value = '';
        state.cmdPaletteActiveIdx = 0;
        this.renderCommandPaletteList();
        animateModalOpen('commandPaletteModal');
        setTimeout(() => inp?.focus(), 60);
    },
    closeCommandPalette() {
        animateModalClose('commandPaletteModal');
    },
    buildCommandPaletteItems() {
        const items = [
            { id: 'cbt', icon: 'ph-exam', group: 'Actions', title: 'Start JEE CBT Practice Test', subtitle: 'Timed exam simulator (JEE Main & Advanced schemes)', run: () => this.openCbtSetupModal() },
            { id: 'bulk-ak', icon: 'ph-key', group: 'Actions', title: 'Bulk Import Answer Key / Quick Sheet', subtitle: 'Paste, PDF, OCR, or fast Enter-key answer entry', run: () => this.openBulkAnswerKeyModal() },
            { id: 'papers', icon: 'ph-files', group: 'Actions', title: 'Open Paper Manager', subtitle: 'View progress, rename, or delete papers', run: () => this.openPaperManagerModal() },
            { id: 'shortcuts', icon: 'ph-keyboard', group: 'Actions', title: 'Keyboard Shortcuts Cheat-Sheet', subtitle: 'View all hotkeys (? key)', run: () => this.openShortcutsModal() },
            { id: 'pdf', icon: 'ph-file-pdf', group: 'Actions', title: 'Export Revision PDF', subtitle: 'Printable sheet with separators & mapped Answer Key table', run: () => this.openPdfExportModal(state.multiSelectMode && state.selectedIds.size > 0 ? 'SELECTED' : 'FILTERED') },
            { id: 'analytics', icon: 'ph-chart-polar', group: 'Actions', title: 'Open Mastery & Mistake Analytics', subtitle: 'Subject wavy rings, tags & weakest chapters', run: () => this.openAnalyticsModal() },
            { id: 'select', icon: 'ph-checks', group: 'Actions', title: state.multiSelectMode ? 'Exit Multi-Select Mode' : 'Enter Multi-Select Mode', subtitle: 'Bulk move, tag, delete or export selected questions as PDF', run: () => this.toggleMultiSelectMode() },
            { id: 'rand', icon: 'ph-shuffle', group: 'Actions', title: 'Pick Random Question', subtitle: 'Jump straight into a random problem from current filter', run: () => this.pickRandomQuestion() },
            { id: 'solver', icon: 'ph-lightbulb', group: 'Actions', title: 'Open AI Answer & Hint Solver', subtitle: 'Run Gemini 3.8 Flash batch solver', run: () => this.openSolverModal() },
            { id: 'upload', icon: 'ph-file-plus', group: 'Actions', title: 'Import PDF Test Paper / Photo', subtitle: 'Extract questions locally with auto-stitching', run: () => this.openUploadModal() },
            { id: 'theme', icon: 'ph-sun', group: 'Appearance', title: 'Switch Light / Dark Mode', subtitle: 'Toggle between Dark & Ceramic Light Mode', run: () => this.toggleQuickThemeMode() },
            { id: 'darkpaper', icon: 'ph-moon-stars', group: 'Appearance', title: 'Toggle Soft Dark Paper', subtitle: 'Night-study low-glare sheet inversion', run: () => this.toggleDarkPaperQuick() },
            { id: 'sync', icon: 'ph-cloud-arrow-up', group: 'Cloud', title: 'Sync Vault with GitHub Cloud', subtitle: 'Push or pull questions & chapter memory', run: () => this.handleCloudBadgeClick() },
            { id: 'reset', icon: 'ph-arrow-counter-clockwise', group: 'Filters', title: 'Reset All Filters', subtitle: 'Show all subjects, chapters, papers & tags', run: () => this.resetAllFilters() }
        ];

        // Add populated chapters
        const chapMap = new Map();
        state.questions.forEach(q => {
            const k = `${q.subject}|||${q.chapter || 'General'}`;
            if (!chapMap.has(k)) chapMap.set(k, { subj: q.subject, chap: q.chapter || 'General', total: 0, unsolved: 0 });
            const o = chapMap.get(k);
            o.total++;
            if (!q.solved) o.unsolved++;
        });
        chapMap.forEach(o => {
            items.push({
                id: `ch_${o.subj}_${o.chap}`,
                icon: o.subj === 'Physics' ? 'ph-atom' : (o.subj === 'Chemistry' ? 'ph-flask' : 'ph-function'),
                group: 'Chapters',
                title: o.chap,
                subtitle: `${o.subj} • ${o.unsolved} unsolved / ${o.total} total`,
                run: () => this.selectSubjectChapter(o.subj, o.chap)
            });
        });

        // Add papers
        const papers = Array.from(new Set(state.questions.map(q => q.paperName).filter(Boolean)));
        papers.forEach(p => {
            items.push({
                id: `paper_${p}`,
                icon: 'ph-files',
                group: 'Papers',
                title: p,
                subtitle: 'Filter by test paper',
                run: () => this.setPaper(p)
            });
        });

        return items;
    },
    renderCommandPaletteList() {
        const listEl = document.getElementById('cmdPaletteList');
        const q = (document.getElementById('cmdPaletteInput')?.value || '').trim().toLowerCase();
        if (!listEl) return;

        const allItems = this.buildCommandPaletteItems();
        const tokens = q.split(/\s+/).filter(Boolean);
        const filtered = tokens.length === 0
            ? allItems.slice(0, 18)
            : allItems.filter(it => {
                const hay = `${it.title} ${it.subtitle} ${it.group}`.toLowerCase();
                return tokens.every(tk => hay.includes(tk));
            }).slice(0, 24);

        state.cmdPaletteResults = filtered;
        state.cmdPaletteActiveIdx = Math.min(state.cmdPaletteActiveIdx, Math.max(0, filtered.length - 1));

        if (filtered.length === 0) {
            listEl.innerHTML = `<div class="p-6 text-center text-xs m3-text-muted">No matching commands, chapters, or papers.</div>`;
            return;
        }

        listEl.innerHTML = filtered.map((it, idx) => `
            <button type="button" data-cmd-idx="${idx}" onclick="window.app.executeCommandItem(${idx})" class="m3-cmd-item ${idx === state.cmdPaletteActiveIdx ? 'is-active' : ''}">
                <span class="flex items-center gap-3 min-w-0">
                    <span class="w-8 h-8 rounded-full m3-surface-high flex items-center justify-center shrink-0">
                        <i class="ph-bold ${it.icon} text-sm" style="color: var(--md-sys-color-primary);"></i>
                    </span>
                    <span class="min-w-0">
                        <span class="block text-xs font-extrabold truncate">${it.title}</span>
                        <span class="block text-[10.5px] m3-text-muted truncate">${it.subtitle}</span>
                    </span>
                </span>
                <span class="px-2 py-0.5 rounded-full m3-surface-high text-[9.5px] font-extrabold m3-text-muted shrink-0">${it.group}</span>
            </button>
        `).join('');
    },
    executeCommandItem(idx) {
        const picked = state.cmdPaletteResults[idx];
        this.closeCommandPalette();
        if (picked && typeof picked.run === 'function') {
            setTimeout(() => picked.run(), 40);
        }
    },

    // =========================================================================
    // v7.0 FEATURE #10: WHITEBOARD PRO (PIN STRIP & MISTAKE NOTE)
    // =========================================================================
    toggleWbPinQuestion(force) {
        state.wbPinQuestion = typeof force === 'boolean' ? force : !state.wbPinQuestion;
        refreshScratchpadTopBarAndHints();
    },
    toggleWbPinSize() {
        state.wbPinExpanded = !state.wbPinExpanded;
        const btn = document.getElementById('wbPinSizeBtn');
        if (btn) btn.textContent = state.wbPinExpanded ? 'Compact' : 'Expand';
        refreshScratchpadTopBarAndHints();
    },
    toggleWbMistakeNote(force) {
        state.wbShowMistakeNote = typeof force === 'boolean' ? force : !state.wbShowMistakeNote;
        refreshScratchpadTopBarAndHints();
        if (state.wbShowMistakeNote) {
            setTimeout(() => document.getElementById('padMistakeNoteInput')?.focus(), 50);
        }
    },
    updateActivePadMistakeNote(val) {
        const q = state.questions.find(i => i.id === Number(state.activePadId));
        if (!q) return;
        const target = getActiveSubOrParent(q, state.padSubIdx);
        target.mistakeNote = String(val || '');
        clearTimeout(wbSaveTimer);
        wbSaveTimer = setTimeout(() => scheduleCloudAutoSync(true), 700);
    },

    // =========================================================================
    // v7.0 FEATURE #11 + MULTI-SELECT PDF EXPORTER (Clean Separators + Mapped Answer Key Table)
    // =========================================================================
    openPdfExportModal(scope = 'FILTERED') {
        closeCustomDropdown();
        const list = scope === 'SELECTED'
            ? state.questions.filter(q => state.selectedIds.has(q.id))
            : getFiltered();

        if (list.length === 0) {
            return toast(scope === 'SELECTED' ? 'Select at least 1 question first.' : 'No questions in current filter to export.', 'warn');
        }

        state.pdfExportScope = scope;
        state.pdfExportIds = list.map(q => q.id);

        const mappedCount = list.reduce((acc, q) => {
            if (isStemQuestion(q)) {
                return acc + q.subQuestions.filter(sq => sq.answerKey && sq.answerKey !== 'Not solved yet' && String(sq.answerKey).trim().length > 0).length;
            }
            return acc + (q.answerKey && q.answerKey !== 'Not solved yet' && String(q.answerKey).trim().length > 0 ? 1 : 0);
        }, 0);
        const notesCount = list.reduce((acc, q) => {
            if (isStemQuestion(q)) {
                return acc + (q.mistakeNote ? 1 : 0) + q.subQuestions.filter(sq => sq.mistakeNote && String(sq.mistakeNote).trim().length > 0).length;
            }
            return acc + (q.mistakeNote && String(q.mistakeNote).trim().length > 0 ? 1 : 0);
        }, 0);

        const defaultTitle = scope === 'SELECTED'
            ? `JEE Selected Revision Sheet (${list.length} Qs)`
            : (state.chapter !== 'ALL'
                ? `${state.chapter} — Revision Sheet`
                : (state.paper !== 'ALL' ? `${state.paper} — Questions` : (state.subject !== 'ALL' ? `${state.subject} — Revision Sheet` : 'JEE Questions Vault — Revision Sheet')));

        document.getElementById('pdfExportTitleInput').value = defaultTitle;
        document.getElementById('pdfExportScopeBadge').textContent = scope === 'SELECTED' ? 'Selected' : 'Filtered';
        document.getElementById('pdfExportStatsLine').textContent = `${list.length} Question${list.length === 1 ? '' : 's'} • ${mappedCount} Mapped Answer${mappedCount === 1 ? '' : 's'}`;
        document.getElementById('pdfExportScopeSubtitle').textContent = `${list.length} questions queued • Clean horizontal separators & mapped Answer Key table`;
        document.getElementById('pdfExportMappedHint').textContent = mappedCount > 0
            ? `Appends a clean table for the ${mappedCount} question${mappedCount === 1 ? '' : 's'} with mapped answers`
            : 'No mapped answer keys in this batch (table will be skipped automatically)';

        const ansChk = document.getElementById('pdfExportAnswerKeyChk');
        if (ansChk) ansChk.checked = mappedCount > 0;
        const notesChk = document.getElementById('pdfExportNotesChk');
        if (notesChk) notesChk.checked = notesCount > 0;

        document.getElementById('pdfExportProgressWrap')?.classList.add('hidden');
        animateModalOpen('pdfExportModal');
    },
    closePdfExportModal() {
        animateModalClose('pdfExportModal');
    },
    async runPdfExport(outputMode = 'PDF') {
        const idSet = new Set(state.pdfExportIds || []);
        const questions = state.questions.filter(q => idSet.has(q.id));
        if (questions.length === 0) return toast('No questions to export.', 'warn');

        const docTitle = (document.getElementById('pdfExportTitleInput')?.value || '').trim() || 'JEE Revision Sheet';
        const includeAnsKey = Boolean(document.getElementById('pdfExportAnswerKeyChk')?.checked);
        const includeHints = Boolean(document.getElementById('pdfExportHintsChk')?.checked);
        const includeNotes = Boolean(document.getElementById('pdfExportNotesChk')?.checked);

        const cleanPdfText = (s) => String(s || '')
            .replace(/\$\$/g, '')
            .replace(/\$/g, '')
            .replace(/\\frac\{([^}]+)\}\{([^}]+)\}/g, '($1)/($2)')
            .replace(/\\sqrt\{([^}]+)\}/g, 'sqrt($1)')
            .replace(/\\times/g, 'x')
            .replace(/\\cdot/g, '*')
            .replace(/\\pi/g, 'pi')
            .replace(/\\theta/g, 'theta')
            .replace(/\\alpha/g, 'alpha')
            .replace(/\\beta/g, 'beta')
            .replace(/\\omega/g, 'omega')
            .replace(/\\Delta/g, 'Delta')
            .replace(/\\mu/g, 'mu')
            .replace(/\\lambda/g, 'lambda')
            .replace(/\\[a-zA-Z]+/g, '')
            .replace(/[{}]/g, '')
            .replace(/\s+/g, ' ')
            .trim();

        // Flatten packed Stems into ordered export items (Stem passage header + each Subquestion)
        const exportUnits = [];
        let displayQSeq = 0;
        for (const q of questions) {
            if (isStemQuestion(q)) {
                exportUnits.push({
                    isStemHeader: true,
                    seqLabel: `Stem`,
                    qNumLabel: q.questionNumber,
                    subject: q.subject,
                    chapter: q.chapter,
                    paperName: q.paperName,
                    noteTag: q.noteTag || '',
                    imageDataUrl: q.imageDataUrl,
                    mistakeNote: sanitizeMistakeNoteNoKey(q.mistakeNote || ''),
                    answerKey: '',
                    hint: ''
                });
                for (const sq of q.subQuestions) {
                    displayQSeq++;
                    exportUnits.push({
                        isStemHeader: false,
                        isSubQ: true,
                        seq: displayQSeq,
                        seqLabel: `Q.${displayQSeq}`,
                        qNumLabel: sq.questionNumber,
                        subject: q.subject,
                        chapter: q.chapter,
                        paperName: q.paperName,
                        noteTag: sq.noteTag || '',
                        imageDataUrl: sq.imageDataUrl,
                        mistakeNote: sanitizeMistakeNoteNoKey(sq.mistakeNote || ''),
                        answerKey: sq.answerKey || '',
                        hint: sq.hint || ''
                    });
                }
            } else {
                displayQSeq++;
                exportUnits.push({
                    isStemHeader: false,
                    isSubQ: false,
                    seq: displayQSeq,
                    seqLabel: `Q.${displayQSeq}`,
                    qNumLabel: q.questionNumber,
                    subject: q.subject,
                    chapter: q.chapter,
                    paperName: q.paperName,
                    noteTag: q.noteTag || '',
                    imageDataUrl: q.imageDataUrl,
                    mistakeNote: sanitizeMistakeNoteNoKey(q.mistakeNote || ''),
                    answerKey: q.answerKey || '',
                    hint: q.hint || ''
                });
            }
        }
        const totalExportQuestions = displayQSeq;

        const mappedEntries = [];
        exportUnits.forEach((u) => {
            if (u.isStemHeader) return;
            const ans = String(u.answerKey || '').trim();
            if (ans && ans !== 'Not solved yet') {
                mappedEntries.push({
                    seq: u.seq,
                    origNum: u.qNumLabel,
                    ans: cleanPdfText(ans),
                    rawAns: ans
                });
            }
        });

        // Print Preview / Browser Native Print-to-PDF (supports crisp KaTeX math in Answer Key too!)
        if (outputMode === 'PRINT' || !window.jspdf?.jsPDF) {
            const win = window.open('', '_blank');
            if (!win) {
                return toast('Popup blocked! Use "Download PDF" button instead.', 'warn');
            }
            const dateStr = new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
            const qBlocksHtml = exportUnits.map((u, idx) => `
                <div class="q-item">
                    <div class="q-head">
                        <span class="q-num" style="${u.isStemHeader ? 'background:#0f766e;' : ''}">${escapeHtml(u.seqLabel)}</span>
                        <span class="q-meta">${escapeHtml(u.subject)} • ${escapeHtml(u.chapter)}${u.paperName ? ` • ${escapeHtml(u.paperName)} (#${escapeHtml(u.qNumLabel)})` : ''}</span>
                        ${u.noteTag ? `<span class="q-tag">${escapeHtml(u.noteTag)}</span>` : ''}
                    </div>
                    <img src="${u.imageDataUrl}" class="q-img" alt="${escapeHtml(u.seqLabel)}">
                    ${includeNotes && u.mistakeNote ? `<div class="q-note"><strong>Note:</strong> ${escapeHtml(u.mistakeNote)}</div>` : ''}
                </div>
                ${idx < exportUnits.length - 1 ? '<hr class="q-sep">' : ''}
            `).join('');

            const ansTableHtml = includeAnsKey && mappedEntries.length > 0 ? `
                <div class="ans-section">
                    <h2>Answer Key <span class="ans-sub">(${mappedEntries.length} mapped of ${totalExportQuestions})</span></h2>
                    <table class="ans-table">
                        <thead><tr>${'<th>Q.#</th><th>Answer</th>'.repeat(Math.min(4, mappedEntries.length))}</tr></thead>
                        <tbody>
                            ${(() => {
                                const cols = Math.min(4, mappedEntries.length);
                                const rows = Math.ceil(mappedEntries.length / cols);
                                let trs = '';
                                for (let r = 0; r < rows; r++) {
                                    trs += '<tr>';
                                    for (let c = 0; c < cols; c++) {
                                        const item = mappedEntries[r + c * rows];
                                        trs += item
                                            ? `<td class="td-q">Q.${item.seq}</td><td class="td-a">${item.ans.replace(/</g, '&lt;')}</td>`
                                            : '<td></td><td></td>';
                                    }
                                    trs += '</tr>';
                                }
                                return trs;
                            })()}
                        </tbody>
                    </table>
                </div>
            ` : '';

            const hintsList = includeHints ? exportUnits.filter(u => !u.isStemHeader && u.hint).map(u => ({ seq: u.seq, hint: cleanPdfText(u.hint) })) : [];
            const hintsHtml = hintsList.length > 0 ? `
                <div class="hints-section">
                    <h3>1-Line Hints</h3>
                    ${hintsList.map(h => `<div class="hint-row"><strong>Q.${h.seq}:</strong> ${h.hint.replace(/</g, '&lt;')}</div>`).join('')}
                </div>
            ` : '';

            win.document.write(`<!DOCTYPE html><html><head><meta charset="UTF-8"><title>${docTitle.replace(/</g, '&lt;')}</title>
            <style>
                @page { size: A4; margin: 14mm 14mm 16mm; }
                body { font-family: 'Plus Jakarta Sans', system-ui, sans-serif; color: #0f172a; margin: 0; padding: 16px; background: #fff; }
                .doc-hdr { border-bottom: 2px solid #4f46e5; padding-bottom: 10px; margin-bottom: 18px; display: flex; justify-content: space-between; align-items: flex-end; }
                .doc-hdr h1 { margin: 0; font-size: 18px; font-weight: 800; color: #0f172a; }
                .doc-hdr .sub { font-size: 11px; color: #475569; font-weight: 600; }
                .q-item { break-inside: avoid; page-break-inside: avoid; padding: 6px 0 8px; }
                .q-head { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; font-size: 11px; }
                .q-num { background: #4f46e5; color: #fff; font-weight: 800; padding: 2px 9px; border-radius: 99px; font-family: monospace; }
                .q-meta { color: #334155; font-weight: 700; }
                .q-tag { margin-left: auto; background: #eef2ff; color: #3730a3; padding: 2px 8px; border-radius: 99px; font-weight: 800; font-size: 10px; }
                .q-img { max-width: 100%; height: auto; display: block; margin: 0 auto; }
                .q-note { margin-top: 8px; padding: 6px 10px; background: #f8fafc; border-left: 3px solid #4f46e5; font-size: 11px; color: #334155; border-radius: 4px; }
                .q-sep { border: none; border-top: 1px solid #cbd5e1; margin: 12px 0; }
                .ans-section { break-before: page; page-break-before: always; margin-top: 16px; }
                .ans-section h2 { font-size: 15px; font-weight: 800; margin: 0 0 10px; color: #0f172a; border-bottom: 2px solid #4f46e5; padding-bottom: 6px; }
                .ans-sub { font-size: 11px; color: #64748b; font-weight: 600; }
                .ans-table { width: 100%; border-collapse: collapse; font-size: 11.5px; }
                .ans-table th { background: #eef2ff; color: #1e1b4b; padding: 6px 8px; border: 1px solid #cbd5e1; text-align: left; font-weight: 800; }
                .ans-table td { padding: 5px 8px; border: 1px solid #cbd5e1; }
                .ans-table tr:nth-child(even) td { background: #f8fafc; }
                .td-q { font-weight: 800; font-family: monospace; color: #3730a3; width: 42px; }
                .td-a { font-family: monospace; font-weight: 700; }
                .hints-section { margin-top: 20px; }
                .hints-section h3 { font-size: 13px; font-weight: 800; margin: 0 0 8px; }
                .hint-row { font-size: 11px; margin-bottom: 5px; line-height: 1.45; }
            </style></head><body>
                <div class="doc-hdr">
                    <div><h1>${escapeHtml(docTitle)}</h1><div class="sub">${totalExportQuestions} Questions • Exported from JEE Questions Vault</div></div>
                    <div class="sub">${dateStr}</div>
                </div>
                ${qBlocksHtml}
                ${ansTableHtml}
                ${hintsHtml}
                <script>window.onload = () => setTimeout(() => window.print(), 350);<\/script>
            </body></html>`);
            win.document.close();
            this.closePdfExportModal();
            return;
        }

        // Direct Crisp A4 PDF Download via jsPDF
        const progWrap = document.getElementById('pdfExportProgressWrap');
        const progTxt = document.getElementById('pdfExportProgressText');
        const progPct = document.getElementById('pdfExportProgressPct');
        const dlBtn = document.getElementById('pdfExportDownloadBtn');
        const prBtn = document.getElementById('pdfExportPrintBtn');

        if (progWrap) progWrap.classList.remove('hidden');
        if (dlBtn) dlBtn.disabled = true;
        if (prBtn) prBtn.disabled = true;

        try {
            const { jsPDF } = window.jspdf;
            const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
            const pageW = pdf.internal.pageSize.getWidth();
            const pageH = pdf.internal.pageSize.getHeight();
            const marginX = 13;
            const marginTop = 14;
            const marginBot = 15;
            const usableW = pageW - marginX * 2;
            const dateStr = new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

            // Top Editorial Banner on Page 1
            pdf.setFillColor(241, 245, 255);
            pdf.roundedRect(marginX, marginTop, usableW, 17, 3, 3, 'F');
            pdf.setDrawColor(99, 102, 241);
            pdf.setLineWidth(0.5);
            pdf.line(marginX, marginTop + 17, pageW - marginX, marginTop + 17);

            pdf.setFont('helvetica', 'bold');
            pdf.setFontSize(13.5);
            pdf.setTextColor(15, 23, 42);
            pdf.text(docTitle.slice(0, 68), marginX + 4, marginTop + 7.5);

            pdf.setFont('helvetica', 'normal');
            pdf.setFontSize(8.5);
            pdf.setTextColor(71, 85, 105);
            pdf.text(`${totalExportQuestions} Questions  |  ${mappedEntries.length} Mapped Answers  |  ${dateStr}`, marginX + 4, marginTop + 13.5);

            let cursorY = marginTop + 23;

            for (let i = 0; i < exportUnits.length; i++) {
                const q = exportUnits[i];
                const pct = Math.max(8, Math.round(((i + 1) / exportUnits.length) * 90));
                if (progTxt) progTxt.textContent = `Rendering ${q.seqLabel} (${i + 1} / ${exportUnits.length})...`;
                if (progPct) progPct.textContent = `${pct}%`;
                renderM3WavyProgress('pdfExportWavyBar', pct);

                const imgEl = await loadImageElementAsync(q.imageDataUrl);
                if (!imgEl) continue;

                const natW = imgEl.naturalWidth || imgEl.width || 800;
                const natH = imgEl.naturalHeight || imgEl.height || 300;
                const ratio = natH / natW;

                const headerH = 7.5;
                const noteText = includeNotes && q.mistakeNote ? cleanPdfText(q.mistakeNote) : '';
                const noteLines = noteText ? pdf.splitTextToSize(`Note: ${noteText}`, usableW - 6) : [];
                const noteH = noteLines.length > 0 ? (noteLines.length * 4 + 4.5) : 0;

                // Keep image width crisp (at most usableW, or natural scale capped for short narrow crops)
                let drawW = usableW;
                let drawH = drawW * ratio;
                const maxSingleImgH = pageH - marginTop - marginBot - headerH - noteH - 8;
                if (drawH > maxSingleImgH) {
                    const shrink = maxSingleImgH / drawH;
                    drawH = maxSingleImgH;
                    drawW = drawW * shrink;
                }

                const totalBlockH = headerH + drawH + noteH + 6;
                if (cursorY + totalBlockH > pageH - marginBot && cursorY > marginTop + 12) {
                    pdf.addPage();
                    cursorY = marginTop;
                }

                // Question Metadata Header Pill
                if (q.isStemHeader) pdf.setFillColor(15, 118, 110);
                else pdf.setFillColor(79, 70, 229);
                pdf.roundedRect(marginX, cursorY, 13.5, 5.4, 2, 2, 'F');
                pdf.setFont('helvetica', 'bold');
                pdf.setFontSize(8.2);
                pdf.setTextColor(255, 255, 255);
                pdf.text(q.seqLabel, marginX + 6.75, cursorY + 3.8, { align: 'center' });

                pdf.setTextColor(30, 41, 59);
                pdf.setFont('helvetica', 'bold');
                pdf.setFontSize(8.5);
                const metaLine = `${q.subject}  •  ${q.chapter}${q.paperName ? `  (${q.paperName} #${q.qNumLabel})` : ''}`;
                pdf.text(metaLine.slice(0, 88), marginX + 16, cursorY + 3.9);

                if (q.noteTag) {
                    const tagW = Math.min(26, pdf.getTextWidth(q.noteTag) + 5);
                    pdf.setFillColor(238, 242, 255);
                    pdf.roundedRect(pageW - marginX - tagW, cursorY, tagW, 5.2, 2, 2, 'F');
                    pdf.setTextColor(55, 48, 163);
                    pdf.setFontSize(7.5);
                    pdf.text(q.noteTag, pageW - marginX - tagW / 2, cursorY + 3.6, { align: 'center' });
                }

                cursorY += headerH;

                // Question Image centered horizontally
                const imgX = marginX + (usableW - drawW) / 2;
                const fmt = String(q.imageDataUrl).startsWith('data:image/png') ? 'PNG' : 'JPEG';
                pdf.addImage(q.imageDataUrl, fmt, imgX, cursorY, drawW, drawH, undefined, 'FAST');
                cursorY += drawH + 2;

                // Optional Personal Mistake Note box
                if (noteLines.length > 0) {
                    pdf.setFillColor(248, 250, 252);
                    pdf.roundedRect(marginX, cursorY, usableW, noteH, 1.5, 1.5, 'F');
                    pdf.setFillColor(79, 70, 229);
                    pdf.rect(marginX, cursorY, 1.2, noteH, 'F');
                    pdf.setFont('helvetica', 'normal');
                    pdf.setFontSize(8);
                    pdf.setTextColor(51, 65, 85);
                    pdf.text(noteLines, marginX + 3.5, cursorY + 4.2);
                    cursorY += noteH + 2;
                }

                // Clean Horizontal Separating Line between consecutive questions
                if (i < exportUnits.length - 1) {
                    const sepY = cursorY + 2;
                    if (sepY < pageH - marginBot - 4) {
                        pdf.setDrawColor(203, 213, 225);
                        pdf.setLineWidth(0.32);
                        pdf.line(marginX, sepY, pageW - marginX, sepY);
                    }
                    cursorY += 6;
                }
            }

            // Dedicated Answer Key Table at End (STRICTLY Mapped Questions Only!)
            if (includeAnsKey && mappedEntries.length > 0) {
                if (progTxt) progTxt.textContent = `Building Answer Key Table (${mappedEntries.length} mapped)...`;
                if (progPct) progPct.textContent = '95%';
                renderM3WavyProgress('pdfExportWavyBar', 95);

                if (cursorY > pageH - 68) {
                    pdf.addPage();
                    cursorY = marginTop;
                } else {
                    cursorY += 8;
                }

                pdf.setFont('helvetica', 'bold');
                pdf.setFontSize(12);
                pdf.setTextColor(15, 23, 42);
                pdf.text(`Answer Key  (${mappedEntries.length} Mapped Questions)`, marginX, cursorY + 4);
                pdf.setDrawColor(79, 70, 229);
                pdf.setLineWidth(0.5);
                pdf.line(marginX, cursorY + 6.5, pageW - marginX, cursorY + 6.5);
                cursorY += 10;

                const numCols = mappedEntries.length >= 12 ? 4 : (mappedEntries.length >= 6 ? 3 : Math.max(1, Math.min(2, mappedEntries.length)));
                const colW = usableW / numCols;
                const qCellW = 14;
                const aCellW = colW - qCellW;
                const rowH = 7;

                const drawTableHeader = (yPos) => {
                    pdf.setFillColor(238, 242, 255);
                    pdf.setDrawColor(199, 210, 254);
                    pdf.setLineWidth(0.25);
                    pdf.rect(marginX, yPos, usableW, rowH, 'FD');
                    pdf.setFont('helvetica', 'bold');
                    pdf.setFontSize(8.2);
                    pdf.setTextColor(30, 27, 75);
                    for (let c = 0; c < numCols; c++) {
                        const x0 = marginX + c * colW;
                        pdf.text('Q.#', x0 + 2.5, yPos + 4.7);
                        pdf.text('Answer', x0 + qCellW + 2.5, yPos + 4.7);
                        if (c > 0) pdf.line(x0, yPos, x0, yPos + rowH);
                    }
                };

                drawTableHeader(cursorY);
                cursorY += rowH;

                const numRows = Math.ceil(mappedEntries.length / numCols);
                for (let r = 0; r < numRows; r++) {
                    if (cursorY + rowH > pageH - marginBot) {
                        pdf.addPage();
                        cursorY = marginTop;
                        drawTableHeader(cursorY);
                        cursorY += rowH;
                    }
                    if (r % 2 === 1) {
                        pdf.setFillColor(248, 250, 252);
                        pdf.rect(marginX, cursorY, usableW, rowH, 'F');
                    }
                    pdf.setDrawColor(203, 213, 225);
                    pdf.setLineWidth(0.22);
                    pdf.rect(marginX, cursorY, usableW, rowH, 'S');

                    for (let c = 0; c < numCols; c++) {
                        const x0 = marginX + c * colW;
                        const entry = mappedEntries[r + c * numRows];
                        if (c > 0) pdf.line(x0, cursorY, x0, cursorY + rowH);
                        pdf.line(x0 + qCellW, cursorY, x0 + qCellW, cursorY + rowH);
                        if (entry) {
                            pdf.setFont('helvetica', 'bold');
                            pdf.setFontSize(8.2);
                            pdf.setTextColor(55, 48, 163);
                            pdf.text(`Q.${entry.seq}`, x0 + 2.2, cursorY + 4.7);

                            pdf.setFont('helvetica', 'normal');
                            pdf.setFontSize(8.2);
                            pdf.setTextColor(15, 23, 42);
                            const maxAnsChars = Math.max(8, Math.floor(aCellW / 1.9));
                            const ansTxt = entry.ans.length > maxAnsChars ? `${entry.ans.slice(0, maxAnsChars - 1)}…` : entry.ans;
                            pdf.text(ansTxt, x0 + qCellW + 2.2, cursorY + 4.7);
                        }
                    }
                    cursorY += rowH;
                }
            }

            // Optional 1-Line Hints Appendix
            if (includeHints) {
                const hintsList = questions
                    .map((q, idx) => (q.hint && String(q.hint).trim().length > 2) ? { seq: idx + 1, text: cleanPdfText(q.hint) } : null)
                    .filter(Boolean);
                if (hintsList.length > 0) {
                    if (cursorY > pageH - 42) {
                        pdf.addPage();
                        cursorY = marginTop;
                    } else {
                        cursorY += 10;
                    }
                    pdf.setFont('helvetica', 'bold');
                    pdf.setFontSize(11);
                    pdf.setTextColor(15, 23, 42);
                    pdf.text('1-Line Hints Appendix', marginX, cursorY + 3.5);
                    cursorY += 8;

                    pdf.setFont('helvetica', 'normal');
                    pdf.setFontSize(8.3);
                    pdf.setTextColor(51, 65, 85);
                    for (const hItem of hintsList) {
                        const wrapped = pdf.splitTextToSize(`Q.${hItem.seq}: ${hItem.text}`, usableW);
                        const hBlock = wrapped.length * 4 + 2;
                        if (cursorY + hBlock > pageH - marginBot) {
                            pdf.addPage();
                            cursorY = marginTop;
                        }
                        pdf.text(wrapped, marginX, cursorY + 3);
                        cursorY += hBlock;
                    }
                }
            }

            // Page Numbers Footer on Every Page
            const totalPages = pdf.getNumberOfPages();
            for (let p = 1; p <= totalPages; p++) {
                pdf.setPage(p);
                pdf.setDrawColor(226, 232, 240);
                pdf.setLineWidth(0.25);
                pdf.line(marginX, pageH - 10.5, pageW - marginX, pageH - 10.5);
                pdf.setFont('helvetica', 'normal');
                pdf.setFontSize(7.5);
                pdf.setTextColor(100, 116, 139);
                pdf.text('JEE Questions Vault • Revision Sheet', marginX, pageH - 6.5);
                pdf.text(`Page ${p} of ${totalPages}`, pageW - marginX, pageH - 6.5, { align: 'right' });
            }

            const safeName = docTitle.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 55) || 'JEE_Revision_Sheet';
            pdf.save(`${safeName}.pdf`);
            toast(`Downloaded "${safeName}.pdf" (${questions.length} questions)!`, 'success');
            this.closePdfExportModal();
            if (state.pdfExportScope === 'SELECTED') this.exitMultiSelectMode();
        } catch (err) {
            console.error('PDF export error:', err);
            toast(`PDF export failed: ${err.message}`, 'warn');
        } finally {
            if (dlBtn) dlBtn.disabled = false;
            if (prBtn) prBtn.disabled = false;
            if (progWrap) progWrap.classList.add('hidden');
        }
    },

    // =========================================================================
    // v7.0 FEATURE #8: TIMED PRACTICE TEST / JEE CBT SIMULATOR
    // =========================================================================
    getCbtPoolList() {
        const src = state.cbtConfig?.source || 'CURRENT';
        let base;
        if (src === 'CURRENT') base = getFiltered();
        else if (src === 'UNSOLVED') base = state.questions.filter(q => !q.solved);
        else if (src === 'STARRED') base = state.questions.filter(q => q.starred);
        else if (src === 'MISTAKES') base = state.questions.filter(q => q.noteTag === 'Trap' || q.noteTag === 'Redo' || (isStemQuestion(q) && q.subQuestions.some(sq => sq.noteTag === 'Trap' || sq.noteTag === 'Redo')));
        else base = [...state.questions];

        // Expand packed Stems into individual testable CBT subquestion items (carrying stemImageDataUrl!)
        const expanded = [];
        for (const q of base) {
            if (isStemQuestion(q)) {
                q.subQuestions.forEach((sq, subIdx) => {
                    if (src === 'UNSOLVED' && sq.solved) return;
                    if (src === 'STARRED' && !sq.starred) return;
                    if (src === 'MISTAKES' && sq.noteTag !== 'Trap' && sq.noteTag !== 'Redo') return;
                    expanded.push({
                        id: q.id,
                        subId: sq.id,
                        subIdx,
                        isSubQuestion: true,
                        questionNumber: sq.questionNumber,
                        subject: q.subject,
                        chapter: q.chapter,
                        stemImageDataUrl: q.imageDataUrl,
                        imageDataUrl: sq.imageDataUrl,
                        answerKey: sq.answerKey || ''
                    });
                });
            } else {
                expanded.push({
                    id: q.id,
                    subId: null,
                    subIdx: -1,
                    isSubQuestion: false,
                    questionNumber: q.questionNumber,
                    subject: q.subject,
                    chapter: q.chapter,
                    stemImageDataUrl: '',
                    imageDataUrl: q.imageDataUrl,
                    answerKey: q.answerKey || ''
                });
            }
        }
        return expanded;
    },
    openCbtSetupModal() {
        closeCustomDropdown();
        if (state.questions.length === 0) return toast('Add some questions to your vault first!', 'warn');
        this.syncCbtSetupUI();
        animateModalOpen('cbtSetupModal');
    },
    closeCbtSetupModal() {
        animateModalClose('cbtSetupModal');
    },
    setCbtConfig(key, val) {
        state.cbtConfig[key] = val;
        this.syncCbtSetupUI();
    },
    stepCbtNumber(field, delta) {
        const inp = document.getElementById(field === 'count' ? 'cbtCountInput' : 'cbtMinutesInput');
        if (!inp) return;
        const min = Number(inp.min) || 1, max = Number(inp.max) || 180;
        const next = Math.max(min, Math.min(max, (Number(inp.value) || 10) + delta));
        inp.value = String(next);
        state.cbtConfig[field] = next;
        this.syncCbtSetupUI();
    },
    syncCbtSetupUI() {
        document.querySelectorAll('#cbtSourceChips [data-cbt-src]').forEach(btn => {
            btn.classList.toggle('selected', btn.getAttribute('data-cbt-src') === state.cbtConfig.source);
        });
        const currScheme = state.cbtConfig.scheme || 'JEE_MAIN';
        document.querySelectorAll('#cbtSchemeCards [data-cbt-scheme]').forEach(btn => {
            const active = btn.getAttribute('data-cbt-scheme') === currScheme;
            btn.classList.toggle('cbt-scheme-active', active);
            const ic = btn.querySelector('.cbt-scheme-chk');
            if (ic) ic.classList.toggle('opacity-0', !active);
        });
        const pool = this.getCbtPoolList();
        const cntInp = document.getElementById('cbtCountInput');
        const minInp = document.getElementById('cbtMinutesInput');
        if (cntInp) state.cbtConfig.count = Math.max(1, Math.min(Math.max(1, pool.length), Number(cntInp.value) || 10));
        if (minInp) state.cbtConfig.minutes = Math.max(5, Math.min(180, Number(minInp.value) || 30));

        const hint = document.getElementById('cbtAvailablePoolHint');
        if (hint) hint.textContent = `${pool.length} matching question${pool.length === 1 ? '' : 's'} available`;
        const startBtn = document.getElementById('cbtStartBtn');
        if (startBtn) startBtn.disabled = pool.length === 0;
    },
    startCbtExam() {
        const pool = [...this.getCbtPoolList()];
        if (pool.length === 0) return toast('No matching questions for CBT test.', 'warn');
        const shuffle = Boolean(document.getElementById('cbtShuffleChk')?.checked);
        if (shuffle) {
            for (let i = pool.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [pool[i], pool[j]] = [pool[j], pool[i]];
            }
        }
        const count = Math.min(pool.length, Math.max(1, Number(document.getElementById('cbtCountInput')?.value) || 10));
        const minutes = Math.max(5, Number(document.getElementById('cbtMinutesInput')?.value) || 30);
        const picked = pool.slice(0, count);

        state.cbtSession = {
            questions: picked,
            scheme: state.cbtConfig.scheme || 'JEE_MAIN',
            currentIdx: 0,
            remainingSec: minutes * 60,
            totalSec: minutes * 60,
            submitted: false,
            timerId: null,
            // Per-index state: { visited, options: [], numeric: '', markedReview: false, elapsedSec: 0 }
            responses: picked.map(() => ({ visited: false, options: [], numeric: '', markedReview: false, elapsedSec: 0 }))
        };
        state.cbtSession.responses[0].visited = true;

        this.closeCbtSetupModal();
        document.getElementById('cbtExamStage')?.classList.remove('hidden');
        document.getElementById('cbtSummaryStage')?.classList.add('hidden');
        document.getElementById('cbtSubmitTopBtn')?.classList.remove('hidden');
        const modal = document.getElementById('cbtExamModal');
        if (modal) {
            modal.classList.remove('hidden', 'wb-exit-anim');
            modal.classList.add('flex', 'wb-enter-anim');
            setTimeout(() => modal.classList.remove('wb-enter-anim'), 400);
            BackNav.push('cbtExamModal', () => window.app.exitCbtExam());
        }

        this.cbtRenderCurrent();
        clearInterval(state.cbtSession.timerId);
        state.cbtSession.timerId = setInterval(() => {
            const s = state.cbtSession;
            if (!s || s.submitted) return;
            s.remainingSec = Math.max(0, s.remainingSec - 1);
            s.responses[s.currentIdx].elapsedSec += 1;
            const cdEl = document.getElementById('cbtCountdownText');
            const qtEl = document.getElementById('cbtQTimerText');
            const cdPill = document.getElementById('cbtCountdownPill');
            if (cdEl) cdEl.textContent = formatTimeSeconds(s.remainingSec);
            if (qtEl) qtEl.textContent = formatTimeSeconds(s.responses[s.currentIdx].elapsedSec);
            if (cdPill) {
                cdPill.className = `h-9 px-3.5 rounded-full font-mono text-xs font-extrabold inline-flex items-center gap-1.5 ${
                    s.remainingSec <= 60 ? 'm3-badge-error' : (s.remainingSec <= 300 ? 'm3-badge-warn' : 'm3-primary-pill')
                }`;
            }
            if (s.remainingSec <= 0) {
                toast('Time is up! Auto-submitting your CBT Test...', 'warn');
                this.submitCbtExam();
            }
        }, 1000);
    },
    cbtGetResponseStr(resp) {
        if (!resp) return '';
        if (resp.numeric && resp.numeric.trim()) return resp.numeric.trim();
        if (resp.options && resp.options.length > 0) return [...resp.options].sort().join(', ');
        return '';
    },
    cbtRenderCurrent() {
        const s = state.cbtSession;
        if (!s) return;
        const q = s.questions[s.currentIdx];
        const resp = s.responses[s.currentIdx];
        resp.visited = true;

        document.getElementById('cbtExamSubMeta').textContent = `Question ${s.currentIdx + 1} of ${s.questions.length}`;
        document.getElementById('cbtCurrBadge').textContent = `Q.${s.currentIdx + 1} (Vault #${q.questionNumber})`;
        document.getElementById('cbtCurrSubjChap').textContent = `${q.subject} • ${q.chapter}`;
        document.getElementById('cbtQTimerText').textContent = formatTimeSeconds(resp.elapsedSec);
        document.getElementById('cbtCountdownText').textContent = formatTimeSeconds(s.remainingSec);
        const cbtStemWrap = document.getElementById('cbtStemWrap');
        const cbtStemImg = document.getElementById('cbtStemImg');
        if (cbtStemWrap && cbtStemImg) {
            if (q.isSubQuestion && q.stemImageDataUrl) {
                cbtStemImg.src = q.stemImageDataUrl;
                cbtStemWrap.classList.remove('hidden');
            } else {
                cbtStemWrap.classList.add('hidden');
            }
        }
        document.getElementById('cbtQuestionImg').src = q.imageDataUrl;

        document.querySelectorAll('.cbt-opt-btn').forEach(btn => {
            const opt = btn.getAttribute('data-cbt-opt');
            btn.classList.toggle('is-selected', resp.options.includes(opt));
        });
        const numInp = document.getElementById('cbtNumericInput');
        if (numInp) numInp.value = resp.numeric || '';

        const prevBtn = document.getElementById('cbtPrevBtn');
        const nextBtn = document.getElementById('cbtSaveNextBtn');
        if (prevBtn) prevBtn.disabled = s.currentIdx <= 0;
        if (nextBtn) nextBtn.querySelector('span').textContent = s.currentIdx >= s.questions.length - 1 ? 'Save' : 'Save & Next';

        // Update JEE Palette & Legends
        let cntAns = 0, cntNotAns = 0, cntRev = 0, cntUnvis = 0;
        const palGrid = document.getElementById('cbtPaletteGrid');
        if (palGrid) {
            palGrid.innerHTML = s.responses.map((r, idx) => {
                const hasAns = Boolean(this.cbtGetResponseStr(r));
                let cls = '';
                if (!r.visited) { cntUnvis++; }
                else if (hasAns && r.markedReview) { cls = 'st-ans-review'; cntRev++; cntAns++; }
                else if (r.markedReview) { cls = 'st-review'; cntRev++; }
                else if (hasAns) { cls = 'st-answered'; cntAns++; }
                else { cls = 'st-not-answered'; cntNotAns++; }
                return `<button type="button" onclick="window.app.cbtJumpTo(${idx})" class="cbt-pal-btn ${cls} ${idx === s.currentIdx ? 'is-curr' : ''}">${idx + 1}</button>`;
            }).join('');
        }
        document.getElementById('cbtLegendAns').textContent = cntAns;
        document.getElementById('cbtLegendNotAns').textContent = cntNotAns;
        document.getElementById('cbtLegendRev').textContent = cntRev;
        document.getElementById('cbtLegendUnvis').textContent = cntUnvis;
    },
    cbtToggleOption(opt) {
        const s = state.cbtSession;
        if (!s || s.submitted) return;
        const r = s.responses[s.currentIdx];
        r.numeric = '';
        if (r.options.includes(opt)) r.options = r.options.filter(o => o !== opt);
        else r.options.push(opt);
        this.cbtRenderCurrent();
    },
    cbtSetNumericResponse(val) {
        const s = state.cbtSession;
        if (!s || s.submitted) return;
        const r = s.responses[s.currentIdx];
        r.numeric = String(val || '');
        if (r.numeric.trim()) r.options = [];
        // Update option buttons & palette softly without stealing input focus
        document.querySelectorAll('.cbt-opt-btn').forEach(b => b.classList.remove('is-selected'));
    },
    cbtClearResponse() {
        const s = state.cbtSession;
        if (!s || s.submitted) return;
        const r = s.responses[s.currentIdx];
        r.options = [];
        r.numeric = '';
        r.markedReview = false;
        this.cbtRenderCurrent();
    },
    cbtNavigate(dir) {
        const s = state.cbtSession;
        if (!s) return;
        const next = s.currentIdx + dir;
        if (next >= 0 && next < s.questions.length) {
            s.currentIdx = next;
            this.cbtRenderCurrent();
        }
    },
    cbtJumpTo(idx) {
        const s = state.cbtSession;
        if (!s || idx < 0 || idx >= s.questions.length) return;
        s.currentIdx = idx;
        this.cbtRenderCurrent();
    },
    cbtSaveAndNext() {
        const s = state.cbtSession;
        if (!s) return;
        s.responses[s.currentIdx].markedReview = false;
        if (s.currentIdx < s.questions.length - 1) {
            s.currentIdx++;
        }
        this.cbtRenderCurrent();
    },
    cbtMarkReviewAndNext() {
        const s = state.cbtSession;
        if (!s) return;
        s.responses[s.currentIdx].markedReview = true;
        if (s.currentIdx < s.questions.length - 1) {
            s.currentIdx++;
        }
        this.cbtRenderCurrent();
    },
    openCbtRoughBoard() {
        const s = state.cbtSession;
        if (!s) return;
        const q = s.questions[s.currentIdx];
        if (!q) return;
        this.openScratchpad(q.id, false, 0, q.isSubQuestion ? q.subIdx : null);
    },
    normalizeAnswerForCompare(raw) {
        const s = String(raw || '').trim().toUpperCase();
        if (!s || s === 'NOT SOLVED YET') return '';
        // Extract letter choices like "(A, C)" or "(B)" -> "AC" or "B"
        const optOnly = s.replace(/[\(\)\[\]\s,;]/g, '');
        if (/^[A-D]+$/.test(optOnly)) return optOnly.split('').sort().join('');
        // Numeric comparison
        const num = Number(s);
        if (!Number.isNaN(num) && /^-?\d+(\.\d+)?$/.test(s)) return String(num);
        return s.replace(/\s+/g, '');
    },
    gradeCbtResponse(q, userAnsRaw, scheme = 'JEE_MAIN') {
        const normUser = this.normalizeAnswerForCompare(userAnsRaw);
        const normKey = this.normalizeAnswerForCompare(q.answerKey);
        if (!normUser) return { verdict: 'UNATTEMPTED', marks: 0, maxMarks: 4, qType: 'UNKNOWN' };
        if (!normKey) return { verdict: 'UNMAPPED', marks: 0, maxMarks: 0, qType: 'UNKNOWN' };

        const isKeyOpts = /^[A-D]+$/.test(normKey);
        const isUserOpts = /^[A-D]+$/.test(normUser);
        const qType = isKeyOpts ? (normKey.length > 1 ? 'MULTI' : 'SINGLE') : 'NUMERICAL';

        if (scheme === 'JEE_ADV') {
            if (qType === 'MULTI') {
                if (normUser === normKey) return { verdict: 'CORRECT', marks: 4, maxMarks: 4, qType };
                if (isUserOpts) {
                    const keySet = new Set(normKey.split(''));
                    const userArr = normUser.split('');
                    const hasWrong = userArr.some(ch => !keySet.has(ch));
                    if (!hasWrong && userArr.length > 0) {
                        return { verdict: 'PARTIAL', marks: userArr.length, maxMarks: 4, qType };
                    }
                }
                return { verdict: 'WRONG', marks: -2, maxMarks: 4, qType };
            }
            if (qType === 'SINGLE') {
                return normUser === normKey
                    ? { verdict: 'CORRECT', marks: 3, maxMarks: 3, qType }
                    : { verdict: 'WRONG', marks: -1, maxMarks: 3, qType };
            }
            const eqNum = !Number.isNaN(Number(normUser)) && !Number.isNaN(Number(normKey)) && Math.abs(Number(normUser) - Number(normKey)) < 1e-4;
            return (normUser === normKey || eqNum)
                ? { verdict: 'CORRECT', marks: 4, maxMarks: 4, qType }
                : { verdict: 'WRONG', marks: 0, maxMarks: 4, qType };
        }

        // JEE MAIN (+4/-1 MCQ, +4/0 Numerical)
        if (qType === 'NUMERICAL') {
            const eqNum = !Number.isNaN(Number(normUser)) && !Number.isNaN(Number(normKey)) && Math.abs(Number(normUser) - Number(normKey)) < 1e-4;
            return (normUser === normKey || eqNum)
                ? { verdict: 'CORRECT', marks: 4, maxMarks: 4, qType }
                : { verdict: 'WRONG', marks: 0, maxMarks: 4, qType };
        }
        return normUser === normKey
            ? { verdict: 'CORRECT', marks: 4, maxMarks: 4, qType }
            : { verdict: 'WRONG', marks: -1, maxMarks: 4, qType };
    },
    submitCbtExam() {
        const s = state.cbtSession;
        if (!s || s.submitted) return;
        s.submitted = true;
        clearInterval(s.timerId);

        const scheme = s.scheme || 'JEE_MAIN';
        const schemeLabel = scheme === 'JEE_ADV'
            ? 'JEE Advanced (+4/+1/-2 Multi • +3/-1 Single • +4/0 Num)'
            : 'JEE Main (+4/-1 MCQ • +4/0 Num)';
        let correct = 0, partial = 0, wrong = 0, unattempted = 0, unmapped = 0;
        let score = 0, maxScore = 0;
        const correctIds = [], wrongIds = [];

        const rows = s.questions.map((q, idx) => {
            const resp = s.responses[idx];
            const liveQ = state.questions.find(item => item.id === q.id);
            const liveSub = liveQ && q.isSubQuestion && isStemQuestion(liveQ)
                ? (liveQ.subQuestions.find(sq => sq.id === q.subId) || liveQ.subQuestions[q.subIdx])
                : null;
            const liveRec = liveSub || liveQ;
            if (liveRec && resp.elapsedSec > 0) {
                liveRec.timeSpent = (Number(liveRec.timeSpent) || 0) + resp.elapsedSec;
                if (liveSub && liveQ) syncStemAggregateStatus(liveQ);
            }
            const userAns = this.cbtGetResponseStr(resp);
            const g = this.gradeCbtResponse(q, userAns, scheme);
            const normKey = this.normalizeAnswerForCompare(q.answerKey);
            if (normKey) {
                const keyType = /^[A-D]+$/.test(normKey) ? (normKey.length > 1 ? 'MULTI' : 'SINGLE') : 'NUMERICAL';
                maxScore += (scheme === 'JEE_ADV' && keyType === 'SINGLE') ? 3 : 4;
            }
            score += g.marks;
            if (g.verdict === 'CORRECT') { correct++; correctIds.push({ id: q.id, subId: q.subId || null }); }
            else if (g.verdict === 'PARTIAL') { partial++; }
            else if (g.verdict === 'WRONG') { wrong++; wrongIds.push({ id: q.id, subId: q.subId || null }); }
            else if (g.verdict === 'UNMAPPED') { unmapped++; }
            else { unattempted++; }

            return {
                idx: idx + 1,
                q,
                userAns: userAns || '—',
                actualAns: (q.answerKey && q.answerKey !== 'Not solved yet') ? q.answerKey : 'Unmapped',
                verdict: g.verdict,
                marks: g.marks,
                sec: resp.elapsedSec
            };
        });

        s.correctIds = correctIds;
        s.wrongIds = wrongIds;
        const gradedTotal = correct + partial + wrong;
        const accuracy = gradedTotal > 0 ? Math.round(((correct + partial * 0.5) / gradedTotal) * 100) : 0;
        const timeUsed = s.totalSec - s.remainingSec;

        document.getElementById('cbtExamStage')?.classList.add('hidden');
        document.getElementById('cbtSubmitTopBtn')?.classList.add('hidden');
        const sumEl = document.getElementById('cbtSummaryStage');
        if (sumEl) {
            sumEl.classList.remove('hidden');
            sumEl.innerHTML = `
                <div class="max-w-4xl mx-auto space-y-5">
                    <div class="p-5 rounded-[28px] m3-surface-container flex flex-wrap items-center justify-between gap-4">
                        <div>
                            <div class="text-[10.5px] font-extrabold uppercase tracking-wider m3-text-muted">${escapeHtml(schemeLabel)}</div>
                            <h2 class="m3-display-small-emp mt-0.5" style="color: var(--md-sys-color-primary);">Score: ${score} <span class="text-base font-mono m3-text-muted">/ ${maxScore}</span></h2>
                            <p class="text-xs m3-text-muted font-mono mt-1">Accuracy: ${accuracy}% • Time Used: ${formatTimeSeconds(timeUsed)} • Correct: ${correct}${partial > 0 ? ` • Partial: ${partial}` : ''} • Wrong: ${wrong} • Unattempted: ${unattempted}${unmapped ? ` • Unmapped: ${unmapped}` : ''}</p>
                        </div>
                        <div class="flex flex-wrap gap-2">
                            ${correctIds.length > 0 ? `<button type="button" onclick="window.app.cbtApplyCorrectAsSolved()" class="h-10 px-4 m3-btn-filled text-xs flex items-center gap-1.5"><i class="ph-bold ph-check-circle"></i><span>Mark ${correctIds.length} Correct Solved</span></button>` : ''}
                            ${wrongIds.length > 0 ? `<button type="button" onclick="window.app.cbtTagWrongQuestions()" class="h-10 px-4 m3-btn-error-tonal text-xs flex items-center gap-1.5"><i class="ph-bold ph-tag"></i><span>Tag ${wrongIds.length} Wrong as Redo</span></button>` : ''}
                            <button type="button" onclick="window.app.exitCbtExam()" class="h-10 px-5 m3-btn-tonal text-xs">Back to Vault</button>
                        </div>
                    </div>

                    <div class="m3-group-list">
                        ${rows.map(r => {
                            const badgeCls = r.verdict === 'CORRECT'
                                ? 'm3-badge-success'
                                : (r.verdict === 'WRONG' ? 'm3-badge-error' : (r.verdict === 'PARTIAL' ? 'm3-primary-pill' : 'm3-badge-warn'));
                            const marksBadge = r.marks > 0 ? `+${r.marks}` : `${r.marks}`;
                            return `
                                <div class="px-4 py-3 m3-group-item flex flex-wrap items-center justify-between gap-2 text-xs">
                                    <div class="flex items-center gap-2 min-w-0">
                                        <span class="px-2 py-0.5 rounded-full ${getSubjectBadgeClass(r.q.subject)} font-mono text-[10.5px] font-extrabold">Q.${r.idx}</span>
                                        <span class="font-bold truncate">${escapeHtml(r.q.subject)} • ${escapeHtml(r.q.chapter)}</span>
                                    </div>
                                    <div class="flex items-center gap-2.5 font-mono text-[11px] shrink-0">
                                        <span>You: <strong>${escapeHtml(r.userAns)}</strong></span>
                                        <span>Key: <strong style="color: var(--md-sys-color-primary);">${escapeHtml(r.actualAns)}</strong></span>
                                        <span class="m3-text-muted">${formatTimeSeconds(r.sec)}</span>
                                        <span class="px-2.5 py-0.5 rounded-full ${badgeCls} text-[10px] font-extrabold">${r.verdict} (${marksBadge})</span>
                                    </div>
                                </div>
                            `;
                        }).join('')}
                    </div>
                </div>
            `;
        }
        scheduleCloudAutoSync(true);
    },
    cbtApplyCorrectAsSolved() {
        const refs = state.cbtSession?.correctIds || [];
        if (refs.length === 0) return;
        refs.forEach(ref => {
            const q = state.questions.find(x => x.id === ref.id);
            if (!q) return;
            if (ref.subId && isStemQuestion(q)) {
                const sq = q.subQuestions.find(s => s.id === ref.subId);
                if (sq) { sq.solved = true; syncStemAggregateStatus(q); }
            } else {
                q.solved = true;
            }
        });
        scheduleCloudAutoSync();
        toast(`Marked ${refs.length} correct questions as Solved ✓`, 'success');
    },
    cbtTagWrongQuestions() {
        const refs = state.cbtSession?.wrongIds || [];
        if (refs.length === 0) return;
        refs.forEach(ref => {
            const q = state.questions.find(x => x.id === ref.id);
            if (!q) return;
            if (ref.subId && isStemQuestion(q)) {
                const sq = q.subQuestions.find(s => s.id === ref.subId);
                if (sq) { sq.noteTag = 'Redo'; sq.starred = true; q.noteTag = q.noteTag || 'Redo'; syncStemAggregateStatus(q); }
            } else {
                q.noteTag = 'Redo'; q.starred = true;
            }
        });
        scheduleCloudAutoSync();
        toast(`Tagged & starred ${refs.length} wrong questions as "Redo" ✓`, 'success');
    },
    exitCbtExam() {
        BackNav.pop('cbtExamModal');
        if (state.cbtSession?.timerId) clearInterval(state.cbtSession.timerId);
        state.cbtSession = null;
        const modal = document.getElementById('cbtExamModal');
        if (modal && !modal.classList.contains('hidden')) {
            modal.classList.remove('wb-enter-anim');
            modal.classList.add('wb-exit-anim');
            setTimeout(() => {
                modal.classList.add('hidden');
                modal.classList.remove('flex', 'wb-exit-anim');
                renderAll();
            }, 190);
        } else {
            renderAll();
        }
    },

    // =========================================================================
    // v8.0 FEATURE #2: MULTI-DEVICE CLOUD CONFLICT RESOLVER
    // =========================================================================
    openCloudConflictModal(remoteManifest) {
        const meta = document.getElementById('cloudConflictMeta');
        if (meta) {
            const remTime = remoteManifest?.updatedAt ? new Date(remoteManifest.updatedAt).toLocaleString() : 'Unknown';
            const locTime = state.lastKnownCloudUpdatedAt ? new Date(state.lastKnownCloudUpdatedAt).toLocaleString() : 'Unknown';
            meta.innerHTML = `
                <div class="flex items-center justify-between"><span>Cloud Updated:</span><strong style="color: var(--md-sys-color-warning);">${escapeHtml(remTime)}</strong></div>
                <div class="flex items-center justify-between"><span>Cloud Questions:</span><strong>${Number(remoteManifest?.totalQuestions) || 0}</strong></div>
                <div class="flex items-center justify-between"><span>Your Last Pull:</span><span>${escapeHtml(locTime)}</span></div>
                <div class="flex items-center justify-between"><span>Local Questions:</span><strong>${state.questions.length}</strong></div>
            `;
        }
        animateModalOpen('cloudConflictModal');
    },
    async resolveCloudConflict(choice) {
        if (this._isResolvingConflict) return;
        const ctx = state.pendingConflictContext;
        state.pendingConflictContext = null;
        animateModalClose('cloudConflictModal');
        if (!ctx || choice === 'CANCEL') return;
        this._isResolvingConflict = true;
        try {

        if (choice === 'OVERWRITE') {
            await pushToCloudGist(ctx.manualNotify, ctx.allowEmptyPush, true);
            return;
        }

        if (choice === 'MERGE') {
            try {
                const remoteQs = [];
                for (const [fName, fileObj] of Object.entries(ctx.existingGist?.files || {})) {
                    if (!fName.startsWith('jee_vault_paper_')) continue;
                    let rawJson = fileObj.content;
                    if (fileObj.truncated && fileObj.raw_url) {
                        rawJson = await (await fetch(fileObj.raw_url, { cache: 'no-store' })).text();
                    }
                    if (rawJson) {
                        const parsed = JSON.parse(rawJson);
                        if (Array.isArray(parsed)) remoteQs.push(...parsed);
                    }
                }
                const byUid = new Map();
                remoteQs.forEach(rq => {
                    const key = rq.uid || String(rq.id);
                    byUid.set(key, { ...rq });
                });
                state.questions.forEach(lq => {
                    const key = lq.uid || String(lq.id);
                    const prev = byUid.get(key);
                    if (!prev) {
                        byUid.set(key, lq);
                    } else {
                        byUid.set(key, {
                            ...prev,
                            ...lq,
                            solved: Boolean(prev.solved || lq.solved),
                            starred: Boolean(prev.starred || lq.starred),
                            timeSpent: Math.max(Number(prev.timeSpent) || 0, Number(lq.timeSpent) || 0),
                            answerKey: (lq.answerKey && lq.answerKey !== 'Not solved yet') ? lq.answerKey : (prev.answerKey || ''),
                            hint: lq.hint || prev.hint || '',
                            mistakeNote: lq.mistakeNote || prev.mistakeNote || '',
                            whiteboardData: lq.whiteboardData || prev.whiteboardData || null
                        });
                    }
                });
                state.questions = Array.from(byUid.values());
                sortAndRefreshQuestions(false);
                const remTs = ctx.remoteManifest?.dataUpdatedAt || ctx.remoteManifest?.updatedAt || '';
                if (remTs) {
                    state.lastKnownCloudUpdatedAt = remTs;
                    localStorage.setItem('jee_cloud_updated_at', remTs);
                }
                toast(`Smart-merged ${state.questions.length} questions — pushing to Cloud...`, 'success');
                await pushToCloudGist(true, false, true);
            } catch (err) {
                toast(`Merge failed: ${err.message}`, 'warn');
            }
        }
        } finally {
            this._isResolvingConflict = false;
        }
    },

    // =========================================================================
    // v8.0 FEATURE #7: LIGHTBOX ZOOM & PAN CONTROLS
    // =========================================================================


    // =========================================================================
    // v8.0 FEATURE #8: PAPER MANAGER (PROGRESS, RENAME & DELETE PAPER)
    // =========================================================================
    openPaperManagerModal() {
        closeCustomDropdown();
        this.renderPaperManagerList();
        animateModalOpen('paperManagerModal');
    },
    closePaperManagerModal() {
        animateModalClose('paperManagerModal');
    },
    renderPaperManagerList() {
        const listEl = document.getElementById('paperManagerList');
        const subEl = document.getElementById('paperManagerSubtitle');
        if (!listEl) return;

        const pMap = new Map();
        state.questions.forEach(q => {
            const p = q.paperName || 'Default Paper';
            if (!pMap.has(p)) pMap.set(p, { total: 0, totalUnits: 0, solved: 0, mapped: 0 });
            const st = pMap.get(p);
            st.total++;
            if (isStemQuestion(q)) {
                st.totalUnits += q.subQuestions.length;
                st.mapped += q.subQuestions.filter(sq => sq.answerKey && sq.answerKey !== 'Not solved yet' && String(sq.answerKey).trim()).length;
            } else {
                st.totalUnits++;
                if (q.answerKey && q.answerKey !== 'Not solved yet' && String(q.answerKey).trim()) st.mapped++;
            }
            if (q.solved) st.solved++;
        });

        const entries = Array.from(pMap.entries()).sort((a, b) => b[1].total - a[1].total);
        if (subEl) subEl.textContent = `${entries.length} paper${entries.length === 1 ? '' : 's'} • ${state.questions.length} total cards`;

        if (entries.length === 0) {
            listEl.innerHTML = `<div class="p-6 text-center text-xs m3-text-muted">No papers in your vault yet. Import a PDF or photo to begin!</div>`;
            return;
        }

        listEl.innerHTML = `<div class="m3-group-list">${entries.map(([pName, st]) => {
            const pct = st.total ? Math.round((st.solved / st.total) * 100) : 0;
            const safeJs = escapeJsAttr(pName);
            const batches = detectImportBatchesForPaper(pName);
            const hasMultiBatches = batches.length >= 2;

            const batchesHtml = hasMultiBatches ? `
                <div class="mt-1.5 pt-2.5 border-t border-dashed space-y-1.5" style="border-color: var(--md-sys-color-outline-variant);">
                    <div class="flex items-center justify-between gap-2">
                        <span class="text-[10px] font-extrabold uppercase tracking-wider inline-flex items-center gap-1" style="color: var(--md-sys-color-warning);">
                            <i class="ph-bold ph-git-fork text-xs"></i>
                            <span>${batches.length} Separate Imports Detected Under Same Name</span>
                        </span>
                    </div>
                    ${batches.map(b => `
                        <div class="px-2.5 py-2 rounded-[14px] m3-surface-low flex items-center justify-between gap-2 flex-wrap">
                            <div class="min-w-0">
                                <div class="text-[11px] font-extrabold">Import #${b.batchIndex} <span class="font-mono font-semibold m3-text-muted">(${escapeHtml(b.dateLabel)})</span></div>
                                <div class="text-[10px] font-mono m3-text-muted">${b.questionCount} cards (${b.totalUnitCount} Qs) • ${b.mappedKeyCount} keys</div>
                            </div>
                            <div class="flex items-center gap-1 shrink-0 flex-wrap">
                                <button type="button" onclick="window.app.splitImportBatchToNewPaper('${safeJs}', ${b.batchIndex})" class="h-7 px-2.5 rounded-full m3-btn-tonal text-[10px] font-extrabold inline-flex items-center gap-1" title="Move only this import batch to a separate paper name">
                                    <i class="ph-bold ph-arrows-split text-xs"></i><span>Split Out</span>
                                </button>
                                ${b.mappedKeyCount > 0 ? `<button type="button" onclick="window.app.clearAnswerKeysForBatch('${safeJs}', ${b.batchIndex})" class="h-7 px-2.5 rounded-full m3-btn-tonal text-[10px] font-extrabold" title="Clear Answer Keys only for this import batch">Clear Keys</button>` : ''}
                                <button type="button" onclick="window.app.deleteImportBatch('${safeJs}', ${b.batchIndex})" class="h-7 px-2.5 rounded-full m3-btn-error-tonal text-[10px] font-extrabold inline-flex items-center gap-1" title="Delete ONLY this import batch (keeps all other imports intact)">
                                    <i class="ph-bold ph-trash text-xs"></i><span>Delete Batch</span>
                                </button>
                            </div>
                        </div>
                    `).join('')}
                </div>
            ` : '';

            return `
                <div class="p-3.5 m3-group-item flex flex-col gap-2">
                    <div class="flex items-center justify-between gap-2 flex-wrap">
                        <div class="min-w-0 flex-1">
                            <div class="text-xs font-extrabold truncate">${escapeHtml(pName)}</div>
                            <div class="text-[10.5px] font-mono m3-text-muted mt-0.5">${st.solved}/${st.total} solved (${pct}%) • ${st.mapped}/${st.totalUnits} answers mapped</div>
                        </div>
                        <div class="flex items-center gap-1 shrink-0 flex-wrap">
                            <button type="button" onclick="window.app.closePaperManagerModal(); window.app.setPaper('${safeJs}');" class="h-8 px-2.5 m3-btn-tonal text-[10.5px]" title="View Paper in Feed">Open</button>
                            <button type="button" onclick="window.app.closePaperManagerModal(); window.app.openBulkAnswerKeyModal('${safeJs}');" class="h-8 px-2.5 m3-btn-tonal text-[10.5px] inline-flex items-center gap-1" title="Import Answer Key"><i class="ph-bold ph-key text-xs"></i><span>Key</span></button>
                            ${st.mapped > 0 ? `<button type="button" onclick="window.app.clearAnswerKeysForPaper('${safeJs}')" class="h-8 px-2.5 m3-btn-tonal text-[10.5px] inline-flex items-center gap-1" title="Clear All Answer Keys ONLY for this Paper"><i class="ph-bold ph-eraser text-xs"></i><span>Clear Keys</span></button>` : ''}
                            <button type="button" onclick="window.app.renamePaperPrompt('${safeJs}')" class="h-8 w-8 rounded-full m3-btn-tonal flex items-center justify-center" title="Rename Paper"><i class="ph-bold ph-pencil-simple text-xs"></i></button>
                            <button type="button" onclick="window.app.exportPaperAsPdf('${safeJs}')" class="h-8 w-8 rounded-full m3-btn-tonal flex items-center justify-center" title="Export Paper as PDF"><i class="ph-bold ph-file-pdf text-xs"></i></button>
                            <button type="button" onclick="window.app.deleteEntirePaper('${safeJs}')" class="h-8 w-8 rounded-full m3-btn-error-tonal flex items-center justify-center" title="Delete Entire Paper"><i class="ph-bold ph-trash text-xs"></i></button>
                        </div>
                    </div>
                    <div class="m3-analytics-bar-track"><div class="m3-analytics-bar-fill" style="width: ${pct}%;"></div></div>
                    ${batchesHtml}
                </div>
            `;
        }).join('')}</div>`;
    },
    async splitImportBatchToNewPaper(paperName, batchIndex) {
        const batches = detectImportBatchesForPaper(paperName);
        const target = batches.find(b => b.batchIndex === Number(batchIndex));
        if (!target) return;
        const suggested = `${paperName} (Import ${batchIndex})`;
        const nextName = await openM3PromptDialog({
            title: `Split Import #${batchIndex} to New Paper`,
            message: `Moves ONLY the ${target.questionCount} cards from ${target.dateLabel} into a separate paper. Your other imports under "${paperName}" stay untouched.`,
            defaultValue: suggested,
            placeholder: suggested,
            confirmLabel: 'Split Out',
            confirmIcon: 'ph-arrows-split'
        });
        if (!nextName || !nextName.trim() || nextName.trim() === paperName) return;
        const clean = nextName.trim();
        const idSet = new Set(target.ids);
        state.questions.forEach(q => {
            if (idSet.has(q.id)) q.paperName = clean;
        });
        this.renderPaperManagerList();
        scheduleCloudAutoSync(false);
        toast(`Moved Import #${batchIndex} (${target.questionCount} cards) → "${clean}"!`, 'success');
    },
    deleteImportBatch(paperName, batchIndex) {
        const batches = detectImportBatchesForPaper(paperName);
        const target = batches.find(b => b.batchIndex === Number(batchIndex));
        if (!target) return;
        const idSet = new Set(target.ids);
        const removed = state.questions.filter(q => idSet.has(q.id));
        if (removed.length === 0) return;
        state.questions = state.questions.filter(q => !idSet.has(q.id));
        this.renderPaperManagerList();
        scheduleCloudAutoSync(false, state.questions.length === 0);
        showUndoSnackbar(`Deleted Import #${batchIndex} (${removed.length} cards) from "${paperName}"`, 'Undo', () => {
            state.questions.push(...removed);
            this.renderPaperManagerList();
            scheduleCloudAutoSync(false);
            toast(`Restored Import #${batchIndex}!`, 'success');
        }, 7000);
    },
    clearAnswerKeysForPaper(paperName) {
        const targets = state.questions.filter(q => (q.paperName || 'Default Paper') === paperName);
        if (targets.length === 0) return;
        const snapshot = [];
        let cleared = 0;
        targets.forEach(q => {
            if (isStemQuestion(q)) {
                q.subQuestions.forEach(sq => {
                    if (sq.answerKey) {
                        snapshot.push({ rec: sq, prev: sq.answerKey });
                        sq.answerKey = '';
                        cleared++;
                    }
                });
            }
            if (q.answerKey) {
                snapshot.push({ rec: q, prev: q.answerKey });
                q.answerKey = '';
                cleared++;
            }
        });
        if (cleared === 0) return toast('No answer keys to clear on this paper.', 'info');
        this.renderPaperManagerList();
        scheduleCloudAutoSync(false);
        showUndoSnackbar(`Cleared ${cleared} Answer Key${cleared === 1 ? '' : 's'} on "${paperName}"`, 'Undo', () => {
            snapshot.forEach(s => { s.rec.answerKey = s.prev; });
            this.renderPaperManagerList();
            scheduleCloudAutoSync(false);
            toast('Restored cleared Answer Keys!', 'success');
        }, 7000);
    },
    clearAnswerKeysForBatch(paperName, batchIndex) {
        const batches = detectImportBatchesForPaper(paperName);
        const target = batches.find(b => b.batchIndex === Number(batchIndex));
        if (!target) return;
        const snapshot = [];
        let cleared = 0;
        target.questions.forEach(q => {
            if (isStemQuestion(q)) {
                q.subQuestions.forEach(sq => {
                    if (sq.answerKey) {
                        snapshot.push({ rec: sq, prev: sq.answerKey });
                        sq.answerKey = '';
                        cleared++;
                    }
                });
            }
            if (q.answerKey) {
                snapshot.push({ rec: q, prev: q.answerKey });
                q.answerKey = '';
                cleared++;
            }
        });
        if (cleared === 0) return toast('No answer keys to clear in this batch.', 'info');
        this.renderPaperManagerList();
        scheduleCloudAutoSync(false);
        showUndoSnackbar(`Cleared ${cleared} Answer Key${cleared === 1 ? '' : 's'} in Import #${batchIndex}`, 'Undo', () => {
            snapshot.forEach(s => { s.rec.answerKey = s.prev; });
            this.renderPaperManagerList();
            scheduleCloudAutoSync(false);
            toast('Restored batch Answer Keys!', 'success');
        }, 7000);
    },
    async renamePaperPrompt(oldName) {
        const nextName = await openM3PromptDialog({
            title: 'Rename Paper',
            message: `Enter a new title for "${oldName}". All questions in this paper will update together.`,
            defaultValue: oldName,
            placeholder: 'e.g. Allen Major Test 4',
            confirmLabel: 'Rename',
            confirmIcon: 'ph-check'
        });
        if (!nextName || !nextName.trim() || nextName.trim() === oldName) return;
        const clean = nextName.trim();
        let changed = 0;
        state.questions.forEach(q => {
            if ((q.paperName || 'Default Paper') === oldName) {
                q.paperName = clean;
                changed++;
            }
        });
        if (state.paper === oldName) state.paper = clean;
        this.renderPaperManagerList();
        scheduleCloudAutoSync(false);
        toast(`Renamed "${oldName}" → "${clean}" (${changed} questions)`, 'success');
    },
    exportPaperAsPdf(paperName) {
        this.closePaperManagerModal();
        const ids = state.questions.filter(q => (q.paperName || 'Default Paper') === paperName).map(q => q.id);
        if (ids.length === 0) return;
        state.pdfExportScope = 'PAPER';
        state.pdfExportIds = ids;
        const questions = state.questions.filter(q => ids.includes(q.id));
        const mappedCount = questions.reduce((acc, q) => {
            if (isStemQuestion(q)) {
                return acc + q.subQuestions.filter(sq => sq.answerKey && sq.answerKey !== 'Not solved yet' && String(sq.answerKey).trim()).length;
            }
            return acc + (q.answerKey && q.answerKey !== 'Not solved yet' && String(q.answerKey).trim() ? 1 : 0);
        }, 0);
        const titleInp = document.getElementById('pdfExportTitleInput');
        if (titleInp) titleInp.value = paperName;
        const scopeSub = document.getElementById('pdfExportScopeSubtitle');
        if (scopeSub) scopeSub.textContent = `${questions.length} questions ready • Clean separators & Answer Key table`;
        const statsLine = document.getElementById('pdfExportStatsLine');
        if (statsLine) statsLine.textContent = `${questions.length} Question${questions.length === 1 ? '' : 's'} • ${mappedCount} Mapped Answer${mappedCount === 1 ? '' : 's'}`;
        const scopeBadge = document.getElementById('pdfExportScopeBadge');
        if (scopeBadge) scopeBadge.textContent = 'Paper';
        animateModalOpen('pdfExportModal');
    },
    deleteEntirePaper(paperName) {
        const removed = state.questions.filter(q => (q.paperName || 'Default Paper') === paperName);
        if (removed.length === 0) return;
        state.questions = state.questions.filter(q => (q.paperName || 'Default Paper') !== paperName);
        if (state.paper === paperName) state.paper = 'ALL';
        this.renderPaperManagerList();
        scheduleCloudAutoSync(false, state.questions.length === 0);
        showUndoSnackbar(`Deleted "${paperName}" (${removed.length} questions)`, 'Undo', () => {
            state.questions.push(...removed);
            this.renderPaperManagerList();
            scheduleCloudAutoSync(false);
            toast(`Restored "${paperName}"!`, 'success');
        }, 6500);
    },
    // =========================================================================
    // v8.0 FEATURE #9: INLINE MANUAL ANSWER KEY, HINT & Q.# EDITOR
    // =========================================================================
    openQuickEditQuestionModal(id, explicitSubIdx = null) {
        closeCustomDropdown();
        const q = state.questions.find(i => i.id === Number(id));
        if (!q) return;
        const isPadOpen = !document.getElementById('scratchpadModal')?.classList.contains('hidden');
        const resolvedSubIdx = explicitSubIdx !== null && explicitSubIdx !== undefined
            ? Number(explicitSubIdx)
            : (isPadOpen ? state.padSubIdx : state.popupSubIdx);
        const sub = getActiveSubQuestion(q, resolvedSubIdx);
        const target = sub || q;

        state.quickEditQId = q.id;
        state.quickEditSubIdx = sub ? resolvedSubIdx : null;
        const t = document.getElementById('quickEditTitle');
        const s = document.getElementById('quickEditSub');
        if (t) t.textContent = sub ? `Edit Sub-Q Q.${sub.questionNumber} (${q.subject})` : `Edit Q.${q.questionNumber} (${q.subject})`;
        if (s) s.textContent = `${q.chapter} • ${q.paperName || 'Vault'}`;
        const qInp = document.getElementById('qeQNumInput');
        const secInp = document.getElementById('qeSectionInput');
        const ansInp = document.getElementById('qeAnswerInput');
        const hintInp = document.getElementById('qeHintInput');
        const noteInp = document.getElementById('qeNoteInput');
        if (qInp) qInp.value = target.questionNumber || '';
        if (secInp) secInp.value = q.section || '';
        if (ansInp) ansInp.value = (target.answerKey && target.answerKey !== 'Not solved yet') ? target.answerKey : '';
        if (hintInp) hintInp.value = target.hint || '';
        if (noteInp) noteInp.value = sanitizeMistakeNoteNoKey(target.mistakeNote || '');
        animateModalOpen('quickEditQuestionModal');
        setTimeout(() => ansInp?.focus(), 80);
    },
    closeQuickEditQuestionModal() {
        animateModalClose('quickEditQuestionModal', () => {
            state.quickEditQId = null;
            state.quickEditSubIdx = null;
        });
    },
    saveQuickEditQuestion() {
        const q = state.questions.find(i => i.id === Number(state.quickEditQId));
        if (!q) return;
        const sub = state.quickEditSubIdx !== null ? getActiveSubQuestion(q, state.quickEditSubIdx) : null;
        const target = sub || q;
        const newQNum = (document.getElementById('qeQNumInput')?.value || '').trim();
        const newSec = (document.getElementById('qeSectionInput')?.value || '').trim();
        const newAns = (document.getElementById('qeAnswerInput')?.value || '').trim();
        const newHint = (document.getElementById('qeHintInput')?.value || '').trim();
        const newNote = (document.getElementById('qeNoteInput')?.value || '').trim();

        if (newQNum) target.questionNumber = newQNum;
        q.section = newSec;
        target.answerKey = newAns ? normalizeDisplayAnswer(newAns) : '';
        if (newAns) target.answerKeySource = 'MANUAL';
        target.hint = newHint;
        target.mistakeNote = newNote;
        if (target.answerKey) {
            const aType = classifyAnswerStringType(target.answerKey);
            if (['NUMERICAL', 'SINGLE', 'MULTI'].includes(aType)) target.questionType = aType;
        }
        if (sub) syncStemAggregateStatus(q);

        this.closeQuickEditQuestionModal();
        if (state.activePopupId === q.id) renderPopupCarouselSlots();
        if (state.activePadId === q.id) refreshScratchpadTopBarAndHints();
        scheduleCloudAutoSync(false);
        toast(`Saved edits to Q.${q.questionNumber}!`, 'success');
    },

    // =========================================================================
    // v8.0 FEATURE #10: SMART BULK ANSWER KEY IMPORTER & QUICK-TYPE SHEET
    // =========================================================================
    openBulkAnswerKeyModal(initialPaper = null) {
        closeCustomDropdown();
        const papers = Array.from(new Set(state.questions.map(q => q.paperName || 'Default Paper')));
        if (papers.length === 0) return toast('Import some questions first before adding Answer Keys!', 'warn');

        state.akPaper = (initialPaper && papers.includes(initialPaper))
            ? initialPaper
            : (state.paper !== 'ALL' && papers.includes(state.paper) ? state.paper : papers[0]);
        state.akScope = 'WHOLE';
        state.akMode = 'AUTO';
        state.akTab = 'IMPORT';
        state.akSkippedIndices = new Set();

        const rawInp = document.getElementById('akRawTextInput');
        if (rawInp) rawInp.value = '';
        this.syncBulkAkSelectorsUI();
        this.setBulkAkTab('IMPORT');
        animateModalOpen('bulkAnswerKeyModal');
    },
    closeBulkAnswerKeyModal() {
        animateModalClose('bulkAnswerKeyModal');
    },
    setBulkAkTab(tab) {
        state.akTab = tab === 'SHEET' ? 'SHEET' : 'IMPORT';
        document.getElementById('akTabImportBtn')?.classList.toggle('active', state.akTab === 'IMPORT');
        document.getElementById('akTabSheetBtn')?.classList.toggle('active', state.akTab === 'SHEET');
        document.getElementById('akTabImportView')?.classList.toggle('hidden', state.akTab !== 'IMPORT');
        document.getElementById('akTabSheetView')?.classList.toggle('hidden', state.akTab !== 'SHEET');
        document.getElementById('akModeWrap')?.classList.toggle('hidden', state.akTab !== 'IMPORT');
        requestAnimationFrame(() => updateAllSegmentedGliders());

        if (state.akTab === 'SHEET') {
            this.renderBulkAkQuickSheet();
        } else {
            this.recomputeBulkAkPreview();
        }
    },
    syncBulkAkSelectorsUI() {
        const pLbl = document.getElementById('akPaperSelectLabel');
        if (pLbl) pLbl.textContent = state.akPaper || 'Select Paper';
        const { flatUnits, groups } = reconstructPaperStructure(state.akPaper);
        const sLbl = document.getElementById('akScopeSelectLabel');
        if (sLbl) {
            if (state.akScope === 'WHOLE') {
                sLbl.textContent = `Whole Paper (${flatUnits.length} Qs)`;
            } else if (state.akScope.startsWith('SUBJ::')) {
                const sub = state.akScope.slice(6);
                const cnt = flatUnits.filter(u => u.subject === sub).length;
                sLbl.textContent = `Subject: ${sub} (${cnt} Qs)`;
            } else {
                const g = groups.find(x => x.key === state.akScope);
                sLbl.textContent = g ? `${g.subject} • ${g.section} (${g.questions.length} Qs)` : 'Whole Paper';
            }
        }
        const mLbl = document.getElementById('akModeSelectLabel');
        if (mLbl) {
            const labels = {
                AUTO: 'Mode: Auto-Detect',
                SECTION_AWARE: 'Mode: Subject/Section',
                DIRECT: 'Mode: Direct Q.#',
                SEQUENTIAL: 'Mode: Sequential (1→N)'
            };
            mLbl.textContent = labels[state.akMode] || 'Mode: Auto-Detect';
        }
    },
    openAkPaperMenu(anchorEl) {
        const papers = Array.from(new Set(state.questions.map(q => q.paperName || 'Default Paper')));
        const opts = papers.map(p => ({ value: p, label: p }));
        openCustomDropdown(anchorEl, opts, state.akPaper, (val) => {
            state.akPaper = val;
            state.akScope = 'WHOLE';
            state.akSkippedIndices = new Set();
            this.syncBulkAkSelectorsUI();
            if (state.akTab === 'SHEET') this.renderBulkAkQuickSheet();
            else this.recomputeBulkAkPreview();
        });
    },
    openAkScopeMenu(anchorEl) {
        const { flatUnits, groups } = reconstructPaperStructure(state.akPaper);
        const subjects = Array.from(new Set(flatUnits.map(u => u.subject)));
        const opts = [
            { value: 'WHOLE', label: `Whole Paper — Reading Order (${flatUnits.length} Qs)` },
            ...subjects.map(s => ({ value: `SUBJ::${s}`, label: `Subject: ${s} (${flatUnits.filter(u => u.subject === s).length} Qs)` })),
            ...groups.map(g => ({ value: g.key, label: `${g.subject} • ${g.section} (${g.dominantType}, ${g.questions.length} Qs)` }))
        ];
        openCustomDropdown(anchorEl, opts, state.akScope, (val) => {
            state.akScope = val;
            state.akSkippedIndices = new Set();
            this.syncBulkAkSelectorsUI();
            if (state.akTab === 'SHEET') this.renderBulkAkQuickSheet();
            else this.recomputeBulkAkPreview();
        });
    },
    openAkModeMenu(anchorEl) {
        const opts = [
            { value: 'AUTO', label: 'Auto-Detect (Section / Direct / Seq)' },
            { value: 'SECTION_AWARE', label: 'Subject & Section Aware (PART/SECTION)' },
            { value: 'DIRECT', label: 'Direct Q.# Match (Aligned Same Way)' },
            { value: 'SEQUENTIAL', label: 'Sequential Order (1 → N Reading Order)' }
        ];
        openCustomDropdown(anchorEl, opts, state.akMode, (val) => {
            state.akMode = val;
            state.akSkippedIndices = new Set();
            this.syncBulkAkSelectorsUI();
            this.recomputeBulkAkPreview();
        });
    },
    getScopedAkQuestions() {
        const { groups } = reconstructPaperStructure(state.akPaper);
        const flat = [];
        groups.forEach(g => g.questions.forEach(item => flat.push(item)));

        if (state.akScope === 'WHOLE') return { items: flat, groups };
        if (state.akScope.startsWith('SUBJ::')) {
            const sub = state.akScope.slice(6);
            return { items: flat.filter(x => x.subject === sub), groups: groups.filter(g => g.subject === sub) };
        }
        const matchedGroup = groups.find(g => g.key === state.akScope);
        return { items: matchedGroup ? matchedGroup.questions : flat, groups: matchedGroup ? [matchedGroup] : groups };
    },
    clearScopedBulkAnswerKeys() {
        const { items } = this.getScopedAkQuestions();
        const snapshot = [];
        let cleared = 0;
        items.forEach(it => {
            const rec = it.targetRecord || it.q;
            if (rec && rec.answerKey) {
                snapshot.push({ rec, prev: rec.answerKey });
                rec.answerKey = '';
                cleared++;
            }
        });
        if (cleared === 0) return toast('No answer keys to clear in this scope.', 'info');
        if (state.akTab === 'SHEET') this.renderBulkAkQuickSheet();
        else this.recomputeBulkAkPreview();
        scheduleCloudAutoSync(false);
        showUndoSnackbar(`Cleared ${cleared} Answer Key${cleared === 1 ? '' : 's'} in "${state.akPaper}"`, 'Undo', () => {
            snapshot.forEach(s => { s.rec.answerKey = s.prev; });
            if (state.akTab === 'SHEET') this.renderBulkAkQuickSheet();
            else this.recomputeBulkAkPreview();
            scheduleCloudAutoSync(false);
            toast('Restored cleared Answer Keys!', 'success');
        }, 7000);
    },
    toggleBulkAkSkipIndex(keyIdx) {
        if (state.akSkippedIndices.has(keyIdx)) state.akSkippedIndices.delete(keyIdx);
        else state.akSkippedIndices.add(keyIdx);
        this.recomputeBulkAkPreview();
    },
    resetBulkAkSkips() {
        state.akSkippedIndices = new Set();
        this.recomputeBulkAkPreview();
    },
    async loadAnswerKeyFromPdfFile(event) {
        const file = event.target.files?.[0];
        if (!file) return;
        try {
            toast('Scanning PDF for Answer Key tables...', 'info');
            const buf = await file.arrayBuffer();
            const pdf = await pdfjsLib.getDocument({ data: buf }).promise;
            const collected = [];
            for (let p = 1; p <= pdf.numPages; p++) {
                const page = await pdf.getPage(p);
                const tc = await page.getTextContent();
                const rows = [];
                for (const it of (tc.items || [])) {
                    const txt = String(it.str || '').trim();
                    if (!txt) continue;
                    const y = Math.round((it.transform?.[5] || 0) / 5) * 5;
                    const x = it.transform?.[4] || 0;
                    let b = rows.find(r => Math.abs(r.y - y) <= 6);
                    if (!b) { b = { y, items: [] }; rows.push(b); }
                    b.items.push({ x, txt });
                }
                rows.sort((a, b) => b.y - a.y);
                const pageStr = rows.map(r => r.items.sort((u, v) => u.x - v.x).map(u => u.txt).join(' ')).join('\n');
                const hasAkMarker = /\banswer\s*keys?\b/i.test(pageStr) || (/\bQ\.\s*\d+\s+\d+/.test(pageStr) && !/\bexplain\s*question\b|\bsolution\s*:/i.test(pageStr));
                if (hasAkMarker) collected.push(pageStr);
            }
            const inp = document.getElementById('akRawTextInput');
            if (collected.length > 0 && inp) {
                inp.value = collected.join('\n\n');
                state.akSkippedIndices = new Set();
                this.recomputeBulkAkPreview();
                toast(`Extracted Answer Key from ${collected.length} PDF page${collected.length === 1 ? '' : 's'}!`, 'success');
            } else {
                toast('No compact Answer Key table page found in that PDF. Try pasting text directly.', 'warn');
            }
        } catch (err) {
            toast(`PDF read failed: ${err.message}`, 'warn');
        } finally {
            event.target.value = '';
        }
    },
    async loadAnswerKeyFromImageFile(event) {
        const file = event.target.files?.[0];
        if (!file) return;
        try {
            toast('Reading Answer Key photo with local OCR...', 'info');
            const worker = await getLocalTesseractWorker();
            const ret = await worker.recognize(file);
            const rawOcr = String(ret?.data?.text || '').trim();
            const inp = document.getElementById('akRawTextInput');
            if (inp && rawOcr) {
                inp.value = rawOcr;
                state.akSkippedIndices = new Set();
                this.recomputeBulkAkPreview();
                toast('OCR read complete — review the mapping table!', 'success');
            } else {
                toast('Could not read clear text from that photo.', 'warn');
            }
        } catch (err) {
            toast(`OCR failed: ${err.message}`, 'warn');
        } finally {
            event.target.value = '';
        }
    },
    recomputeBulkAkPreview() {
        const rawText = document.getElementById('akRawTextInput')?.value || '';
        const overwrite = Boolean(document.getElementById('akOverwriteChk')?.checked);
        const listEl = document.getElementById('akPreviewList');
        const sumEl = document.getElementById('akParseSummaryLine');
        const resetBtn = document.getElementById('akResetSkipsBtn');
        const applyBtn = document.getElementById('akApplyBtn');
        const applyLbl = document.getElementById('akApplyBtnLabel');
        if (!listEl) return;

        const { items: targetItems } = this.getScopedAkQuestions();
        const parsedAll = parseAnswerKeyTextStructured(rawText);
        const activeEntries = parsedAll.map((e, i) => ({ ...e, origIdx: i })).filter(e => !state.akSkippedIndices.has(e.origIdx));

        if (resetBtn) resetBtn.classList.toggle('hidden', state.akSkippedIndices.size === 0);

        if (parsedAll.length === 0) {
            state.akLastPreviewRows = [];
            if (sumEl) sumEl.textContent = `${targetItems.length} target questions in scope • Paste answer key above`;
            if (applyBtn) applyBtn.disabled = true;
            if (applyLbl) applyLbl.textContent = 'Apply Answers';
            listEl.innerHTML = `<div class="p-6 rounded-[20px] m3-surface-container text-center text-xs m3-text-muted">Paste an answer key, upload an Answer Key PDF, or OCR a screenshot to see the live mapping preview here.</div>`;
            return;
        }

        const qNumCounts = new Map();
        targetItems.forEach(it => {
            const k = String(it.displayQNum || '').replace(/[^\d]/g, '');
            qNumCounts.set(k, (qNumCounts.get(k) || 0) + 1);
        });
        const targetNumsUnique = targetItems.length > 0 && Array.from(qNumCounts.values()).every(c => c === 1);
        const keyHasNums = activeEntries.filter(e => e.rawNum).length >= activeEntries.length * 0.6;
        const overlapCount = activeEntries.filter(e => e.rawNum && qNumCounts.has(String(e.rawNum).replace(/[^\d]/g, ''))).length;
        const hasSubjectHeadersInKey = activeEntries.some(e => Boolean(e.subjectHint));

        let effectiveMode = state.akMode;
        if (effectiveMode === 'AUTO') {
            if (hasSubjectHeadersInKey && !targetNumsUnique) {
                effectiveMode = 'SECTION_AWARE';
            } else if (targetNumsUnique && keyHasNums && overlapCount >= Math.min(activeEntries.length, targetItems.length) * 0.6) {
                effectiveMode = 'DIRECT';
            } else if (hasSubjectHeadersInKey) {
                effectiveMode = 'SECTION_AWARE';
            } else {
                effectiveMode = 'SEQUENTIAL';
            }
        }

        const previewRows = [];
        let readyCount = 0, mismatchCount = 0;

        const pushRow = (it, matched) => {
            const rec = it.targetRecord || it.q;
            const hasExisting = Boolean(rec.answerKey && rec.answerKey !== 'Not solved yet' && String(rec.answerKey).trim());
            const willApply = Boolean(matched && (!hasExisting || overwrite));
            const isTypeMismatch = Boolean(matched && (
                (matched.answerType === 'NUMERICAL' && it.inferredType !== 'NUMERICAL') ||
                ((matched.answerType === 'SINGLE' || matched.answerType === 'MULTI') && it.inferredType === 'NUMERICAL')
            ));
            if (willApply) readyCount++;
            if (isTypeMismatch) mismatchCount++;
            previewRows.push({ item: it, matched, hasExisting, willApply, isTypeMismatch });
        };

        if (effectiveMode === 'DIRECT') {
            const entryByNum = new Map();
            activeEntries.forEach(e => {
                const k = String(e.rawNum || '').replace(/[^\d]/g, '');
                if (k && !entryByNum.has(k)) entryByNum.set(k, e);
            });
            targetItems.forEach(it => {
                const k = String(it.displayQNum || '').replace(/[^\d]/g, '');
                pushRow(it, entryByNum.get(k) || null);
            });
        } else if (effectiveMode === 'SECTION_AWARE' && hasSubjectHeadersInKey) {
            const keyBySubj = new Map();
            activeEntries.forEach(e => {
                const sk = e.subjectHint || 'UNKNOWN';
                if (!keyBySubj.has(sk)) keyBySubj.set(sk, []);
                keyBySubj.get(sk).push(e);
            });
            const subjCursors = {};
            targetItems.forEach(it => {
                const sk = it.subject;
                const bucket = keyBySubj.get(sk) || [];
                const idx = subjCursors[sk] || 0;
                subjCursors[sk] = idx + 1;
                pushRow(it, bucket[idx] || null);
            });
        } else {
            effectiveMode = 'SEQUENTIAL';
            targetItems.forEach((it, idx) => {
                pushRow(it, activeEntries[idx] || null);
            });
        }

        state.akLastPreviewRows = previewRows;
        const modePretty = effectiveMode === 'SECTION_AWARE' ? 'Subject/Section' : effectiveMode;
        if (sumEl) {
            sumEl.innerHTML = `<span>Parsed <strong>${activeEntries.length}</strong> keys • Target <strong>${targetItems.length}</strong> Qs • <strong>${modePretty}</strong></span>${mismatchCount > 0 ? `<span class="font-extrabold" style="color: var(--md-sys-color-warning);">⚠ ${mismatchCount} type check</span>` : `<span class="font-extrabold" style="color: var(--md-sys-color-success);">✓ Aligned</span>`}`;
        }
        if (applyBtn) applyBtn.disabled = readyCount === 0;
        if (applyLbl) applyLbl.textContent = `Apply ${readyCount} Answer${readyCount === 1 ? '' : 's'}`;

        const canShift = effectiveMode === 'SEQUENTIAL' || effectiveMode === 'SECTION_AWARE';
        listEl.innerHTML = previewRows.map(row => {
            const it = row.item;
            const rec = it.targetRecord || it.q;
            const ansTxt = row.matched ? row.matched.answer : '—';
            const statusHtml = !row.matched
                ? `<span class="px-2 py-0.5 rounded-full m3-surface-high text-[9.5px] font-bold m3-text-muted">No Key</span>`
                : (row.isTypeMismatch
                    ? `<span class="px-2 py-0.5 rounded-full m3-badge-warn text-[9.5px] font-extrabold">⚠ ${row.matched.answerType}→${it.inferredType}</span>`
                    : (row.hasExisting && !overwrite
                        ? `<span class="px-2 py-0.5 rounded-full m3-surface-high text-[9.5px] font-bold m3-text-muted">Kept (${escapeHtml(rec.answerKey)})</span>`
                        : `<span class="px-2 py-0.5 rounded-full m3-badge-success text-[9.5px] font-extrabold">✓ Match</span>`));

            return `
                <div class="ak-preview-row ${row.isTypeMismatch ? 'is-mismatch' : ''}">
                    <div class="flex items-center gap-2.5 min-w-0 flex-1">
                        <img src="${it.thumbUrl}" alt="Q.${escapeHtml(it.displayQNum)}" class="ak-thumb" loading="lazy">
                        <div class="min-w-0">
                            <div class="flex items-center gap-1.5 flex-wrap">
                                <span class="px-2 py-0.5 rounded-full ${getSubjectBadgeClass(it.subject)} font-mono text-[10px] font-extrabold">Q.${escapeHtml(it.displayQNum)}</span>
                                ${it.isSubQuestion ? `<span class="px-1.5 py-0.5 rounded-full m3-secondary-pill text-[9px] font-extrabold">Stem Sub-Q</span>` : ''}
                                <span class="text-[10.5px] font-bold truncate">${escapeHtml(it.subject === 'Mathematics' ? 'Maths' : it.subject)} • ${escapeHtml(it.sectionLabel)}</span>
                            </div>
                            <div class="text-[10px] font-mono m3-text-muted mt-0.5">Seq #${it.seqIndex}${row.matched?.rawNum ? ` ← Key #${escapeHtml(row.matched.rawNum)}` : ''}</div>
                        </div>
                    </div>
                    <div class="flex items-center gap-2 shrink-0">
                        <span class="px-2.5 py-1 rounded-full m3-primary-pill font-mono text-xs font-extrabold">${escapeHtml(ansTxt)}</span>
                        ${statusHtml}
                        ${row.matched && canShift ? `<button type="button" onclick="window.app.toggleBulkAkSkipIndex(${row.matched.origIdx})" class="h-7 px-2 rounded-full m3-btn-tonal text-[10px] font-extrabold" title="Skip this answer key entry &amp; shift answers below down by 1">Skip ↓</button>` : ''}
                    </div>
                </div>
            `;
        }).join('');
    },
    renderBulkAkQuickSheet() {
        const sheetEl = document.getElementById('akTabSheetView');
        const applyBtn = document.getElementById('akApplyBtn');
        const applyLbl = document.getElementById('akApplyBtnLabel');
        if (!sheetEl) return;

        const { items } = this.getScopedAkQuestions();
        if (applyBtn) applyBtn.disabled = items.length === 0;
        if (applyLbl) applyLbl.textContent = `Save Quick Sheet (${items.length} Qs)`;

        sheetEl.innerHTML = `
            <div class="max-w-3xl mx-auto space-y-2">
                <div class="text-[11px] m3-text-muted px-1">Type an answer and press <kbd class="m3-kbd">Enter</kbd> to jump straight to the next question.</div>
                ${items.map((it, idx) => {
                    const rec = it.targetRecord || it.q;
                    const currAns = (rec.answerKey && rec.answerKey !== 'Not solved yet') ? rec.answerKey : '';
                    return `
                        <div class="ak-preview-row">
                            <div class="flex items-center gap-2.5 min-w-0 flex-1">
                                <img src="${it.thumbUrl}" alt="Q.${escapeHtml(it.displayQNum)}" class="ak-thumb" loading="lazy">
                                <div class="min-w-0">
                                    <div class="flex items-center gap-1.5 flex-wrap">
                                        <span class="px-2 py-0.5 rounded-full ${getSubjectBadgeClass(it.subject)} font-mono text-[10px] font-extrabold">Q.${escapeHtml(it.displayQNum)}</span>
                                        ${it.isSubQuestion ? `<span class="px-1.5 py-0.5 rounded-full m3-secondary-pill text-[9px] font-extrabold">Stem Sub-Q</span>` : ''}
                                        <span class="text-xs font-bold truncate">${escapeHtml(it.sectionLabel)} • ${escapeHtml(it.chapter)}</span>
                                    </div>
                                    <div class="text-[10px] font-mono m3-text-muted">Reading Order #${it.seqIndex} • ${it.inferredType}</div>
                                </div>
                            </div>
                            <input type="text" data-ak-sheet-qid="${it.q.id}" data-ak-sheet-subidx="${it.isSubQuestion ? it.subIdx : -1}" data-ak-sheet-idx="${idx}" value="${escapeHtml(currAns)}" onkeydown="if(event.key==='Enter'){ event.preventDefault(); window.app.focusNextAkSheetInput(${idx}); }" placeholder="Ans (e.g. B, 12.5)" class="w-32 sm:w-40 h-9 m3-input px-3 text-xs font-mono font-extrabold text-center">
                        </div>
                    `;
                }).join('')}
            </div>
        `;
    },
    focusNextAkSheetInput(currIdx) {
        const nextInp = document.querySelector(`#akTabSheetView input[data-ak-sheet-idx="${currIdx + 1}"]`);
        if (nextInp) { nextInp.focus(); nextInp.select(); }
    },
    applyBulkAnswerKey() {
        let updated = 0;
        if (state.akTab === 'SHEET') {
            document.querySelectorAll('#akTabSheetView input[data-ak-sheet-qid]').forEach(inp => {
                const qid = Number(inp.getAttribute('data-ak-sheet-qid'));
                const subIdx = Number(inp.getAttribute('data-ak-sheet-subidx'));
                const val = (inp.value || '').trim();
                const q = state.questions.find(i => i.id === qid);
                if (!q) return;
                const rec = (subIdx >= 0 && isStemQuestion(q) && q.subQuestions[subIdx]) ? q.subQuestions[subIdx] : q;
                const normVal = val ? normalizeDisplayAnswer(val) : '';
                if ((rec.answerKey || '') !== normVal) {
                    rec.answerKey = normVal;
                    rec.answerKeySource = normVal ? 'MANUAL' : '';
                    if (normVal) {
                        const t = classifyAnswerStringType(normVal);
                        if (['NUMERICAL', 'SINGLE', 'MULTI'].includes(t)) rec.questionType = t;
                    }
                    updated++;
                }
            });
        } else {
            for (const row of (state.akLastPreviewRows || [])) {
                if (!row.willApply || !row.matched) continue;
                const rec = row.item.targetRecord || row.item.q;
                rec.answerKey = row.matched.answer;
                rec.answerKeySource = 'BULK';
                if (['NUMERICAL', 'SINGLE', 'MULTI'].includes(row.matched.answerType)) {
                    rec.questionType = row.matched.answerType;
                }
                updated++;
            }
        }
        this.closeBulkAnswerKeyModal();
        if (updated > 0) {
            scheduleCloudAutoSync(false);
            toast(`Applied ${updated} Answer Key${updated === 1 ? '' : 's'} & synced!`, 'success');
        } else {
            toast('No answer keys changed.', 'info');
        }
    },
    // =========================================================================
    // v8.0 FEATURE #14: MULTI-PAGE WHITEBOARD FULL SOLUTION EXPORT (PDF / PNG)
    // =========================================================================
    async exportWhiteboardFullSolution(format = 'PDF') {
        const q = state.questions.find(i => i.id === Number(state.activePadId));
        if (!q) return;
        const container = getActiveBoardContainer();
        const pages = container.pages || [];
        if (pages.length === 0) return;

        toast(`Rendering ${pages.length} whiteboard page${pages.length === 1 ? '' : 's'}...`, 'info');
        const renderedCanvases = [];

        for (let pIdx = 0; pIdx < pages.length; pIdx++) {
            const page = pages[pIdx];
            const items = page.items || [];
            if (items.length === 0) continue;

            let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
            for (const it of items) {
                const b = getItemBounds(it);
                if (!b) continue;
                if (b.minX < minX) minX = b.minX;
                if (b.minY < minY) minY = b.minY;
                if (b.maxX > maxX) maxX = b.maxX;
                if (b.maxY > maxY) maxY = b.maxY;
            }
            if (!Number.isFinite(minX)) continue;
            const pad = 36;
            minX -= pad; minY -= pad; maxX += pad; maxY += pad;
            const bw = Math.max(360, maxX - minX);
            const bh = Math.max(240, maxY - minY);
            const scale = Math.min(2.0, 1500 / bw);

            const c = document.createElement('canvas');
            c.width = Math.round(bw * scale);
            c.height = Math.round(bh * scale);
            const ctx = c.getContext('2d');
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, c.width, c.height);
            ctx.scale(scale, scale);
            ctx.translate(-minX, -minY);
            const prevScale = state.wbScale;
            state.wbScale = 1.0;
            drawBoardItemsToContext(ctx, items);
            state.wbScale = prevScale;
            renderedCanvases.push(c);
        }

        if (renderedCanvases.length === 0) return toast('Nothing drawn on whiteboard to export!', 'warn');
        const baseFile = `Q${q.questionNumber}-${slugifyRoutePart(q.subject)}-${slugifyRoutePart(q.chapter)}-solution`;

        if (format === 'PNG') {
            const maxW = Math.max(...renderedCanvases.map(c => c.width));
            const gap = 24;
            const totalH = renderedCanvases.reduce((acc, c) => acc + Math.round(c.height * (maxW / c.width)), 0) + gap * (renderedCanvases.length - 1) + 70;
            const stitched = document.createElement('canvas');
            stitched.width = maxW;
            stitched.height = totalH;
            const sCtx = stitched.getContext('2d');
            sCtx.fillStyle = '#ffffff';
            sCtx.fillRect(0, 0, maxW, totalH);
            sCtx.fillStyle = '#0f172a';
            sCtx.font = 'bold 24px sans-serif';
            sCtx.fillText(`Q.${q.questionNumber} • ${q.subject} • ${q.chapter}`, 28, 42);
            let cy = 62;
            renderedCanvases.forEach((rc, idx) => {
                const dh = Math.round(rc.height * (maxW / rc.width));
                sCtx.drawImage(rc, 0, cy, maxW, dh);
                cy += dh;
                if (idx < renderedCanvases.length - 1) {
                    sCtx.strokeStyle = '#cbd5e1';
                    sCtx.lineWidth = 2;
                    sCtx.beginPath();
                    sCtx.moveTo(28, cy + gap / 2);
                    sCtx.lineTo(maxW - 28, cy + gap / 2);
                    sCtx.stroke();
                    cy += gap;
                }
            });
            const a = document.createElement('a');
            a.href = stitched.toDataURL('image/png');
            a.download = `${baseFile}.png`;
            document.body.appendChild(a);
            a.click();
            a.remove();
            toast(`Exported full ${renderedCanvases.length}-page solution PNG!`, 'success');
            return;
        }

        const jsPDFCtor = window.jspdf?.jsPDF;
        if (!jsPDFCtor) return toast('jsPDF not loaded — try Stitched PNG export.', 'warn');
        const pdf = new jsPDFCtor({ orientation: 'portrait', unit: 'mm', format: 'a4' });
        const pageW = pdf.internal.pageSize.getWidth();
        const pageH = pdf.internal.pageSize.getHeight();
        const margin = 10;
        const maxDrawW = pageW - margin * 2;

        renderedCanvases.forEach((rc, idx) => {
            if (idx > 0) pdf.addPage();
            pdf.setFont('helvetica', 'bold');
            pdf.setFontSize(11);
            pdf.setTextColor(15, 23, 42);
            pdf.text(`Q.${q.questionNumber} | ${q.subject} - ${q.chapter}`, margin, margin + 5);
            pdf.setFont('helvetica', 'normal');
            pdf.setFontSize(8.5);
            pdf.setTextColor(100, 116, 139);
            pdf.text(`Board Page ${idx + 1} / ${renderedCanvases.length}${q.answerKey && q.answerKey !== 'Not solved yet' ? `  •  Ans: ${q.answerKey}` : ''}`, pageW - margin, margin + 5, { align: 'right' });
            pdf.setDrawColor(203, 213, 225);
            pdf.line(margin, margin + 8, pageW - margin, margin + 8);

            const availH = pageH - margin * 2 - 14;
            let drawW = maxDrawW;
            let drawH = (rc.height / rc.width) * drawW;
            if (drawH > availH) {
                drawH = availH;
                drawW = (rc.width / rc.height) * drawH;
            }
            const dx = margin + (maxDrawW - drawW) / 2;
            pdf.addImage(rc.toDataURL('image/jpeg', 0.92), 'JPEG', dx, margin + 11, drawW, drawH, undefined, 'FAST');
        });
        pdf.save(`${baseFile}.pdf`);
        toast(`Downloaded ${renderedCanvases.length}-page solution PDF!`, 'success');
    },

    // =========================================================================
    // v8.0 FEATURE #15: KEYBOARD SHORTCUT CHEAT-SHEET MODAL
    // =========================================================================
    openShortcutsModal() {
        closeCustomDropdown();
        animateModalOpen('shortcutsModal');
    },
    closeShortcutsModal() {
        animateModalClose('shortcutsModal');
    },
    resolveM3SystemDialog(confirmed) {
        const resolver = activeM3SysDialogResolver;
        const isPrompt = activeM3SysDialogIsPrompt;
        const inpVal = document.getElementById('m3SysDlgInput')?.value ?? '';
        activeM3SysDialogResolver = null;
        activeM3SysDialogIsPrompt = false;
        animateModalClose('m3SystemDialogModal');
        if (typeof resolver === 'function') {
            resolver(confirmed ? (isPrompt ? inpVal : true) : (isPrompt ? null : false));
        }
    }
};
window.addEventListener('paste', (e) => {
    const tag = (e.target?.tagName || '').toUpperCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA' || e.target?.isContentEditable) return;

    const items = e.clipboardData?.items || [];
    for (const item of items) {
        if (item.type && item.type.startsWith('image/')) {
            const blob = item.getAsFile();
            if (!blob) continue;
            e.preventDefault();

            // If Whiteboard is open, paste image directly onto the active Whiteboard page!
            const isWbOpen = !document.getElementById('scratchpadModal')?.classList.contains('hidden');
            if (isWbOpen && !state.wbIsLoading) {
                const reader = new FileReader();
                reader.onload = () => {
                    const dataUrl = reader.result;
                    const img = new Image();
                    img.onload = () => {
                        pushBoardUndoState();
                        const board = getActiveBoard();
                        const w = Math.min(360, img.width);
                        const h = Math.round(w * (img.height / (img.width || 1)));
                        const newItem = {
                            id: generateUniqueId(),
                            type: 'IMAGE',
                            isOriginalQ: false,
                            groupId: null,
                            x: (180 - state.wbPanX) / state.wbScale,
                            y: (120 - state.wbPanY) / state.wbScale,
                            w,
                            h,
                            rotation: 0,
                            src: dataUrl,
                            imgEl: img
                        };
                        board.items.push(newItem);
                        state.wbSelectedIds = [newItem.id];
                        window.app.setWhiteboardTool('SELECT');
                        renderWhiteboardCanvas();
                        syncActiveBoardToQuestionGist();
                        toast('Pasted image onto Whiteboard!', 'success');
                    };
                    img.src = dataUrl;
                };
                reader.readAsDataURL(blob);
                return;
            }

            // Otherwise open the Image Import modal
            window.app.openUploadModal(blob);
            break;
        }
    }
});


window.addEventListener('popstate', (ev) => {
    BackNav.handlePopState(ev);
});

window.addEventListener('hashchange', () => {
    if (!BackNav.isPopping()) checkAndOpenQuestionFromUrlHash();
});

window.addEventListener('keydown', (e) => {
    const tag = (e.target?.tagName || '').toUpperCase();
    const isTyping = tag === 'INPUT' || tag === 'TEXTAREA' || e.target?.isContentEditable;

    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        const isCmdOpen = !document.getElementById('commandPaletteModal')?.classList.contains('hidden');
        if (isCmdOpen) window.app.closeCommandPalette();
        else window.app.openCommandPalette();
        return;
    }

    const isCmdPaletteOpen = !document.getElementById('commandPaletteModal')?.classList.contains('hidden');
    if (isCmdPaletteOpen) {
        if (e.key === 'Escape') {
            e.preventDefault();
            window.app.closeCommandPalette();
            return;
        }
        if (e.key === 'ArrowDown') {
            e.preventDefault();
            if (state.cmdPaletteResults.length > 0) {
                state.cmdPaletteActiveIdx = (state.cmdPaletteActiveIdx + 1) % state.cmdPaletteResults.length;
                window.app.renderCommandPaletteList();
            }
            return;
        }
        if (e.key === 'ArrowUp') {
            e.preventDefault();
            if (state.cmdPaletteResults.length > 0) {
                state.cmdPaletteActiveIdx = (state.cmdPaletteActiveIdx - 1 + state.cmdPaletteResults.length) % state.cmdPaletteResults.length;
                window.app.renderCommandPaletteList();
            }
            return;
        }
        if (e.key === 'Enter') {
            e.preventDefault();
            window.app.executeCommandItem(state.cmdPaletteActiveIdx);
            return;
        }
        return;
    }

    if (e.key === 'Escape') {
        const isOpen = (id) => {
            const el = document.getElementById(id);
            return Boolean(el && !el.classList.contains('hidden'));
        };
        // Close strictly the single top-most active overlay (zero phantom re-renders or cloud pushes!)
        if (isOpen('customDropdownMenu')) { window.app.closeCustomDropdown(); return; }
        if (activeM3SysDialogResolver || isOpen('m3SystemDialogModal')) { window.app.resolveM3SystemDialog(false); return; }
        if (isOpen('cloudConflictModal')) { window.app.resolveCloudConflict('CANCEL'); return; }
        if (isOpen('customColorPickerModal')) { window.app.closeCustomColorPicker(false); return; }
        if (isOpen('shortcutsModal')) { window.app.closeShortcutsModal(); return; }
        if (isOpen('quickEditQuestionModal')) { window.app.closeQuickEditQuestionModal(); return; }
        if (isOpen('bulkAnswerKeyModal')) { window.app.closeBulkAnswerKeyModal(); return; }
        if (isOpen('paperManagerModal')) { window.app.closePaperManagerModal(); return; }
        if (isOpen('pdfExportModal')) { window.app.closePdfExportModal(); return; }
        if (isOpen('cbtSetupModal')) { window.app.closeCbtSetupModal(); return; }
        if (isOpen('batchReviewModal')) { window.app.brResolve('CANCEL'); return; }
        if (isOpen('manualCropModal')) { window.app.mcResolve('CANCEL'); return; }
        if (isOpen('splitModal')) { window.app.closeSplitModal(); return; }
        if (isOpen('solverModal')) { state.isRunningBackgroundSolver ? window.app.minimizeSolverModal() : window.app.closeSolverModal(); return; }
        if (isOpen('uploadModal')) { state.isExtracting ? window.app.minimizeUploadModal() : window.app.closeUploadModal(); return; }
        if (isOpen('analyticsModal')) { window.app.closeAnalyticsModal(); return; }
        if (isOpen('clearConfirmModal')) { window.app.closeClearConfirmModal(); return; }
        if (isOpen('settingsModal')) {
            if (state.activeSettingsPage && state.activeSettingsPage !== 'HOME') window.app.openSettingsPage('HOME');
            else window.app.closeSettingsModal();
            return;
        }
        if (isOpen('wbFormulaDrawer')) { window.app.toggleFormulaDrawer(false); return; }
        if (isOpen('scratchpadModal')) { window.app.closeScratchpad(); return; }
        if (isOpen('cbtExamModal')) { window.app.exitCbtExam(); return; }
        if (isOpen('imagePopupModal')) { window.app.closeImagePopup(); return; }
        if (state.fabMenuOpen) { window.app.toggleFabMenu(false); return; }
        const drawer = document.getElementById('chaptersDrawer');
        if (drawer && !drawer.classList.contains('-translate-x-[112%]') && !drawer.classList.contains('-translate-x-full')) {
            window.app.toggleDrawer(false);
            return;
        }
        if (state.multiSelectMode) { window.app.exitMultiSelectMode(); return; }
        return;
    }

    if (isTyping) return;

    if (e.key === '?' || (e.shiftKey && e.key === '/')) {
        e.preventDefault();
        const isOpen = !document.getElementById('shortcutsModal')?.classList.contains('hidden');
        if (isOpen) window.app.closeShortcutsModal();
        else window.app.openShortcutsModal();
        return;
    }

    if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        window.app.toggleFullscreen();
        return;
    }

    const isScratchpadOpen = !document.getElementById('scratchpadModal')?.classList.contains('hidden');
    const isImagePopupOpen = !document.getElementById('imagePopupModal')?.classList.contains('hidden');

    if (e.key === 'ArrowLeft') {
        if (isScratchpadOpen) {
            e.preventDefault();
            window.app.navigatePadQuestion(-1);
            return;
        }
        if (isImagePopupOpen) {
            e.preventDefault();
            window.app.navigatePopupQuestion(-1);
            return;
        }
    }
    if (e.key === 'ArrowRight') {
        if (isScratchpadOpen) {
            e.preventDefault();
            window.app.navigatePadQuestion(1);
            return;
        }
        if (isImagePopupOpen) {
            e.preventDefault();
            window.app.navigatePopupQuestion(1);
            return;
        }
    }

    if ((isScratchpadOpen || isImagePopupOpen) && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const k = e.key.toLowerCase();
        if (k === 's') {
            e.preventDefault();
            if (isScratchpadOpen) window.app.togglePadQuestionBool('solved');
            else window.app.togglePopupQuestionBool('solved');
            return;
        }
        if (k === 'b') {
            e.preventDefault();
            if (isScratchpadOpen) window.app.togglePadQuestionBool('starred');
            else window.app.togglePopupQuestionBool('starred');
            return;
        }
        if (k === 't') {
            e.preventDefault();
            window.app.toggleQuestionTimer();
            return;
        }
        if (isScratchpadOpen && k === 'h') {
            e.preventDefault();
            window.app.togglePadHint();
            return;
        }
        if (isScratchpadOpen && k === 'a') {
            e.preventDefault();
            window.app.togglePadAnswer();
            return;
        }
        if (isScratchpadOpen && k === 'n') {
            e.preventDefault();
            window.app.toggleWbMistakeNote();
            return;
        }
        if (isScratchpadOpen && k === 'p') {
            e.preventDefault();
            window.app.toggleWbPinQuestion();
            return;
        }
    }

    if (isScratchpadOpen) {
        if (e.code === 'Space') isSpacePressedGlobal = true;
        if ((e.key === 'Delete' || e.key === 'Backspace') && state.wbSelectedIds.length > 0 && !state.wbIsLoading) {
            e.preventDefault();
            window.app.deleteSelectedWhiteboardItem();
        }
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !state.wbIsLoading) {
            e.preventDefault();
            window.app.whiteboardUndo();
        }
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y' && !state.wbIsLoading) {
            e.preventDefault();
            window.app.whiteboardRedo();
        }
    }
});

window.addEventListener('keyup', (e) => {
    if (e.code === 'Space') isSpacePressedGlobal = false;
});

document.addEventListener('fullscreenchange', () => window.app.syncFullscreenIcons());
document.addEventListener('webkitfullscreenchange', () => window.app.syncFullscreenIcons());

let resizeTimer = null;
window.addEventListener('resize', () => {
    window.app.closeCustomDropdown();
    checkWhiteboardOrientationLock();
    if (!document.getElementById('scratchpadModal').classList.contains('hidden')) {
        renderWhiteboardCanvas();
    }
    if (state.isExtracting && !state.isUploadMinimized) {
        fitExtractPageFrame();
    }
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
        if (state.isExtracting) return;
        const nextIsTwoCol = window.innerWidth >= 1080 && !isVerticalScreen();
        if (state.lastRenderedIsTwoCol !== null && nextIsTwoCol !== state.lastRenderedIsTwoCol) {
            renderFeed();
        }
    }, 180);
    syncFloatingTopBarOffset();
    updateAllSegmentedGliders();
    scheduleChapterMorphSync();
});
        function syncMinimizedBarsAndRailUI() {
    const showUploadBar = Boolean(state.isExtracting && state.isUploadMinimized && !state.isUploadDockedToRail);
    const showSolverBar = Boolean(state.isRunningBackgroundSolver && state.isSolverMinimized && !state.isSolverDockedToRail);
    const showUploadRail = Boolean(state.isExtracting && state.isUploadMinimized && state.isUploadDockedToRail);
    const showSolverRail = Boolean(state.isRunningBackgroundSolver && state.isSolverMinimized && state.isSolverDockedToRail);

    const upBar = document.getElementById('minimizedUploadBar');
    const svBar = document.getElementById('minimizedSolverBar');
    const stack = document.getElementById('floatingMinBarsStack');
    const sheet = document.getElementById('mainWorkspaceSheet');

    if (upBar) {
        upBar.classList.toggle('hidden', !showUploadBar);
        upBar.classList.toggle('flex', showUploadBar);
    }
    if (svBar) {
        svBar.classList.toggle('hidden', !showSolverBar);
        svBar.classList.toggle('flex', showSolverBar);
    }
    const anyBarVisible = showUploadBar || showSolverBar;
    if (stack) stack.classList.toggle('hidden', !anyBarVisible);
    if (sheet) sheet.classList.toggle('has-min-bar', anyBarVisible);

    const navRail = document.getElementById('androidNavRail');
    const railDock = document.getElementById('railTaskDock');
    const railUp = document.getElementById('railUploadDockBtn');
    const railSv = document.getElementById('railSolverDockBtn');
    if (railUp) railUp.classList.toggle('hidden', !showUploadRail);
    if (railSv) railSv.classList.toggle('hidden', !showSolverRail);
    const anyRailVisible = showUploadRail || showSolverRail;
    if (railDock) railDock.classList.toggle('is-visible', anyRailVisible);
    if (navRail) navRail.classList.toggle('has-docked-task', anyRailVisible);
    if (anyRailVisible && !waveAnimFrame) {
        waveAnimFrame = requestAnimationFrame(stepAllWavyBars);
    }

    syncFloatingTopBarOffset();
    requestAnimationFrame(() => syncFloatingTopBarOffset());
}

function syncFloatingTopBarOffset() {
    const bar = document.getElementById('mainTopAppBar');
    const sheet = document.getElementById('mainWorkspaceSheet');
    if (!bar || !sheet) return;
    const h = Math.max(48, Math.ceil(bar.getBoundingClientRect().height));
    sheet.style.setProperty('--m3-topbar-h', `${h}px`);
}

function initTopBarOffsetObserver() {
    const bar = document.getElementById('mainTopAppBar');
    if (!bar) return;
    syncFloatingTopBarOffset();
    if (typeof ResizeObserver !== 'undefined' && !bar._m3OffsetObs) {
        bar._m3OffsetObs = new ResizeObserver(() => syncFloatingTopBarOffset());
        bar._m3OffsetObs.observe(bar);
    }
}


function initFeedCardSwipeAndLongPress() {
    const feed = document.getElementById('mainFeedContainer');
    if (!feed || feed._v7GesturesBound) return;
    feed._v7GesturesBound = true;

    let longPressTimer = null;
    let startX = 0, startY = 0;

    const cancelLongPress = () => {
        if (longPressTimer) {
            clearTimeout(longPressTimer);
            longPressTimer = null;
        }
    };

    feed.addEventListener('pointerdown', (e) => {
        if (e.target.closest('button, input, a')) return;
        const card = e.target.closest('article[data-card-id]');
        if (!card) return;
        const id = Number(card.getAttribute('data-card-id'));
        if (!id || state.multiSelectMode) return;

        startX = e.clientX;
        startY = e.clientY;
        cancelLongPress();
        longPressTimer = setTimeout(() => {
            longPressTimer = null;
            if (navigator.vibrate) try { navigator.vibrate(18); } catch (_) {}
            window.app.toggleSelectQuestion(id);
        }, 520);
    }, { passive: true });

    feed.addEventListener('pointermove', (e) => {
        if (longPressTimer && Math.hypot(e.clientX - startX, e.clientY - startY) > 10) {
            cancelLongPress();
        }
    }, { passive: true });

    feed.addEventListener('pointerup', cancelLongPress, { passive: true });
    feed.addEventListener('pointercancel', cancelLongPress, { passive: true });
}

// v8.3 #10: Live Online / Offline Status & Automatic Cloud Retry on Reconnect
window.addEventListener('offline', () => {
    updateCloudStatusUI('idle');
    toast('Offline — edits save locally and will sync when back online', 'info');
});
window.addEventListener('online', () => {
    updateCloudStatusUI('idle');
    if (getGithubToken() && isCloudAutoSyncEnabled() && (state.hasUnsyncedLocalChanges || state.hasPendingCloudPush) && !state.isSyncingCloud && !state.pendingConflictContext) {
        toast('Back online — syncing queued changes to Cloud...', 'info');
        pushToCloudGist(false);
    }
});

// v8.3 #12: Tab-Close Guard ONLY while Extraction, AI Solver, or Cloud Push is Active/Queued
window.addEventListener('beforeunload', (e) => {
    const hasActiveWork = Boolean(
        state.isExtracting ||
        state.isRunningBackgroundSolver ||
        state.isSyncingCloud ||
        cloudSyncTimer ||
        state.hasPendingCloudPush
    );
    if (!hasActiveWork) return;
    e.preventDefault();
    e.returnValue = '';
});

// v8.0 #6: Auto-Pause Question & Whiteboard Timers on Tab Switch / Screen Lock
document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
        if (!state.timerPaused && (state.activePadId || state.activePopupId)) {
            state.timerPaused = true;
            state._timerAutoPausedOnHide = true;
            updateTimerUI();
        }
    } else if (state._timerAutoPausedOnHide) {
        state._timerAutoPausedOnHide = false;
        if (state.activePadId || state.activePopupId) {
            toast('Timer auto-paused while away — tap ▶ or press T to resume', 'info');
        }
    }
});

window.addEventListener('DOMContentLoaded', async () => {
    initM3ExpressiveShapes();
    initTopBarOffsetObserver();
    initM3Ripples();
    initM3Tooltips();
    initM3Sliders();
    initSwipeableStatusSegmentedBar();
    document.getElementById('mainFeedContainer')?.addEventListener('scroll', (ev) => window.app.handleFeedScroll(ev.currentTarget), { passive: true });
    initPopupSwipeNavigation();
    initWhiteboardThreeFingerSwipe();
    initFeedCardSwipeAndLongPress();
    initExtensionVaultBridge();
    applyDarkPaperMode(localStorage.getItem('jee_dark_paper_mode') === 'true', false);
    applyMaterialThemeFromSeed(
        localStorage.getItem('jee_m3_seed_color') || '#4f46e5',
        localStorage.getItem('jee_m3_theme_mode') || 'dark'
    );
    updateApiKeyIndicator();

    // v8.0 #4: Instant startup from local IndexedDB cache, then quiet Cloud sync!
    const cached = await VaultIDBCache.load();
    if (Array.isArray(cached?.questions) && cached.questions.length > 0) {
        let cleanedAnyNote = false;
        state.questions = cached.questions.map(q => {
            if (q && q.mistakeNote) {
                const cleaned = sanitizeMistakeNoteNoKey(q.mistakeNote);
                if (cleaned !== q.mistakeNote) {
                    cleanedAnyNote = true;
                    return { ...q, mistakeNote: cleaned };
                }
            }
            return q;
        });
        if (cleanedAnyNote) scheduleLocalCacheSave(false);
        if (cached.meta?.lastKnownCloudUpdatedAt) {
            const idbMs = new Date(cached.meta.lastKnownCloudUpdatedAt).getTime() || 0;
            const lsMs = state.lastKnownCloudUpdatedAt ? (new Date(state.lastKnownCloudUpdatedAt).getTime() || 0) : 0;
            if (idbMs > lsMs) {
                state.lastKnownCloudUpdatedAt = cached.meta.lastKnownCloudUpdatedAt;
                localStorage.setItem('jee_cloud_updated_at', state.lastKnownCloudUpdatedAt);
            }
        }
        state.isSyncingCloud = false;
        sortAndRefreshQuestions(false);
        updateAllSegmentedGliders();
        checkAndOpenQuestionFromUrlHash();
        notifyExtensionVaultReady();
        pullFromCloudGist(false, { silentBackground: true });
    } else {
        renderAll();
        updateAllSegmentedGliders();
        await pullFromCloudGist(false);
        checkAndOpenQuestionFromUrlHash();
        notifyExtensionVaultReady();
    }
});
